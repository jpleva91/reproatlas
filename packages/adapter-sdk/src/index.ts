import type { SurfaceClaim } from "@reproatlas/contracts";
import type { AdapterCapabilityId } from "./conformance.js";

export type AdapterCapability = AdapterCapabilityId;

export const ADAPTER_DIAGNOSTIC_CODES = Object.freeze([
  "ADAPTER_DISCOVERY_WARNING",
  "ADAPTER_EXECUTION_ERROR",
  "ADAPTER_EXECUTION_TIMEOUT"
] as const);

export type AdapterDiagnosticCode =
  (typeof ADAPTER_DIAGNOSTIC_CODES)[number];
export type AdapterDiagnosticClassification =
  | "discovery"
  | "infrastructure";
export type AdapterDiagnosticSeverity = "info" | "warning" | "error";

interface AdapterDiagnosticBase {
  readonly message: string;
  readonly sourcePath: string;
}

export interface AdapterDiscoveryDiagnostic extends AdapterDiagnosticBase {
  readonly classification: "discovery";
  readonly code: "ADAPTER_DISCOVERY_WARNING";
  readonly severity: AdapterDiagnosticSeverity;
}

export interface AdapterInfrastructureDiagnostic extends AdapterDiagnosticBase {
  readonly classification: "infrastructure";
  readonly code: "ADAPTER_EXECUTION_ERROR" | "ADAPTER_EXECUTION_TIMEOUT";
  readonly severity: "error";
}

export type AdapterDiagnostic =
  | AdapterDiscoveryDiagnostic
  | AdapterInfrastructureDiagnostic;

/** Read-only source access intentionally excludes browser and persistence APIs. */
export interface DiscoverySourceAccess {
  listFiles(): Promise<readonly string[]>;
  readTextFile(relativePath: string): Promise<string>;
}

export interface DiscoveryContext {
  readonly signal: AbortSignal;
  readonly sources: DiscoverySourceAccess;
  readonly workspaceRoot: string;
}

/** A static discovery hypothesis fragment; runtime observations belong elsewhere. */
export interface SurfaceFragment {
  readonly claims: readonly SurfaceClaim[];
  readonly diagnostics: readonly AdapterDiscoveryDiagnostic[];
}

export interface CapabilityAdapter<
  TResult = SurfaceFragment
> {
  readonly capabilities: readonly AdapterCapabilityId[];
  readonly id: string;
  discover(context: DiscoveryContext): Promise<TResult>;
}

export interface AdapterConformanceOptions {
  readonly timeoutMs?: number;
}

export interface AdapterConformanceSuccess {
  readonly adapterId: string;
  readonly capabilities: readonly AdapterCapabilityId[];
  readonly diagnostics: readonly AdapterDiagnostic[];
  readonly fragment: SurfaceFragment;
  readonly ok: true;
}

export interface AdapterConformanceInfrastructureFailure {
  readonly adapterId: string;
  readonly capabilities: readonly AdapterCapabilityId[];
  readonly diagnostics: readonly [AdapterInfrastructureDiagnostic];
  readonly fragment: null;
  readonly ok: false;
}

export type AdapterConformanceResult =
  | AdapterConformanceSuccess
  | AdapterConformanceInfrastructureFailure;

export * from "./conformance.js";
export * from "./merge.js";
export * from "./reconcile.js";
