import {
  ActionSchema,
  CheckpointManifestSchema,
  EdgeIdSchema,
  RunIdSchema,
  StateIdSchema,
  type Action,
  type CheckpointManifest
} from "@reproatlas/contracts";
import { sha256, stableJson } from "@reproatlas/core";
import Database from "better-sqlite3";

import { applyMigrations } from "./migrations.js";
import { ResumeValidationError } from "./signatures.js";

export const RESUME_CONFLICT_ERROR_CODE = "RESUME_CONTENT_CONFLICT" as const;
export const RESUME_INTEGRITY_ERROR_CODE = "RESUME_INTEGRITY" as const;
export const FRONTIER_LEASE_CONFLICT_ERROR_CODE =
  "FRONTIER_LEASE_CONFLICT" as const;

export class ResumeConflictError extends Error {
  readonly classification = "conflict" as const;
  readonly code = RESUME_CONFLICT_ERROR_CODE;

  constructor(
    readonly entity: "checkpoint manifest" | "frontier entry",
    readonly identifier: string
  ) {
    super(`Conflicting ${entity} content for ${identifier}.`);
    this.name = "ResumeConflictError";
  }
}

export class ResumeIntegrityError extends Error {
  readonly classification = "integrity" as const;
  readonly code = RESUME_INTEGRITY_ERROR_CODE;

  constructor(detail: string, cause?: unknown) {
    super(`Resume repository integrity failure: ${detail}`);
    this.name = "ResumeIntegrityError";
    if (cause !== undefined) this.cause = cause;
  }
}

export type FrontierLeaseConflictReason =
  | "already-completed"
  | "missing"
  | "not-leased"
  | "token-mismatch";

export class FrontierLeaseConflictError extends Error {
  readonly classification = "conflict" as const;
  readonly code = FRONTIER_LEASE_CONFLICT_ERROR_CODE;

  constructor(
    readonly frontierId: string,
    readonly reason: FrontierLeaseConflictReason
  ) {
    super(`Frontier lease transition rejected for ${frontierId}: ${reason}.`);
    this.name = "FrontierLeaseConflictError";
  }
}

export type FrontierId = `frontier_${string}`;
export type FrontierStatus = "completed" | "leased" | "pending";

export interface EnqueueFrontierInput {
  readonly runId: string;
  readonly stateId: string;
  readonly depth: number;
  readonly action: Action;
  readonly pathEdgeIds: readonly string[];
}

export interface ClaimFrontierInput {
  readonly runId: string;
  readonly workerId: string;
  readonly nowMs: number;
  readonly leaseMs: number;
}

export interface TransitionFrontierInput {
  readonly runId: string;
  readonly frontierId: FrontierId;
  readonly leaseToken: string;
}

export interface RecoverStaleLeasesInput {
  readonly runId: string;
  readonly nowMs: number;
}

export interface FrontierEntry {
  readonly frontierId: FrontierId;
  readonly runId: string;
  readonly stateId: string;
  readonly depth: number;
  readonly action: Action;
  readonly pathEdgeIds: readonly string[];
}

export interface FrontierLease {
  readonly owner: string;
  readonly token: string;
  readonly expiresAtMs: number;
}

export interface FrontierRecord extends FrontierEntry {
  readonly status: FrontierStatus;
  readonly attempt: number;
  readonly lease: FrontierLease | null;
}

export interface FrontierClaim extends FrontierEntry {
  readonly attempt: number;
  readonly workerId: string;
  readonly leaseToken: string;
  readonly leaseExpiresAtMs: number;
}

interface ContractParser<T> {
  parse(value: unknown): T;
}

interface ClaimInput {
  readonly runId: string;
  readonly workerId: string;
  readonly nowMs: number;
  readonly leaseMs: number;
}

interface TransitionInput {
  readonly runId: string;
  readonly frontierId: FrontierId;
  readonly leaseToken: string;
}

interface RecoverInput {
  readonly runId: string;
  readonly nowMs: number;
}

