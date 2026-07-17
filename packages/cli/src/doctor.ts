import { access } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { parseConfig, type ReproAtlasConfig } from "@reproatlas/core";
import { tsImport } from "tsx/esm/api";

import { CONFIG_FILE_NAME } from "./init.js";
import { CliInfrastructureError, type CliDependencies } from "./runtime.js";

export interface DoctorOptions {
  readonly root: string;
}

export interface DoctorCheck {
  readonly name: string;
  readonly status: "pass";
}

export interface DoctorResult {
  readonly checks: readonly DoctorCheck[];
  readonly status: "healthy";
  readonly target: string;
}

export async function doctorProject(
  options: DoctorOptions,
  dependencies: CliDependencies
): Promise<DoctorResult> {
  const root = resolve(options.root);
  requireNode20(dependencies.nodeVersion);
  await requireFile(resolve(root, "package.json"), "PROJECT_MANIFEST_MISSING");
  const config = await loadProjectConfig(root);
  requireEnvironment(config, dependencies.environment);
  await requireReachableTarget(config, dependencies.fetch);

  return Object.freeze({
    checks: Object.freeze([
      Object.freeze({ name: "node-runtime", status: "pass" as const }),
      Object.freeze({ name: "project-manifest", status: "pass" as const }),
      Object.freeze({ name: "config", status: "pass" as const }),
      Object.freeze({ name: "environment", status: "pass" as const }),
      Object.freeze({ name: "target-app", status: "pass" as const })
    ]),
    status: "healthy",
    target: config.baseUrl
  });
}

function requireNode20(version: string): void {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/u.exec(version);
  const major = Number(match?.[1]);
  const minor = Number(match?.[2]);
  const patch = Number(match?.[3]);
  const supported =
    Number.isSafeInteger(major) &&
    Number.isSafeInteger(minor) &&
    Number.isSafeInteger(patch) &&
    (major > 20 || (major === 20 && minor >= 9));
  if (!supported) {
    throw new CliInfrastructureError(
      "NODE_VERSION_UNSUPPORTED",
      "ReproAtlas requires Node 20.9 or newer."
    );
  }
}

async function requireFile(path: string, code: string): Promise<void> {
  try {
    await access(path);
  } catch {
    throw new CliInfrastructureError(code, "A required project file is missing.");
  }
}

export async function loadProjectConfig(
  root: string
): Promise<ReproAtlasConfig> {
  const path = resolve(root, CONFIG_FILE_NAME);
  await requireFile(path, "CONFIG_MISSING");
  let imported: unknown;
  try {
    imported = await tsImport(pathToFileURL(path).href, {
      parentURL: import.meta.url
    });
  } catch {
    throw new CliInfrastructureError(
      "CONFIG_LOAD_FAILED",
      "The TypeScript configuration could not be loaded."
    );
  }
  if (!isRecord(imported) || !("default" in imported)) {
    throw new CliInfrastructureError(
      "CONFIG_EXPORT_MISSING",
      "The configuration must have a default export."
    );
  }
  let candidate: unknown = imported.default;
  for (let depth = 0; depth < 2; depth += 1) {
    if (
      !isRecord(candidate) ||
      Object.keys(candidate).length !== 1 ||
      !("default" in candidate)
    ) {
      break;
    }
    candidate = candidate.default;
  }
  return parseConfig(candidate);
}

function requireEnvironment(
  config: ReproAtlasConfig,
  environment: Readonly<Record<string, string | undefined>>
): void {
  const required = config.db === undefined ? [] : [config.db.url.env];
  for (const name of required) {
    if (environment[name] === undefined || environment[name]?.length === 0) {
      throw new CliInfrastructureError(
        "ENVIRONMENT_MISSING",
        "A required environment reference is unavailable."
      );
    }
  }
}

async function requireReachableTarget(
  config: ReproAtlasConfig,
  fetchImplementation: CliDependencies["fetch"]
): Promise<void> {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => {
      controller.abort();
      reject(
        new CliInfrastructureError(
          "TARGET_UNREACHABLE",
          "The target app did not respond before the doctor timeout."
        )
      );
    }, 5_000);
  });
  try {
    const target = new URL(config.start[0] ?? "/", config.baseUrl);
    const response = await Promise.race([
      fetchImplementation(target, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal
      }),
      timeoutPromise
    ]);
    if (!response.ok) {
      throw new CliInfrastructureError(
        "TARGET_UNHEALTHY",
        "The target app returned an unhealthy response."
      );
    }
  } catch (error) {
    if (error instanceof CliInfrastructureError) throw error;
    throw new CliInfrastructureError(
      "TARGET_UNREACHABLE",
      "The target app could not be reached."
    );
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
