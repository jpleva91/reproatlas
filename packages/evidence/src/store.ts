import { createHash, randomUUID } from "node:crypto";
import { link, open, readFile, rm } from "node:fs/promises";
import { join } from "node:path";

import {
  CURRENT_SCHEMA_VERSION,
  EvidenceReferenceSchema,
  type EvidenceReference
} from "@reproatlas/contracts";

import {
  EVIDENCE_FILE_MODE,
  ensurePrivateDirectory,
  ensurePrivateFile
} from "./permissions.js";
import {
  serializeRedactedEvidence,
  type RedactedValue,
  type RedactionOptions
} from "./redact.js";

export const EVIDENCE_INTEGRITY_ERROR_CODE = "EVIDENCE_INTEGRITY_FAILURE";

export type EvidenceIntegrityReason =
  | "digest_mismatch"
  | "invalid_json"
  | "invalid_reference"
  | "missing"
  | "size_mismatch";

export type { EvidenceReference };

export class EvidenceIntegrityError extends Error {
  readonly classification = "integrity";
  readonly code = EVIDENCE_INTEGRITY_ERROR_CODE;
  readonly actualDigest: string | null;
  readonly actualSize: number | null;

  constructor(
    readonly reason: EvidenceIntegrityReason,
    actual: {
      readonly digest?: string;
      readonly size?: number;
    } = {}
  ) {
    super(`Evidence integrity verification failed: ${reason}`);
    this.name = "EvidenceIntegrityError";
    this.actualDigest = actual.digest ?? null;
    this.actualSize = actual.size ?? null;
  }
}

export class ContentAddressedEvidenceStore {
  constructor(readonly rootDirectory: string) {
    if (rootDirectory.length === 0) {
      throw new TypeError("Evidence store root directory must not be empty");
    }
  }

  async put(
    evidence: unknown,
    options: RedactionOptions = {}
  ): Promise<EvidenceReference> {
    // Redaction and canonical serialization intentionally happen before mkdir,
    // temp-file creation, or any other write-capable operation.
    const serialized = serializeRedactedEvidence(evidence, options);
    const bytes = Buffer.from(serialized, "utf8");
    const digest = sha256(bytes);
    const reference = createReference(digest, bytes.byteLength);
    const paths = storePaths(this.rootDirectory, digest);

    await ensureStoreDirectories(paths);

    const existing = await readIfPresent(paths.object);
    if (existing !== null) {
      verifyBytes(existing, reference);
      await ensurePrivateFile(paths.object);
      return reference;
    }

    await writeAtomically(paths.object, paths.shard, bytes, reference);
    return reference;
  }

  async read(reference: EvidenceReference): Promise<RedactedValue> {
    validateReference(reference);
    const path = storePaths(this.rootDirectory, reference.digest).object;
    const bytes = await readRequired(path);
    verifyBytes(bytes, reference);

    try {
      return JSON.parse(bytes.toString("utf8")) as RedactedValue;
    } catch {
      throw new EvidenceIntegrityError("invalid_json");
    }
  }
}

interface StorePaths {
  readonly algorithm: string;
  readonly object: string;
  readonly shard: string;
}

function createReference(digest: string, size: number): EvidenceReference {
  return Object.freeze({
    schemaVersion: CURRENT_SCHEMA_VERSION,
    artifactType: "evidence-reference",
    algorithm: "sha256",
    digest,
    mediaType: "application/json",
    byteLength: size,
    redacted: true
  });
}

function storePaths(root: string, digest: string): StorePaths {
  const algorithm = join(root, "sha256");
  const shard = join(algorithm, digest.slice(0, 2));
  return {
    algorithm,
    object: join(shard, `${digest.slice(2)}.json`),
    shard
  };
}

async function ensureStoreDirectories(paths: StorePaths): Promise<void> {
  const root = join(paths.algorithm, "..");
  await ensurePrivateDirectory(root);
  await ensurePrivateDirectory(paths.algorithm);
  await ensurePrivateDirectory(paths.shard);
}

async function writeAtomically(
  objectPath: string,
  shardDirectory: string,
  bytes: Buffer,
  reference: EvidenceReference
): Promise<void> {
  const temporaryPath = join(
    shardDirectory,
    `.${reference.digest}.${process.pid}.${randomUUID()}.tmp`
  );

  try {
    const handle = await open(temporaryPath, "wx", EVIDENCE_FILE_MODE);
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }

    try {
      // A hard link makes the fully-written inode visible at its final path in
      // one operation and refuses to replace an existing content address.
      await link(temporaryPath, objectPath);
    } catch (error) {
      if (!hasErrorCode(error, "EEXIST")) {
        throw error;
      }

      const existing = await readRequired(objectPath);
      verifyBytes(existing, reference);
    }

    await ensurePrivateFile(objectPath);
  } finally {
    await rm(temporaryPath, { force: true });
  }
}

async function readIfPresent(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path);
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) {
      return null;
    }
    throw error;
  }
}

async function readRequired(path: string): Promise<Buffer> {
  try {
    return await readFile(path);
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) {
      throw new EvidenceIntegrityError("missing");
    }
    throw error;
  }
}

function verifyBytes(bytes: Buffer, reference: EvidenceReference): void {
  if (bytes.byteLength !== reference.byteLength) {
    throw new EvidenceIntegrityError("size_mismatch", {
      size: bytes.byteLength
    });
  }

  const actualDigest = sha256(bytes);
  if (actualDigest !== reference.digest) {
    throw new EvidenceIntegrityError("digest_mismatch", {
      digest: actualDigest,
      size: bytes.byteLength
    });
  }
}

function validateReference(reference: EvidenceReference): void {
  if (!EvidenceReferenceSchema.safeParse(reference).success) {
    throw new EvidenceIntegrityError("invalid_reference");
  }
}

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function hasErrorCode(error: unknown, code: string): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    (error as NodeJS.ErrnoException).code === code
  );
}
