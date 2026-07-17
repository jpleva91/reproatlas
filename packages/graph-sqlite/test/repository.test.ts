import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { stableJson } from "@reproatlas/core";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";

import {
  GraphRepository,
  GraphRepositoryConflictError,
  GraphRepositoryIntegrityError,
  LATEST_SCHEMA_VERSION,
  applyMigrations
} from "../src/index.js";

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);
const SHA_C = "c".repeat(64);
const SHA_D = "d".repeat(64);
const temporaryDirectories: string[] = [];

function evidence(digest = SHA_A): Record<string, unknown> {
  return {
    schemaVersion: 1,
    artifactType: "evidence-reference",
    algorithm: "sha256",
    digest,
    mediaType: "application/json",
    byteLength: 42,
    redacted: true
  };
}

function action(digest = SHA_A): Record<string, unknown> {
  return {
    actionId: `action_${digest}`,
    kind: "click",
    target: "button:Save",
    accessibleName: "Save",
    inputSetId: null
  };
}

function bundle() {
  const runManifest = {
    schemaVersion: 1,
    artifactType: "run-manifest",
    runId: `run_${SHA_A}`,
    target: {
      commit: SHA_B,
      root: "/workspace/app",
      baseUrl: "http://localhost:3000",
      environmentId: "fixture"
    },
    actors: [{ id: "buyer", role: "buyer", tenantId: "tenant-a" }],
    featureFlags: { checkout: true },
    browserProjects: [
      { name: "chromium", viewport: { width: 1280, height: 720 } }
    ],
    allowedOrigins: ["http://localhost:3000"],
    allowedEndpoints: ["/api/*"],
    excludedSurfaces: ["/health"],
    caps: {
      maxStates: 300,
      maxActionsPerState: 25,
      wallClockMs: 1_800_000,
      settleMs: 500
    },
    adapterVersions: { prisma: "0.0.0" },
    normalizationVersion: "1",
    oracleVersions: { pageerror: "1" },
    seedId: `seed_${SHA_C}`,
    toolVersion: "0.0.0"
  };

  const nodeA = {
    stateId: `state_${SHA_A}`,
    url: "http://localhost:3000/checkout",
    domDigest: SHA_A,
    environmentDigest: SHA_B,
    dimensions: {
      actorId: "buyer",
      tenantId: "tenant-a",
      featureFlags: { checkout: true },
      browserProject: "chromium",
      viewport: { width: 1280, height: 720 }
    },
    evidence: [evidence()]
  };
  const nodeB = {
    ...nodeA,
    stateId: `state_${SHA_B}`,
    url: "http://localhost:3000/checkout/saved",
    domDigest: SHA_B
  };
  const edgeA = {
    edgeId: `edge_${SHA_A}`,
    sourceStateId: nodeA.stateId,
    targetStateId: nodeB.stateId,
    action: action(),
    mutationSignatures: [`mutation_${SHA_B}`],
    settle: { durationMs: 500, timedOut: false },
    evidence: [evidence(SHA_B)],
    findingIds: [`finding-occ_${SHA_A}`]
  };
  const edgeB = {
    ...edgeA,
    edgeId: `edge_${SHA_B}`,
    sourceStateId: nodeB.stateId,
    targetStateId: null,
    action: action(SHA_B),
    findingIds: [`finding-occ_${SHA_B}`]
  };
  const residualA = {
    residualId: `residual_${SHA_A}`,
    stateId: nodeA.stateId,
    action: action(),
    reason: "cap-reached",
    detail: "maxActionsPerState",
    evidence: []
  };
  const residualB = {
    ...residualA,
    residualId: `residual_${SHA_B}`,
    stateId: nodeB.stateId,
    action: action(SHA_B)
  };
  const graph = {
    schemaVersion: 1,
    artifactType: "evidence-graph",
    runId: runManifest.runId,
    normalizationVersion: "1",
    nodes: [nodeB, nodeA],
    edges: [edgeB, edgeA],
    residualCandidates: [residualB, residualA]
  };
  const findingA = {
    schemaVersion: 1,
    artifactType: "finding",
    findingId: `finding-occ_${SHA_A}`,
    findingSignature: `finding_${SHA_A}`,
    oracle: { id: "pageerror", version: "1" },
    severity: "high",
    confidence: 1,
    gating: true,
    message: "Uncaught client exception",
    route: "/checkout",
    actorId: "buyer",
    flowOccurrenceId: null,
    edgeIds: [edgeA.edgeId],
    evidence: [evidence()],
    replay: {
      status: "verified",
      attempts: 3,
      successfulAttempts: 3,
      recipe: {
        runId: runManifest.runId,
        edgeIds: [edgeA.edgeId],
        inputSetIds: []
      }
    },
    redaction: { status: "applied", receipts: [evidence(SHA_C)] },
    firstSeenBaselineId: null,
    lastSeenBaselineId: null
  };
  const findingB = {
    ...findingA,
    findingId: `finding-occ_${SHA_B}`,
    findingSignature: `finding_${SHA_B}`,
    message: "Request failed",
    edgeIds: [edgeB.edgeId],
    replay: {
      ...findingA.replay,
      recipe: { ...findingA.replay.recipe, edgeIds: [edgeB.edgeId] }
    }
  };

  return {
    runManifest,
    graph,
    findings: [findingB, findingA],
    sortedGraph: {
      ...graph,
      nodes: [nodeA, nodeB],
      edges: [edgeA, edgeB],
      residualCandidates: [residualA, residualB]
    },
    sortedFindings: [findingA, findingB]
  };
}