interface StoredFrontierRow {
  readonly run_id: unknown;
  readonly frontier_id: unknown;
  readonly state_id: unknown;
  readonly depth: unknown;
  readonly entry_json: unknown;
  readonly content_hash: unknown;
  readonly status: unknown;
  readonly attempt: unknown;
  readonly lease_owner: unknown;
  readonly lease_token: unknown;
  readonly lease_expires_at_ms: unknown;
}

interface StoredCheckpointRow {
  readonly run_id: unknown;
  readonly checkpoint_id: unknown;
  readonly manifest_json: unknown;
  readonly content_hash: unknown;
}

interface StoredPathEdgeRow {
  readonly source_state_id: unknown;
  readonly target_state_id: unknown;
}

const FRONTIER_COLUMNS = `
  run_id, frontier_id, state_id, depth, entry_json, content_hash,
  status, attempt, lease_owner, lease_token, lease_expires_at_ms
`;
const FRONTIER_ID_PATTERN = /^frontier_[0-9a-f]{64}$/u;
const LEASE_TOKEN_PATTERN = /^lease_[0-9a-f]{64}$/u;

function sqliteErrorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return null;
  }
  return typeof error.code === "string" ? error.code : null;
}

function childPath(path: string, key: string): string {
  return `${path}[${JSON.stringify(key)}]`;
}

function recordInput(input: unknown, path = "$"): Record<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ResumeValidationError(path, "expected an object");
  }
  const prototype: unknown = Object.getPrototypeOf(input);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new ResumeValidationError(path, "expected a plain object");
  }
  return input as Record<string, unknown>;
}

function exactKeys(
  input: Record<string, unknown>,
  expected: readonly string[],
  path = "$"
): void {
  const expectedKeys = new Set(expected);
  const unexpected = Object.keys(input).find((key) => !expectedKeys.has(key));
  if (unexpected !== undefined) {
    throw new ResumeValidationError(
      `${path}[*]`,
      "unexpected property"
    );
  }
  const missing = expected.find((key) => !(key in input));
  if (missing !== undefined) {
    throw new ResumeValidationError(
      childPath(path, missing),
      "required property is missing"
    );
  }
}

function contractValue<T>(
  parser: ContractParser<T>,
  value: unknown,
  path: string
): T {
  try {
    return parser.parse(value);
  } catch {
    throw new ResumeValidationError(path, "public contract validation failed");
  }
}

function safeInteger(
  value: unknown,
  path: string,
  minimum: number
): number {
  if (!Number.isSafeInteger(value) || (value as number) < minimum) {
    throw new ResumeValidationError(
      path,
      `expected a safe integer greater than or equal to ${minimum}`
    );
  }
  return value as number;
}

function nonEmptyString(value: unknown, path: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new ResumeValidationError(path, "expected a non-empty string");
  }
  return value;
}

function frontierIdValue(value: unknown, path: string): FrontierId {
  if (typeof value !== "string" || !FRONTIER_ID_PATTERN.test(value)) {
    throw new ResumeValidationError(
      path,
      "expected frontier_ followed by 64 lowercase hexadecimal characters"
    );
  }
  return value as FrontierId;
}

function parseEnqueue(input: unknown): Omit<FrontierEntry, "frontierId"> {
  const record = recordInput(input);
  exactKeys(record, ["runId", "stateId", "depth", "action", "pathEdgeIds"]);
  if (!Array.isArray(record.pathEdgeIds)) {
    throw new ResumeValidationError('$["pathEdgeIds"]', "expected an array");
  }
  const pathEdgeIds = record.pathEdgeIds.map((edgeId, index) =>
    contractValue(EdgeIdSchema, edgeId, `$["pathEdgeIds"][${index}]`)
  );
  if (new Set(pathEdgeIds).size !== pathEdgeIds.length) {
    throw new ResumeValidationError(
      '$["pathEdgeIds"]',
      "edge IDs must not repeat"
    );
  }
  const depth = safeInteger(record.depth, '$["depth"]', 0);
  if (depth !== pathEdgeIds.length) {
    throw new ResumeValidationError(
      '$["depth"]',
      "must equal the number of replay-path edges"
    );
  }
  return {
    runId: contractValue(RunIdSchema, record.runId, '$["runId"]'),
    stateId: contractValue(StateIdSchema, record.stateId, '$["stateId"]'),
    depth,
    action: contractValue(ActionSchema, record.action, '$["action"]'),
    pathEdgeIds
  };
}

