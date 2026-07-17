import { SurfaceIrSchema, type SurfaceClaim } from "@reproatlas/contracts";
import { describe, expect, it } from "vitest";

import {
  SURFACE_MERGE_ERROR_CODE,
  SurfaceMergeError,
  mergeSurfaceFragments,
  type SurfaceFragmentEnvelope
} from "../src/merge.js";

const RUN_ID = `run_${"f".repeat(64)}`;
const SECRET_CANARY = "merge-secret-canary-do-not-echo";

const routeClaim: SurfaceClaim = {
  surfaceId: `surface_${"a".repeat(64)}`,
  kind: "route",
  key: "/orders/:orderId",
  provenance: "declared",
  confidence: 1,
  source: {
    adapterId: "adapter-routes",
    file: "src/routes.ts",
    line: 7,
    evidence: []
  },
  relatedSurfaceIds: [],
  attributes: {
    methods: ["GET"],
    path: "/orders/:orderId"
  }
};

const formClaim: SurfaceClaim = {
  surfaceId: `surface_${"b".repeat(64)}`,
  kind: "form",
  key: "order-search",
  provenance: "inferred",
  confidence: 0.8,
  source: {
    adapterId: "adapter-forms",
    file: "src/search-form.ts",
    line: 12,
    evidence: []
  },
  relatedSurfaceIds: [routeClaim.surfaceId],
  attributes: {
    method: "GET"
  }
};

