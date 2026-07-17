import { describe, expect, it } from "vitest";

import type { SurfaceClaim } from "@reproatlas/contracts";

import {
  ADAPTER_CONFORMANCE_ERROR_CODE,
  AdapterConformanceError,
  type CapabilityAdapter,
  type DiscoveryContext,
  runAdapterConformance
} from "../src/index.js";

const SECRET_CANARY = "adapter-secret-canary-do-not-echo";
const FAKE_ADAPTER_ID = "fake.routes";

const routeClaim: SurfaceClaim = {
  surfaceId: `surface_${"a".repeat(64)}`,
  kind: "route",
  key: "GET /orders/:orderId",
  provenance: "declared",
  confidence: 1,
  source: {
    adapterId: FAKE_ADAPTER_ID,
    file: "src/routes.ts",
    line: 7,
    evidence: []
  },
  relatedSurfaceIds: [],
  attributes: {
    path: "/orders/:orderId"
  }
};

const discoveryContext: DiscoveryContext = {
  workspaceRoot: "/fixture",
  signal: new AbortController().signal,
  sources: {
    async listFiles() {
      return ["src/routes.ts"];
    },
    async readTextFile(relativePath) {
      return relativePath === "src/routes.ts" ? "export const routes = [];" : "";
    }
  }
};

