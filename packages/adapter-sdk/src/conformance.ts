import {
  SurfaceClaimSchema,
  type SurfaceClaim
} from "@reproatlas/contracts";

import type {
  AdapterConformanceInfrastructureFailure,
  AdapterConformanceOptions,
  AdapterConformanceResult,
  AdapterDiscoveryDiagnostic,
  AdapterInfrastructureDiagnostic,
  CapabilityAdapter,
  DiscoveryContext,
  SurfaceFragment
} from "./index.js";

export const ADAPTER_CAPABILITY_IDS = Object.freeze([
  "workspace",
  "route",
  "api",
  "actor",
  "form",
  "schema",
  "entity",
  "job",
  "feature-flag"
] as const);

export type AdapterCapabilityId = (typeof ADAPTER_CAPABILITY_IDS)[number];

export const ADAPTER_CONFORMANCE_ERROR_CODE = "ADAPTER_CONFORMANCE_ERROR";

export type AdapterConformanceErrorReason =
  | "DUPLICATE_CLAIM"
  | "INVALID_ADAPTER"
  | "INVALID_CLAIM"
  | "INVALID_DIAGNOSTIC"
  | "INVALID_FRAGMENT"
  | "INVALID_OPTIONS"
  | "SOURCE_ADAPTER_MISMATCH"
  | "STATIC_PROVENANCE_REQUIRED"
  | "UNDECLARED_CAPABILITY";

export class AdapterConformanceError extends TypeError {
  readonly code = ADAPTER_CONFORMANCE_ERROR_CODE;

  constructor(
    readonly adapterId: string,
    readonly reason: AdapterConformanceErrorReason,
    readonly path: string
  ) {
    super(`Adapter ${adapterId} failed conformance (${reason}) at ${path}.`);
    this.name = "AdapterConformanceError";
  }
}

const CAPABILITY_IDS = new Set<string>(ADAPTER_CAPABILITY_IDS);
const ADAPTER_ID_PATTERN = /^[a-z][a-z\d]*(?:[.-][a-z\d]+)*$/u;
const DEFAULT_TIMEOUT_MS = 5_000;
const MAX_TIMEOUT_MS = 60_000;
const DISCOVERY_DIAGNOSTIC_KEYS = Object.freeze([
  "classification",
  "code",
  "message",
  "severity",
  "sourcePath"
] as const);

class AdapterExecutionTimeout extends Error {}

export async function runAdapterConformance(
  adapter: CapabilityAdapter<unknown>,
  context: DiscoveryContext,
  options: AdapterConformanceOptions = {}
): Promise<AdapterConformanceResult> {
  const adapterId = validateAdapterId(adapter.id);
  const capabilities = validateCapabilities(adapterId, adapter.capabilities);
  if (typeof adapter.discover !== "function") {
    throw conformanceError(adapterId, "INVALID_ADAPTER", "$.discover");
  }

  const timeoutMs = validateTimeout(adapterId, options.timeoutMs);
  let unknownFragment: unknown;

  try {
    unknownFragment = await executeAdapter(adapter, context, timeoutMs);
  } catch (error) {
    return infrastructureFailure(
      adapterId,
      capabilities,
      error instanceof AdapterExecutionTimeout
        ? "ADAPTER_EXECUTION_TIMEOUT"
        : "ADAPTER_EXECUTION_ERROR"
    );
  }

  const fragment = validateFragment(adapterId, capabilities, unknownFragment);
  return Object.freeze({
    adapterId,
    capabilities,
    diagnostics: fragment.diagnostics,
    fragment,
    ok: true
  });
}

function validateAdapterId(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length > 128 ||
    !ADAPTER_ID_PATTERN.test(value)
  ) {
    throw conformanceError("<invalid-adapter>", "INVALID_ADAPTER", "$.id");
  }
  return value;
}

function validateCapabilities(
  adapterId: string,
  value: unknown
): readonly AdapterCapabilityId[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw conformanceError(adapterId, "INVALID_ADAPTER", "$.capabilities");
  }

  const seen = new Set<string>();
  const capabilities: AdapterCapabilityId[] = [];

  for (const [index, capability] of value.entries()) {
    if (typeof capability !== "string" || !CAPABILITY_IDS.has(capability)) {
      throw conformanceError(
        adapterId,
        "INVALID_ADAPTER",
        `$.capabilities[${index}]`
      );
    }
    if (seen.has(capability)) {
      throw conformanceError(
        adapterId,
        "INVALID_ADAPTER",
        `$.capabilities[${index}]`
      );
    }

    seen.add(capability);
    capabilities.push(capability as AdapterCapabilityId);
  }

  return Object.freeze(capabilities);
}

