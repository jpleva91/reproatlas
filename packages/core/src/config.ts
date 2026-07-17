import { isAbsolute, normalize, win32 } from "node:path";

import {
  assertTargetAuthorized,
  type TargetAuthorizationContext
} from "./safety.js";

export const DEFAULT_CRAWL_CAPS = Object.freeze({
  maxStates: 300,
  maxActionsPerState: 25,
  wallClockMs: 30 * 60 * 1_000,
  settleMs: 500
});

const CRAWL_CAP_LIMITS = Object.freeze({
  maxStates: { minimum: 1, maximum: 10_000 },
  maxActionsPerState: { minimum: 1, maximum: 100 },
  wallClockMs: { minimum: 1, maximum: 24 * 60 * 60 * 1_000 },
  settleMs: { minimum: 0, maximum: 60_000 }
});

const IDENTIFIER_PATTERN = /^[a-z0-9][a-z0-9-]*$/u;
const ENVIRONMENT_NAME_PATTERN = /^[A-Z_][A-Z0-9_]*$/u;
const QUERY_PARAMETER_PATTERN = /^[A-Za-z0-9_.~-]+$/u;

export interface ConfigIssue {
  readonly code: string;
  readonly message: string;
  readonly path: string;
}

export class ConfigValidationError extends TypeError {
  readonly classification = "configuration" as const;
  readonly code = "CONFIG_INVALID" as const;
  readonly issues: readonly ConfigIssue[];

  constructor(issues: readonly ConfigIssue[]) {
    super("ReproAtlas configuration is invalid.");
    this.name = "ConfigValidationError";
    this.issues = Object.freeze(
      [...issues].sort((left, right) =>
        compareText(
          `${left.path}:${left.code}`,
          `${right.path}:${right.code}`
        )
      )
    );
  }
}

export interface EnvironmentReference {
  readonly env: string;
}

export type DatabaseProvider = "auto" | "mysql" | "postgres" | "sqlite";

export interface CrawlCaps {
  readonly maxStates: number;
  readonly maxActionsPerState: number;
  readonly wallClockMs: number;
  readonly settleMs: number;
}

export interface BlockPattern {
  readonly source: string;
  readonly flags: "" | "i" | "iu" | "u" | "ui";
}

export const DEFAULT_BLOCKLIST: readonly BlockPattern[] = Object.freeze([
  Object.freeze({ source: "delete account", flags: "iu" as const }),
  Object.freeze({ source: "log ?out", flags: "iu" as const })
]);

export interface ReproAtlasConfig {
  readonly baseUrl: string;
  readonly start: readonly string[];
  readonly auth?: { readonly profilesDir: string };
  readonly db?: {
    readonly provider: DatabaseProvider;
    readonly url: EnvironmentReference;
    readonly seed?: string;
  };
  readonly crawl: CrawlCaps;
  readonly blocklist: readonly BlockPattern[];
  readonly queryParamAllowlist: readonly string[];
  readonly adapters: readonly string[];
  readonly oracles: { readonly disable: readonly string[] };
}

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function addIssue(
  issues: ConfigIssue[],
  path: string,
  code: string,
  message: string
): void {
  issues.push({ code, message, path });
}

function rejectUnknownKeys(
  value: JsonObject,
  allowed: ReadonlySet<string>,
  path: string,
  issues: ConfigIssue[]
): void {
  for (const key of Object.keys(value).sort()) {
    if (!allowed.has(key)) {
      addIssue(
        issues,
        path.length === 0 ? key : `${path}.${key}`,
        "UNKNOWN_KEY",
        "Unknown configuration key."
      );
    }
  }
}

function environmentReference(
  value: unknown,
  path: string,
  issues: ConfigIssue[]
): EnvironmentReference | undefined {
  if (!isObject(value)) {
    addIssue(
      issues,
      path,
      "ENV_REFERENCE_REQUIRED",
      "Secret-bearing configuration must use an environment reference."
    );
    return undefined;
  }
  rejectUnknownKeys(value, new Set(["env"]), path, issues);
  if (
    typeof value.env !== "string" ||
    !ENVIRONMENT_NAME_PATTERN.test(value.env)
  ) {
    addIssue(
      issues,
      `${path}.env`,
      "INVALID_ENV_NAME",
      "Environment variable names must use uppercase letters, digits, and underscores."
    );
    return undefined;
  }
  return Object.freeze({ env: value.env });
}

export function env(name: string): EnvironmentReference {
  const issues: ConfigIssue[] = [];
  const reference = environmentReference({ env: name }, "env", issues);
  if (reference === undefined || issues.length > 0) {
    throw new ConfigValidationError(issues);
  }
  return reference;
}