function makeFrontierEntry(
  input: Omit<FrontierEntry, "frontierId">
): FrontierEntry {
  const frontierId = `frontier_${sha256(
    stableJson(frontierIdentity(input))
  )}` as FrontierId;
  return { frontierId, ...input };
}

function frontierIdentity(
  input: Pick<FrontierEntry, "action" | "runId" | "stateId">
): Pick<FrontierEntry, "action" | "runId" | "stateId"> {
  return {
    runId: input.runId,
    stateId: input.stateId,
    action: input.action
  };
}

function candidatePathPrecedes(
  candidate: FrontierEntry,
  existing: FrontierEntry
): boolean {
  if (candidate.depth !== existing.depth) {
    return candidate.depth < existing.depth;
  }
  return stableJson(candidate.pathEdgeIds) < stableJson(existing.pathEdgeIds);
}

function validateReplayPath(
  database: Database.Database,
  entry: FrontierEntry
): void {
  let previousTarget: string | null = null;
  for (const [index, edgeId] of entry.pathEdgeIds.entries()) {
    const row = database
      .prepare(
        `SELECT source_state_id, target_state_id FROM graph_edges
         WHERE run_id = ? AND edge_id = ?`
      )
      .get(entry.runId, edgeId) as StoredPathEdgeRow | undefined;
    if (row === undefined) {
      throw new ResumeIntegrityError(
        `frontier ${entry.frontierId} references missing edge ${edgeId}`
      );
    }
    const source = storedString(
      row.source_state_id,
      `replay edge ${edgeId} source state is not text`
    );
    if (row.target_state_id === null) {
      throw new ResumeIntegrityError(
        `frontier ${entry.frontierId} replay edge ${edgeId} has no target state`
      );
    }
    const target = storedString(
      row.target_state_id,
      `replay edge ${edgeId} target state is not text`
    );
    if (index > 0 && previousTarget !== source) {
      throw new ResumeIntegrityError(
        `frontier ${entry.frontierId} replay path is disconnected at edge ${edgeId}`
      );
    }
    previousTarget = target;
  }
  if (previousTarget !== null && previousTarget !== entry.stateId) {
    throw new ResumeIntegrityError(
      `frontier ${entry.frontierId} replay path does not terminate at its state`
    );
  }
}

function parseClaim(input: unknown): ClaimInput {
  const record = recordInput(input);
  exactKeys(record, ["runId", "workerId", "nowMs", "leaseMs"]);
  const nowMs = safeInteger(record.nowMs, '$["nowMs"]', 0);
  const leaseMs = safeInteger(record.leaseMs, '$["leaseMs"]', 1);
  if (!Number.isSafeInteger(nowMs + leaseMs)) {
    throw new ResumeValidationError(
      '$["leaseMs"]',
      "lease expiration exceeds the safe integer range"
    );
  }
  return {
    runId: contractValue(RunIdSchema, record.runId, '$["runId"]'),
    workerId: nonEmptyString(record.workerId, '$["workerId"]'),
    nowMs,
    leaseMs
  };
}

function parseTransition(input: unknown): TransitionInput {
  const record = recordInput(input);
  exactKeys(record, ["runId", "frontierId", "leaseToken"]);
  return {
    runId: contractValue(RunIdSchema, record.runId, '$["runId"]'),
    frontierId: frontierIdValue(record.frontierId, '$["frontierId"]'),
    leaseToken: nonEmptyString(record.leaseToken, '$["leaseToken"]')
  };
}

