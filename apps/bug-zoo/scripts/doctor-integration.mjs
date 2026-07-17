import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  access,
  cp,
  mkdtemp,
  readFile,
  rm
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
let serverProcess;

try {
  await Promise.all([
    cp(join(fixtureRoot, "package.json"), join(isolatedRoot, "package.json")),
    cp(join(fixtureRoot, "bugs.yaml"), join(isolatedRoot, "bugs.yaml")),
    cp(join(fixtureRoot, "dist"), join(isolatedRoot, "dist"), {
      recursive: true
    })
  ]);

  serverProcess = spawn(process.execPath, [join(isolatedRoot, "dist/server.js")], {
    cwd: isolatedRoot,
    env: { NODE_ENV: "test", PORT: "0" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  const origin = await waitForOrigin(serverProcess);

  const init = await runNode([
    builtCli,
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

  const doctor = await runNode([
    builtCli,
    "doctor",
    "--root",
    isolatedRoot
  ]);
  assert.equal(doctor.code, 0, commandFailure("doctor", doctor));
  assert.match(doctor.stdout, /"status":"healthy"/u);
  assert.match(doctor.stdout, /"name":"target-app"/u);

  const healthResponse = await globalThis.fetch(origin, { redirect: "error" });
  assert.equal(healthResponse.status, 200);
  assert.match(await healthResponse.text(), /href="\/bugs\/client-crash"/u);

  process.stdout.write(
    `${JSON.stringify({ fixture: "bug-zoo", status: "healthy" })}\n`
  );
} finally {
  await stopChild(serverProcess);
  await rm(isolatedRoot, { force: true, recursive: true });
  assert.deepEqual(
    await optionalFile(sourceConfig),
    sourceConfigBefore,
    "doctor integration must not modify the checked-in fixture config"
  );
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

function runNode(arguments_) {
  return new Promise((resolveCommand, rejectCommand) => {
    const child = spawn(process.execPath, arguments_, {
      cwd: repositoryRoot,
      env: { HOME: tmpdir(), NO_COLOR: "1", PATH: process.env.PATH ?? "" },
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      rejectCommand(new Error("CLI integration command timed out."));
    }, 15_000);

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