async function databasePath(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "reproatlas-graph-"));
  temporaryDirectories.push(directory);
  return join(directory, "graph.sqlite");
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { force: true, recursive: true })
    )
  );
});

describe("graph SQLite migrations", () => {
  it("applies ordered migrations atomically and idempotently with production pragmas", async () => {
    const database = new Database(await databasePath());
    try {
      applyMigrations(database);
      applyMigrations(database);

      expect(database.pragma("journal_mode", { simple: true })).toBe("wal");
      expect(database.pragma("foreign_keys", { simple: true })).toBe(1);
      expect(database.pragma("busy_timeout", { simple: true })).toBe(5000);
      expect(
        database
          .prepare("SELECT version FROM schema_migrations ORDER BY version")
          .pluck()
          .all()
      ).toEqual(
        Array.from({ length: LATEST_SCHEMA_VERSION }, (_, index) => index + 1)
      );

      const tables = database
        .prepare(
          "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
        )
        .pluck()
        .all();
      expect(tables).toEqual([
        "checkpoint_manifests",
        "findings",
        "frontier_entries",
        "graph_edges",
        "graph_nodes",
        "residual_candidates",
        "run_manifests",
        "schema_migrations"
      ]);
    } finally {
      database.close();
    }
  });
});

describe("GraphRepository", () => {
  it("writes one complete run atomically and returns validated, sorted data after reopen", async () => {
    const path = await databasePath();
    const input = bundle();
    const repository = new GraphRepository(path);
    repository.writeRun(input);
    repository.close();

    const reopened = new GraphRepository(path);
    try {
      expect(reopened.readRun(input.runManifest.runId)).toEqual({
        runManifest: input.runManifest,
        graph: input.sortedGraph,
        findings: input.sortedFindings
      });
    } finally {
      reopened.close();
    }
  });

  it("persists canonical JSON references without BLOB artifact columns", async () => {
    const path = await databasePath();
    const input = bundle();
    const repository = new GraphRepository(path);
    repository.writeRun(input);
    repository.close();

    const database = new Database(path, { readonly: true });
    try {
      const manifestJson = database
        .prepare("SELECT manifest_json FROM run_manifests")
        .pluck()
        .get();
      expect(manifestJson).toBe(stableJson(input.runManifest));

      const tableNames = [
        "run_manifests",
        "graph_nodes",
        "graph_edges",
        "findings",
        "residual_candidates"
      ];
      const declaredTypes = tableNames.flatMap((tableName) =>
        database
          .prepare(`PRAGMA table_info(${tableName})`)
          .all()
          .map((column) => (column as { type: string }).type.toUpperCase())
      );
      expect(declaredTypes).not.toContain("BLOB");
    } finally {
      database.close();
    }
  });

  it("rejects unknown write input through public contracts without persisting a run", async () => {
    const path = await databasePath();
    const input = bundle();
    const repository = new GraphRepository(path);
    try {
      expect(() =>
        repository.writeRun({
          ...input,
          runManifest: { ...input.runManifest, unexpected: true }
        })
      ).toThrowError(expect.objectContaining({ name: "ZodError" }));
      expect(repository.readRun(input.runManifest.runId)).toBeNull();
    } finally {
      repository.close();
    }
  });

  it("rolls back every row and raises a stable integrity error on a foreign-key violation", async () => {
    const path = await databasePath();
    const input = bundle();
    const invalidGraph = {
      ...input.graph,
      edges: [
        {
          ...input.graph.edges[0],
          sourceStateId: `state_${SHA_D}`,
          findingIds: []
        }
      ]
    };
    const repository = new GraphRepository(path);
    try {
      expect(() =>
        repository.writeRun({
          runManifest: input.runManifest,
          graph: invalidGraph,
          findings: []
        })
      ).toThrowError(
        expect.objectContaining({
          name: "GraphRepositoryIntegrityError",
          code: "GRAPH_REPOSITORY_INTEGRITY"
        })
      );
      expect(repository.readRun(input.runManifest.runId)).toBeNull();
    } finally {
      repository.close();
    }
  });

  it("rejects orphaned graph/finding references without persisting a run", async () => {
    const path = await databasePath();
    const input = bundle();
    const repository = new GraphRepository(path);
    try {
      expect(() =>
        repository.writeRun({
          ...input,
          findings: []
        })
      ).toThrowError(
        expect.objectContaining({
          name: "GraphRepositoryIntegrityError",
          code: "GRAPH_REPOSITORY_INTEGRITY"
        })
      );
      expect(repository.readRun(input.runManifest.runId)).toBeNull();
    } finally {
      repository.close();
    }
  });

  it("rejects one-sided graph/finding references without persisting a run", async () => {
    const path = await databasePath();
    const input = bundle();
    const repository = new GraphRepository(path);
    try {
      expect(() =>
        repository.writeRun({
          ...input,
          findings: [
            { ...input.findings[0], edgeIds: [] },
            input.findings[1]
          ]
        })
      ).toThrowError(
        expect.objectContaining({
          name: "GraphRepositoryIntegrityError",
          code: "GRAPH_REPOSITORY_INTEGRITY"
        })
      );
      expect(repository.readRun(input.runManifest.runId)).toBeNull();
    } finally {
      repository.close();
    }
  });

  it("makes exact repeats idempotent and rejects changed duplicate IDs without partial writes", async () => {
    const path = await databasePath();
    const input = bundle();
    const repository = new GraphRepository(path);
    try {
      repository.writeRun(input);
      repository.writeRun(input);

      const before = repository.readRun(input.runManifest.runId);
      const extraNode = {
        ...input.graph.nodes[0],
        stateId: `state_${SHA_C}`,
        url: "http://localhost:3000/new"
      };
      const changedDuplicate = {
        ...input.graph.nodes[1],
        url: "http://localhost:3000/conflict"
      };

      expect(() =>
        repository.writeRun({
          ...input,
          graph: {
            ...input.graph,
            nodes: [extraNode, changedDuplicate, input.graph.nodes[0]]
          }
        })
      ).toThrowError(
        expect.objectContaining({
          name: "GraphRepositoryConflictError",
          code: "GRAPH_REPOSITORY_CONTENT_CONFLICT",
          entity: "graph node",
          identifier: changedDuplicate.stateId
        })
      );
      expect(repository.readRun(input.runManifest.runId)).toEqual(before);
    } finally {
      repository.close();
    }
  });

  it("validates database JSON at the read boundary", async () => {
    const path = await databasePath();
    const input = bundle();
    const repository = new GraphRepository(path);
    repository.writeRun(input);
    repository.close();

    const database = new Database(path);
    database
      .prepare("UPDATE graph_nodes SET node_json = ? WHERE state_id = ?")
      .run("{not-json", `state_${SHA_B}`);
    database.close();

    const reopened = new GraphRepository(path);
    try {
      expect(() => reopened.readRun(input.runManifest.runId)).toThrowError(
        expect.objectContaining({
          name: "GraphRepositoryIntegrityError",
          code: "GRAPH_REPOSITORY_INTEGRITY"
        })
      );
    } finally {
      reopened.close();
    }
  });

  it("exports typed repository failures for callers", () => {
    expect(GraphRepositoryConflictError.prototype).toBeInstanceOf(Error);
    expect(GraphRepositoryIntegrityError.prototype).toBeInstanceOf(Error);
  });
});
