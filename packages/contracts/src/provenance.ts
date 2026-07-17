import { z } from "zod";

export const CLAIM_PROVENANCE_VALUES = Object.freeze([
  "declared",
  "observed",
  "inferred",
  "verified"
] as const);

export type ClaimProvenance = (typeof CLAIM_PROVENANCE_VALUES)[number];

export const ClaimProvenanceSchema = z.enum(CLAIM_PROVENANCE_VALUES);

export class InvalidClaimProvenanceError extends TypeError {
  public readonly code = "INVALID_CLAIM_PROVENANCE" as const;

  public constructor() {
    super(
      "Invalid claim provenance: expected declared, observed, inferred, or verified."
    );
    this.name = "InvalidClaimProvenanceError";
  }
}

export function isClaimProvenance(value: unknown): value is ClaimProvenance {
  return (
    value === "declared" ||
    value === "observed" ||
    value === "inferred" ||
    value === "verified"
  );
}

export function parseClaimProvenance(value: unknown): ClaimProvenance {
  if (!isClaimProvenance(value)) {
    throw new InvalidClaimProvenanceError();
  }

  return value;
}
