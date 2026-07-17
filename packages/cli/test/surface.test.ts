import {
  mkdir,
  mkdtemp,
  rm,
  symlink,
  writeFile
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { CapabilityAdapter } from "@reproatlas/adapter-sdk";
import { SurfaceIrSchema, type SurfaceClaim } from "@reproatlas/contracts";
import { afterEach, describe, expect, it } from "vitest";

import { createReadOnlyDiscoveryContext } from "../src/adapters.js";
import { runCli, type CliDependencies } from "../src/main.js";

const temporaryDirectories: string[] = [];
const SECRET_CANARY = "surface-secret-canary-do-not-echo";

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { force: true, recursive: true })
    )
  );
});

describe("reproatlas surface", () => {
  it("emits byte-identical canonical Surface IR for every configured start", async () => {
    const root = await fixtureRoot();
    await writeConfig(root, {
      adapters: ["config-start"],
      baseUrl: "http://localhost:4310",
      start: ["/orders/:orderId", "/", "/search?tab=all"]
    });

    const first = harness(root);
    const second = harness(root);
    expect(await runCli(["surface"], first.dependencies)).toBe(0);
    expect(await runCli(["surface"], second.dependencies)).toBe(0);

    expect(first.stderr).toEqual([]);
    expect(first.stdout).toHaveLength(1);
    expect(first.stdout[0]).toBe(second.stdout[0]);
    const machine = JSON.parse(first.stdout[0] ?? "null") as Record<
      string,
      unknown
    >;
    expect(Object.keys(machine)).toEqual(["diagnostics", "surfaceIr"]);
    expect(machine.diagnostics).toEqual([]);

    const surfaceIr = SurfaceIrSchema.parse(machine.surfaceIr);
    expect(surfaceIr.runId).toMatch(/^run_[0-9a-f]{64}$/u);
    expect(surfaceIr.claims.map((claim) => claim.key)).toEqual([
      "/",
      "/orders/:orderId",
      "/search?tab=all"
    ]);
    expect(
      surfaceIr.claims.every(
        (claim) =>
          claim.kind === "route" &&
          claim.provenance === "declared" &&
          claim.source.adapterId === "config-start" &&
          claim.source.file === "reproatlas.config.ts"
      )
    ).toBe(true);
  });

  it("fails unavailable configured adapters explicitly", async () => {
    const root = await fixtureRoot();
    await writeConfig(root, {
      adapters: ["angular", "config-start"],
      baseUrl: "http://localhost:4310",
      start: ["/"]
    });
    const invocation = harness(root);

    expect(await runCli(["surface"], invocation.dependencies)).toBe(3);
    expect(invocation.stdout).toEqual([]);
    expect(JSON.parse(invocation.stderr[0] ?? "null")).toEqual({
      adapterId: "angular",
      classification: "infrastructure",
      code: "ADAPTER_UNAVAILABLE"
    });
  });

  it("reports adapter exceptions with provenance and without their cause", async () => {
    const root = await fixtureRoot();
    await writeConfig(root, {
      adapters: ["throwing-adapter"],
      baseUrl: "http://localhost:4310",
      start: ["/"]
    });
    const throwingAdapter: CapabilityAdapter = {
      capabilities: ["route"],
      id: "throwing-adapter",
      discover: () => {
        throw new Error(SECRET_CANARY);
      }
    };
    const invocation = harness(root, {
      availableAdapters: [throwingAdapter]
    });

    expect(await runCli(["surface"], invocation.dependencies)).toBe(3);
    const error = invocation.stderr[0] ?? "";
    expect(JSON.parse(error)).toEqual({
      adapterId: "throwing-adapter",
      classification: "infrastructure",
      code: "ADAPTER_EXECUTION_ERROR"
    });
    expect(error).not.toContain(SECRET_CANARY);
  });

  it("reports adapter timeouts with adapter provenance", async () => {
    const root = await fixtureRoot();
    await writeConfig(root, {
      adapters: ["slow-adapter"],
      baseUrl: "http://localhost:4310",
      start: ["/"]
    });
    const slowAdapter: CapabilityAdapter = {
      capabilities: ["route"],
      id: "slow-adapter",
      discover: () => new Promise(() => undefined)
    };
    const invocation = harness(root, {
      adapterTimeoutMs: 10,
      availableAdapters: [slowAdapter]
    });

    expect(await runCli(["surface"], invocation.dependencies)).toBe(3);
    expect(JSON.parse(invocation.stderr[0] ?? "null")).toEqual({
      adapterId: "slow-adapter",
      classification: "infrastructure",
      code: "ADAPTER_EXECUTION_TIMEOUT"
    });
  });

  it("maps merge collisions to a typed adapter-provenance diagnostic", async () => {
    const root = await fixtureRoot();
    await writeConfig(root, {
      adapters: ["routes-a", "routes-b"],
      baseUrl: "http://localhost:4310",
      start: ["/"]
    });
    const first = routeClaim("a", "/alpha");
    const collision = routeClaim("b", "/beta");
    collision.surfaceId = first.surfaceId;
    const invocation = harness(root, {
      availableAdapters: [
        staticAdapter("routes-a", first),
        staticAdapter("routes-b", collision)
      ]
    });

    expect(await runCli(["surface"], invocation.dependencies)).toBe(3);
    expect(JSON.parse(invocation.stderr[0] ?? "null")).toEqual({
      adapterId: "routes-b",
      classification: "infrastructure",
      code: "SURFACE_MERGE_ERROR"
    });
  });

  it("sanitizes successful adapter diagnostics before machine output", async () => {
    const root = await fixtureRoot();
    await writeConfig(root, {
      adapters: ["warning-adapter"],
      baseUrl: "http://localhost:4310",
      start: ["/"]
    });
    const warningAdapter: CapabilityAdapter = {
      capabilities: ["route"],
      id: "warning-adapter",
      discover: async () => ({
        claims: [],
        diagnostics: [
          {
            classification: "discovery",
            code: "ADAPTER_DISCOVERY_WARNING",
            message: SECRET_CANARY,
            severity: "warning",
            sourcePath: SECRET_CANARY
          }
        ]
      })
    };
    const invocation = harness(root, {
      availableAdapters: [warningAdapter]
    });

    expect(await runCli(["surface"], invocation.dependencies)).toBe(0);
    const output = invocation.stdout[0] ?? "";
    expect(output).not.toContain(SECRET_CANARY);
    const machine = JSON.parse(output) as { diagnostics: unknown[] };
    expect(machine.diagnostics).toEqual([
      expect.objectContaining({
        code: "ADAPTER_DISCOVERY_WARNING",
        message: "Adapter reported a static discovery warning.",
        sourcePaths: ["$.discover"]
      })
    ]);
  });

  it("rejects adapter claims containing configured environment secrets before hashing or output", async () => {
    const root = await fixtureRoot();
    await writeConfig(root, {
      adapters: ["leaking-adapter"],
      baseUrl: "http://localhost:4310",
      start: ["/"]
    });
    const leakingClaim = routeClaim("c", "/leak");
    leakingClaim.source.adapterId = "leaking-adapter";
    leakingClaim.attributes.authorization = `Bearer ${SECRET_CANARY}`;
    const invocation = harness(root, {
      availableAdapters: [staticAdapter("leaking-adapter", leakingClaim)],
      environment: { API_TOKEN: SECRET_CANARY }
    });

    expect(await runCli(["surface"], invocation.dependencies)).toBe(3);
    expect(invocation.stdout).toEqual([]);
    const error = invocation.stderr[0] ?? "";
    expect(JSON.parse(error)).toEqual({
      adapterId: "leaking-adapter",
      classification: "infrastructure",
      code: "ADAPTER_SECRET_EXPOSURE"
    });
    expect(error).not.toContain(SECRET_CANARY);
  });

  it("merges adapter fragments independently of configured order", async () => {
    const firstRoot = await fixtureRoot();
    const secondRoot = await fixtureRoot();
    await writeConfig(firstRoot, {
      adapters: ["routes-b", "routes-a"],
      baseUrl: "http://localhost:4310",
      start: ["/"]
    });
    await writeConfig(secondRoot, {
      adapters: ["routes-a", "routes-b"],
      baseUrl: "http://localhost:4310",
      start: ["/"]
    });
    const adapters = [
      staticAdapter("routes-b", routeClaim("b", "/beta")),
      staticAdapter("routes-a", routeClaim("a", "/alpha"))
    ];
    const first = harness(firstRoot, { availableAdapters: adapters });
    const second = harness(secondRoot, {
      availableAdapters: [...adapters].reverse()
    });

    expect(await runCli(["surface"], first.dependencies)).toBe(0);
    expect(await runCli(["surface"], second.dependencies)).toBe(0);
    expect(first.stdout[0]).toBe(second.stdout[0]);
    const machine = JSON.parse(first.stdout[0] ?? "null") as {
      surfaceIr: unknown;
    };
    expect(
      SurfaceIrSchema.parse(machine.surfaceIr).claims.map((claim) => claim.key)
    ).toEqual(["/alpha", "/beta"]);
  });
});

