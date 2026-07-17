import { z } from "zod";

import { EvidenceReferenceSchema } from "./graph.js";
import { ClaimProvenanceSchema } from "./provenance.js";
import { RunIdSchema } from "./run-manifest.js";
import { SchemaVersionSchema } from "./version.js";

const SurfaceAttributeScalarSchema = z.union([
  z.string(),
  z.number().finite(),
  z.boolean(),
  z.null()
]);

const SurfaceAttributeValueSchema = z.union([
  SurfaceAttributeScalarSchema,
  z.array(SurfaceAttributeScalarSchema)
]);

export const SurfaceClaimSchema = z
  .object({
    surfaceId: z
      .string()
      .regex(
        /^surface_[0-9a-f]{64}$/,
        "Surface ID must be surface_ followed by 64 lowercase hexadecimal characters."
      ),
    kind: z.enum([
      "workspace",
      "route",
      "api",
      "actor",
      "form",
      "schema",
      "entity",
      "job",
      "feature-flag"
    ]),
    key: z.string().min(1),
    provenance: ClaimProvenanceSchema,
    confidence: z.number().min(0).max(1),
    source: z
      .object({
        adapterId: z.string().min(1),
        file: z.string().min(1).optional(),
        line: z.number().int().positive().optional(),
        evidence: z.array(EvidenceReferenceSchema)
      })
      .strict(),
    relatedSurfaceIds: z.array(
      z.string().regex(/^surface_[0-9a-f]{64}$/)
    ),
    attributes: z.record(z.string(), SurfaceAttributeValueSchema)
  })
  .strict();

export type SurfaceClaim = z.infer<typeof SurfaceClaimSchema>;

export const SurfaceIrSchema = z
  .object({
    schemaVersion: SchemaVersionSchema,
    artifactType: z.literal("surface-ir"),
    runId: RunIdSchema,
    claims: z.array(SurfaceClaimSchema)
  })
  .strict();

export type SurfaceIr = z.infer<typeof SurfaceIrSchema>;