function validateTimeout(adapterId: string, value: number | undefined): number {
  const timeoutMs = value ?? DEFAULT_TIMEOUT_MS;
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs <= 0 ||
    timeoutMs > MAX_TIMEOUT_MS
  ) {
    throw conformanceError(adapterId, "INVALID_OPTIONS", "$.options.timeoutMs");
  }
  return timeoutMs;
}

async function executeAdapter(
  adapter: CapabilityAdapter<unknown>,
  context: DiscoveryContext,
  timeoutMs: number
): Promise<unknown> {
  const controller = new AbortController();
  const forwardAbort = (): void => controller.abort(context.signal.reason);

  if (context.signal.aborted) {
    forwardAbort();
  } else {
    context.signal.addEventListener("abort", forwardAbort, { once: true });
  }

  let timeout: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => {
      controller.abort();
      reject(new AdapterExecutionTimeout());
    }, timeoutMs);
  });

  try {
    const executionContext: DiscoveryContext = {
      ...context,
      signal: controller.signal
    };
    return await Promise.race([
      Promise.resolve().then(() => adapter.discover(executionContext)),
      timeoutPromise
    ]);
  } finally {
    if (timeout !== undefined) {
      clearTimeout(timeout);
    }
    context.signal.removeEventListener("abort", forwardAbort);
  }
}

function validateFragment(
  adapterId: string,
  capabilities: readonly AdapterCapabilityId[],
  value: unknown
): SurfaceFragment {
  if (!isStrictRecord(value, ["claims", "diagnostics"])) {
    throw conformanceError(adapterId, "INVALID_FRAGMENT", "$");
  }

  const claimsValue = dataProperty(value, "claims");
  if (!Array.isArray(claimsValue)) {
    throw conformanceError(adapterId, "INVALID_FRAGMENT", "$.claims");
  }

  const diagnosticsValue = dataProperty(value, "diagnostics");
  if (!Array.isArray(diagnosticsValue)) {
    throw conformanceError(adapterId, "INVALID_FRAGMENT", "$.diagnostics");
  }

  const claims = validateClaims(adapterId, capabilities, claimsValue);
  const diagnostics = diagnosticsValue.map((diagnostic, index) =>
    validateDiscoveryDiagnostic(adapterId, diagnostic, index)
  );

  return Object.freeze({
    claims: Object.freeze(claims),
    diagnostics: Object.freeze(diagnostics)
  });
}

function validateClaims(
  adapterId: string,
  capabilities: readonly AdapterCapabilityId[],
  values: readonly unknown[]
): SurfaceClaim[] {
  const claims: SurfaceClaim[] = [];
  const surfaceIds = new Set<string>();
  const semanticClaims = new Set<string>();

  for (const [index, value] of values.entries()) {
    const result = SurfaceClaimSchema.safeParse(value);
    if (!result.success) {
      const issue = result.error.issues[0];
      throw conformanceError(
        adapterId,
        "INVALID_CLAIM",
        issue === undefined
          ? `$.claims[${index}]`
          : claimPath(index, issue.path)
      );
    }

    const claim = result.data;
    if (claim.provenance !== "declared" && claim.provenance !== "inferred") {
      throw conformanceError(
        adapterId,
        "STATIC_PROVENANCE_REQUIRED",
        `$.claims[${index}].provenance`
      );
    }
    if (claim.source.adapterId !== adapterId) {
      throw conformanceError(
        adapterId,
        "SOURCE_ADAPTER_MISMATCH",
        `$.claims[${index}].source.adapterId`
      );
    }
    if (!capabilities.includes(claim.kind)) {
      throw conformanceError(
        adapterId,
        "UNDECLARED_CAPABILITY",
        `$.claims[${index}].kind`
      );
    }
    if (surfaceIds.has(claim.surfaceId)) {
      throw conformanceError(
        adapterId,
        "DUPLICATE_CLAIM",
        `$.claims[${index}].surfaceId`
      );
    }

    const semanticIdentity = JSON.stringify([
      claim.kind,
      claim.key,
      claim.source.file ?? null,
      claim.source.line ?? null
    ]);
    if (semanticClaims.has(semanticIdentity)) {
      throw conformanceError(
        adapterId,
        "DUPLICATE_CLAIM",
        `$.claims[${index}].key`
      );
    }

    surfaceIds.add(claim.surfaceId);
    semanticClaims.add(semanticIdentity);
    claims.push(claim);
  }

  return claims;
}

