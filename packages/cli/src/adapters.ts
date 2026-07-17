import { readdir, readFile, realpath, stat } from "node:fs/promises";
import {
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
  win32
} from "node:path";

import type {
  CapabilityAdapter,
  DiscoveryContext
} from "@reproatlas/adapter-sdk";
import type { SurfaceClaim } from "@reproatlas/contracts";
import {
  canonicalHash,
  type ReproAtlasConfig
} from "@reproatlas/core";

import { CONFIG_FILE_NAME } from "./init.js";
import { CliInfrastructureError } from "./runtime.js";

const BLOCKED_SOURCE_DIRECTORIES = new Set([
  ".angular",
  ".git",
  ".next",
  ".playwright",
  ".reproatlas",
  "coverage",
  "dist",
  "node_modules",
  "playwright-report",
  "test-results"
]);
const BLOCKED_SOURCE_FILES = new Set([
  ".git-credentials",
  ".netrc",
  ".npmrc",
  ".pypirc",
  ".yarnrc.yml"
]);
const ALLOWED_ENV_TEMPLATES = new Set([
  ".env.example",
  ".env.sample",
  ".env.template"
]);
const MAX_DISCOVERY_FILES = 50_000;
const MAX_SOURCE_FILE_BYTES = 2 * 1024 * 1024;

export function createConfigStartAdapter(
  config: Pick<ReproAtlasConfig, "start">
): CapabilityAdapter {
  return Object.freeze({
    capabilities: Object.freeze(["route"] as const),
    id: "config-start",
    discover: async () => ({
      claims: Object.freeze(
        config.start.map((start): SurfaceClaim => {
          const assertion: Omit<SurfaceClaim, "surfaceId"> = {
            attributes: { path: start },
            confidence: 1,
            key: start,
            kind: "route",
            provenance: "declared",
            relatedSurfaceIds: [],
            source: {
              adapterId: "config-start",
              evidence: [],
              file: CONFIG_FILE_NAME
            }
          };
          return {
            ...assertion,
            relatedSurfaceIds: [],
            surfaceId: `surface_${canonicalHash(assertion)}`
          };
        })
      ),
      diagnostics: Object.freeze([])
    })
  });
}

export async function createReadOnlyDiscoveryContext(
  root: string,
  signal: AbortSignal
): Promise<DiscoveryContext> {
  let workspaceRoot: string;
  try {
    workspaceRoot = await realpath(resolve(root));
  } catch {
    throw new CliInfrastructureError(
      "SOURCE_ROOT_UNAVAILABLE",
      "The adapter source root is unavailable."
    );
  }

  return Object.freeze({
    signal,
    workspaceRoot,
    sources: Object.freeze({
      listFiles: async (): Promise<readonly string[]> =>
        Object.freeze(await listRegularFiles(workspaceRoot)),
      readTextFile: async (relativePath: string): Promise<string> =>
        readConfinedTextFile(workspaceRoot, relativePath)
    })
  });
}

async function listRegularFiles(workspaceRoot: string): Promise<string[]> {
  const files: string[] = [];

  async function walk(directory: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      throw new CliInfrastructureError(
        "SOURCE_LIST_FAILED",
        "Adapter source files could not be listed."
      );
    }

    for (const entry of entries.sort((left, right) =>
      compareText(left.name, right.name)
    )) {
      if (entry.isSymbolicLink()) continue;
      const path = join(directory, entry.name);
      const portablePath = toPortablePath(relative(workspaceRoot, path));
      if (isBlockedSourcePath(portablePath)) continue;
      if (entry.isDirectory()) {
        await walk(path);
      } else if (entry.isFile()) {
        files.push(portablePath);
        if (files.length > MAX_DISCOVERY_FILES) {
          throw new CliInfrastructureError(
            "SOURCE_FILE_LIMIT_EXCEEDED",
            "Adapter source discovery exceeded its hard file cap."
          );
        }
      }
    }
  }

  await walk(workspaceRoot);
  return files.sort(compareText);
}

async function readConfinedTextFile(
  workspaceRoot: string,
  relativePath: string
): Promise<string> {
  if (
    relativePath.length === 0 ||
    relativePath.includes("\0") ||
    relativePath.includes("\\") ||
    isAbsolute(relativePath) ||
    win32.isAbsolute(relativePath)
  ) {
    throw outsideRootError();
  }
  if (isBlockedSourcePath(toPortablePath(relativePath))) {
    throw new CliInfrastructureError(
      "SOURCE_PATH_BLOCKED",
      "Adapter source access excludes generated and secret-bearing paths."
    );
  }

  const candidate = resolve(workspaceRoot, relativePath);
  if (!isWithinRoot(workspaceRoot, candidate)) {
    throw outsideRootError();
  }

  let canonicalPath: string;
  try {
    canonicalPath = await realpath(candidate);
  } catch {
    throw new CliInfrastructureError(
      "SOURCE_READ_FAILED",
      "The requested adapter source file could not be read."
    );
  }
  if (!isWithinRoot(workspaceRoot, canonicalPath)) {
    throw outsideRootError();
  }

  try {
    const metadata = await stat(canonicalPath);
    if (!metadata.isFile() || metadata.size > MAX_SOURCE_FILE_BYTES) {
      throw new CliInfrastructureError(
        "SOURCE_READ_LIMIT_EXCEEDED",
        "The requested adapter source file is not a bounded regular file."
      );
    }
    return await readFile(canonicalPath, "utf8");
  } catch (error) {
    if (error instanceof CliInfrastructureError) throw error;
    throw new CliInfrastructureError(
      "SOURCE_READ_FAILED",
      "The requested adapter source file could not be read."
    );
  }
}

function isBlockedSourcePath(path: string): boolean {
  const segments = path.split("/").filter((segment) => segment.length > 0);
  const normalized = segments.map((segment) => segment.toLowerCase());
  if (normalized.some((segment) => BLOCKED_SOURCE_DIRECTORIES.has(segment))) {
    return true;
  }

  const name = normalized.at(-1) ?? "";
  if (BLOCKED_SOURCE_FILES.has(name)) return true;
  if (
    (name === ".env" || name === ".envrc" || name.startsWith(".env.")) &&
    !ALLOWED_ENV_TEMPLATES.has(name)
  ) {
    return true;
  }
  return [".key", ".p12", ".pem", ".pfx"].some((suffix) =>
    name.endsWith(suffix)
  );
}

function isWithinRoot(workspaceRoot: string, candidate: string): boolean {
  const pathFromRoot = relative(workspaceRoot, candidate);
  return (
    pathFromRoot === "" ||
    (!pathFromRoot.startsWith(`..${sep}`) &&
      pathFromRoot !== ".." &&
      !isAbsolute(pathFromRoot))
  );
}

function outsideRootError(): CliInfrastructureError {
  return new CliInfrastructureError(
    "SOURCE_PATH_OUTSIDE_ROOT",
    "Adapter source access is confined to the project root."
  );
}

function toPortablePath(path: string): string {
  return sep === "/" ? path : path.split(sep).join("/");
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