function stringArray(
  value: unknown,
  path: string,
  issues: ConfigIssue[],
  predicate: (item: string) => boolean,
  required = false
): string[] {
  if (!Array.isArray(value) || (required && value.length === 0)) {
    addIssue(issues, path, "INVALID_ARRAY", "Expected a non-empty string array.");
    return [];
  }

  const output: string[] = [];
  value.forEach((item, index) => {
    if (typeof item !== "string" || !predicate(item)) {
      addIssue(
        issues,
        `${path}[${index}]`,
        "INVALID_VALUE",
        "Array entry is invalid."
      );
    } else if (!output.includes(item)) {
      output.push(item);
    }
  });
  return output;
}

function parseBaseUrl(
  value: unknown,
  issues: ConfigIssue[]
): URL | undefined {
  if (typeof value !== "string") {
    addIssue(issues, "baseUrl", "INVALID_URL", "baseUrl must be an HTTP(S) URL.");
    return undefined;
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    addIssue(issues, "baseUrl", "INVALID_URL", "baseUrl must be an HTTP(S) URL.");
    return undefined;
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username.length > 0 ||
    parsed.password.length > 0 ||
    parsed.search.length > 0 ||
    parsed.hash.length > 0
  ) {
    addIssue(
      issues,
      "baseUrl",
      "UNSAFE_URL",
      "baseUrl must be a credential-free HTTP(S) URL without query or fragment."
    );
    return undefined;
  }
  return parsed;
}

function parseCrawlCaps(value: unknown, issues: ConfigIssue[]): CrawlCaps {
  const input = value === undefined ? {} : value;
  if (!isObject(input)) {
    addIssue(issues, "crawl", "INVALID_OBJECT", "crawl must be an object.");
    return { ...DEFAULT_CRAWL_CAPS };
  }
  rejectUnknownKeys(input, new Set(Object.keys(DEFAULT_CRAWL_CAPS)), "crawl", issues);

  const output: Record<keyof CrawlCaps, number> = { ...DEFAULT_CRAWL_CAPS };
  for (const key of Object.keys(DEFAULT_CRAWL_CAPS) as Array<keyof CrawlCaps>) {
    const candidate = input[key];
    if (candidate === undefined) continue;
    const limits = CRAWL_CAP_LIMITS[key];
    if (
      typeof candidate !== "number" ||
      !Number.isSafeInteger(candidate) ||
      candidate < limits.minimum ||
      candidate > limits.maximum
    ) {
      addIssue(
        issues,
        `crawl.${key}`,
        "CAP_OUT_OF_RANGE",
        `Crawl cap must be an integer from ${limits.minimum} through ${limits.maximum}.`
      );
    } else {
      output[key] = candidate;
    }
  }
  return output;
}

function parseBlocklist(value: unknown, issues: ConfigIssue[]): BlockPattern[] {
  const output: BlockPattern[] = DEFAULT_BLOCKLIST.map((entry) => ({ ...entry }));
  if (value === undefined) return output;
  if (!Array.isArray(value)) {
    addIssue(issues, "blocklist", "INVALID_ARRAY", "blocklist must be an array.");
    return output;
  }

  value.forEach((entry, index) => {
    const path = `blocklist[${index}]`;
    if (!isObject(entry)) {
      addIssue(issues, path, "INVALID_PATTERN", "Block pattern must be an object.");
      return;
    }
    rejectUnknownKeys(entry, new Set(["source", "flags"]), path, issues);
    const flags = entry.flags ?? "";
    if (
      typeof entry.source !== "string" ||
      entry.source.length === 0 ||
      entry.source.length > 200 ||
      typeof flags !== "string" ||
      !["", "i", "u", "iu", "ui"].includes(flags)
    ) {
      addIssue(
        issues,
        path,
        "INVALID_PATTERN",
        "Block patterns require a bounded source and only i/u flags."
      );
      return;
    }
    try {
      new RegExp(entry.source, flags);
    } catch {
      addIssue(issues, path, "INVALID_PATTERN", "Block pattern is not valid.");
      return;
    }
    const normalizedFlags = `${flags.includes("i") ? "i" : ""}${flags.includes("u") ? "u" : ""}` as BlockPattern["flags"];
    if (
      !output.some(
        (existing) =>
          existing.source === entry.source && existing.flags === normalizedFlags
      )
    ) {
      output.push({ source: entry.source, flags: normalizedFlags });
    }
  });
  return output;
}

function parseDatabase(
  value: unknown,
  issues: ConfigIssue[]
): ReproAtlasConfig["db"] {
  if (value === undefined) return undefined;
  if (!isObject(value)) {
    addIssue(issues, "db", "INVALID_OBJECT", "db must be an object.");
    return undefined;
  }
  rejectUnknownKeys(value, new Set(["provider", "url", "seed"]), "db", issues);
  const providers = new Set<DatabaseProvider>([
    "auto",
    "postgres",
    "sqlite",
    "mysql"
  ]);
  const provider = value.provider;
  if (typeof provider !== "string" || !providers.has(provider as DatabaseProvider)) {
    addIssue(issues, "db.provider", "INVALID_PROVIDER", "Unsupported database provider.");
  }
  const url = environmentReference(value.url, "db.url", issues);
  const seed = value.seed;
  if (seed !== undefined && (typeof seed !== "string" || seed.length === 0)) {
    addIssue(issues, "db.seed", "INVALID_COMMAND", "Seed command must be non-empty.");
  }
  if (url === undefined || typeof provider !== "string" || !providers.has(provider as DatabaseProvider)) {
    return undefined;
  }
  return seed === undefined
    ? { provider: provider as DatabaseProvider, url }
    : { provider: provider as DatabaseProvider, seed: seed as string, url };
}