describe("read-only adapter source context", () => {
  it("lists deterministically and blocks traversal and symlink escape", async () => {
    const container = await mkdtemp(join(tmpdir(), "reproatlas-sources-"));
    temporaryDirectories.push(container);
    const root = join(container, "root");
    await mkdir(join(root, "nested"), { recursive: true });
    await writeFile(join(root, "nested", "safe.txt"), "safe", "utf8");
    await mkdir(join(root, "node_modules", "fixture"), { recursive: true });
    await writeFile(join(root, ".env"), SECRET_CANARY, "utf8");
    await writeFile(
      join(root, "node_modules", "fixture", "index.js"),
      SECRET_CANARY,
      "utf8"
    );
    await writeFile(join(container, "outside.txt"), SECRET_CANARY, "utf8");
    await symlink(join(container, "outside.txt"), join(root, "escape.txt"));
    const context = await createReadOnlyDiscoveryContext(
      root,
      new AbortController().signal
    );

    await expect(context.sources.listFiles()).resolves.toEqual([
      "nested/safe.txt"
    ]);
    await expect(
      context.sources.readTextFile("nested/safe.txt")
    ).resolves.toBe("safe");
    await expect(
      context.sources.readTextFile("../outside.txt")
    ).rejects.toMatchObject({ code: "SOURCE_PATH_OUTSIDE_ROOT" });
    await expect(
      context.sources.readTextFile("escape.txt")
    ).rejects.toMatchObject({ code: "SOURCE_PATH_OUTSIDE_ROOT" });
    await expect(
      context.sources.readTextFile(".env")
    ).rejects.toMatchObject({ code: "SOURCE_PATH_BLOCKED" });
    await expect(
      context.sources.readTextFile("node_modules/fixture/index.js")
    ).rejects.toMatchObject({ code: "SOURCE_PATH_BLOCKED" });
  });
});