describe("adapter conformance", () => {
  it("accepts a deterministic static fake adapter", async () => {
    const adapter: CapabilityAdapter = {
      id: FAKE_ADAPTER_ID,
      capabilities: ["route"],
      async discover(context) {
        const files = await context.sources.listFiles();
        return {
          claims: [routeClaim],
          diagnostics: [
            {
              classification: "discovery",
              code: "ADAPTER_DISCOVERY_WARNING",
              message: `Inspected ${files.length} source file.`,
              severity: "warning",
              sourcePath: "$.sources"
            }
          ]
        };
      }
    };

    const first = await runAdapterConformance(adapter, discoveryContext);
    const second = await runAdapterConformance(adapter, discoveryContext);

    expect(first).toEqual(second);
    expect(first).toMatchObject({
      adapterId: FAKE_ADAPTER_ID,
      capabilities: ["route"],
      fragment: {
        claims: [routeClaim]
      },
      ok: true
    });
  });

  it("accepts workspace inventory claims from workspace-capable adapters", async () => {
    const workspaceClaim = {
      ...routeClaim,
      kind: "workspace",
      key: "fixture",
      attributes: { projectCount: 1 }
    };
    const adapter: CapabilityAdapter<unknown> = {
      id: FAKE_ADAPTER_ID,
      capabilities: ["workspace"],
      async discover() {
        return { claims: [workspaceClaim], diagnostics: [] };
      }
    };

    const result = await runAdapterConformance(adapter, discoveryContext);

    expect(result).toMatchObject({
      fragment: { claims: [{ kind: "workspace", key: "fixture" }] },
      ok: true
    });
  });

  it("rejects unknown fragment fields strictly without echoing their value", async () => {
    const adapter = fakeAdapter(async () => ({
      claims: [routeClaim],
      diagnostics: [],
      unexpected: SECRET_CANARY
    }));

    const error = await captureError(
      runAdapterConformance(adapter, discoveryContext)
    );

    expect(error).toBeInstanceOf(AdapterConformanceError);
    expect(error).toMatchObject({
      adapterId: FAKE_ADAPTER_ID,
      code: ADAPTER_CONFORMANCE_ERROR_CODE,
      path: "$",
      reason: "INVALID_FRAGMENT"
    });
    expect(errorText(error)).not.toContain(SECRET_CANARY);
  });

  it("reports the precise malformed claim source path", async () => {
    const malformedClaim = structuredClone(routeClaim) as unknown as Record<
      string,
      unknown
    >;
    const source = malformedClaim.source as Record<string, unknown>;
    delete source.adapterId;
    const adapter = fakeAdapter(async () => ({
      claims: [malformedClaim],
      diagnostics: []
    }));

    const error = await captureError(
      runAdapterConformance(adapter, discoveryContext)
    );

    expect(error).toMatchObject({
      adapterId: FAKE_ADAPTER_ID,
      code: ADAPTER_CONFORMANCE_ERROR_CODE,
      path: "$.claims[0].source.adapterId",
      reason: "INVALID_CLAIM"
    });
  });

  it("rejects a mismatched source adapter without echoing its arbitrary value", async () => {
    const mismatchedClaim = structuredClone(routeClaim);
    mismatchedClaim.source.adapterId = SECRET_CANARY;
    const adapter = fakeAdapter(async () => ({
      claims: [mismatchedClaim],
      diagnostics: []
    }));

    const error = await captureError(
      runAdapterConformance(adapter, discoveryContext)
    );

    expect(error).toMatchObject({
      adapterId: FAKE_ADAPTER_ID,
      code: ADAPTER_CONFORMANCE_ERROR_CODE,
      path: "$.claims[0].source.adapterId",
      reason: "SOURCE_ADAPTER_MISMATCH"
    });
    expect(errorText(error)).not.toContain(SECRET_CANARY);
  });

  it("rejects duplicate claims at the later claim identity path", async () => {
    const adapter = fakeAdapter(async () => ({
      claims: [routeClaim, structuredClone(routeClaim)],
      diagnostics: []
    }));

    const error = await captureError(
      runAdapterConformance(adapter, discoveryContext)
    );

    expect(error).toMatchObject({
      adapterId: FAKE_ADAPTER_ID,
      code: ADAPTER_CONFORMANCE_ERROR_CODE,
      path: "$.claims[1].surfaceId",
      reason: "DUPLICATE_CLAIM"
    });
  });

  it("rejects runtime provenance from a static discovery adapter", async () => {
    const observedClaim = structuredClone(routeClaim);
    observedClaim.provenance = "observed";
    const adapter = fakeAdapter(async () => ({
      claims: [observedClaim],
      diagnostics: []
    }));

    const error = await captureError(
      runAdapterConformance(adapter, discoveryContext)
    );

    expect(error).toMatchObject({
      path: "$.claims[0].provenance",
      reason: "STATIC_PROVENANCE_REQUIRED"
    });
  });

  it("classifies thrown adapter errors as secret-free infrastructure diagnostics", async () => {
    const adapter = fakeAdapter(async () => {
      throw new Error(SECRET_CANARY);
    });

    const result = await runAdapterConformance(adapter, discoveryContext);

    expect(result).toMatchObject({
      adapterId: FAKE_ADAPTER_ID,
      fragment: null,
      ok: false,
      diagnostics: [
        {
          classification: "infrastructure",
          code: "ADAPTER_EXECUTION_ERROR",
          severity: "error",
          sourcePath: "$.discover"
        }
      ]
    });
    expect(JSON.stringify(result)).not.toContain(SECRET_CANARY);
  });

  it("classifies adapter timeouts as infrastructure diagnostics", async () => {
    const adapter = fakeAdapter(
      () => new Promise(() => undefined)
    );

    const result = await runAdapterConformance(adapter, discoveryContext, {
      timeoutMs: 10
    });

    expect(result).toMatchObject({
      adapterId: FAKE_ADAPTER_ID,
      fragment: null,
      ok: false,
      diagnostics: [
        {
          classification: "infrastructure",
          code: "ADAPTER_EXECUTION_TIMEOUT",
          severity: "error",
          sourcePath: "$.discover"
        }
      ]
    });
  });

  it("rejects unbounded adapter timeouts", async () => {
    const error = await captureError(
      runAdapterConformance(fakeAdapter(async () => undefined), discoveryContext, {
        timeoutMs: 60_001
      })
    );

    expect(error).toMatchObject({
      code: ADAPTER_CONFORMANCE_ERROR_CODE,
      path: "$.options.timeoutMs",
      reason: "INVALID_OPTIONS"
    });
  });
});

function fakeAdapter(
  discover: CapabilityAdapter<unknown>["discover"]
): CapabilityAdapter<unknown> {
  return {
    id: FAKE_ADAPTER_ID,
    capabilities: ["route"],
    discover
  };
}

async function captureError(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (error: unknown) => error
  );
}

function errorText(error: unknown): string {
  if (!(error instanceof Error)) {
    return JSON.stringify(error);
  }

  return JSON.stringify({
    adapterId:
      "adapterId" in error ? (error as { adapterId: unknown }).adapterId : null,
    code: "code" in error ? (error as { code: unknown }).code : null,
    message: error.message,
    path: "path" in error ? (error as { path: unknown }).path : null,
    reason: "reason" in error ? (error as { reason: unknown }).reason : null
  });
}
