import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { runCli, type CliDependencies } from "../src/main.js";

const temporaryDirectories: string[] = [];

async function fixtureRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "reproatlas-cli-"));
  temporaryDirectories.push(root);
  await writeFile(
    join(root, "package.json"),
    `${JSON.stringify(
      {
        name: "zero-doc-fixture",
        private: true,
        dependencies: { "@angular/core": "20.0.0" },
        devDependencies: { prisma: "6.0.0" }
      },
      null,
      2
    )}\n`,
    "utf8"
  );
  return root;
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { force: true, recursive: true })
    )
  );
});

describe("reproatlas init", () => {
  it("detects the project but never writes without explicit permission", async () => {
    const root = await fixtureRoot();
    const invocation = harness(root);

    const exitCode = await runCli(
      ["init", "--base-url", "http://localhost:4310"],
      invocation.dependencies
    );

    expect(exitCode).toBe(0);
    expect(invocation.stdout.join("\n")).toContain('"writeRequired":true');
    await expect(stat(join(root, "reproatlas.config.ts"))).rejects.toMatchObject({
      code: "ENOENT"
    });
  });

  it("writes a deterministic, secret-free TypeScript config with --write", async () => {
    const root = await fixtureRoot();
    const invocation = harness(root);

    expect(
      await runCli(
        ["init", "--write", "--base-url", "http://localhost:4310"],
        invocation.dependencies
      )
    ).toBe(0);

    const config = await readFile(join(root, "reproatlas.config.ts"), "utf8");
    expect(config).toContain('baseUrl: "http://localhost:4310"');
    expect(config).toContain('adapters: ["angular","config-start","prisma"]');
    expect(config).toContain('url: { env: "DATABASE_URL" }');
    expect(config).not.toContain("postgres://");
  });

  it("does not clobber an existing config", async () => {
    const root = await fixtureRoot();
    const configPath = join(root, "reproatlas.config.ts");
    await writeFile(configPath, "operator-owned\n", "utf8");
    const invocation = harness(root);

    expect(await runCli(["init", "--write"], invocation.dependencies)).toBe(3);
    expect(await readFile(configPath, "utf8")).toBe("operator-owned\n");
  });

  it("rejects remote targets without a run-bound approval", async () => {
    const root = await fixtureRoot();
    const invocation = harness(root);

    expect(
      await runCli(
        ["init", "--write", "--base-url", "https://preview.example.test"],
        invocation.dependencies
      )
    ).toBe(3);
    expect(invocation.stderr.join("\n")).toContain(
      "REMOTE_TARGET_APPROVAL_REQUIRED"
    );
  });
});

describe("reproatlas doctor", () => {
  it("validates config, runtime, environment references, and a live target", async () => {
    const root = await fixtureRoot();
    const invocation = harness(root, {
      environment: { DATABASE_URL: "sqlite:./fixture.db" },
      fetch: async () => new Response("healthy", { status: 200 })
    });
    expect(
      await runCli(
        ["init", "--write", "--base-url", "http://localhost:4310"],
        invocation.dependencies
      )
    ).toBe(0);

    expect(await runCli(["doctor"], invocation.dependencies)).toBe(0);
    const output = invocation.stdout.join("\n");
    expect(output).toContain('"status":"healthy"');
    expect(output).toContain('"name":"target-app"');
  });

  it("returns infrastructure exit 3 for a missing environment reference", async () => {
    const root = await fixtureRoot();
    const invocation = harness(root, {
      fetch: async () => new Response("healthy", { status: 200 })
    });
    expect(await runCli(["init", "--write"], invocation.dependencies)).toBe(0);

    expect(await runCli(["doctor"], invocation.dependencies)).toBe(3);
    expect(invocation.stderr.join("\n")).toContain("ENVIRONMENT_MISSING");
  });

  it("returns infrastructure exit 3 when the target is unavailable without leaking causes", async () => {
    const root = await fixtureRoot();
    const secret = "network-secret-canary";
    const invocation = harness(root, {
      environment: { DATABASE_URL: "sqlite:./fixture.db" },
      fetch: async () => {
        throw new Error(secret);
      }
    });
    expect(await runCli(["init", "--write"], invocation.dependencies)).toBe(0);

    expect(await runCli(["doctor"], invocation.dependencies)).toBe(3);
    const output = invocation.stderr.join("\n");
    expect(output).toContain("TARGET_UNREACHABLE");
    expect(output).not.toContain(secret);
  });

  it("rejects Node releases below the declared 20.9 minimum", async () => {
    const root = await fixtureRoot();
    const invocation = harness(root, {
      environment: { DATABASE_URL: "sqlite:./fixture.db" },
      fetch: async () => new Response("healthy", { status: 200 }),
      nodeVersion: "20.8.1"
    });
    expect(await runCli(["init", "--write"], invocation.dependencies)).toBe(0);

    expect(await runCli(["doctor"], invocation.dependencies)).toBe(3);
    expect(invocation.stderr.join("\n")).toContain("NODE_VERSION_UNSUPPORTED");
  });
});

interface HarnessOverrides {
  readonly environment?: Readonly<Record<string, string | undefined>>;
  readonly fetch?: CliDependencies["fetch"];
  readonly nodeVersion?: string;
}

function harness(root: string, overrides: HarnessOverrides = {}) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const dependencies: CliDependencies = {
    cwd: root,
    environment: overrides.environment ?? {},
    fetch: overrides.fetch ?? (async () => new Response(null, { status: 200 })),
    nodeVersion: overrides.nodeVersion ?? "20.19.0",
    stdout: (line) => stdout.push(line),
    stderr: (line) => stderr.push(line)
  };
  return { dependencies, stderr, stdout };
}