describe("surface fragment merge and reconciliation", () => {
  it("produces identical canonical Surface IR and diagnostics for adapter-order permutations", () => {
    const routes = envelope("adapter-routes", [routeClaim], "routes inspected");
    const forms = envelope("adapter-forms", [formClaim], "forms inspected");

    const first = mergeSurfaceFragments({
      runId: RUN_ID,
      fragments: [routes, forms]
    });
    const permuted = mergeSurfaceFragments({
      fragments: [forms, routes],
      runId: RUN_ID
    });

    expect(JSON.stringify(first)).toBe(JSON.stringify(permuted));
    expect(SurfaceIrSchema.safeParse(first.surfaceIr).success).toBe(true);
    expect(first.surfaceIr.claims.map((claim) => claim.surfaceId)).toEqual([
      formClaim.surfaceId,
      routeClaim.surfaceId
    ]);
    expect(first.surfaceIr.claims.map((claim) => claim.provenance)).toEqual([
      "inferred",
      "declared"
    ]);
    expect(first.surfaceIr.claims.map((claim) => claim.source.adapterId)).toEqual([
      "adapter-forms",
      "adapter-routes"
    ]);
    expect(first.diagnostics).toHaveLength(2);
    expect(
      first.diagnostics.every((diagnostic) =>
        /^diagnostic_[0-9a-f]{64}$/u.test(diagnostic.diagnosticId)
      )
    ).toBe(true);
    expect(first.diagnostics.map((diagnostic) => diagnostic.diagnosticId)).toEqual(
      [...first.diagnostics]
        .map((diagnostic) => diagnostic.diagnosticId)
        .sort()
    );
  });

  it("merges exact duplicate assertions without losing their occurrence evidence", () => {
    const duplicate = structuredClone(routeClaim);

    const result = mergeSurfaceFragments({
      runId: RUN_ID,
      fragments: [
        {
          adapterId: "adapter-routes",
          fragment: {
            claims: [routeClaim, duplicate],
            diagnostics: []
          }
        }
      ]
    });

    expect(result.surfaceIr.claims).toHaveLength(1);
    expect(result.surfaceIr.claims[0]).toEqual(routeClaim);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        adapterIds: ["adapter-routes"],
        claimIds: [routeClaim.surfaceId],
        code: "SURFACE_CLAIM_DUPLICATE_MERGED",
        occurrenceCount: 2,
        severity: "info"
      })
    ]);
  });

  it("keeps corroborating claims separate when source or provenance differs", () => {
    const inferredCorroboration = structuredClone(routeClaim);
    inferredCorroboration.surfaceId = `surface_${"c".repeat(64)}`;
    inferredCorroboration.provenance = "inferred";
    inferredCorroboration.confidence = 0.7;
    inferredCorroboration.source.adapterId = "adapter-framework";
    inferredCorroboration.source.file = "src/framework-routes.ts";

    const result = mergeSurfaceFragments({
      runId: RUN_ID,
      fragments: [
        envelope("adapter-routes", [routeClaim]),
        envelope("adapter-framework", [inferredCorroboration])
      ]
    });

    expect(result.surfaceIr.claims).toHaveLength(2);
    expect(result.surfaceIr.claims.map((claim) => claim.provenance).sort()).toEqual([
      "declared",
      "inferred"
    ]);
    expect(result.surfaceIr.claims.map((claim) => claim.source.adapterId).sort()).toEqual([
      "adapter-framework",
      "adapter-routes"
    ]);
    expect(
      result.diagnostics.some(
        (diagnostic) => diagnostic.code === "SURFACE_CLAIM_CONFLICT"
      )
    ).toBe(false);
  });

  it("preserves conflicting claims and emits stable visible conflict evidence", () => {
    const conflict = structuredClone(routeClaim);
    conflict.surfaceId = `surface_${"d".repeat(64)}`;
    conflict.source.adapterId = "adapter-framework";
    conflict.source.file = "src/framework-routes.ts";
    conflict.attributes.path = "/purchases/:orderId";

    const first = mergeSurfaceFragments({
      runId: RUN_ID,
      fragments: [
        envelope("adapter-routes", [routeClaim]),
        envelope("adapter-framework", [conflict])
      ]
    });
    const permuted = mergeSurfaceFragments({
      fragments: [
        envelope("adapter-framework", [conflict]),
        envelope("adapter-routes", [routeClaim])
      ],
      runId: RUN_ID
    });

    expect(JSON.stringify(first)).toBe(JSON.stringify(permuted));
    expect(first.surfaceIr.claims).toHaveLength(2);
    expect(first.surfaceIr.claims.map((claim) => claim.surfaceId).sort()).toEqual([
      routeClaim.surfaceId,
      conflict.surfaceId
    ]);
    expect(first.diagnostics).toEqual([
      expect.objectContaining({
        adapterIds: ["adapter-framework", "adapter-routes"],
        claimIds: [conflict.surfaceId, routeClaim.surfaceId],
        code: "SURFACE_CLAIM_CONFLICT",
        occurrenceCount: 2,
        severity: "warning"
      })
    ]);
  });

  it("rejects one surface ID reused for different claim content", () => {
    const collision = structuredClone(routeClaim);
    collision.source.adapterId = "adapter-framework";
    collision.source.file = "src/framework-routes.ts";
    collision.attributes.path = "/purchases/:orderId";

    const error = captureError(() =>
      mergeSurfaceFragments({
        runId: RUN_ID,
        fragments: [
          envelope("adapter-routes", [routeClaim]),
          envelope("adapter-framework", [collision])
        ]
      })
    );

    expect(error).toMatchObject({
      adapterId: "adapter-framework",
      code: SURFACE_MERGE_ERROR_CODE,
      path: "$.fragments[1].fragment.claims[0].surfaceId",
      reason: "SURFACE_ID_COLLISION"
    });
  });

  it("rejects malformed claims with the precise source path", () => {
    const malformed = structuredClone(routeClaim) as unknown as Record<
      string,
      unknown
    >;
    const source = malformed.source as Record<string, unknown>;
    delete source.adapterId;

    const error = captureError(() =>
      mergeSurfaceFragments({
        runId: RUN_ID,
        fragments: [
          {
            adapterId: "adapter-routes",
            fragment: { claims: [malformed], diagnostics: [] }
          }
        ]
      })
    );

    expect(error).toBeInstanceOf(SurfaceMergeError);
    expect(error).toMatchObject({
      adapterId: "adapter-routes",
      code: SURFACE_MERGE_ERROR_CODE,
      path: "$.fragments[0].fragment.claims[0].source.adapterId",
      reason: "INVALID_CLAIM"
    });
  });

  it("rejects source-envelope mismatches without echoing arbitrary values", () => {
    const mismatched = structuredClone(routeClaim);
    mismatched.source.adapterId = SECRET_CANARY;

    const error = captureError(() =>
      mergeSurfaceFragments({
        runId: RUN_ID,
        fragments: [envelope("adapter-routes", [mismatched])]
      })
    );

    expect(error).toMatchObject({
      adapterId: "adapter-routes",
      code: SURFACE_MERGE_ERROR_CODE,
      path: "$.fragments[0].fragment.claims[0].source.adapterId",
      reason: "SOURCE_ADAPTER_MISMATCH"
    });
    expect(errorText(error)).not.toContain(SECRET_CANARY);
  });

  it("strictly rejects unknown merge fields without echoing their values", () => {
    const error = captureError(() =>
      mergeSurfaceFragments({
        runId: RUN_ID,
        fragments: [],
        unexpected: SECRET_CANARY
      })
    );

    expect(error).toMatchObject({
      adapterId: "<merge>",
      code: SURFACE_MERGE_ERROR_CODE,
      path: "$",
      reason: "INVALID_INPUT"
    });
    expect(errorText(error)).not.toContain(SECRET_CANARY);
  });
});

function envelope(
  adapterId: string,
  claims: readonly SurfaceClaim[],
  warning?: string
): SurfaceFragmentEnvelope {
  return {
    adapterId,
    fragment: {
      claims,
      diagnostics:
        warning === undefined
          ? []
          : [
              {
                classification: "discovery",
                code: "ADAPTER_DISCOVERY_WARNING",
                message: warning,
                severity: "warning",
                sourcePath: "$.sources"
              }
            ]
    }
  };
}

function captureError(operation: () => unknown): unknown {
  try {
    operation();
    return null;
  } catch (error) {
    return error;
  }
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
