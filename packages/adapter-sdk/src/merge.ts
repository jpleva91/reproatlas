import {
  CURRENT_SCHEMA_VERSION,
  RunIdSchema,
  SurfaceClaimSchema,
  SurfaceIrSchema,
  type SurfaceClaim,
  type SurfaceIr
} from "@reproatlas/contracts";
import { stableJson } from "@reproatlas/core";

import type {
  AdapterDiscoveryDiagnostic,
  SurfaceFragment
} from "./index.js";
import {
  reconcileSurfaceClaims,
  type AdapterDiagnosticOccurrence,
  type SurfaceMergeDiagnostic
} from "./reconcile.js";

export const SURFACE_MERGE_ERROR_CODE = "SURFACE_MERGE_ERROR";

export type SurfaceMergeErrorReason =
  | "INVALID_CLAIM"
  | "INVALID_DIAGNOSTIC"
  | "INVALID_FRAGMENT"
  | "INVALID_INPUT"
  | "INVALID_RUN_ID"
  | "SOURCE_ADAPTER_MISMATCH"
  | "STATIC_PROVENANCE_REQUIRED"
  | "SURFACE_ID_COLLISION";

export class SurfaceMergeError extends TypeError {
  readonly code = SURFACE_MERGE_ERROR_CODE;

  constructor(
    readonly adapterId: string,
    readonly reason: SurfaceMergeErrorReason,
    readonly path: string
  ) {
    super(`Surface merge rejected ${adapterId} (${reason}) at ${path}.`);
    this.name = "SurfaceMergeError";
  }
}

export interface SurfaceFragmentEnvelope {
  readonly adapterId: string;
  readonly fragment: SurfaceFragment;
}

export interface SurfaceMergeInput {
  readonly fragments: readonly SurfaceFragmentEnvelope[];
  readonly runId: SurfaceIr["runId"];
}

export interface SurfaceMergeResult {
  readonly diagnostics: readonly SurfaceMergeDiagnostic[];
  readonly surfaceIr: SurfaceIr;
}

const ADAPTER_ID_PATTERN = /^[a-z][a-z\d]*(?:[.-][a-z\d]+)*$/u;
const DISCOVERY_DIAGNOSTIC_KEYS = Object.freeze([
  "classification",
  "code",
  "message",
  "severity",
  "sourcePath"
] as const);

/** Runtime validation is intentional: fragments may come from third-party code. */
export function mergeSurfaceFragments(input: unknown): SurfaceMergeResult {
  if (!isStrictRecord(input, ["fragments", "runId"])) {
    throw mergeError("<merge>", "INVALID_INPUT", "$");
  }

  const runIdValue = dataProperty(input, "runId");
  const runIdResult = RunIdSchema.safeParse(runIdValue);
  if (!runIdResult.success) {
    throw mergeError("<merge>", "INVALID_RUN_ID", "$.runId");
  }

  const fragmentsValue = dataProperty(input, "fragments");
  if (!Array.isArray(fragmentsValue)) {
    throw mergeError("<merge>", "INVALID_INPUT", "$.fragments");
  }

  const claims: SurfaceClaim[] = [];
  const adapterDiagnostics: AdapterDiagnosticOccurrence[] = [];
  const surfaceIdFingerprints = new Map<string, string>();
  for (const [index, envelope] of fragmentsValue.entries()) {
    const validated = validateEnvelope(envelope, index);
    for (const [claimIndex, claim] of validated.fragment.claims.entries()) {
      const fingerprint = surfaceClaimFingerprint(claim);
      const existing = surfaceIdFingerprints.get(claim.surfaceId);
      if (existing !== undefined && existing !== fingerprint) {
        throw mergeError(
          validated.adapterId,
          "SURFACE_ID_COLLISION",
          `$.fragments[${index}].fragment.claims[${claimIndex}].surfaceId`
        );
      }
      surfaceIdFingerprints.set(claim.surfaceId, fingerprint);
      claims.push(claim);
    }
    adapterDiagnostics.push(
      ...validated.fragment.diagnostics.map((diagnostic) => ({
        adapterId: validated.adapterId,
        diagnostic
      }))
    );
  }

  const reconciled = reconcileSurfaceClaims({
    adapterDiagnostics,
    claims
  });
  const surfaceIr = SurfaceIrSchema.parse({
    schemaVersion: CURRENT_SCHEMA_VERSION,
    artifactType: "surface-ir",
    runId: runIdResult.data,
    claims: reconciled.claims
  });

  return Object.freeze({
    surfaceIr: Object.freeze(surfaceIr),
    diagnostics: reconciled.diagnostics
  });
}

