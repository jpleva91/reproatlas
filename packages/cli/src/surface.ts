import { resolve } from "node:path";

import {
  mergeSurfaceFragments,
  runAdapterConformance,
  SurfaceMergeError,
  type CapabilityAdapter,
  type SurfaceFragmentEnvelope,
  type SurfaceFragment,
  type SurfaceMergeResult
} from "@reproatlas/adapter-sdk";
import { asRunId, canonicalHash } from "@reproatlas/core";

import {
  createConfigStartAdapter,
  createReadOnlyDiscoveryContext
} from "./adapters.js";
import { loadProjectConfig } from "./doctor.js";
import {
  CliInfrastructureError,
  type CliDependencies
} from "./runtime.js";

export interface SurfaceOptions {
  readonly root: string;
}

export async function discoverProjectSurface(
  options: SurfaceOptions,
  dependencies: CliDependencies
): Promise<SurfaceMergeResult> {
  const root = resolve(options.root);
  const config = await loadProjectConfig(root);
  const adapters = adapterRegistry(
    createConfigStartAdapter(config),
    dependencies.availableAdapters ?? []
  );
  const context = await createReadOnlyDiscoveryContext(
    root,
    new AbortController().signal
  );
  const fragments: SurfaceFragmentEnvelope[] = [];

  for (const adapterId of [...config.adapters].sort(compareText)) {
    const adapter = adapters.get(adapterId);
    if (adapter === undefined) {
      throw adapterError(
        "ADAPTER_UNAVAILABLE",
        adapterId,
        "The configured adapter is not available in this CLI build."
      );
    }

    let result: Awaited<ReturnType<typeof runAdapterConformance>>;
    try {
      result = await runAdapterConformance(
        adapter,
        context,
        dependencies.adapterTimeoutMs === undefined
          ? {}
          : { timeoutMs: dependencies.adapterTimeoutMs }
      );
    } catch {
      throw adapterError(
        "ADAPTER_CONFORMANCE_ERROR",
        adapterId,
        "The configured adapter returned an invalid static fragment."
      );
    }

    if (!result.ok) {
      const failure = result.diagnostics[0];
      throw adapterError(
        failure.code,
        result.adapterId,
        "The configured adapter failed during static discovery."
      );
    }
    fragments.push({
      adapterId: result.adapterId,
      fragment: sanitizeAdapterFragment(result.fragment)
    });
  }

  const orderedFragments = [...fragments].sort((left, right) =>
    compareText(left.adapterId, right.adapterId)
  );
  const runId = asRunId(
    canonicalHash({
      artifactType: "surface-discovery-input",
      fragments: orderedFragments
    })
  );
  try {
    return mergeSurfaceFragments({ fragments: orderedFragments, runId });
  } catch (error) {
    if (error instanceof SurfaceMergeError) {
      throw adapterError(
        error.code,
        error.adapterId,
        "Static adapter fragments could not be reconciled safely."
      );
    }
    throw error;
  }
}

function sanitizeAdapterFragment(fragment: SurfaceFragment): SurfaceFragment {
  return Object.freeze({
    claims: fragment.claims,
    diagnostics: Object.freeze(
      fragment.diagnostics.map((diagnostic) =>
        Object.freeze({
          classification: diagnostic.classification,
          code: diagnostic.code,
          message: "Adapter reported a static discovery warning.",
          severity: diagnostic.severity,
          sourcePath: "$.discover"
        })
      )
    )
  });
}

function adapterRegistry(
  configStart: CapabilityAdapter,
  availableAdapters: readonly CapabilityAdapter[]
): ReadonlyMap<string, CapabilityAdapter> {
  const adapters = new Map<string, CapabilityAdapter>();
  for (const adapter of [...availableAdapters].sort((left, right) =>
    compareText(left.id, right.id)
  )) {
    if (adapters.has(adapter.id) || adapter.id === configStart.id) {
      throw adapterError(
        "ADAPTER_REGISTRY_DUPLICATE",
        adapter.id,
        "The runtime adapter registry contains a duplicate identifier."
      );
    }
    adapters.set(adapter.id, adapter);
  }
  adapters.set(configStart.id, configStart);
  return adapters;
}

function adapterError(
  code: string,
  adapterId: string,
  message: string
): CliInfrastructureError {
  return new CliInfrastructureError(code, message, adapterId);
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
