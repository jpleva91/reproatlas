import { z } from "zod";

import {
  EdgeIdSchema,
  EvidenceReferenceSchema,
  FindingOccurrenceIdSchema,
  FindingSignatureSchema,
  FlowOccurrenceIdSchema,
  InputSignatureSchema
} from "./graph.js";
import { RunIdSchema } from "./run-manifest.js";
import { SchemaVersionSchema } from "./version.js";

const ReplayRecipeSchema = z
  .object({
    runId: RunIdSchema,
    edgeIds: z.array(EdgeIdSchema).min(1),
    inputSetIds: z.array(InputSignatureSchema)
  })
  .strict();

const ReplayStatusSchema = z
  .object({
    status: z.enum([
      "pending",
      "verified",
      "failed",
      "flaky",
      "not-applicable"
    ]),
    attempts: z.number().int().nonnegative(),
    successfulAttempts: z.number().int().nonnegative(),
    recipe: ReplayRecipeSchema.nullable(),
    reason: z.string().min(1).optional()
  })
  .strict()
  .superRefine((replay, context) => {
    if (replay.successfulAttempts > replay.attempts) {
      context.addIssue({
        code: "custom",
        path: ["successfulAttempts"],
        message: "successfulAttempts cannot exceed attempts."
      });
    }

    if (replay.status === "not-applicable") {
      if (
        replay.attempts !== 0 ||
        replay.successfulAttempts !== 0 ||
        replay.recipe !== null ||
        replay.reason === undefined
      ) {
        context.addIssue({
          code: "custom",
          message:
            "A not-applicable replay requires zero attempts, a null recipe, and a reason."
        });
      }
    } else if (replay.recipe === null) {
      context.addIssue({
        code: "custom",
        path: ["recipe"],
        message: "Replayable findings require a replay recipe."
      });
    }
  });

export const FindingSchema = z
  .object({
    schemaVersion: SchemaVersionSchema,
    artifactType: z.literal("finding"),
    findingId: FindingOccurrenceIdSchema,
    findingSignature: FindingSignatureSchema,
    oracle: z
      .object({
        id: z.string().min(1),
        version: z.string().min(1)
      })
      .strict(),
    severity: z.enum(["info", "low", "medium", "high", "critical"]),
    confidence: z.number().min(0).max(1),
    gating: z.boolean(),
    message: z.string().min(1),
    route: z.string().min(1).nullable(),
    actorId: z.string().min(1).nullable(),
    flowOccurrenceId: FlowOccurrenceIdSchema.nullable(),
    edgeIds: z.array(EdgeIdSchema),
    evidence: z.array(EvidenceReferenceSchema).min(1),
    replay: ReplayStatusSchema,
    redaction: z
      .object({
        status: z.enum(["applied", "suppressed"]),
        receipts: z.array(EvidenceReferenceSchema)
      })
      .strict(),
    firstSeenBaselineId: z
      .string()
      .regex(/^baseline_[0-9a-f]{64}$/)
      .nullable(),
    lastSeenBaselineId: z
      .string()
      .regex(/^baseline_[0-9a-f]{64}$/)
      .nullable()
  })
  .strict()
  .superRefine((finding, context) => {
    if (
      finding.gating &&
      (finding.replay.status !== "verified" ||
        finding.replay.attempts < 3 ||
        finding.replay.successfulAttempts !== finding.replay.attempts)
    ) {
      context.addIssue({
        code: "custom",
        path: ["gating"],
        message:
          "A gating finding requires a verified replay with at least three successful attempts and no failures."
      });
    }
  });

export type Finding = z.infer<typeof FindingSchema>;