function validateEnvelope(
  value: unknown,
  fragmentIndex: number
): SurfaceFragmentEnvelope {
  const envelopePath = `$.fragments[${fragmentIndex}]`;
  if (!isStrictRecord(value, ["adapterId", "fragment"])) {
    throw mergeError("<invalid-adapter>", "INVALID_FRAGMENT", envelopePath);
  }

  const adapterIdValue = dataProperty(value, "adapterId");
  if (
    typeof adapterIdValue !== "string" ||
    adapterIdValue.length > 128 ||
    !ADAPTER_ID_PATTERN.test(adapterIdValue)
  ) {
    throw mergeError(
      "<invalid-adapter>",
      "INVALID_FRAGMENT",
      `${envelopePath}.adapterId`
    );
  }

  const fragmentPath = `${envelopePath}.fragment`;
  const fragmentValue = dataProperty(value, "fragment");
  if (!isStrictRecord(fragmentValue, ["claims", "diagnostics"])) {
    throw mergeError(adapterIdValue, "INVALID_FRAGMENT", fragmentPath);
  }

  const claimsValue = dataProperty(fragmentValue, "claims");
  if (!Array.isArray(claimsValue)) {
    throw mergeError(adapterIdValue, "INVALID_FRAGMENT", `${fragmentPath}.claims`);
  }
  const diagnosticsValue = dataProperty(fragmentValue, "diagnostics");
  if (!Array.isArray(diagnosticsValue)) {
    throw mergeError(
      adapterIdValue,
      "INVALID_FRAGMENT",
      `${fragmentPath}.diagnostics`
    );
  }

  const claims = claimsValue.map((claim, claimIndex) =>
    validateClaim(adapterIdValue, fragmentIndex, claimIndex, claim)
  );
  const diagnostics = diagnosticsValue.map((diagnostic, diagnosticIndex) =>
    validateDiagnostic(
      adapterIdValue,
      fragmentIndex,
      diagnosticIndex,
      diagnostic
    )
  );

  return {
    adapterId: adapterIdValue,
    fragment: { claims, diagnostics }
  };
}

function validateClaim(
  adapterId: string,
  fragmentIndex: number,
  claimIndex: number,
  value: unknown
): SurfaceClaim {
  const basePath = `$.fragments[${fragmentIndex}].fragment.claims[${claimIndex}]`;
  let result: ReturnType<typeof SurfaceClaimSchema.safeParse>;
  try {
    result = SurfaceClaimSchema.safeParse(value);
  } catch {
    throw mergeError(adapterId, "INVALID_CLAIM", basePath);
  }
  if (!result.success) {
    const issue = result.error.issues[0];
    throw mergeError(
      adapterId,
      "INVALID_CLAIM",
      issue === undefined ? basePath : appendSafePath(basePath, issue.path)
    );
  }

  const claim = result.data;
  if (claim.provenance !== "declared" && claim.provenance !== "inferred") {
    throw mergeError(
      adapterId,
      "STATIC_PROVENANCE_REQUIRED",
      `${basePath}.provenance`
    );
  }
  if (claim.source.adapterId !== adapterId) {
    throw mergeError(
      adapterId,
      "SOURCE_ADAPTER_MISMATCH",
      `${basePath}.source.adapterId`
    );
  }
  return claim;
}