async function fixtureRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "reproatlas-surface-"));
  temporaryDirectories.push(root);
  await writeFile(
    join(root, "package.json"),
    '{"name":"zero-doc-fixture","private":true}\n',
    "utf8"
  );
  return root;
}

async function writeConfig(
  root: string,
  config: {
    readonly adapters: readonly string[];
    readonly baseUrl: string;
    readonly start: readonly string[];
  }
): Promise<void> {
  await writeFile(
    join(root, "reproatlas.config.ts"),
    `export default ${JSON.stringify(config)} as const;\n`,
    "utf8"
  );
}

function routeClaim(suffix: string, path: string): SurfaceClaim {
  return {
    attributes: { path },
    confidence: 1,
    key: path,
    kind: "route",
    provenance: "declared",
    relatedSurfaceIds: [],
    source: {
      adapterId: `routes-${suffix}`,
      evidence: [],
      file: `${suffix}.routes.ts`
    },
    surfaceId: `surface_${suffix.repeat(64)}`
  };
}

function staticAdapter(
  id: string,
  claim: SurfaceClaim
): CapabilityAdapter {
  return {
    capabilities: ["route"],
    id,
    discover: async () => ({ claims: [claim], diagnostics: [] })
  };
}

interface HarnessOverrides {
  readonly adapterTimeoutMs?: number;
  readonly availableAdapters?: readonly CapabilityAdapter[];
  readonly environment?: CliDependencies["environment"];
}

function harness(root: string, overrides: HarnessOverrides = {}) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const dependencies: CliDependencies = {
    cwd: root,
    environment: overrides.environment ?? {},
    fetch: async () => new Response(null, { status: 200 }),
    nodeVersion: "20.19.0",
    stderr: (line) => stderr.push(line),
    stdout: (line) => stdout.push(line),
    ...(overrides.adapterTimeoutMs === undefined
      ? {}
      : { adapterTimeoutMs: overrides.adapterTimeoutMs }),
    ...(overrides.availableAdapters === undefined
      ? {}
      : { availableAdapters: overrides.availableAdapters })
  };
  return { dependencies, stderr, stdout };
}
