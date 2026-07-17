import type { SurfaceClaim } from "@reproatlas/contracts";
import { sha256, stableJson } from "@reproatlas/core";

import type { AdapterDiscoveryDiagnostic } from "./index.js";

export const SURFACE_RECONCILIATION_DIAGNOSTIC_CODES = Object.freeze([
  "SURFACE_CLAIM_DUPLICATE_MERGED",
  "SURFACE_CLAIM_CONFLICT"
] as const);

export type SurfaceReconciliationDiagnosticCode =
  (typeof SURFACE_RECONCILIATION_DIAGNOSTIC_CODES)[number];

export interface SurfaceClaimDiagnosticContext {
  readonly adapterId: string;
  readonly confidence: number;
  readonly provenance: SurfaceClaim["provenance"];
  readonly sourcePath: string | null;
  readonly surfaceId: string;
}

interface SurfaceMergeDiagnosticBase {
  readonly adapterIds: readonly string[];
  readonly claimIds: readonly string[];
  readonly diagnosticId: string;
  readonly message: string;
  readonly occurrenceCount: number;
  readonly severity: "info" | "warning" | "error";
  readonly sourcePaths: readonly string[];
}

export interface SurfaceDiscoveryMergeDiagnostic
  extends SurfaceMergeDiagnosticBase {
  readonly classification: "discovery";
  readonly code: "ADAPTER_DISCOVERY_WARNING";
  readonly claimContexts: readonly [];
}

export interface SurfaceReconciliationDiagnostic
  extends SurfaceMergeDiagnosticBase {
  readonly classification: "reconciliation";
  readonly claimContexts: readonly SurfaceClaimDiagnosticContext[];
  readonly code: SurfaceReconciliationDiagnosticCode;
}

export type SurfaceMergeDiagnostic =
  | SurfaceDiscoveryMergeDiagnostic
  | SurfaceReconciliationDiagnostic;

export interface AdapterDiagnosticOccurrence {
  readonly adapterId: string;
  readonly diagnostic: AdapterDiscoveryDiagnostic;
}

export interface ReconcileSurfaceClaimsInput {
  readonly adapterDiagnostics: readonly AdapterDiagnosticOccurrence[];
  readonly claims: readonly SurfaceClaim[];
}

export interface ReconcileSurfaceClaimsResult {
  readonly claims: readonly SurfaceClaim[];
  readonly diagnostics: readonly SurfaceMergeDiagnostic[];
}

interface ClaimOccurrenceGroup {
  readonly claim: SurfaceClaim;
  readonly occurrences: number;
}

type DiagnosticPayload = Omit<SurfaceMergeDiagnostic, "diagnosticId">;

/**
 * Reconciles already-validated static claims without elevating any hypothesis.
 * Exact repeated assertions collapse; corroboration and conflicts remain visible.
 */
export function reconcileSurfaceClaims(
  input: ReconcileSurfaceClaimsInput
): ReconcileSurfaceClaimsResult {
  const exactGroups = groupExactClaims(input.claims);
  const claims = exactGroups
    .map((group) => group.claim)
    .sort(compareClaims);
  const diagnostics: SurfaceMergeDiagnostic[] = [
    ...duplicateDiagnostics(exactGroups),
    ...conflictDiagnostics(exactGroups),
    ...discoveryDiagnostics(input.adapterDiagnostics)
  ].sort((left, right) => compareText(left.diagnosticId, right.diagnosticId));

  return Object.freeze({
    claims: Object.freeze(claims),
    diagnostics: Object.freeze(diagnostics)
  });
}

function groupExactClaims(
  inputClaims: readonly SurfaceClaim[]
): ClaimOccurrenceGroup[] {
  const groups = new Map<
    string,
    { claim: SurfaceClaim; occurrences: number }
  >();

  for (const inputClaim of inputClaims) {
    const claim = canonicalClaim(inputClaim);
    const fingerprint = stableJson(claim);
    const existing = groups.get(fingerprint);
    if (existing === undefined) {
      groups.set(fingerprint, { claim, occurrences: 1 });
    } else {
      existing.occurrences += 1;
    }
  }

  return [...groups.values()]
    .map(({ claim, occurrences }) => ({ claim, occurrences }))
    .sort((left, right) => compareClaims(left.claim, right.claim));
}

function duplicateDiagnostics(
  groups: readonly ClaimOccurrenceGroup[]
): SurfaceReconciliationDiagnostic[] {
  return groups
    .filter((group) => group.occurrences > 1)
    .map((group) => {
      const context = claimContext(group.claim);
      return withDiagnosticId({
        adapterIds: [group.claim.source.adapterId],
        claimContexts: [context],
        claimIds: [group.claim.surfaceId],
        classification: "reconciliation",
        code: "SURFACE_CLAIM_DUPLICATE_MERGED",
        message:
          "Repeated identical static surface assertions were merged without changing their claim.",
        occurrenceCount: group.occurrences,
        severity: "info",
        sourcePaths: sourcePaths([group.claim])
      });
    });
}

