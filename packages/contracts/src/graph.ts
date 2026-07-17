import { z } from "zod";

import {
  FeatureFlagValueSchema,
  RunIdSchema
} from "./run-manifest.js";
import { SchemaVersionSchema } from "./version.js";

const HASH_SUFFIX_PATTERN = "[0-9a-f]{64}";

function prefixedHashSchema(prefix: string, label: string): z.ZodString {
  return z
    .string()
    .regex(
      new RegExp(`^${prefix}_${HASH_SUFFIX_PATTERN}$`),
      `${label} must be ${prefix}_ followed by 64 lowercase hexadecimal characters.`
    );
}

export const Sha256DigestSchema = z
  .string()
  .regex(
    /^[0-9a-f]{64}$/,
    "Evidence digest must be 64 lowercase hexadecimal characters."
  );

export const StateIdSchema = prefixedHashSchema("state", "State ID");
export const EdgeIdSchema = prefixedHashSchema("edge", "Edge ID");
export const ActionSignatureSchema = prefixedHashSchema(
  "action",
  "Action signature"
);
export const InputSignatureSchema = prefixedHashSchema(
  "input",
  "Input signature"
);
export const MutationSignatureSchema = prefixedHashSchema(
  "mutation",
  "Mutation signature"
);
export const FindingSignatureSchema = prefixedHashSchema(
  "finding",
  "Finding signature"
);
export const FindingOccurrenceIdSchema = prefixedHashSchema(
  "finding-occ",
  "Finding occurrence ID"
);
export const FlowSignatureIdSchema = prefixedHashSchema(
  "flow",
  "Flow signature"
);
export const FlowOccurrenceIdSchema = prefixedHashSchema(
  "flow-occ",
  "Flow occurrence ID"
);

export const EvidenceReferenceSchema = z
  .object({
    schemaVersion: SchemaVersionSchema,
    artifactType: z.literal("evidence-reference"),
    algorithm: z.literal("sha256"),
    digest: Sha256DigestSchema,
    mediaType: z.string().min(1),
    byteLength: z.number().int().nonnegative(),
    redacted: z.literal(true)
  })
  .strict();

export type EvidenceReference = z.infer<typeof EvidenceReferenceSchema>;

const CheckpointDomainSchema = z
  .object({
    domainId: z.string().min(1),
    dependencies: z.array(z.string().min(1)),
    fingerprint: Sha256DigestSchema,
    checkpoint: EvidenceReferenceSchema
  })
  .strict();

export const CheckpointManifestSchema = z
  .object({
    schemaVersion: SchemaVersionSchema,
    artifactType: z.literal("checkpoint-manifest"),
    checkpointId: prefixedHashSchema("checkpoint", "Checkpoint ID"),
    runId: RunIdSchema,
    complete: z.literal(true),
    domains: z.array(CheckpointDomainSchema).min(1)
  })
  .strict();

export type CheckpointManifest = z.infer<typeof CheckpointManifestSchema>;

export const ActionSchema = z
  .object({
    actionId: ActionSignatureSchema,
    kind: z.enum([
      "navigate",
      "click",
      "fill-submit",
      "toggle",
      "actor-switch",
      "job-advance",
      "effect-inject",
      "transcript-navigation"
    ]),
    target: z.string().min(1),
    accessibleName: z.string().nullable(),
    inputSetId: InputSignatureSchema.nullable()
  })
  .strict();

export type Action = z.infer<typeof ActionSchema>;

export const GraphNodeSchema = z
  .object({
    stateId: StateIdSchema,
    url: z.string().url(),
    domDigest: Sha256DigestSchema,
    environmentDigest: Sha256DigestSchema,
    dimensions: z
      .object({
        actorId: z.string().min(1),
        tenantId: z.string().min(1).nullable(),
        featureFlags: z.record(z.string(), FeatureFlagValueSchema),
        browserProject: z.string().min(1),
        viewport: z
          .object({
            width: z.number().int().positive(),
            height: z.number().int().positive()
          })
          .strict()
      })
      .strict(),
    evidence: z.array(EvidenceReferenceSchema)
  })
  .strict();

export type GraphNode = z.infer<typeof GraphNodeSchema>;

export const GraphEdgeSchema = z
  .object({
    edgeId: EdgeIdSchema,
    sourceStateId: StateIdSchema,
    targetStateId: StateIdSchema.nullable(),
    action: ActionSchema,
    mutationSignatures: z.array(MutationSignatureSchema),
    settle: z
      .object({
        durationMs: z.number().int().nonnegative(),
        timedOut: z.boolean()
      })
      .strict(),
    evidence: z.array(EvidenceReferenceSchema),
    findingIds: z.array(FindingOccurrenceIdSchema)
  })
  .strict();

export type GraphEdge = z.infer<typeof GraphEdgeSchema>;

export const ResidualCandidateSchema = z
  .object({
    residualId: prefixedHashSchema("residual", "Residual candidate ID"),
    stateId: StateIdSchema,
    action: ActionSchema,
    reason: z.enum([
      "cap-reached",
      "blocked",
      "excluded",
      "unprovisionable-actor",
      "unsupported",
      "nondeterministic",
      "infrastructure-error"
    ]),
    detail: z.string().min(1),
    evidence: z.array(EvidenceReferenceSchema)
  })
  .strict();

export type ResidualCandidate = z.infer<typeof ResidualCandidateSchema>;

export const EvidenceGraphSchema = z
  .object({
    schemaVersion: SchemaVersionSchema,
    artifactType: z.literal("evidence-graph"),
    runId: RunIdSchema,
    normalizationVersion: z.string().min(1),
    nodes: z.array(GraphNodeSchema),
    edges: z.array(GraphEdgeSchema),
    residualCandidates: z.array(ResidualCandidateSchema)
  })
  .strict();

export type EvidenceGraph = z.infer<typeof EvidenceGraphSchema>;

const FlowActionSchema = z
  .object({
    actionSignature: ActionSignatureSchema,
    inputSignature: InputSignatureSchema.nullable()
  })
  .strict();

const FlowTerminalSchema = z
  .object({
    kind: z.enum([
      "finding",
      "business-checkpoint",
      "mutation",
      "deepest-state",
      "surface"
    ]),
    key: z.string().min(1)
  })
  .strict();

export const FlowSignatureSchema = z
  .object({
    schemaVersion: SchemaVersionSchema,
    artifactType: z.literal("flow-signature"),
    flowSignature: FlowSignatureIdSchema,
    actorRoles: z.array(z.string().min(1)).min(1),
    startSurface: z.string().min(1),
    actions: z.array(FlowActionSchema),
    terminalOutcome: FlowTerminalSchema
  })
  .strict();

export type FlowSignature = z.infer<typeof FlowSignatureSchema>;

export const FlowOccurrenceSchema = z
  .object({
    schemaVersion: SchemaVersionSchema,
    artifactType: z.literal("flow-occurrence"),
    flowOccurrenceId: FlowOccurrenceIdSchema,
    flowSignature: FlowSignatureIdSchema,
    runId: RunIdSchema,
    edgeIds: z.array(EdgeIdSchema).min(1)
  })
  .strict();

export type FlowOccurrence = z.infer<typeof FlowOccurrenceSchema>;
