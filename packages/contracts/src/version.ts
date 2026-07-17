import { z } from "zod";

export const CURRENT_SCHEMA_VERSION = 1 as const;

export type SchemaVersion = typeof CURRENT_SCHEMA_VERSION;

export const SchemaVersionSchema = z.literal(CURRENT_SCHEMA_VERSION);

export class InvalidSchemaVersionError extends TypeError {
  public readonly code = "INVALID_SCHEMA_VERSION" as const;

  public constructor() {
    super(`Invalid schema version: expected ${CURRENT_SCHEMA_VERSION}.`);
    this.name = "InvalidSchemaVersionError";
  }
}

export function isSchemaVersion(value: unknown): value is SchemaVersion {
  return value === CURRENT_SCHEMA_VERSION;
}

export function parseSchemaVersion(value: unknown): SchemaVersion {
  if (!isSchemaVersion(value)) {
    throw new InvalidSchemaVersionError();
  }

  return value;
}