function parseRecover(input: unknown): RecoverInput {
  const record = recordInput(input);
  exactKeys(record, ["runId", "nowMs"]);
  return {
    runId: contractValue(RunIdSchema, record.runId, '$["runId"]'),
    nowMs: safeInteger(record.nowMs, '$["nowMs"]', 0)
  };
}

function parseCheckpoint(input: unknown): CheckpointManifest {
  return contractValue(CheckpointManifestSchema, input, "$checkpoint");
}

function storedString(value: unknown, detail: string): string {
  if (typeof value !== "string") throw new ResumeIntegrityError(detail);
  return value;
}

function storedInteger(value: unknown, detail: string): number {
  if (!Number.isSafeInteger(value)) throw new ResumeIntegrityError(detail);
  return value as number;
}

function storedStatus(value: unknown): FrontierStatus {
  if (value !== "pending" && value !== "leased" && value !== "completed") {
    throw new ResumeIntegrityError("frontier status is invalid");
  }
  return value;
}

function storedLeaseToken(value: unknown): string {
  if (typeof value !== "string" || !LEASE_TOKEN_PATTERN.test(value)) {
    throw new ResumeIntegrityError("frontier lease token is invalid");
  }
  return value;
}

function decodeEntryJson(row: StoredFrontierRow): FrontierEntry {
  const json = storedString(row.entry_json, "frontier entry JSON is not text");
  const contentHash = storedString(
    row.content_hash,
    "frontier entry content hash is not text"
  );
  try {
    if (sha256(json) !== contentHash) {
      throw new ResumeIntegrityError("frontier entry content hash mismatch");
    }
    const parsed = recordInput(JSON.parse(json) as unknown, "$frontier");
    exactKeys(
      parsed,
      ["frontierId", "runId", "stateId", "depth", "action", "pathEdgeIds"],
      "$frontier"
    );
    const identity = parseEnqueue({
      runId: parsed.runId,
      stateId: parsed.stateId,
      depth: parsed.depth,
      action: parsed.action,
      pathEdgeIds: parsed.pathEdgeIds
    });
    const entry = makeFrontierEntry(identity);
    const persistedId = frontierIdValue(
      parsed.frontierId,
      '$frontier["frontierId"]'
    );
    if (persistedId !== entry.frontierId || stableJson(entry) !== json) {
      throw new ResumeIntegrityError(
        "frontier entry identity or canonical encoding is invalid"
      );
    }
    return entry;
  } catch (error) {
    if (error instanceof ResumeIntegrityError) throw error;
    throw new ResumeIntegrityError(
      "frontier entry does not satisfy its persisted contract",
      error
    );
  }
}

function decodeFrontierRow(row: StoredFrontierRow): FrontierRecord {
  const entry = decodeEntryJson(row);
  const runId = storedString(row.run_id, "frontier run ID is not text");
  const frontierId = storedString(
    row.frontier_id,
    "frontier ID is not text"
  );
  const stateId = storedString(row.state_id, "frontier state ID is not text");
  const depth = storedInteger(row.depth, "frontier depth is not an integer");
  if (
    entry.runId !== runId ||
    entry.frontierId !== frontierId ||
    entry.stateId !== stateId ||
    entry.depth !== depth
  ) {
    throw new ResumeIntegrityError(
      `frontier ${entry.frontierId} does not match its indexed values`
    );
  }

  const status = storedStatus(row.status);
  const attempt = storedInteger(
    row.attempt,
    "frontier attempt is not an integer"
  );
  if (attempt < 0) throw new ResumeIntegrityError("frontier attempt is negative");

  let lease: FrontierLease | null = null;
  if (status === "leased") {
    const expiresAtMs = storedInteger(
      row.lease_expires_at_ms,
      "frontier lease expiration is not an integer"
    );
    if (expiresAtMs < 0) {
      throw new ResumeIntegrityError("frontier lease expiration is negative");
    }
    lease = {
      owner: storedString(row.lease_owner, "frontier lease owner is not text"),
      token: storedLeaseToken(row.lease_token),
      expiresAtMs
    };
  } else if (row.lease_owner !== null || row.lease_expires_at_ms !== null) {
    throw new ResumeIntegrityError(
      "an inactive frontier entry retains active lease metadata"
    );
  } else if (row.lease_token !== null) {
    storedLeaseToken(row.lease_token);
  }

  return { ...entry, status, attempt, lease };
}

