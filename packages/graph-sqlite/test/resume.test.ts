import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ActionSchema, CheckpointManifestSchema } from "@reproatlas/contracts";
import { sha256, stableJson } from "@reproatlas/core";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";

import {
  GraphRepository,
  GraphMigrationIntegrityError,
  ResumeConflictError,
  ResumeIntegrityError,
  ResumeRepository,
  ResumeValidationError,
  createFindingSignature,
  type EnqueueFrontierInput,
  type FindingSignatureParts
} from "../src/index.js";

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);
const SHA_C = "c".repeat(64);
const SHA_D = "d".repeat(64);
const temporaryDirectories: string[] = [];

function evidence(digest = SHA_A) {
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

function action(digest: string, target = `button:${digest[0]}`) {
  return ActionSchema.parse({
    actionId: `action_${digest}`,
    kind: "click",
    target,
    accessibleName: "Save",
    inputSetId: null
  });
}

function persistedRun() {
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
    featureFlags: {},
    browserProjects: [
      { name: "chromium", viewport: { width: 1280, height: 720 } }
    ],
    allowedOrigins: ["http://localhost:3000"],
    allowedEndpoints: [],
    excludedSurfaces: [],
    caps: {
      maxStates: 20,
      maxActionsPerState: 10,
      wallClockMs: 60_000,
      settleMs: 250
    },
    adapterVersions: {},
    normalizationVersion: "1",
    oracleVersions: { pageerror: "1" },
    seedId: `seed_${SHA_B}`,
    toolVersion: "0.0.0"
  };
  const node = {
    stateId: `state_${SHA_A}`,
    url: "http://localhost:3000/checkout",
    domDigest: SHA_A,
    environmentDigest: SHA_B,
    dimensions: {
      actorId: "buyer",
      tenantId: "tenant-a",
      featureFlags: {},
      browserProject: "chromium",
      viewport: { width: 1280, height: 720 }
    },
    evidence: [evidence()]
  };
  const edge = {
    edgeId: `edge_${SHA_A}`,
    sourceStateId: node.stateId,
    targetStateId: node.stateId,
    action: action(SHA_A),
    mutationSignatures: [],
    settle: { durationMs: 250, timedOut: false },
    evidence: [],
    findingIds: [`finding-occ_${SHA_A}`]
  };
  const finding = {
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
    edgeIds: [edge.edgeId],
    evidence: [evidence()],
    replay: {
      status: "verified",
      attempts: 3,
      successfulAttempts: 3,
      recipe: {
        runId: runManifest.runId,
        edgeIds: [edge.edgeId],
        inputSetIds: []
      }
    },
    redaction: { status: "applied", receipts: [] },
    firstSeenBaselineId: null,
    lastSeenBaselineId: null
  };
  const graph = {
    schemaVersion: 1,
    artifactType: "evidence-graph",
    runId: runManifest.runId,
    normalizationVersion: "1",
    nodes: [node],
    edges: [edge],
    residualCandidates: []
  };

  return { runManifest, graph, findings: [finding], node, edge };
}

function checkpointManifest(runId: string) {
  return CheckpointManifestSchema.parse({
    schemaVersion: 1,
    artifactType: "checkpoint-manifest",
    checkpointId: `checkpoint_${SHA_C}`,
    runId,
    complete: true,
    domains: [
      {
        domainId: "postgres",
        dependencies: [],
        fingerprint: SHA_B,
        checkpoint: evidence(SHA_C)
      }
    ]
  });
}

async function databasePath(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "reproatlas-resume-"));
  temporaryDirectories.push(directory);
  return join(directory, "graph.sqlite");
}

async function seedRun(path: string) {
  const input = persistedRun();
  const graph = new GraphRepository(path);
  graph.writeRun(input);
  graph.close();
  return input;
}