function validateDiscoveryDiagnostic(
  adapterId: string,
  value: unknown,
  index: number
): AdapterDiscoveryDiagnostic {
  const path = `$.diagnostics[${index}]`;
  if (!isStrictRecord(value, DISCOVERY_DIAGNOSTIC_KEYS)) {
    throw conformanceError(adapterId, "INVALID_DIAGNOSTIC", path);
  }

  const classification = dataProperty(value, "classification");
  const code = dataProperty(value, "code");
  const message = dataProperty(value, "message");
  const severity = dataProperty(value, "severity");
  const sourcePath = dataProperty(value, "sourcePath");

  if (classification !== "discovery") {
    throw conformanceError(
      adapterId,
      "INVALID_DIAGNOSTIC",
      `${path}.classification`
    );
  }
  if (code !== "ADAPTER_DISCOVERY_WARNING") {
    throw conformanceError(adapterId, "INVALID_DIAGNOSTIC", `${path}.code`);
  }
  if (typeof message !== "string" || message.length === 0) {
    throw conformanceError(adapterId, "INVALID_DIAGNOSTIC", `${path}.message`);
  }
  if (severity !== "info" && severity !== "warning" && severity !== "error") {
    throw conformanceError(adapterId, "INVALID_DIAGNOSTIC", `${path}.severity`);
  }
  if (typeof sourcePath !== "string" || sourcePath.length === 0) {
    throw conformanceError(
      adapterId,
      "INVALID_DIAGNOSTIC",
      `${path}.sourcePath`
    );
  }

  return Object.freeze({
    classification,
    code,
    message,
    severity,
    sourcePath
  });
}

function infrastructureFailure(
  adapterId: string,
  capabilities: readonly AdapterCapabilityId[],
  code: "ADAPTER_EXECUTION_ERROR" | "ADAPTER_EXECUTION_TIMEOUT"
): AdapterConformanceInfrastructureFailure {
  const diagnostic: AdapterInfrastructureDiagnostic = Object.freeze({
    classification: "infrastructure",
    code,
    message:
      code === "ADAPTER_EXECUTION_TIMEOUT"
        ? "Adapter discovery exceeded its configured timeout."
        : "Adapter discovery failed before producing a fragment.",
    severity: "error",
    sourcePath: "$.discover"
  });
  const diagnostics = Object.freeze([diagnostic] as const);

  return Object.freeze({
    adapterId,
    capabilities,
    diagnostics,
    fragment: null,
    ok: false
  });
}

function isStrictRecord(
  value: unknown,
  expectedKeys: readonly string[]
): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    return false;
  }
  if (Object.getOwnPropertySymbols(value).length > 0) {
    return false;
  }

  const actualKeys = Object.keys(value).sort(compareText);
  const sortedExpectedKeys = [...expectedKeys].sort(compareText);
  if (
    actualKeys.length !== sortedExpectedKeys.length ||
    actualKeys.some((key, index) => key !== sortedExpectedKeys[index])
  ) {
    return false;
  }

  return expectedKeys.every((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor !== undefined && "value" in descriptor;
  });
}

function dataProperty(record: Record<string, unknown>, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(record, key);
  return descriptor !== undefined && "value" in descriptor
    ? descriptor.value
    : undefined;
}

function claimPath(index: number, path: readonly PropertyKey[]): string {
  let formatted = `$.claims[${index}]`;
  for (const segment of path) {
    if (typeof segment === "number") {
      formatted += `[${segment}]`;
    } else if (
      typeof segment === "string" &&
      /^[A-Za-z_$][A-Za-z\d_$]*$/u.test(segment)
    ) {
      formatted += `.${segment}`;
    } else {
      // Avoid reflecting arbitrary untrusted keys into error paths.
      return formatted;
    }
  }
  return formatted;
}

function conformanceError(
  adapterId: string,
  reason: AdapterConformanceErrorReason,
  path: string
): AdapterConformanceError {
  return new AdapterConformanceError(adapterId, reason, path);
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
