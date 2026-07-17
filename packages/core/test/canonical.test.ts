import { describe, expect, expectTypeOf, it } from "vitest";

import {
  CanonicalJsonError,
  asActionId,
  asCheckpointId,
  asEdgeId,
  asFindingId,
  asFindingOccurrenceId,
  asFindingSignature,
  asFlowOccurrenceId,
  asFlowSignature,
  asInputSignature,
  asMutationSignature,
  asResidualId,
  asRunId,
  asSeedId,
  asStateId,
  canonicalHash,
  isActionId,
  isFindingId,
  isFindingSignature,
  isPrefixedDigest,
  isStateId,
  prefixDigest,
  sha256,
  stableJson,
  type ActionId,
  type FindingId,
  type FindingSignature,
  type StateId
} from "../src/canonical.js";

describe("stableJson", () => {
  it("sorts object keys recursively while preserving array order", () => {
    const value = {
      beta: 2,
      alpha: {
        zulu: true,
        items: [3, { beta: null, alpha: "value" }]
      }
    };

    expect(stableJson(value)).toBe(
      '{"alpha":{"items":[3,{"alpha":"value","beta":null}],"zulu":true},"beta":2}'
    );
  });

  it("produces the same hash when property insertion order changes", () => {
    const first = {
      route: "/projects/42",
      actor: "buyer",
      context: { tenant: "acme", flags: ["new-checkout"] }
    };
    const reordered = {
      context: { flags: ["new-checkout"], tenant: "acme" },
      actor: "buyer",
      route: "/projects/42"
    };

    expect(canonicalHash(first)).toBe(canonicalHash(reordered));
  });

  it("changes the hash when JSON semantics change", () => {
    const baseline = canonicalHash({ route: "/projects/42", steps: ["a", "b"] });

    expect(canonicalHash({ route: "/projects/43", steps: ["a", "b"] })).not.toBe(
      baseline
    );
    expect(canonicalHash({ route: "/projects/42", steps: ["b", "a"] })).not.toBe(
      baseline
    );
  });

  it("allows repeated references but rejects cycles", () => {
    const shared = { status: "ready" };
    expect(stableJson({ first: shared, second: shared })).toBe(
      '{"first":{"status":"ready"},"second":{"status":"ready"}}'
    );

    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;

    expect(() => stableJson(cyclic)).toThrowError(
      expect.objectContaining({ code: "CANONICAL_JSON_CYCLE", path: '$["self"]' })
    );
  });

  it.each([
    [Number.NaN, "CANONICAL_JSON_NON_FINITE_NUMBER"],
    [Number.POSITIVE_INFINITY, "CANONICAL_JSON_NON_FINITE_NUMBER"],
    [undefined, "CANONICAL_JSON_UNSUPPORTED_TYPE"],
    [1n, "CANONICAL_JSON_UNSUPPORTED_TYPE"],
    [new Date("2026-01-01T00:00:00.000Z"), "CANONICAL_JSON_NON_PLAIN_OBJECT"]
  ] as const)("rejects unsupported value %# deterministically", (value, code) => {
    expect(() => stableJson(value)).toThrowError(
      expect.objectContaining({ code, path: "$" })
    );
  });

  it("rejects accessor properties instead of invoking nondeterministic code", () => {
    const value = Object.defineProperty({}, "token", {
      enumerable: true,
      get: () => "secret"
    });

    expect(() => stableJson(value)).toThrowError(
      expect.objectContaining({
        code: "CANONICAL_JSON_ACCESSOR_PROPERTY",
        path: '$["token"]'
      })
    );
  });

  it("exposes a typed, machine-classifiable error", () => {
    try {
      stableJson(Symbol("unsupported"));
      throw new Error("expected stableJson to reject a symbol");
    } catch (error) {
      expect(error).toBeInstanceOf(CanonicalJsonError);
      expect(error).toMatchObject({
        code: "CANONICAL_JSON_UNSUPPORTED_TYPE",
        path: "$"
      });
    }
  });
});

describe("SHA-256 identifiers", () => {
  it("matches the standard SHA-256 test vector", () => {
    expect(sha256("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
  });

  it("validates and distinguishes useful branded identifier types", () => {
    const digest = sha256("evidence");
    const stateId = asStateId(digest);
    const actionId = asActionId(digest);
    const findingId = asFindingId(digest);
    const findingSignature = asFindingSignature(digest);

    expect(stateId).toBe(`state_${digest}`);
    expect(actionId).toBe(`action_${digest}`);
    expect(findingId).toBe(`finding-occ_${digest}`);
    expect(findingSignature).toBe(`finding_${digest}`);
    expectTypeOf(stateId).toEqualTypeOf<StateId>();
    expectTypeOf(actionId).toEqualTypeOf<ActionId>();
    expectTypeOf(findingId).toEqualTypeOf<FindingId>();
    expectTypeOf(findingSignature).toEqualTypeOf<FindingSignature>();
    expectTypeOf(findingId).not.toEqualTypeOf<FindingSignature>();
    expectTypeOf(stateId).not.toEqualTypeOf<ActionId>();
  });

  it.each([
    ["run", asRunId],
    ["seed", asSeedId],
    ["state", asStateId],
    ["edge", asEdgeId],
    ["action", asActionId],
    ["input", asInputSignature],
    ["mutation", asMutationSignature],
    ["finding", asFindingSignature],
    ["finding-occ", asFindingOccurrenceId],
    ["flow", asFlowSignature],
    ["flow-occ", asFlowOccurrenceId],
    ["checkpoint", asCheckpointId],
    ["residual", asResidualId]
  ] as const)("uses the persisted %s_ contract prefix", (prefix, createId) => {
    const digest = sha256(prefix);
    expect(createId(digest)).toBe(`${prefix}_${digest}`);
  });

  it("validates only the correctly prefixed persisted identifier form", () => {
    const digest = sha256("state");
    const stateId = asStateId(digest);

    expect(isStateId(stateId)).toBe(true);
    expect(isStateId(digest)).toBe(false);
    expect(isStateId(`action_${digest}`)).toBe(false);
    expect(isActionId(asActionId(digest))).toBe(true);
    expect(isFindingId(asFindingId(digest))).toBe(true);
    expect(isFindingSignature(asFindingSignature(digest))).toBe(true);
    expect(isFindingId(asFindingSignature(digest))).toBe(false);
    expect(() => asStateId(stateId)).toThrowError(/64 lowercase hexadecimal/);
  });

  it("offers generic prefix helpers for future domain identifiers", () => {
    const digest = sha256("future-domain");
    const value = prefixDigest("surface", digest);

    expect(value).toBe(`surface_${digest}`);
    expect(isPrefixedDigest("surface", value)).toBe(true);
    expect(isPrefixedDigest("surface", digest)).toBe(false);
    expect(isPrefixedDigest("other", value)).toBe(false);
  });

  it.each(["short", "A".repeat(64), "g".repeat(64)])(
    "rejects non-canonical digest %s",
    (digest) => {
      expect(() => asStateId(digest)).toThrowError(/64 lowercase hexadecimal/);
    }
  );
});
