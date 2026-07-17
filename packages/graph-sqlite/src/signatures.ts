import { FindingSignatureSchema } from "@reproatlas/contracts";
import {
  asFindingSignature,
  sha256,
  stableJson,
  type FindingSignature
} from "@reproatlas/core";

export const RESUME_VALIDATION_ERROR_CODE = "RESUME_VALIDATION" as const;

export class ResumeValidationError extends TypeError {
  readonly code = RESUME_VALIDATION_ERROR_CODE;

  constructor(readonly path: string, detail: string) {
    super(`Invalid resume input at ${path}: ${detail}`);
    this.name = "ResumeValidationError";
  }
}

export interface FindingSignatureParts {
  readonly actorId: string | null;
  readonly oracleId: string;
  readonly messageSignature: string;
  readonly route: string | null;
}

function requireRecord(input: unknown): Record<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ResumeValidationError("$", "expected an object");
  }
  const prototype: unknown = Object.getPrototypeOf(input);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new ResumeValidationError("$", "expected a plain object");
  }
  return input as Record<string, unknown>;
}

function requireExactKeys(
  input: Record<string, unknown>,
  expected: readonly string[]
): void {
  const expectedKeys = new Set(expected);
  const unexpected = Object.keys(input).find((key) => !expectedKeys.has(key));
  if (unexpected !== undefined) {
    throw new ResumeValidationError(
      "$[*]",
      "unexpected property"
    );
  }
  const missing = expected.find((key) => !(key in input));
  if (missing !== undefined) {
    throw new ResumeValidationError(
      `$[${JSON.stringify(missing)}]`,
      "required property is missing"
    );
  }
}

function nonEmptyString(value: unknown, path: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new ResumeValidationError(path, "expected a non-empty string");
  }
  return value;
}

function parseFindingSignatureParts(input: unknown): FindingSignatureParts {
  const record = requireRecord(input);
  requireExactKeys(record, ["actorId", "oracleId", "messageSignature", "route"]);
  const actorId = record.actorId;
  if (
    actorId !== null &&
    (typeof actorId !== "string" || actorId.length === 0)
  ) {
    throw new ResumeValidationError(
      '$["actorId"]',
      "expected a non-empty string or null"
    );
  }
  const route = record.route;
  if (route !== null && (typeof route !== "string" || route.length === 0)) {
    throw new ResumeValidationError(
      '$["route"]',
      "expected a non-empty string or null"
    );
  }
  return {
    actorId,
    oracleId: nonEmptyString(record.oracleId, '$["oracleId"]'),
    messageSignature: nonEmptyString(
      record.messageSignature,
      '$["messageSignature"]'
    ),
    route
  };
}

/** Derive the cross-occurrence finding identity from its default dedup tuple. */
export function createFindingSignature(
  input: FindingSignatureParts
): FindingSignature {
  const parts = parseFindingSignatureParts(input);
  const signature = asFindingSignature(sha256(stableJson(parts)));
  FindingSignatureSchema.parse(signature);
  return signature;
}

export const computeFindingSignature = createFindingSignature;