function parseAuth(
  value: unknown,
  issues: ConfigIssue[]
): ReproAtlasConfig["auth"] {
  if (value === undefined) return undefined;
  if (!isObject(value)) {
    addIssue(issues, "auth", "INVALID_OBJECT", "auth must be an object.");
    return undefined;
  }
  rejectUnknownKeys(value, new Set(["profilesDir"]), "auth", issues);
  if (
    typeof value.profilesDir !== "string" ||
    value.profilesDir.length === 0 ||
    value.profilesDir.includes("\0") ||
    isAbsolute(value.profilesDir) ||
    win32.isAbsolute(value.profilesDir) ||
    normalize(value.profilesDir).split(/[\\/]/u)[0] === ".." ||
    win32.normalize(value.profilesDir).split(/[\\/]/u)[0] === ".."
  ) {
    addIssue(issues, "auth.profilesDir", "INVALID_PATH", "Profile directory is invalid.");
    return undefined;
  }
  return { profilesDir: value.profilesDir };
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) {
    return value;
  }
  Object.freeze(value);
  for (const nested of Object.values(value)) deepFreeze(nested);
  return value;
}

function hasControlCharacters(value: string): boolean {
  return [...value].some((character) => character.charCodeAt(0) <= 0x1f);
}

export function parseConfig(
  input: unknown,
  authorization: TargetAuthorizationContext = {}
): ReproAtlasConfig {
  const issues: ConfigIssue[] = [];
  if (!isObject(input)) {
    throw new ConfigValidationError([
      { code: "INVALID_OBJECT", message: "Config must be an object.", path: "$" }
    ]);
  }

  const baseUrl = parseBaseUrl(input.baseUrl, issues);
  if (baseUrl !== undefined) {
    assertTargetAuthorized(baseUrl, authorization);
  }

  rejectUnknownKeys(
    input,
    new Set([
      "baseUrl",
      "start",
      "auth",
      "db",
      "crawl",
      "blocklist",
      "queryParamAllowlist",
      "adapters",
      "oracles"
    ]),
    "",
    issues
  );

  const start = stringArray(
    input.start ?? ["/"],
    "start",
    issues,
    (route) => {
      if (
        baseUrl === undefined ||
        !route.startsWith("/") ||
        route.startsWith("//") ||
        route.includes("\\") ||
        hasControlCharacters(route)
      ) {
        return false;
      }
      try {
        return new URL(route, baseUrl).origin === baseUrl.origin;
      } catch {
        return false;
      }
    },
    true
  );
  const queryParamAllowlist = stringArray(
    input.queryParamAllowlist ?? [],
    "queryParamAllowlist",
    issues,
    (parameter) => QUERY_PARAMETER_PATTERN.test(parameter)
  ).sort();
  const adapters = stringArray(
    input.adapters ?? [],
    "adapters",
    issues,
    (adapter) => IDENTIFIER_PATTERN.test(adapter)
  ).sort();

  let oracleInput: unknown = input.oracles;
  if (oracleInput === undefined) oracleInput = {};
  let disabledOracles: string[] = [];
  if (!isObject(oracleInput)) {
    addIssue(issues, "oracles", "INVALID_OBJECT", "oracles must be an object.");
  } else {
    rejectUnknownKeys(oracleInput, new Set(["disable"]), "oracles", issues);
    disabledOracles = stringArray(
      oracleInput.disable ?? [],
      "oracles.disable",
      issues,
      (oracle) => IDENTIFIER_PATTERN.test(oracle)
    ).sort();
  }

  const config: ReproAtlasConfig = {
    baseUrl: baseUrl?.href ?? "",
    start,
    crawl: parseCrawlCaps(input.crawl, issues),
    blocklist: parseBlocklist(input.blocklist, issues),
    queryParamAllowlist,
    adapters,
    oracles: { disable: disabledOracles }
  };
  const auth = parseAuth(input.auth, issues);
  const db = parseDatabase(input.db, issues);
  const withOptional: ReproAtlasConfig = {
    ...config,
    ...(auth === undefined ? {} : { auth }),
    ...(db === undefined ? {} : { db })
  };

  if (issues.length > 0) throw new ConfigValidationError(issues);
  return deepFreeze(withOptional);
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
