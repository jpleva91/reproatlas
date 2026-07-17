import { createHash } from "node:crypto";

import { asSha256Digest, type Sha256Digest } from "./ids.js";

export * from "./ids.js";

export type CanonicalJsonErrorCode =
  | "CANONICAL_JSON_ACCESSOR_PROPERTY"
  | "CANONICAL_JSON_CYCLE"
  | "CANONICAL_JSON_NON_FINITE_NUMBER"
  | "CANONICAL_JSON_NON_PLAIN_OBJECT"
  | "CANONICAL_JSON_SPARSE_ARRAY"
  | "CANONICAL_JSON_SYMBOL_KEY"
  | "CANONICAL_JSON_UNSUPPORTED_ARRAY_PROPERTY"
  | "CANONICAL_JSON_UNSUPPORTED_TYPE";

export class CanonicalJsonError extends TypeError {
  readonly code: CanonicalJsonErrorCode;
  readonly path: string;

  constructor(code: CanonicalJsonErrorCode, path: string, detail: string) {
    super(`${detail} at ${path}`);
    this.name = "CanonicalJsonError";
    this.code = code;
    this.path = path;
  }
}

function childPath(path: string, key: string): string {
  return `${path}[${JSON.stringify(key)}]`;
}

function compareCodeUnits(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function assertNoEnumerableSymbolKeys(value: object, path: string): void {
  const enumerableSymbol = Object.getOwnPropertySymbols(value).find((symbol) =>
    Object.prototype.propertyIsEnumerable.call(value, symbol)
  );
  if (enumerableSymbol !== undefined) {
    throw new CanonicalJsonError(
      "CANONICAL_JSON_SYMBOL_KEY",
      path,
      "Enumerable symbol keys are not canonical JSON"
    );
  }
}

function serializeArray(
  value: readonly unknown[],
  path: string,
  ancestors: Set<object>
): string {
  assertNoEnumerableSymbolKeys(value, path);

  const allowedKeys = new Set(Array.from({ length: value.length }, (_, index) => String(index)));
  const unsupportedKey = Object.keys(value).find((key) => !allowedKeys.has(key));
  if (unsupportedKey !== undefined) {
    throw new CanonicalJsonError(
      "CANONICAL_JSON_UNSUPPORTED_ARRAY_PROPERTY",
      childPath(path, unsupportedKey),
      "Named array properties are not canonical JSON"
    );
  }

  const serialized: string[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const itemPath = `${path}[${index}]`;
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (descriptor === undefined) {
      throw new CanonicalJsonError(
        "CANONICAL_JSON_SPARSE_ARRAY",
        itemPath,
        "Sparse arrays are not canonical JSON"
      );
    }
    if (!("value" in descriptor)) {
      throw new CanonicalJsonError(
        "CANONICAL_JSON_ACCESSOR_PROPERTY",
        itemPath,
        "Accessor properties are not canonical JSON"
      );
    }
    serialized.push(serializeValue(descriptor.value, itemPath, ancestors));
  }
  return `[${serialized.join(",")}]`;
}

function serializeObject(
  value: object,
  path: string,
  ancestors: Set<object>
): string {
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new CanonicalJsonError(
      "CANONICAL_JSON_NON_PLAIN_OBJECT",
      path,
      "Only plain objects are canonical JSON"
    );
  }

  assertNoEnumerableSymbolKeys(value, path);
  const entries = Object.keys(value)
    .sort(compareCodeUnits)
    .map((key): string => {
      const propertyPath = childPath(path, key);
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor === undefined || !("value" in descriptor)) {
        throw new CanonicalJsonError(
          "CANONICAL_JSON_ACCESSOR_PROPERTY",
          propertyPath,
          "Accessor properties are not canonical JSON"
        );
      }
      return `${JSON.stringify(key)}:${serializeValue(descriptor.value, propertyPath, ancestors)}`;
    });

  return `{${entries.join(",")}}`;
}

function serializeValue(value: unknown, path: string, ancestors: Set<object>): string {
  if (value === null) return "null";

  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isFinite(value)) {
        throw new CanonicalJsonError(
          "CANONICAL_JSON_NON_FINITE_NUMBER",
          path,
          "Non-finite numbers are not canonical JSON"
        );
      }
      return JSON.stringify(value);
    case "string":
      return JSON.stringify(value);
    case "object": {
      if (ancestors.has(value)) {
        throw new CanonicalJsonError(
          "CANONICAL_JSON_CYCLE",
          path,
          "Cycles are not canonical JSON"
        );
      }

      ancestors.add(value);
      try {
        return Array.isArray(value)
          ? serializeArray(value, path, ancestors)
          : serializeObject(value, path, ancestors);
      } finally {
        ancestors.delete(value);
      }
    }
    default:
      throw new CanonicalJsonError(
        "CANONICAL_JSON_UNSUPPORTED_TYPE",
        path,
        `Values of type ${typeof value} are not canonical JSON`
      );
  }
}

/** Serialize strict JSON data with recursively code-unit-sorted object keys. */
export function stableJson(value: unknown): string {
  return serializeValue(value, "$", new Set<object>());
}

/** Return a validated lowercase SHA-256 digest for UTF-8 text or raw bytes. */
export function sha256(value: string | Uint8Array): Sha256Digest {
  return asSha256Digest(createHash("sha256").update(value).digest("hex"));
}

/** Hash the canonical JSON representation of an unknown input. */
export function canonicalHash(value: unknown): Sha256Digest {
  return sha256(stableJson(value));
}