function validateDiagnostic(
  adapterId: string,
  fragmentIndex: number,
  diagnosticIndex: number,
  value: unknown
): AdapterDiscoveryDiagnostic {
  const path = `$.fragments[${fragmentIndex}].fragment.diagnostics[${diagnosticIndex}]`;
  if (!isStrictRecord(value, DISCOVERY_DIAGNOSTIC_KEYS)) {
    throw mergeError(adapterId, "INVALID_DIAGNOSTIC", path);
  }

  const classification = dataProperty(value, "classification");
  const code = dataProperty(value, "code");
  const message = dataProperty(value, "message");
  const severity = dataProperty(value, "severity");
  const sourcePath = dataProperty(value, "sourcePath");
  if (classification !== "discovery") {
    throw mergeError(
      adapterId,
      "INVALID_DIAGNOSTIC",
      `${path}.classification`
    );
  }
  if (code !== "ADAPTER_DISCOVERY_WARNING") {
    throw mergeError(adapterId, "INVALID_DIAGNOSTIC", `${path}.code`);
  }
  if (typeof message !== "string" || message.length === 0) {
    throw mergeError(adapterId, "INVALID_DIAGNOSTIC", `${path}.message`);
  }
  if (severity !== "info" && severity !== "warning" && severity !== "error") {
    throw mergeError(adapterId, "INVALID_DIAGNOSTIC", `${path}.severity`);
  }
  if (typeof sourcePath !== "string" || sourcePath.length === 0) {
    throw mergeError(adapterId, "INVALID_DIAGNOSTIC", `${path}.sourcePath`);
  }

  return { classification, code, message, severity, sourcePath };
}

function isStrictRecord(
  value: unknown,
  expectedKeys: readonly string[]
): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  let prototype: unknown;
  let symbols: symbol[];
  try {
    prototype = Object.getPrototypeOf(value);
    symbols = Object.getOwnPropertySymbols(value);
  } catch {
    return false;
  }
  if (prototype !== Object.prototype && prototype !== null) {
    return false;
  }
  if (symbols.length > 0) {
    return false;
  }

  let actualKeys: string[];
  try {
    actualKeys = Object.keys(value).sort(compareText);
  } catch {
    return false;
  }
  const sortedExpectedKeys = [...expectedKeys].sort(compareText);
  if (
    actualKeys.length !== sortedExpectedKeys.length ||
    actualKeys.some((key, index) => key !== sortedExpectedKeys[index])
  ) {
    return false;
  }

  return expectedKeys.every((key) => {
    try {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return descriptor !== undefined && "value" in descriptor;
    } catch {
      return false;
    }
  });
}

function dataProperty(record: Record<string, unknown>, key: string): unknown {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(record, key);
    return descriptor !== undefined && "value" in descriptor
      ? descriptor.value
      : undefined;
  } catch {
    return undefined;
  }
}

function appendSafePath(basePath: string, path: readonly PropertyKey[]): string {
  let formatted = basePath;
  for (const segment of path) {
    if (typeof segment === "number") {
      formatted += `[${segment}]`;
    } else if (
      typeof segment === "string" &&
      /^[A-Za-z_$][A-Za-z\d_$]*$/u.test(segment)
    ) {
      formatted += `.${segment}`;
    } else {
      return formatted;
    }
  }
  return formatted;
}

function surfaceClaimFingerprint(claim: SurfaceClaim): string {
  return stableJson({
    ...claim,
    relatedSurfaceIds: [...claim.relatedSurfaceIds].sort(compareText),
    source: {
      ...claim.source,
      evidence: [...claim.source.evidence].sort((left, right) =>
        compareText(stableJson(left), stableJson(right))
      )
    }
  });
}

function mergeError(
  adapterId: string,
  reason: SurfaceMergeErrorReason,
  path: string
): SurfaceMergeError {
  return new SurfaceMergeError(adapterId, reason, path);
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
