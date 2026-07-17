import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";

import { z } from "zod";

import {
  CheckpointManifestSchema,
  EvidenceGraphSchema,
  EvidenceReferenceSchema,
  FindingSchema,
  FlowOccurrenceSchema,
  FlowSignatureSchema,
  RunManifestSchema,
  SurfaceIrSchema
} from "../src/index.js";

const packageRoot = fileURLToPath(new URL("..", import.meta.url));
const schemasDirectory = resolve(packageRoot, "schemas");

const publicSchemas = {
  "checkpoint-manifest.schema.json": CheckpointManifestSchema,
  "evidence-graph.schema.json": EvidenceGraphSchema,
  "evidence-reference.schema.json": EvidenceReferenceSchema,
  "finding.schema.json": FindingSchema,
  "flow-occurrence.schema.json": FlowOccurrenceSchema,
  "flow-signature.schema.json": FlowSignatureSchema,
  "run-manifest.schema.json": RunManifestSchema,
  "surface-ir.schema.json": SurfaceIrSchema
} satisfies Readonly<Record<string, z.ZodType>>;

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => sortJson(entry));
  }

  if (typeof value !== "object" || value === null) {
    return value;
  }

  const object = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(object)
      .sort()
      .map((key) => [key, sortJson(object[key])])
  );
}

export function renderPublicJsonSchemas(): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(publicSchemas).map(([fileName, schema]) => {
      const jsonSchema = z.toJSONSchema(schema, { target: "draft-2020-12" });
      const document = {
        $id: `urn:reproatlas:schema:v1:${fileName}`,
        ...jsonSchema
      };
      return [fileName, `${JSON.stringify(sortJson(document), null, 2)}\n`];
    })
  );
}

async function generate(): Promise<void> {
  await mkdir(schemasDirectory, { recursive: true });
  await Promise.all(
    Object.entries(renderPublicJsonSchemas()).map(([fileName, contents]) =>
      writeFile(resolve(schemasDirectory, fileName), contents, "utf8")
    )
  );
}

async function check(): Promise<void> {
  const staleFiles: string[] = [];

  for (const [fileName, expected] of Object.entries(renderPublicJsonSchemas())) {
    let actual: string | undefined;
    try {
      actual = await readFile(resolve(schemasDirectory, fileName), "utf8");
    } catch {
      actual = undefined;
    }

    if (actual !== expected) {
      staleFiles.push(fileName);
    }
  }

  if (staleFiles.length > 0) {
    throw new Error(
      `Generated JSON Schema drift: ${staleFiles.sort().join(", ")}. Run pnpm generate:schemas.`
    );
  }
}

async function main(): Promise<void> {
  if (process.argv.includes("--check")) {
    await check();
    return;
  }

  await generate();
}

const entrypoint = process.argv[1];
if (
  entrypoint !== undefined &&
  import.meta.url === pathToFileURL(resolve(entrypoint)).href
) {
  await main();
}
