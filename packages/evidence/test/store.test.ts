import { createHash } from "node:crypto";
import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { EvidenceReferenceSchema } from "../../contracts/src/index.js";
import { serializeRedactedEvidence } from "../src/redact.js";
import {
  EVIDENCE_INTEGRITY_ERROR_CODE,
  ContentAddressedEvidenceStore,
  EvidenceIntegrityError,
  type EvidenceReference
} from "../src/store.js";
import {
  CANARIES,
  CANARY_VALUES,
  findLeakedCanaries
} from "./canaries.js";

type PersistedEntry =
  | {
      readonly kind: "directory";
      readonly mode: number;
      readonly relativePath: string;
    }
  | {
      readonly bytes: Buffer;
      readonly kind: "file";
      readonly mode: number;
      readonly relativePath: string;
    };

const redactionOptions = { secrets: CANARY_VALUES };

describe("ContentAddressedEvidenceStore", () => {
  let temporaryDirectory: string;
  let storeDirectory: string;

  beforeEach(async () => {
    temporaryDirectory = await mkdtemp(join(tmpdir(), "reproatlas-evidence-"));
    storeDirectory = join(temporaryDirectory, "store");
  });

  afterEach(async () => {
    await rm(temporaryDirectory, { force: true, recursive: true });
  });

  it("deduplicates identical canonical bytes at one atomic content-addressed path", async () => {
    const store = new ContentAddressedEvidenceStore(storeDirectory);
    const firstEvidence = {
      secret: CANARIES.secret,
      safe: { zeta: 2, alpha: 1 }
    };
    const equivalentEvidence = {
      safe: { alpha: 1, zeta: 2 },
      secret: CANARIES.secret
    };

    const references = await Promise.all([
      store.put(firstEvidence, redactionOptions),
      store.put(equivalentEvidence, redactionOptions),
      store.put(firstEvidence, redactionOptions),
      store.put(equivalentEvidence, redactionOptions)
    ]);
    const reference = references[0];
    if (reference === undefined) {
      throw new Error("Expected an evidence reference");
    }

    expect(references).toEqual([
      reference,
      reference,
      reference,
      reference
    ]);
    const relativePath = `sha256/${reference.digest.slice(0, 2)}/${reference.digest.slice(2)}.json`;
    expect(reference).toMatchObject({
      artifactType: "evidence-reference",
      algorithm: "sha256",
      mediaType: "application/json",
      redacted: true,
      schemaVersion: 1
    });
    expect(EvidenceReferenceSchema.safeParse(reference).success).toBe(true);

    const entries = await collectPersistedEntries(storeDirectory);
    const files = entries.filter((entry) => entry.kind === "file");
    expect(files).toHaveLength(1);
    expect(files[0]?.relativePath).toBe(relativePath);
    expect(entries.some((entry) => entry.relativePath.includes(".tmp"))).toBe(
      false
    );

    const bytes = await readFile(referencePath(storeDirectory, reference));
    expect(reference.byteLength).toBe(bytes.byteLength);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(
      reference.digest
    );
  });

  it("persists no configured canary in bytes, paths, or references", async () => {
    const store = new ContentAddressedEvidenceStore(storeDirectory);
    const reference = await store.put(
      {
        url: `https://app.test/callback?token=${CANARIES.token}`,
        headers: {
          Authorization: `Bearer ${CANARIES.authorization}`,
          Cookie: `session=${CANARIES.cookie}`
        },
        body: {
          password: CANARIES.secret,
          result: "kept"
        },
        logs: [`failure: ${CANARIES.secret}`],
        domText: `Account ${CANARIES.authorization}`,
        storage: { sessionToken: CANARIES.token },
        structuredDiff: {
          before: CANARIES.cookie,
          after: "saved"
        }
      },
      redactionOptions
    );

    const entries = await collectPersistedEntries(storeDirectory);

    expect(findLeakedCanaries(JSON.stringify(reference))).toEqual([]);
    for (const entry of entries) {
      expect(
        findLeakedCanaries(join(storeDirectory, entry.relativePath))
      ).toEqual([]);
      if (entry.kind === "file") {
        expect(findLeakedCanaries(entry.bytes.toString("utf8"))).toEqual([]);
      }
    }
  });

  it.runIf(process.platform !== "win32")(
    "uses 0700 directories and 0600 evidence files on POSIX",
    async () => {
      const store = new ContentAddressedEvidenceStore(storeDirectory);
      await store.put({ result: "safe" });

      const entries = await collectPersistedEntries(storeDirectory);

      for (const entry of entries) {
        expect(entry.mode & 0o777).toBe(
          entry.kind === "directory" ? 0o700 : 0o600
        );
      }
    }
  );

  it("reopens and reads verified redacted evidence", async () => {
    const evidence = {
      authorization: CANARIES.authorization,
      route: "/orders/42",
      nested: { result: "saved" }
    };
    const firstStore = new ContentAddressedEvidenceStore(storeDirectory);
    const reference = await firstStore.put(evidence, redactionOptions);
    const reopenedStore = new ContentAddressedEvidenceStore(storeDirectory);

    const reopened = await reopenedStore.read(reference);

    expect(reopened).toEqual(
      JSON.parse(serializeRedactedEvidence(evidence, redactionOptions))
    );
  });

  it("throws a stable integrity error when tampering changes the byte size", async () => {
    const store = new ContentAddressedEvidenceStore(storeDirectory);
    const reference = await store.put({ route: "/orders", result: "saved" });
    const path = referencePath(storeDirectory, reference);
    const original = await readFile(path);
    await writeFile(path, Buffer.concat([original, Buffer.from(" ")]));

    const error = await store.read(reference).then(
      () => null,
      (cause: unknown) => cause
    );

    expect(error).toBeInstanceOf(EvidenceIntegrityError);
    expect(error).toMatchObject({
      classification: "integrity",
      code: EVIDENCE_INTEGRITY_ERROR_CODE,
      reason: "size_mismatch"
    });
  });

  it("throws a stable integrity error when same-size tampering changes the digest", async () => {
    const store = new ContentAddressedEvidenceStore(storeDirectory);
    const reference = await store.put({ route: "/orders", result: "saved" });
    const path = referencePath(storeDirectory, reference);
    const tampered = Buffer.from(await readFile(path));
    tampered[0] = tampered[0] === 0x7b ? 0x5b : 0x7b;
    await writeFile(path, tampered);

    const error = await store.read(reference).then(
      () => null,
      (cause: unknown) => cause
    );

    expect(error).toBeInstanceOf(EvidenceIntegrityError);
    expect(error).toMatchObject({
      classification: "integrity",
      code: EVIDENCE_INTEGRITY_ERROR_CODE,
      reason: "digest_mismatch"
    });
  });
});

function referencePath(
  storeDirectory: string,
  reference: EvidenceReference
): string {
  return join(
    storeDirectory,
    "sha256",
    reference.digest.slice(0, 2),
    `${reference.digest.slice(2)}.json`
  );
}

async function collectPersistedEntries(
  root: string
): Promise<PersistedEntry[]> {
  const entries: PersistedEntry[] = [];

  async function visit(directory: string, relativePath: string): Promise<void> {
    const directoryStat = await stat(directory);
    entries.push({
      kind: "directory",
      mode: directoryStat.mode,
      relativePath: relativePath || "."
    });

    const children = await readdir(directory, { withFileTypes: true });
    children.sort((left, right) =>
      left.name < right.name ? -1 : left.name > right.name ? 1 : 0
    );

    for (const child of children) {
      const childRelativePath = relativePath
        ? join(relativePath, child.name)
        : child.name;
      const childPath = join(directory, child.name);

      if (child.isDirectory()) {
        await visit(childPath, childRelativePath);
      } else {
        const fileStat = await stat(childPath);
        entries.push({
          bytes: await readFile(childPath),
          kind: "file",
          mode: fileStat.mode,
          relativePath: childRelativePath
        });
      }
    }
  }

  await visit(root, "");
  return entries;
}
