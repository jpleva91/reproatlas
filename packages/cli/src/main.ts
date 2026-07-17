#!/usr/bin/env node

import { realpathSync } from "node:fs";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

import {
  ConfigValidationError,
  SafetyViolationError,
  stableJson
} from "@reproatlas/core";

import { doctorProject } from "./doctor.js";
import { initializeProject } from "./init.js";
import {
  CliInfrastructureError,
  type CliDependencies
} from "./runtime.js";
import { discoverProjectSurface } from "./surface.js";

export { CliInfrastructureError, type CliDependencies } from "./runtime.js";

type ParsedOptionValue =
  | string
  | boolean
  | readonly (string | boolean)[]
  | undefined;

export async function runCli(
  argv: readonly string[],
  dependencies: CliDependencies = defaultDependencies()
): Promise<number> {
  try {
    const [command, ...commandArguments] = argv;
    if (command === "init") {
      const values = parseCommandArguments(commandArguments, {
        "base-url": { type: "string" },
        root: { type: "string" },
        write: { type: "boolean", default: false }
      });
      const result = await initializeProject({
        baseUrl: stringOption(values, "base-url") ?? "http://localhost:3000",
        root: stringOption(values, "root") ?? dependencies.cwd,
        write: values.write === true
      });
      dependencies.stdout(stableJson(result));
      return 0;
    }

    if (command === "doctor") {
      const values = parseCommandArguments(commandArguments, {
        root: { type: "string" }
      });
      const result = await doctorProject(
        { root: stringOption(values, "root") ?? dependencies.cwd },
        dependencies
      );
      dependencies.stdout(stableJson(result));
      return 0;
    }

    if (command === "surface") {
      const values = parseCommandArguments(commandArguments, {
        root: { type: "string" }
      });
      const result = await discoverProjectSurface(
        { root: stringOption(values, "root") ?? dependencies.cwd },
        dependencies
      );
      dependencies.stdout(stableJson(result));
      return 0;
    }

    throw new CliInfrastructureError(
      "CLI_USAGE",
      "Usage: reproatlas <init|doctor|surface> [options]"
    );
  } catch (error) {
    dependencies.stderr(stableJson(errorDiagnostic(error)));
    return 3;
  }
}

function parseCommandArguments(
  args: readonly string[],
  options: NonNullable<
    NonNullable<Parameters<typeof parseArgs>[0]>["options"]
  >
): Record<string, ParsedOptionValue> {
  try {
    return parseArgs({
      allowPositionals: false,
      args: [...args],
      options,
      strict: true
    }).values;
  } catch {
    throw new CliInfrastructureError("CLI_USAGE", "Invalid command options.");
  }
}

function stringOption(
  values: Record<string, ParsedOptionValue>,
  name: string
): string | undefined {
  const value = values[name];
  return typeof value === "string" ? value : undefined;
}

function errorDiagnostic(error: unknown): {
  readonly adapterId?: string;
  readonly classification: string;
  readonly code: string;
  readonly issues?: readonly { readonly code: string; readonly path: string }[];
} {
  if (error instanceof ConfigValidationError) {
    return {
      classification: error.classification,
      code: error.code,
      issues: error.issues.map((issue) => ({ code: issue.code, path: issue.path }))
    };
  }
  if (error instanceof CliInfrastructureError) {
    return error.adapterId === null
      ? { classification: error.classification, code: error.code }
      : {
          adapterId: error.adapterId,
          classification: error.classification,
          code: error.code
        };
  }
  if (error instanceof SafetyViolationError) {
    return { classification: error.classification, code: error.code };
  }
  return { classification: "infrastructure", code: "UNEXPECTED_ERROR" };
}

function defaultDependencies(): CliDependencies {
  return {
    cwd: process.cwd(),
    environment: process.env,
    fetch: globalThis.fetch.bind(globalThis),
    nodeVersion: process.versions.node,
    stderr: (line) => process.stderr.write(`${line}\n`),
    stdout: (line) => process.stdout.write(`${line}\n`)
  };
}

const entrypoint = process.argv[1];
if (
  entrypoint !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(entrypoint)).href
) {
  process.exitCode = await runCli(process.argv.slice(2));
}