function conflictDiagnostics(
  groups: readonly ClaimOccurrenceGroup[]
): SurfaceReconciliationDiagnostic[] {
  const identityGroups = new Map<string, ClaimOccurrenceGroup[]>();

  for (const group of groups) {
    const identity = stableJson([group.claim.kind, group.claim.key]);
    const existing = identityGroups.get(identity);
    if (existing === undefined) {
      identityGroups.set(identity, [group]);
    } else {
      existing.push(group);
    }
  }

  const diagnostics: SurfaceReconciliationDiagnostic[] = [];
  for (const identity of [...identityGroups.keys()].sort(compareText)) {
    const identityClaims = identityGroups.get(identity) ?? [];
    const semanticFingerprints = new Set(
      identityClaims.map((group) => semanticFingerprint(group.claim))
    );
    if (semanticFingerprints.size <= 1) {
      continue;
    }

    const orderedGroups = [...identityClaims].sort((left, right) =>
      compareClaims(left.claim, right.claim)
    );
    const orderedClaims = orderedGroups.map((group) => group.claim);
    diagnostics.push(
      withDiagnosticId({
        adapterIds: uniqueSorted(
          orderedClaims.map((claim) => claim.source.adapterId)
        ),
        claimContexts: orderedClaims.map(claimContext),
        claimIds: orderedClaims.map((claim) => claim.surfaceId),
        classification: "reconciliation",
        code: "SURFACE_CLAIM_CONFLICT",
        message:
          "Static adapters emitted conflicting assertions for the same surface identity; all claims were preserved.",
        occurrenceCount: orderedGroups.reduce(
          (total, group) => total + group.occurrences,
          0
        ),
        severity: "warning",
        sourcePaths: sourcePaths(orderedClaims)
      })
    );
  }

  return diagnostics;
}

function discoveryDiagnostics(
  occurrences: readonly AdapterDiagnosticOccurrence[]
): SurfaceDiscoveryMergeDiagnostic[] {
  const groups = new Map<
    string,
    { occurrence: AdapterDiagnosticOccurrence; occurrences: number }
  >();

  for (const occurrence of occurrences) {
    const key = stableJson({
      adapterId: occurrence.adapterId,
      diagnostic: occurrence.diagnostic
    });
    const existing = groups.get(key);
    if (existing === undefined) {
      groups.set(key, { occurrence, occurrences: 1 });
    } else {
      existing.occurrences += 1;
    }
  }

  return [...groups.values()].map(({ occurrence, occurrences: count }) =>
    withDiagnosticId({
      adapterIds: [occurrence.adapterId],
      claimContexts: [],
      claimIds: [],
      classification: "discovery",
      code: "ADAPTER_DISCOVERY_WARNING",
      message: occurrence.diagnostic.message,
      occurrenceCount: count,
      severity: occurrence.diagnostic.severity,
      sourcePaths: [occurrence.diagnostic.sourcePath]
    })
  );
}

function semanticFingerprint(claim: SurfaceClaim): string {
  return stableJson({
    attributes: claim.attributes,
    key: claim.key,
    kind: claim.kind,
    relatedSurfaceIds: claim.relatedSurfaceIds
  });
}

function canonicalClaim(claim: SurfaceClaim): SurfaceClaim {
  const source: SurfaceClaim["source"] = {
    adapterId: claim.source.adapterId,
    ...(claim.source.file === undefined ? {} : { file: claim.source.file }),
    ...(claim.source.line === undefined ? {} : { line: claim.source.line }),
    evidence: [...claim.source.evidence]
      .map((reference) => ({ ...reference }))
      .sort((left, right) =>
        compareText(stableJson(left), stableJson(right))
      )
  };
  const attributes: SurfaceClaim["attributes"] = {};
  for (const key of Object.keys(claim.attributes).sort(compareText)) {
    const value = claim.attributes[key];
    if (value !== undefined) {
      attributes[key] = Array.isArray(value) ? [...value] : value;
    }
  }

  return {
    surfaceId: claim.surfaceId,
    kind: claim.kind,
    key: claim.key,
    provenance: claim.provenance,
    confidence: claim.confidence,
    source,
    relatedSurfaceIds: [...claim.relatedSurfaceIds].sort(compareText),
    attributes
  };
}

function claimContext(claim: SurfaceClaim): SurfaceClaimDiagnosticContext {
  return {
    adapterId: claim.source.adapterId,
    confidence: claim.confidence,
    provenance: claim.provenance,
    sourcePath: claim.source.file ?? null,
    surfaceId: claim.surfaceId
  };
}

function sourcePaths(claims: readonly SurfaceClaim[]): string[] {
  return uniqueSorted(
    claims.flatMap((claim) =>
      claim.source.file === undefined ? [] : [claim.source.file]
    )
  );
}

function compareClaims(left: SurfaceClaim, right: SurfaceClaim): number {
  const leftParts = [
    left.kind,
    left.key,
    left.source.adapterId,
    left.provenance,
    left.source.file ?? "",
    String(left.source.line ?? 0),
    left.surfaceId,
    stableJson(left)
  ];
  const rightParts = [
    right.kind,
    right.key,
    right.source.adapterId,
    right.provenance,
    right.source.file ?? "",
    String(right.source.line ?? 0),
    right.surfaceId,
    stableJson(right)
  ];

  for (const [index, leftPart] of leftParts.entries()) {
    const comparison = compareText(leftPart, rightParts[index] ?? "");
    if (comparison !== 0) {
      return comparison;
    }
  }
  return 0;
}

function withDiagnosticId<TPayload extends DiagnosticPayload>(
  payload: TPayload
): TPayload & { readonly diagnosticId: string } {
  return {
    diagnosticId: `diagnostic_${sha256(stableJson(payload))}`,
    ...payload
  };
}

function uniqueSorted(values: readonly string[]): string[] {
  return [...new Set(values)].sort(compareText);
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