function decodeCheckpoint(row: StoredCheckpointRow): CheckpointManifest {
  const json = storedString(
    row.manifest_json,
    "checkpoint manifest JSON is not text"
  );
  const contentHash = storedString(
    row.content_hash,
    "checkpoint manifest content hash is not text"
  );
  try {
    if (sha256(json) !== contentHash) {
      throw new ResumeIntegrityError("checkpoint manifest content hash mismatch");
    }
    const manifest = CheckpointManifestSchema.parse(JSON.parse(json) as unknown);
    if (
      stableJson(manifest) !== json ||
      manifest.runId !== row.run_id ||
      manifest.checkpointId !== row.checkpoint_id
    ) {
      throw new ResumeIntegrityError(
        "checkpoint manifest does not match its indexed values"
      );
    }
    return manifest;
  } catch (error) {
    if (error instanceof ResumeIntegrityError) throw error;
    throw new ResumeIntegrityError(
      "checkpoint manifest does not satisfy its persisted contract",
      error
    );
  }
}

/** Persistent, lease-fenced frontier and environment-checkpoint repository. */
export class ResumeRepository {
  readonly databasePath: string;
  readonly #database: Database.Database;
  #closed = false;

  constructor(databasePath: string) {
    if (typeof databasePath !== "string" || databasePath.length === 0) {
      throw new ResumeValidationError("$databasePath", "must not be empty");
    }
    this.databasePath = databasePath;
    this.#database = new Database(databasePath);
    try {
      applyMigrations(this.#database);
    } catch (error) {
      this.#database.close();
      this.#closed = true;
      throw error;
    }
  }

  enqueue(input: EnqueueFrontierInput): FrontierId {
    this.#assertOpen();
    const entry = makeFrontierEntry(parseEnqueue(input));
    const json = stableJson(entry);
    const contentHash = sha256(json);

    return this.#execute(() =>
      this.#database.transaction(() => {
        validateReplayPath(this.#database, entry);

        const existingRow = this.#database
          .prepare(
            `SELECT ${FRONTIER_COLUMNS} FROM frontier_entries
             WHERE run_id = ? AND frontier_id = ?`
          )
          .get(entry.runId, entry.frontierId) as
          | StoredFrontierRow
          | undefined;
        if (existingRow !== undefined) {
          const existing = decodeFrontierRow(existingRow);
          if (
            stableJson(frontierIdentity(existing)) !==
            stableJson(frontierIdentity(entry))
          ) {
            throw new ResumeConflictError("frontier entry", entry.frontierId);
          }
          if (
            candidatePathPrecedes(entry, existing)
          ) {
            // An issued claim is an immutable occurrence; the persisted row is
            // the canonical candidate and may still converge on a better path.
            const result = this.#database
              .prepare(
                `UPDATE frontier_entries
                 SET depth = ?, entry_json = ?, content_hash = ?
                 WHERE run_id = ? AND frontier_id = ?`
              )
              .run(
                entry.depth,
                json,
                contentHash,
                entry.runId,
                entry.frontierId
              );
            if (result.changes !== 1) {
              throw new ResumeIntegrityError(
                `frontier ${entry.frontierId} canonical path could not be updated atomically`
              );
            }
          }
          return entry.frontierId;
        }

        this.#database
          .prepare(
            `INSERT INTO frontier_entries
              (run_id, frontier_id, state_id, depth, entry_json, content_hash)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .run(
            entry.runId,
            entry.frontierId,
            entry.stateId,
            entry.depth,
            json,
            contentHash
          );
        return entry.frontierId;
      }).immediate()
    );
  }

  listFrontier(runIdInput: string): readonly FrontierRecord[] {
    this.#assertOpen();
    const runId = contractValue(RunIdSchema, runIdInput, "$runId");
    const rows = this.#database
      .prepare(
        `SELECT ${FRONTIER_COLUMNS} FROM frontier_entries
         WHERE run_id = ? ORDER BY depth, frontier_id`
      )
      .all(runId) as StoredFrontierRow[];
    return rows.map(decodeFrontierRow);
  }

  claimNext(input: ClaimFrontierInput): FrontierClaim | null {
    this.#assertOpen();
    const claim = parseClaim(input);

    return this.#execute(() =>
      this.#database.transaction(() => {
        this.#recoverStaleLeases(claim.runId, claim.nowMs);
        const row = this.#database
          .prepare(
            `SELECT ${FRONTIER_COLUMNS} FROM frontier_entries
             WHERE run_id = ? AND status = 'pending'
             ORDER BY depth, frontier_id LIMIT 1`
          )
          .get(claim.runId) as StoredFrontierRow | undefined;
        if (row === undefined) return null;

        const frontier = decodeFrontierRow(row);
        const attempt = frontier.attempt + 1;
        if (!Number.isSafeInteger(attempt)) {
          throw new ResumeIntegrityError(
            `frontier ${frontier.frontierId} attempt overflow`
          );
        }
        const leaseExpiresAtMs = claim.nowMs + claim.leaseMs;
        const leaseToken = `lease_${sha256(
          stableJson({
            attempt,
            frontierId: frontier.frontierId,
            nowMs: claim.nowMs,
            runId: claim.runId,
            workerId: claim.workerId
          })
        )}`;
        const result = this.#database
          .prepare(
            `UPDATE frontier_entries
             SET status = 'leased', attempt = ?, lease_owner = ?,
                 lease_token = ?, lease_expires_at_ms = ?
             WHERE run_id = ? AND frontier_id = ? AND status = 'pending'`
          )
          .run(
            attempt,
            claim.workerId,
            leaseToken,
            leaseExpiresAtMs,
            claim.runId,
            frontier.frontierId
          );
        if (result.changes !== 1) {
          throw new ResumeIntegrityError(
            `frontier ${frontier.frontierId} could not be claimed atomically`
          );
        }
        return {
          frontierId: frontier.frontierId,
          runId: frontier.runId,
          stateId: frontier.stateId,
          depth: frontier.depth,
          action: frontier.action,
          pathEdgeIds: frontier.pathEdgeIds,
          attempt,
          workerId: claim.workerId,
          leaseToken,
          leaseExpiresAtMs
        };
      }).immediate()
    );
  }

  completeClaim(input: TransitionFrontierInput): void {
    const transition = parseTransition(input);
    this.#transition(transition, "completed");
  }

  requeueClaim(input: TransitionFrontierInput): void {
    const transition = parseTransition(input);
    this.#transition(transition, "pending");
  }

  recoverStaleLeases(input: RecoverStaleLeasesInput): number {
    this.#assertOpen();
    const recovery = parseRecover(input);
    return this.#execute(() =>
      this.#database
        .transaction(() =>
          this.#recoverStaleLeases(recovery.runId, recovery.nowMs)
        )
        .immediate()
    );
  }

  saveCheckpointManifest(input: CheckpointManifest): void {
    this.#assertOpen();
    const manifest = parseCheckpoint(input);
    const json = stableJson(manifest);
    const contentHash = sha256(json);

    this.#execute(() =>
      this.#database.transaction(() => {
        const existing = this.#database
          .prepare(
            `SELECT manifest_json, content_hash FROM checkpoint_manifests
             WHERE run_id = ? AND checkpoint_id = ?`
          )
          .get(manifest.runId, manifest.checkpointId) as
          | { readonly manifest_json: unknown; readonly content_hash: unknown }
          | undefined;
        if (existing !== undefined) {
          if (
            existing.manifest_json === json &&
            existing.content_hash === contentHash
          ) {
            return;
          }
          throw new ResumeConflictError(
            "checkpoint manifest",
            manifest.checkpointId
          );
        }
        this.#database
          .prepare(
            `INSERT INTO checkpoint_manifests
              (run_id, checkpoint_id, manifest_json, content_hash)
             VALUES (?, ?, ?, ?)`
          )
          .run(
            manifest.runId,
            manifest.checkpointId,
            json,
            contentHash
          );
      }).immediate()
    );
  }

  readCheckpointManifests(
    runIdInput: string
  ): readonly CheckpointManifest[] {
    this.#assertOpen();
    const runId = contractValue(RunIdSchema, runIdInput, "$runId");
    const rows = this.#database
      .prepare(
        `SELECT run_id, checkpoint_id, manifest_json, content_hash
         FROM checkpoint_manifests
         WHERE run_id = ? ORDER BY checkpoint_id`
      )
      .all(runId) as StoredCheckpointRow[];
    return rows.map(decodeCheckpoint);
  }

  close(): void {
    if (!this.#closed) {
      this.#database.close();
      this.#closed = true;
    }
  }

  #transition(
    transition: TransitionInput,
    destination: "completed" | "pending"
  ): void {
    this.#assertOpen();
    this.#execute(() =>
      this.#database.transaction(() => {
        const row = this.#database
          .prepare(
            `SELECT ${FRONTIER_COLUMNS} FROM frontier_entries
             WHERE run_id = ? AND frontier_id = ?`
          )
          .get(transition.runId, transition.frontierId) as
          | StoredFrontierRow
          | undefined;
        if (row === undefined) {
          throw new FrontierLeaseConflictError(
            transition.frontierId,
            "missing"
          );
        }
        const frontier = decodeFrontierRow(row);
        const persistedToken = row.lease_token;
        if (persistedToken !== transition.leaseToken) {
          throw new FrontierLeaseConflictError(
            transition.frontierId,
            "token-mismatch"
          );
        }
        if (frontier.status === destination) return;
        if (frontier.status === "completed") {
          throw new FrontierLeaseConflictError(
            transition.frontierId,
            "already-completed"
          );
        }
        if (frontier.status !== "leased") {
          throw new FrontierLeaseConflictError(
            transition.frontierId,
            "not-leased"
          );
        }
        const result = this.#database
          .prepare(
            `UPDATE frontier_entries
             SET status = ?, lease_owner = NULL, lease_expires_at_ms = NULL
             WHERE run_id = ? AND frontier_id = ?
               AND status = 'leased' AND lease_token = ?`
          )
          .run(
            destination,
            transition.runId,
            transition.frontierId,
            transition.leaseToken
          );
        if (result.changes !== 1) {
          throw new FrontierLeaseConflictError(
            transition.frontierId,
            "token-mismatch"
          );
        }
      }).immediate()
    );
  }

  #recoverStaleLeases(runId: string, nowMs: number): number {
    const result = this.#database
      .prepare(
        `UPDATE frontier_entries
         SET status = 'pending', lease_owner = NULL, lease_expires_at_ms = NULL
         WHERE run_id = ? AND status = 'leased'
           AND lease_expires_at_ms <= ?`
      )
      .run(runId, nowMs);
    return result.changes;
  }

  #execute<T>(operation: () => T): T {
    try {
      return operation();
    } catch (error) {
      if (
        error instanceof ResumeConflictError ||
        error instanceof ResumeIntegrityError ||
        error instanceof FrontierLeaseConflictError
      ) {
        throw error;
      }
      const code = sqliteErrorCode(error);
      if (code?.startsWith("SQLITE_CONSTRAINT") === true) {
        throw new ResumeIntegrityError(
          `SQLite rejected the resume transaction (${code})`,
          error
        );
      }
      throw error;
    }
  }

  #assertOpen(): void {
    if (this.#closed) {
      throw new ResumeIntegrityError("the database is closed");
    }
  }
}

export function openResumeRepository(databasePath: string): ResumeRepository {
  return new ResumeRepository(databasePath);
}