function insertLegacyFrontier(
  database: Database.Database,
  candidate: EnqueueFrontierInput,
  lease: {
    readonly status?: "completed" | "leased" | "pending";
    readonly attempt?: number;
    readonly owner?: string | null;
    readonly token?: string | null;
    readonly expiresAtMs?: number | null;
  } = {}
): string {
  const frontierId = `frontier_${sha256(stableJson(candidate))}`;
  const json = stableJson({ frontierId, ...candidate });
  database
    .prepare(
      `INSERT INTO frontier_entries
        (run_id, frontier_id, state_id, depth, entry_json, content_hash,
         status, attempt, lease_owner, lease_token, lease_expires_at_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      candidate.runId,
      frontierId,
      candidate.stateId,
      candidate.depth,
      json,
      sha256(json),
      lease.status ?? "pending",
      lease.attempt ?? 0,
      lease.owner ?? null,
      lease.token ?? null,
      lease.expiresAtMs ?? null
    );
  return frontierId;
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { force: true, recursive: true })
    )
  );
});

describe("finding signatures", () => {
  it("derives a stable ID from oracle, message, route, and actor", () => {
    const parts = {
      actorId: "buyer",
      oracleId: "pageerror",
      messageSignature: "typeerror:cannot-read-property",
      route: "/checkout"
    };

    expect(createFindingSignature(parts)).toBe(
      `finding_${sha256(stableJson(parts))}`
    );
    expect(createFindingSignature({ ...parts })).toBe(
      createFindingSignature(parts)
    );
    expect(
      new Set([
        createFindingSignature(parts),
        createFindingSignature({ ...parts, oracleId: "console-error" }),
        createFindingSignature({ ...parts, messageSignature: "other" }),
        createFindingSignature({ ...parts, route: null }),
        createFindingSignature({ ...parts, actorId: "admin" })
      ]).size
    ).toBe(5);
  });

  it("rejects malformed or ambiguous signature inputs with a typed error", () => {
    expect(() =>
      createFindingSignature({
        actorId: "buyer",
        oracleId: "pageerror",
        messageSignature: "",
        route: "/checkout"
      })
    ).toThrowError(ResumeValidationError);
    expect(() =>
      createFindingSignature({
        actorId: "buyer",
        oracleId: "pageerror",
        messageSignature: "message",
        route: "/checkout",
        surfaceId: "unexpected"
      } as unknown as FindingSignatureParts)
    ).toThrowError(
      expect.objectContaining({ code: "RESUME_VALIDATION" })
    );

    const secret = "resume-secret-canary-do-not-echo";
    try {
      createFindingSignature({
        actorId: "buyer",
        oracleId: "pageerror",
        messageSignature: "message",
        route: "/checkout",
        [secret]: true
      } as unknown as FindingSignatureParts);
      throw new Error("Expected signature validation to fail");
    } catch (error) {
      expect(JSON.stringify(error)).not.toContain(secret);
      expect(error instanceof Error ? error.message : "").not.toContain(secret);
    }
  });
});

describe("ResumeRepository", () => {
  it("migrates and deduplicates legacy path-bound frontier identities", async () => {
    const path = await databasePath();
    const input = await seedRun(path);
    const candidateAction = action(SHA_D);
    const legacyCandidates = [
      {
        runId: input.runManifest.runId,
        stateId: input.node.stateId,
        depth: 1,
        action: candidateAction,
        pathEdgeIds: [input.edge.edgeId]
      },
      {
        runId: input.runManifest.runId,
        stateId: input.node.stateId,
        depth: 0,
        action: candidateAction,
        pathEdgeIds: []
      }
    ];
    const database = new Database(path);
    try {
      database
        .prepare("DELETE FROM schema_migrations WHERE version > 3")
        .run();
      for (const candidate of legacyCandidates) {
        insertLegacyFrontier(database, candidate);
      }
    } finally {
      database.close();
    }

    const migrated = new ResumeRepository(path);
    try {
      const expectedId = `frontier_${sha256(
        stableJson({
          runId: input.runManifest.runId,
          stateId: input.node.stateId,
          action: candidateAction
        })
      )}`;
      expect(migrated.listFrontier(input.runManifest.runId)).toEqual([
        expect.objectContaining({
          frontierId: expectedId,
          depth: 0,
          pathEdgeIds: [],
          status: "pending"
        })
      ]);
    } finally {
      migrated.close();
    }

    const verified = new Database(path, { readonly: true });
    try {
      expect(
        verified
          .prepare("SELECT version FROM schema_migrations ORDER BY version")
          .pluck()
          .all()
      ).toEqual([1, 2, 3, 4]);
      expect(
        verified.prepare("SELECT count(*) FROM frontier_entries").pluck().get()
      ).toBe(1);
    } finally {
      verified.close();
    }
  });

  it("refuses to migrate a legacy frontier while a lease is outstanding", async () => {
    const path = await databasePath();
    const input = await seedRun(path);
    const database = new Database(path);
    try {
      database
        .prepare("DELETE FROM schema_migrations WHERE version > 3")
        .run();
      insertLegacyFrontier(
        database,
        {
          runId: input.runManifest.runId,
          stateId: input.node.stateId,
          depth: 1,
          action: action(SHA_D),
          pathEdgeIds: [input.edge.edgeId]
        },
        {
          status: "leased",
          attempt: 1,
          owner: "version-3-worker",
          token: `lease_${SHA_B}`,
          expiresAtMs: 10_000
        }
      );
    } finally {
      database.close();
    }

    expect(() => new ResumeRepository(path)).toThrowError(
      GraphMigrationIntegrityError
    );
    const unchanged = new Database(path, { readonly: true });
    try {
      expect(
        unchanged
          .prepare("SELECT version FROM schema_migrations ORDER BY version")
          .pluck()
          .all()
      ).toEqual([1, 2, 3]);
      expect(
        unchanged.prepare("SELECT status FROM frontier_entries").pluck().get()
      ).toBe("leased");
    } finally {
      unchanged.close();
    }
  });

  it("refuses to launder corrupt legacy lease metadata", async () => {
    const path = await databasePath();
    const input = await seedRun(path);
    const database = new Database(path);
    try {
      database
        .prepare("DELETE FROM schema_migrations WHERE version > 3")
        .run();
      insertLegacyFrontier(database, {
        runId: input.runManifest.runId,
        stateId: input.node.stateId,
        depth: 0,
        action: action(SHA_D),
        pathEdgeIds: []
      });
      database
        .prepare("UPDATE frontier_entries SET lease_token = ?")
        .run("corrupt-lease-token");
    } finally {
      database.close();
    }

    expect(() => new ResumeRepository(path)).toThrowError(
      GraphMigrationIntegrityError
    );
    const unchanged = new Database(path, { readonly: true });
    try {
      expect(
        unchanged
          .prepare("SELECT version FROM schema_migrations ORDER BY version")
          .pluck()
          .all()
      ).toEqual([1, 2, 3]);
      expect(
        unchanged
          .prepare("SELECT lease_token FROM frontier_entries")
          .pluck()
          .get()
      ).toBe("corrupt-lease-token");
    } finally {
      unchanged.close();
    }
  });

  it("deduplicates semantic work across converging replay paths", async () => {
    const path = await databasePath();
    const input = await seedRun(path);
    const resume = new ResumeRepository(path);
    const candidateAction = action(SHA_D);
    try {
      const viaLoop = resume.enqueue({
        runId: input.runManifest.runId,
        stateId: input.node.stateId,
        depth: 1,
        action: candidateAction,
        pathEdgeIds: [input.edge.edgeId]
      });
      const inFlight = resume.claimNext({
        runId: input.runManifest.runId,
        workerId: "worker-with-longer-path",
        nowMs: 100,
        leaseMs: 1_000
      });
      if (inFlight === null) throw new Error("Expected a frontier claim");
      const atStart = resume.enqueue({
        runId: input.runManifest.runId,
        stateId: input.node.stateId,
        depth: 0,
        action: candidateAction,
        pathEdgeIds: []
      });

      expect(viaLoop).toBe(atStart);
      expect(viaLoop).toBe(
        `frontier_${sha256(
          stableJson({
            runId: input.runManifest.runId,
            stateId: input.node.stateId,
            action: candidateAction
          })
        )}`
      );
      expect(resume.listFrontier(input.runManifest.runId)).toEqual([
        expect.objectContaining({
          frontierId: viaLoop,
          depth: 0,
          pathEdgeIds: [],
          status: "leased"
        })
      ]);
      resume.completeClaim({
        runId: input.runManifest.runId,
        frontierId: viaLoop,
        leaseToken: inFlight.leaseToken
      });
      expect(resume.listFrontier(input.runManifest.runId)).toEqual([
        expect.objectContaining({
          frontierId: viaLoop,
          depth: 0,
          pathEdgeIds: [],
          status: "completed"
        })
      ]);
    } finally {
      resume.close();
    }
  });

  it("rejects replay paths with inconsistent depth, connectivity, or terminal state", async () => {
    const path = await databasePath();
    const input = persistedRun();
    const alternateNode = {
      ...input.node,
      stateId: `state_${SHA_B}`,
      url: "http://localhost:3000/alternate",
      domDigest: SHA_B
    };
    const alternateEdge = {
      ...input.edge,
      edgeId: `edge_${SHA_B}`,
      sourceStateId: alternateNode.stateId,
      targetStateId: input.node.stateId,
      action: action(SHA_B),
      findingIds: []
    };
    const graph = new GraphRepository(path);
    graph.writeRun({
      ...input,
      graph: {
        ...input.graph,
        nodes: [input.node, alternateNode],
        edges: [input.edge, alternateEdge]
      }
    });
    graph.close();

    const resume = new ResumeRepository(path);
    try {
      expect(() =>
        resume.enqueue({
          runId: input.runManifest.runId,
          stateId: input.node.stateId,
          depth: 2,
          action: action(SHA_D),
          pathEdgeIds: [input.edge.edgeId]
        })
      ).toThrowError(ResumeValidationError);
      expect(() =>
        resume.enqueue({
          runId: input.runManifest.runId,
          stateId: alternateNode.stateId,
          depth: 1,
          action: action(SHA_D),
          pathEdgeIds: [input.edge.edgeId]
        })
      ).toThrowError(ResumeIntegrityError);
      expect(() =>
        resume.enqueue({
          runId: input.runManifest.runId,
          stateId: input.node.stateId,
          depth: 2,
          action: action(SHA_D),
          pathEdgeIds: [input.edge.edgeId, alternateEdge.edgeId]
        })
      ).toThrowError(ResumeIntegrityError);
    } finally {
      resume.close();
    }
  });

  it("deduplicates candidates and claims them in deterministic breadth-first order", async () => {
    const path = await databasePath();
    const input = await seedRun(path);
    const resume = new ResumeRepository(path);
    try {
      const deepId = resume.enqueue({
        runId: input.runManifest.runId,
        stateId: input.node.stateId,
        depth: 1,
        action: action(SHA_D),
        pathEdgeIds: [input.edge.edgeId]
      });
      const sameDepthIds = [SHA_C, SHA_B].map((digest) =>
        resume.enqueue({
          runId: input.runManifest.runId,
          stateId: input.node.stateId,
          depth: 0,
          action: action(digest),
          pathEdgeIds: []
        })
      );
      expect(
        resume.enqueue({
          runId: input.runManifest.runId,
          stateId: input.node.stateId,
          depth: 1,
          action: action(SHA_D),
          pathEdgeIds: [input.edge.edgeId]
        })
      ).toBe(deepId);
      expect(resume.listFrontier(input.runManifest.runId)).toHaveLength(3);

      const expected = [...sameDepthIds].sort();
      const first = resume.claimNext({
        runId: input.runManifest.runId,
        workerId: "worker-a",
        nowMs: 1_000,
        leaseMs: 100
      });
      expect(first?.frontierId).toBe(expected[0]);
      expect(first?.attempt).toBe(1);
      if (first === null) throw new Error("Expected a frontier claim");
      resume.completeClaim({
        runId: input.runManifest.runId,
        frontierId: first.frontierId,
        leaseToken: first.leaseToken
      });
      resume.completeClaim({
        runId: input.runManifest.runId,
        frontierId: first.frontierId,
        leaseToken: first.leaseToken
      });

      const second = resume.claimNext({
        runId: input.runManifest.runId,
        workerId: "worker-b",
        nowMs: 1_000,
        leaseMs: 100
      });
      expect(second?.frontierId).toBe(expected[1]);
      if (second === null) throw new Error("Expected a frontier claim");
      resume.requeueClaim({
        runId: input.runManifest.runId,
        frontierId: second.frontierId,
        leaseToken: second.leaseToken
      });
      resume.requeueClaim({
        runId: input.runManifest.runId,
        frontierId: second.frontierId,
        leaseToken: second.leaseToken
      });

      const reclaimed = resume.claimNext({
        runId: input.runManifest.runId,
        workerId: "worker-c",
        nowMs: 1_001,
        leaseMs: 100
      });
      expect(reclaimed).toMatchObject({
        frontierId: second.frontierId,
        attempt: 2
      });
    } finally {
      resume.close();
    }
  });

  it("recovers an expired claim after reopen without duplicating graph or checkpoint rows", async () => {
    const path = await databasePath();
    const input = await seedRun(path);
    const beforeCrash = new ResumeRepository(path);
    const frontierId = beforeCrash.enqueue({
      runId: input.runManifest.runId,
      stateId: input.node.stateId,
      depth: 1,
      action: action(SHA_B),
      pathEdgeIds: [input.edge.edgeId]
    });
    beforeCrash.saveCheckpointManifest(
      checkpointManifest(input.runManifest.runId)
    );
    beforeCrash.saveCheckpointManifest(
      checkpointManifest(input.runManifest.runId)
    );
    const interrupted = beforeCrash.claimNext({
      runId: input.runManifest.runId,
      workerId: "crashed-worker",
      nowMs: 2_000,
      leaseMs: 50
    });
    expect(interrupted?.frontierId).toBe(frontierId);
    beforeCrash.close();

    const resumed = new ResumeRepository(path);
    try {
      expect(
        resumed.claimNext({
          runId: input.runManifest.runId,
          workerId: "early-worker",
          nowMs: 2_049,
          leaseMs: 50
        })
      ).toBeNull();
      const recovered = resumed.claimNext({
        runId: input.runManifest.runId,
        workerId: "recovery-worker",
        nowMs: 2_050,
        leaseMs: 50
      });
      expect(recovered).toMatchObject({ frontierId, attempt: 2 });
      if (recovered === null) throw new Error("Expected a recovered claim");

      const graph = new GraphRepository(path);
      graph.writeRun(input);
      graph.close();
      resumed.completeClaim({
        runId: input.runManifest.runId,
        frontierId,
        leaseToken: recovered.leaseToken
      });
      expect(
        resumed.readCheckpointManifests(input.runManifest.runId)
      ).toEqual([checkpointManifest(input.runManifest.runId)]);
    } finally {
      resumed.close();
    }

    const database = new Database(path, { readonly: true });
    try {
      const counts = Object.fromEntries(
        [
          "graph_nodes",
          "graph_edges",
          "findings",
          "frontier_entries",
          "checkpoint_manifests"
        ].map((table) => [
          table,
          database.prepare(`SELECT count(*) FROM ${table}`).pluck().get()
        ])
      );
      expect(counts).toEqual({
        graph_nodes: 1,
        graph_edges: 1,
        findings: 1,
        frontier_entries: 1,
        checkpoint_manifests: 1
      });
    } finally {
      database.close();
    }
  });

  it("fences stale workers and validates every public input", async () => {
    const path = await databasePath();
    const input = await seedRun(path);
    const resume = new ResumeRepository(path);
    try {
      expect(() =>
        resume.enqueue({ runId: "bad" } as unknown as EnqueueFrontierInput)
      ).toThrowError(ResumeValidationError);
      expect(() =>
        resume.claimNext({
          runId: input.runManifest.runId,
          workerId: "worker",
          nowMs: 0,
          leaseMs: 0
        })
      ).toThrowError(
        expect.objectContaining({ code: "RESUME_VALIDATION" })
      );

      const frontierId = resume.enqueue({
        runId: input.runManifest.runId,
        stateId: input.node.stateId,
        depth: 0,
        action: action(SHA_C),
        pathEdgeIds: []
      });
      const claim = resume.claimNext({
        runId: input.runManifest.runId,
        workerId: "worker",
        nowMs: 0,
        leaseMs: 10
      });
      if (claim === null) throw new Error("Expected a frontier claim");
      expect(() =>
        resume.completeClaim({
          runId: input.runManifest.runId,
          frontierId,
          leaseToken: "lease_wrong"
        })
      ).toThrowError(
        expect.objectContaining({ code: "FRONTIER_LEASE_CONFLICT" })
      );

      expect(
        resume.recoverStaleLeases({
          runId: input.runManifest.runId,
          nowMs: 10
        })
      ).toBe(1);
      expect(
        resume.recoverStaleLeases({
          runId: input.runManifest.runId,
          nowMs: 10
        })
      ).toBe(0);
      expect(() =>
        resume.completeClaim({
          runId: input.runManifest.runId,
          frontierId,
          leaseToken: claim.leaseToken
        })
      ).toThrowError(
        expect.objectContaining({ code: "FRONTIER_LEASE_CONFLICT" })
      );
    } finally {
      resume.close();
    }
  });

  it("rejects changed checkpoint content and corrupted frontier JSON with typed errors", async () => {
    const path = await databasePath();
    const input = await seedRun(path);
    const resume = new ResumeRepository(path);
    const checkpoint = checkpointManifest(input.runManifest.runId);
    const domain = checkpoint.domains[0];
    if (domain === undefined) throw new Error("Expected a checkpoint domain");
    try {
      resume.saveCheckpointManifest(checkpoint);
      expect(() =>
        resume.saveCheckpointManifest({
          ...checkpoint,
          domains: [{ ...domain, fingerprint: SHA_D }]
        })
      ).toThrowError(ResumeConflictError);

      resume.enqueue({
        runId: input.runManifest.runId,
        stateId: input.node.stateId,
        depth: 0,
        action: action(SHA_D),
        pathEdgeIds: []
      });
    } finally {
      resume.close();
    }

    const database = new Database(path);
    database.prepare("UPDATE frontier_entries SET entry_json = ?").run("{}");
    database.close();

    const reopened = new ResumeRepository(path);
    try {
      expect(() =>
        reopened.listFrontier(input.runManifest.runId)
      ).toThrowError(ResumeIntegrityError);
    } finally {
      reopened.close();
    }
  });

  it("rejects corrupted lease metadata at the read boundary", async () => {
    const path = await databasePath();
    const input = await seedRun(path);
    const resume = new ResumeRepository(path);
    resume.enqueue({
      runId: input.runManifest.runId,
      stateId: input.node.stateId,
      depth: 0,
      action: action(SHA_D),
      pathEdgeIds: []
    });
    expect(
      resume.claimNext({
        runId: input.runManifest.runId,
        workerId: "worker",
        nowMs: 0,
        leaseMs: 10
      })
    ).not.toBeNull();
    resume.close();

    const database = new Database(path);
    database
      .prepare("UPDATE frontier_entries SET lease_token = ?")
      .run("lease-corruption-secret-canary");
    database.close();

    const reopened = new ResumeRepository(path);
    try {
      expect(() =>
        reopened.listFrontier(input.runManifest.runId)
      ).toThrowError(
        expect.objectContaining({ code: "RESUME_INTEGRITY" })
      );
    } finally {
      reopened.close();
    }
  });
});
