import { describe, expect, it } from "vitest";

import {
  CLAIM_PROVENANCE_VALUES,
  CURRENT_SCHEMA_VERSION,
  InvalidClaimProvenanceError,
  InvalidSchemaVersionError,
  isClaimProvenance,
  isSchemaVersion,
  parseClaimProvenance,
  parseSchemaVersion
} from "../src/index.js";

function jsonRoundTrip(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value)) as unknown;
}

describe("schema version", () => {
  it("round-trips the current persisted schema version", () => {
    expect(parseSchemaVersion(jsonRoundTrip(CURRENT_SCHEMA_VERSION))).toBe(
      CURRENT_SCHEMA_VERSION
    );
    expect(isSchemaVersion(CURRENT_SCHEMA_VERSION)).toBe(true);
  });

  it.each([0, 2, "1", null, undefined, {}, []])(
    "rejects unsupported value %# with a deterministic error",
    (value) => {
      expect(() => parseSchemaVersion(value)).toThrowError(
        expect.objectContaining({
          code: "INVALID_SCHEMA_VERSION",
          message: "Invalid schema version: expected 1.",
          name: "InvalidSchemaVersionError"
        })
      );
      expect(isSchemaVersion(value)).toBe(false);
    }
  );
});

describe("claim provenance", () => {
  it("publishes and round-trips every supported provenance value", () => {
    expect(CLAIM_PROVENANCE_VALUES).toEqual([
      "declared",
      "observed",
      "inferred",
      "verified"
    ]);

    for (const provenance of CLAIM_PROVENANCE_VALUES) {
      expect(parseClaimProvenance(jsonRoundTrip(provenance))).toBe(provenance);
      expect(isClaimProvenance(provenance)).toBe(true);
    }
  });

  it.each(["", "reported", "VERIFIED", null, undefined, 1, {}, []])(
    "rejects unsupported value %# with a deterministic error",
    (value) => {
      expect(() => parseClaimProvenance(value)).toThrowError(
        expect.objectContaining({
          code: "INVALID_CLAIM_PROVENANCE",
          message:
            "Invalid claim provenance: expected declared, observed, inferred, or verified.",
          name: "InvalidClaimProvenanceError"
        })
      );
      expect(isClaimProvenance(value)).toBe(false);
    }
  );
});

describe("public error types", () => {
  it("exports stable validation error constructors", () => {
    expect(InvalidSchemaVersionError).toBeTypeOf("function");
    expect(InvalidClaimProvenanceError).toBeTypeOf("function");
  });
});
