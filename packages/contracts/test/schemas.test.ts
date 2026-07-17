import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";
import type { ZodType } from "zod";

import {
  CheckpointManifestSchema,
  EvidenceGraphSchema,
  EvidenceReferenceSchema,
  FindingSchema,
  FlowOccurrenceSchema,
  FlowSignatureSchema,
  GraphEdgeSchema,
  GraphNodeSchema,
  ResidualCandidateSchema,
  RunManifestSchema,
  SurfaceIrSchema
} from "../src/index.js";
import { renderPublicJsonSchemas } from "../scripts/generate-schemas.js";

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);
const SHA_C = "c".repeat(64);

function jsonRoundTrip(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value)) as unknown;
}

function evidenceReference(digest = SHA_A): Record<string, unknown> {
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

const surfaceIr = {
  schemaVersion: 1,
  artifactType: "surface-ir",
  runId: runManifest.runId,
  claims: [
    {
      surfaceId: `surface_${SHA_A}`,
      kind: "route",
      key: "/checkout",
      provenance: "observed",
      confidence: 1,
      source: {
        adapterId: "react-router",
        file: "src/routes.tsx",
        line: 12,
        evidence: [evidenceReference()]
      },
      relatedSurfaceIds: [],
      attributes: { method: "GET", protected: true }
    }
  ]
};

const checkpointManifest = {
  schemaVersion: 1,
  artifactType: "checkpoint-manifest",
  checkpointId: `checkpoint_${SHA_A}`,
  runId: runManifest.runId,
  complete: true,
  domains: [
    {
      domainId: "postgres",
      dependencies: [],
      fingerprint: SHA_B,
      checkpoint: evidenceReference(SHA_C)
    }
  ]
};

const action = {
  actionId: `action_${SHA_A}`,
  kind: "click",
  target: "button:Save",
  accessibleName: "Save",
  inputSetId: null
};

const evidenceGraph = {
  schemaVersion: 1,
  artifactType: "evidence-graph",
  runId: runManifest.runId,
  normalizationVersion: "1",
  nodes: [
    {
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
      evidence: [evidenceReference()]
    }
  ],
  edges: [
    {
      edgeId: `edge_${SHA_A}`,
      sourceStateId: `state_${SHA_A}`,
      targetStateId: `state_${SHA_A}`,
      action,
      mutationSignatures: [`mutation_${SHA_B}`],
      settle: { durationMs: 500, timedOut: false },
      evidence: [evidenceReference(SHA_B)],
      findingIds: [`finding-occ_${SHA_C}`]
    }
  ],
  residualCandidates: [
    {
      residualId: `residual_${SHA_A}`,
      stateId: `state_${SHA_A}`,
      action,
      reason: "cap-reached",
      detail: "maxActionsPerState",
      evidence: []
    }
  ]
};

const flowSignature = {
  schemaVersion: 1,
  artifactType: "flow-signature",
  flowSignature: `flow_${SHA_A}`,
  actorRoles: ["buyer", "admin"],
  startSurface: "/checkout",
  actions: [
    { actionSignature: `action_${SHA_A}`, inputSignature: `input_${SHA_B}` }
  ],
  terminalOutcome: { kind: "mutation", key: `mutation_${SHA_C}` }
};

const flowOccurrence = {
  schemaVersion: 1,
  artifactType: "flow-occurrence",
  flowOccurrenceId: `flow-occ_${SHA_B}`,
  flowSignature: flowSignature.flowSignature,
  runId: runManifest.runId,
  edgeIds: [`edge_${SHA_A}`]
};

const finding = {
  schemaVersion: 1,
  artifactType: "finding",
  findingId: `finding-occ_${SHA_C}`,
  findingSignature: `finding_${SHA_A}`,
  oracle: { id: "pageerror", version: "1" },
  severity: "high",
  confidence: 1,
  gating: true,
  message: "Uncaught client exception",
  route: "/checkout",
  actorId: "buyer",
  flowOccurrenceId: flowOccurrence.flowOccurrenceId,
  edgeIds: flowOccurrence.edgeIds,
  evidence: [evidenceReference()],
  replay: {
    status: "verified",
    attempts: 3,
    successfulAttempts: 3,
    recipe: {
      runId: runManifest.runId,
      edgeIds: flowOccurrence.edgeIds,
      inputSetIds: [`input_${SHA_B}`]
    }
  },
  redaction: { status: "applied", receipts: [evidenceReference(SHA_C)] },
  firstSeenBaselineId: null,
  lastSeenBaselineId: null
};

const artifacts: ReadonlyArray<{
  readonly name: string;
  readonly schema: ZodType;
  readonly value: Record<string, unknown>;
}> = [
  { name: "run manifest", schema: RunManifestSchema, value: runManifest },
  { name: "Surface IR", schema: SurfaceIrSchema, value: surfaceIr },
  {
    name: "evidence reference",
    schema: EvidenceReferenceSchema,
    value: evidenceReference()
  },
  {
    name: "checkpoint manifest",
    schema: CheckpointManifestSchema,
    value: checkpointManifest
  },
  { name: "evidence graph", schema: EvidenceGraphSchema, value: evidenceGraph },
  { name: "finding", schema: FindingSchema, value: finding },
  {
    name: "flow signature",
    schema: FlowSignatureSchema,
    value: flowSignature
  },
  {
    name: "flow occurrence",
    schema: FlowOccurrenceSchema,
    value: flowOccurrence
  }
];

function issueSnapshot(schema: ZodType, value: unknown): unknown {
  const result = schema.safeParse(value);
  expect(result.success).toBe(false);
  if (result.success) return [];
  return result.error.issues.map(({ code, message, path }) => ({
    code,
    message,
    path
  }));
}

describe("versioned public artifact schemas", () => {
  it.each(artifacts)("round-trips $name", ({ schema, value }) => {
    expect(schema.parse(jsonRoundTrip(value))).toEqual(value);
  });

  it.each(artifacts)(
    "rejects missing/invalid versions and unknown keys for $name",
    ({ schema, value }) => {
      const missingVersion = { ...value };
      delete missingVersion.schemaVersion;
      expect(schema.safeParse(missingVersion).success).toBe(false);

      const missingArtifactType = { ...value };
      delete missingArtifactType.artifactType;
      expect(schema.safeParse(missingArtifactType).success).toBe(false);

      expect(schema.safeParse({ ...value, schemaVersion: 2 }).success).toBe(false);

      const unknownKeyValue = { ...value, unexpected: true };
      const first = issueSnapshot(schema, unknownKeyValue);
      const second = issueSnapshot(schema, jsonRoundTrip(unknownKeyValue));
      expect(first).toEqual(second);
      expect(first).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: "unrecognized_keys" })
        ])
      );
    }
  );
});

