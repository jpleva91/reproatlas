import { z } from "zod";

import { SchemaVersionSchema } from "./version.js";

const HASH_SUFFIX_PATTERN = "[0-9a-f]{64}";

export const RunIdSchema = z
  .string()
  .regex(
    new RegExp(`^run_${HASH_SUFFIX_PATTERN}$`),
    "Run ID must be run_ followed by 64 lowercase hexadecimal characters."
  );

export const SeedIdSchema = z
  .string()
  .regex(
    new RegExp(`^seed_${HASH_SUFFIX_PATTERN}$`),
    "Seed ID must be seed_ followed by 64 lowercase hexadecimal characters."
  );

export const FeatureFlagValueSchema = z.union([
  z.boolean(),
  z.number().finite(),
  z.string()
]);

export const ActorManifestEntrySchema = z
  .object({
    id: z.string().min(1),
    role: z.string().min(1),
    tenantId: z.string().min(1).nullable()
  })
  .strict();

export const BrowserProjectSchema = z
  .object({
    name: z.string().min(1),
    viewport: z
      .object({
        width: z.number().int().positive(),
        height: z.number().int().positive()
      })
      .strict()
  })
  .strict();

export const RunManifestSchema = z
  .object({
    schemaVersion: SchemaVersionSchema,
    artifactType: z.literal("run-manifest"),
    runId: RunIdSchema,
    target: z
      .object({
        commit: z
          .string()
          .regex(
            /^[0-9a-f]{7,64}$/,
            "Target commit must be 7 to 64 lowercase hexadecimal characters."
          ),
        root: z.string().min(1),
        baseUrl: z.string().url(),
        environmentId: z.string().min(1)
      })
      .strict(),
    actors: z.array(ActorManifestEntrySchema).min(1),
    featureFlags: z.record(z.string(), FeatureFlagValueSchema),
    browserProjects: z.array(BrowserProjectSchema).min(1),
    allowedOrigins: z.array(z.string().url()).min(1),
    allowedEndpoints: z.array(z.string().min(1)),
    excludedSurfaces: z.array(z.string().min(1)),
    caps: z
      .object({
        maxStates: z.number().int().positive(),
        maxActionsPerState: z.number().int().positive(),
        wallClockMs: z.number().int().positive(),
        settleMs: z.number().int().nonnegative()
      })
      .strict(),
    adapterVersions: z.record(z.string(), z.string().min(1)),
    normalizationVersion: z.string().min(1),
    oracleVersions: z.record(z.string(), z.string().min(1)),
    seedId: SeedIdSchema,
    toolVersion: z.string().min(1)
  })
  .strict();

export type RunManifest = z.infer<typeof RunManifestSchema>;
