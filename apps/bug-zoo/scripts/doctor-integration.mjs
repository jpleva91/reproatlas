import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  access,
  cp,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { clearTimeout, setTimeout } from "node:timers";
import { fileURLToPath } from "node:url";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const fixtureRoot = resolve(scriptDirectory, "..");
const repositoryRoot = resolve(fixtureRoot, "../..");
const builtCli = join(repositoryRoot, "packages/cli/dist/main.js");
const builtServer = join(fixtureRoot, "dist/server.js");
const sourceConfig = join(fixtureRoot, "reproatlas.config.ts");

await requireBuiltArtifact(builtCli, "ReproAtlas CLI");
await requireBuiltArtifact(builtServer, "Bug Zoo server");

const sourceConfigBefore = await optionalFile(sourceConfig);
const isolatedRoot = await mkdtemp(join(tmpdir(), "reproatlas-bug-zoo-"));
const temporaryRoots = [isolatedRoot];
let serverProcess;

try {
  await Promise.all([
    cp(join(fixtureRoot, "package.json"), join(isolatedRoot, "package.json")),
    cp(join(fixtureRoot, "bugs.yaml"), join(isolatedRoot, "bugs.yaml")),
    cp(join(fixtureRoot, "dist"), join(isolatedRoot, "dist"), {
      recursive: true
    })
  ]);
  const serverEntrypoint = join(isolatedRoot, "dist/server.js");
  const serverAlias = join(isolatedRoot, "server-entry.js");
  await symlink(serverEntrypoint, serverAlias);

  serverProcess = spawn(process.execPath, [serverAlias], {
    cwd: isolatedRoot,
    env: { NODE_ENV: "test", PORT: "0" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  const origin = await waitForOrigin(serverProcess);
  const installedCli = await installPackedCli();

  const init = await runCli(installedCli, [
    "init",
    "--write",
    "--root",
    isolatedRoot,
    "--base-url",
    origin
  ]);
  assert.equal(init.code, 0, commandFailure("init", init));
  assert.match(init.stdout, /"status":"written"/u);

  const generatedConfig = await readFile(
    join(isolatedRoot, "reproatlas.config.ts"),
    "utf8"
  );
  assert.match(generatedConfig, new RegExp(escapeRegExp(origin), "u"));

  const doctor = await runCli(installedCli, [
    "doctor",
    "--root",
    isolatedRoot
  ]);
  assert.equal(doctor.code, 0, commandFailure("doctor", doctor));
  assert.match(doctor.stdout, /"status":"healthy"/u);
  assert.match(doctor.stdout, /"name":"target-app"/u);

  const surface = await runCli(installedCli, [
    "surface",
    "--root",
    isolatedRoot
  ]);
  assert.equal(surface.code, 0, commandFailure("surface", surface));
  const surfaceOutput = JSON.parse(surface.stdout);
  assert.equal(surfaceOutput.surfaceIr.artifactType, "surface-ir");
  assert.deepEqual(
    surfaceOutput.surfaceIr.claims.map((claim) => claim.key),
    ["/"]
  );

  const healthResponse = await globalThis.fetch(origin, { redirect: "error" });
  assert.equal(healthResponse.status, 200);
  assert.match(await healthResponse.text(), /href="\/bugs\/client-crash"/u);

  process.stdout.write(
    `${JSON.stringify({ fixture: "bug-zoo", status: "healthy" })}\n`
  );
} finally {
  await stopChild(serverProcess);
  await Promise.all(
    temporaryRoots.map((root) => rm(root, { force: true, recursive: true }))
  );
  assert.deepEqual(
    await optionalFile(sourceConfig),
    sourceConfigBefore,
    "doctor integration must not modify the checked-in fixture config"
  );
}

async function installPackedCli() {
  const artifactRoot = await mkdtemp(join(tmpdir(), "reproatlas-packs-"));
  const toolRoot = await mkdtemp(join(tmpdir(), "reproatlas-installed-cli-"));
  temporaryRoots.push(artifactRoot, toolRoot);
  const packageDirectories = [
    "packages/core",
    "packages/contracts",
    "packages/adapter-sdk",
    "packages/cli"
  ];
  const tarballs = new Map();

  for (const packageDirectory of packageDirectories) {
    const packageRoot = join(repositoryRoot, packageDirectory);
    const manifest = JSON.parse(
      await readFile(join(packageRoot, "package.json"), "utf8")
    );
    await runProcess(
      pnpmCommand(),
      ["pack", "--pack-destination", artifactRoot],
      packageRoot,
      30_000
    );
    const tarballName = `${manifest.name
      .replace(/^@/u, "")
      .replaceAll("/", "-")}-${manifest.version}.tgz`;
    tarballs.set(manifest.name, join(artifactRoot, tarballName));
  }

  const cliTarball = requiredTarball(tarballs, "@reproatlas/cli");
  const installManifest = {
    name: "reproatlas-installed-cli-proof",
    version: "0.0.0",
    private: true,
    dependencies: {
      "@reproatlas/cli": fileDependency(cliTarball)
    },
    pnpm: {
      overrides: {
        "@reproatlas/adapter-sdk": fileDependency(
          requiredTarball(tarballs, "@reproatlas/adapter-sdk")
        ),
        "@reproatlas/contracts": fileDependency(
          requiredTarball(tarballs, "@reproatlas/contracts")
        ),
        "@reproatlas/core": fileDependency(
          requiredTarball(tarballs, "@reproatlas/core")
        )
      }
    }
  };
  await writeFile(
    join(toolRoot, "package.json"),
    `${JSON.stringify(installManifest, null, 2)}\n`,
    "utf8"
  );
  await runProcess(
    pnpmCommand(),
    ["install", "--prefer-offline", "--frozen-lockfile=false"],
    toolRoot,
    60_000
  );

  const binary = join(
    toolRoot,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "reproatlas.cmd" : "reproatlas"
  );
  await requireBuiltArtifact(binary, "installed ReproAtlas bin shim");
  return binary;
}

function requiredTarball(tarballs, name) {
  const path = tarballs.get(name);
  if (path === undefined) throw new Error("Expected packed workspace package.");
  return path;
}

function fileDependency(path) {
  return `file:${path.replaceAll("\\", "/")}`;
}

function pnpmCommand() {
  return process.platform === "win32" ? "pnpm.cmd" : "pnpm";
}

async function requireBuiltArtifact(path, label) {
  try {
    await access(path);
  } catch {
    throw new Error(`Missing built ${label}; run pnpm check first.`);
  }
}

async function optionalFile(path) {
  try {
    return await readFile(path);
  } catch (error) {
    if (isErrorCode(error, "ENOENT")) return null;
    throw error;
  }
}

function isErrorCode(error, code) {
  return typeof error === "object" && error !== null && error.code === code;
}

function waitForOrigin(child) {
  return new Promise((resolveOrigin, rejectOrigin) => {
    let stdout = "";
    let stderr = "";
    const timeout = setTimeout(() => {
      rejectOrigin(new Error("Bug Zoo did not report readiness."));
    }, 5_000);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      const newline = stdout.indexOf("\n");
      if (newline < 0) return;
      const line = stdout.slice(0, newline);
      try {
        const event = JSON.parse(line);
        if (
          event.event === "listening" &&
          typeof event.origin === "string" &&
          /^http:\/\/127\.0\.0\.1:\d+$/u.test(event.origin)
        ) {
          clearTimeout(timeout);
          resolveOrigin(event.origin);
        }
      } catch {
        clearTimeout(timeout);
        rejectOrigin(new Error("Bug Zoo emitted invalid readiness output."));
      }
    });
    child.once("error", (error) => {
      clearTimeout(timeout);
      rejectOrigin(error);
    });
    child.once("exit", (code) => {
      clearTimeout(timeout);
      rejectOrigin(
        new Error(
          `Bug Zoo exited before readiness (code ${String(code)}): ${stderr.trim()}`
        )
      );
    });
  });
}

function runCli(executable, arguments_) {
  return runCaptured(
    executable,
    arguments_,
    repositoryRoot,
    cliEnvironment(),
    15_000
  );
}

async function runProcess(executable, arguments_, cwd, timeoutMs) {
  const result = await runCaptured(
    executable,
    arguments_,
    cwd,
    { ...process.env, CI: "true", NO_COLOR: "1" },
    timeoutMs
  );
  if (result.code !== 0) {
    const detail = /\bERR_PNPM_[A-Z0-9_]+\b/u.exec(
      `${result.stderr}\n${result.stdout}`
    )?.[0] ?? "COMMAND_FAILED";
    throw new Error(
      `Release proof command failed with code ${String(result.code)}: ${detail}`
    );
  }
  return result;
}

function runCaptured(executable, arguments_, cwd, env, timeoutMs) {
  return new Promise((resolveCommand, rejectCommand) => {
    const child = spawn(executable, arguments_, {
      cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      rejectCommand(new Error("Release proof command timed out."));
    }, timeoutMs);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.once("error", (error) => {
      clearTimeout(timeout);
      rejectCommand(error);
    });
    child.once("close", (code, signal) => {
      clearTimeout(timeout);
      resolveCommand({ code, signal, stderr, stdout });
    });
  });
}

function cliEnvironment() {
  const names = [
    "COMSPEC",
    "PATH",
    "PATHEXT",
    "SystemRoot",
    "TEMP",
    "TMP",
    "USERPROFILE"
  ];
  const env = { HOME: tmpdir(), NO_COLOR: "1" };
  for (const name of names) {
    if (process.env[name] !== undefined) env[name] = process.env[name];
  }
  return env;
}

function commandFailure(command, result) {
  return `${command} failed with code ${String(result.code)} and signal ${String(
    result.signal
  )}: ${result.stderr.trim()}`;
}

async function stopChild(child) {
  if (
    child === undefined ||
    child.exitCode !== null ||
    child.signalCode !== null
  ) {
    return;
  }

  const exited = once(child, "exit");
  child.kill("SIGTERM");
  let forced = false;
  let timer;
  await Promise.race([
    exited,
    new Promise((resolveTimeout) => {
      timer = setTimeout(() => {
        forced = true;
        resolveTimeout();
      }, 2_000);
    })
  ]);
  if (timer !== undefined) clearTimeout(timer);
  if (forced && child.exitCode === null && child.signalCode === null) {
    child.kill("SIGKILL");
    await exited;
  }
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}