describe("contract-specific invariants", () => {
  it("exports row-level graph validators for storage boundaries", () => {
    expect(GraphNodeSchema.parse(evidenceGraph.nodes[0])).toEqual(
      evidenceGraph.nodes[0]
    );
    expect(GraphEdgeSchema.parse(evidenceGraph.edges[0])).toEqual(
      evidenceGraph.edges[0]
    );
    expect(
      ResidualCandidateSchema.parse(evidenceGraph.residualCandidates[0])
    ).toEqual(evidenceGraph.residualCandidates[0]);
  });

  it("rejects malformed lowercase sha256 evidence digests", () => {
    for (const digest of ["abc", "A".repeat(64), `sha256:${SHA_A}`]) {
      const issues = issueSnapshot(
        EvidenceReferenceSchema,
        evidenceReference(digest)
      );
      expect(issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            message: "Evidence digest must be 64 lowercase hexadecimal characters.",
            path: ["digest"]
          })
        ])
      );
    }
  });

  it("refuses evidence references that are not explicitly redacted", () => {
    expect(
      EvidenceReferenceSchema.safeParse({
        ...evidenceReference(),
        redacted: false
      }).success
    ).toBe(false);
  });

  it("requires provenance on every Surface IR claim", () => {
    const claim = surfaceIr.claims[0];
    expect(
      SurfaceIrSchema.safeParse({
        ...surfaceIr,
        claims: [{ ...claim, provenance: "reported" }]
      }).success
    ).toBe(false);
  });

  it("keeps semantic flow signatures independent from run occurrences", () => {
    expect(
      FlowSignatureSchema.safeParse({
        ...flowSignature,
        runId: runManifest.runId,
        edgeIds: flowOccurrence.edgeIds
      }).success
    ).toBe(false);
    expect(
      FlowOccurrenceSchema.safeParse({
        ...flowOccurrence,
        flowOccurrenceId: flowSignature.flowSignature
      }).success
    ).toBe(false);
    expect(
      FlowOccurrenceSchema.safeParse({
        ...flowOccurrence,
        runId: undefined,
        edgeIds: undefined
      }).success
    ).toBe(false);
  });

  it("represents run-level findings without inventing an actor, edge, or flow", () => {
    const runLevelFinding = {
      ...finding,
      gating: false,
      actorId: null,
      flowOccurrenceId: null,
      edgeIds: [],
      replay: {
        status: "not-applicable",
        attempts: 0,
        successfulAttempts: 0,
        recipe: null,
        reason: "run-start infrastructure finding"
      }
    };

    expect(FindingSchema.parse(runLevelFinding)).toEqual(runLevelFinding);
  });

  it("rejects replay success counts greater than total attempts", () => {
    expect(
      FindingSchema.safeParse({
        ...finding,
        replay: {
          ...finding.replay,
          attempts: 1,
          successfulAttempts: 2
        }
      }).success
    ).toBe(false);
  });

  it("requires a verified 3/3-or-better replay before a finding can gate", () => {
    for (const replay of [
      { ...finding.replay, status: "pending" },
      { ...finding.replay, attempts: 2, successfulAttempts: 2 },
      { ...finding.replay, attempts: 3, successfulAttempts: 2 }
    ]) {
      expect(
        FindingSchema.safeParse({
          ...finding,
          gating: true,
          replay
        }).success
      ).toBe(false);
    }
  });
});

describe("checked-in JSON Schemas", () => {
  it("match deterministic Zod 4 generation", async () => {
    const rendered = renderPublicJsonSchemas();

    for (const [fileName, expected] of Object.entries(rendered)) {
      const actual = await readFile(
        resolve(fileURLToPath(new URL("..", import.meta.url)), "schemas", fileName),
        "utf8"
      );
      expect(actual).toBe(expected);
      expect((JSON.parse(actual) as { $id?: unknown }).$id).toBe(
        `urn:reproatlas:schema:v1:${fileName}`
      );
    }
  });
});
