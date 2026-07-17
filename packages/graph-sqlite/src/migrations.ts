import {
  ActionSchema,
  EdgeIdSchema,
  RunIdSchema,
  StateIdSchema,
  type Action
} from "@reproatlas/contracts";
import { sha256, stableJson } from "@reproatlas/core";
import type Database from "better-sqlite3";

export const GRAPH_MIGRATION_INTEGRITY_ERROR_CODE =
  "GRAPH_MIGRATION_INTEGRITY" as const;

export class GraphMigrationIntegrityError extends Error {
  readonly code = GRAPH_MIGRATION_INTEGRITY_ERROR_CODE;

  constructor(detail: string) {
    super(`Graph database migration integrity failure: ${detail}`);
    this.name = "GraphMigrationIntegrityError";
  }
}

export interface GraphMigration {
  readonly version: number;
  readonly name: string;
  readonly sql: string;
  readonly dataMigration?: "semantic-frontier-identity-v1";
}

export const GRAPH_MIGRATIONS: readonly GraphMigration[] = Object.freeze([
  Object.freeze({
    version: 1,
    name: "create_graph_records",
    sql: `
      CREATE TABLE run_manifests (
        run_id TEXT PRIMARY KEY,
        manifest_json TEXT NOT NULL,
        content_hash TEXT NOT NULL
      ) WITHOUT ROWID;

      CREATE TABLE graph_nodes (
        run_id TEXT NOT NULL,
        state_id TEXT NOT NULL,
        node_json TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        PRIMARY KEY (run_id, state_id),
        FOREIGN KEY (run_id)
          REFERENCES run_manifests(run_id)
          ON DELETE CASCADE
      ) WITHOUT ROWID;

      CREATE TABLE graph_edges (
        run_id TEXT NOT NULL,
        edge_id TEXT NOT NULL,
        source_state_id TEXT NOT NULL,
        target_state_id TEXT,
        edge_json TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        PRIMARY KEY (run_id, edge_id),
        FOREIGN KEY (run_id)
          REFERENCES run_manifests(run_id)
          ON DELETE CASCADE,
        FOREIGN KEY (run_id, source_state_id)
          REFERENCES graph_nodes(run_id, state_id),
        FOREIGN KEY (run_id, target_state_id)
          REFERENCES graph_nodes(run_id, state_id)
      ) WITHOUT ROWID;

      CREATE TABLE findings (
        run_id TEXT NOT NULL,
        finding_id TEXT NOT NULL,
        finding_signature TEXT NOT NULL,
        finding_json TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        PRIMARY KEY (run_id, finding_id),
        FOREIGN KEY (run_id)
          REFERENCES run_manifests(run_id)
          ON DELETE CASCADE
      ) WITHOUT ROWID;

      CREATE TABLE residual_candidates (
        run_id TEXT NOT NULL,
        residual_id TEXT NOT NULL,
        state_id TEXT NOT NULL,
        residual_json TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        PRIMARY KEY (run_id, residual_id),
        FOREIGN KEY (run_id)
          REFERENCES run_manifests(run_id)
          ON DELETE CASCADE,
        FOREIGN KEY (run_id, state_id)
          REFERENCES graph_nodes(run_id, state_id)
      ) WITHOUT ROWID;
    `
  }),
  Object.freeze({
    version: 2,
    name: "index_graph_lookups",
    sql: `
      CREATE INDEX graph_edges_by_source
        ON graph_edges(run_id, source_state_id, edge_id);
      CREATE INDEX graph_edges_by_target
        ON graph_edges(run_id, target_state_id, edge_id)
        WHERE target_state_id IS NOT NULL;
      CREATE INDEX findings_by_signature
        ON findings(run_id, finding_signature, finding_id);
      CREATE INDEX residual_candidates_by_state
        ON residual_candidates(run_id, state_id, residual_id);
    `
  }),
  Object.freeze({
    version: 3,
    name: "create_resume_frontier",
    sql: `
      CREATE TABLE frontier_entries (
        run_id TEXT NOT NULL,
        frontier_id TEXT NOT NULL,
        state_id TEXT NOT NULL,
        depth INTEGER NOT NULL CHECK (depth >= 0),
        entry_json TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending', 'leased', 'completed')),
        attempt INTEGER NOT NULL DEFAULT 0 CHECK (attempt >= 0),
        lease_owner TEXT,
        lease_token TEXT,
        lease_expires_at_ms INTEGER
          CHECK (lease_expires_at_ms IS NULL OR lease_expires_at_ms >= 0),
        PRIMARY KEY (run_id, frontier_id),
        FOREIGN KEY (run_id)
          REFERENCES run_manifests(run_id)
          ON DELETE CASCADE,
        FOREIGN KEY (run_id, state_id)
          REFERENCES graph_nodes(run_id, state_id),
        CHECK (
          (status = 'leased'
            AND lease_owner IS NOT NULL
            AND lease_token IS NOT NULL
            AND lease_expires_at_ms IS NOT NULL)
          OR
          (status IN ('pending', 'completed')
            AND lease_owner IS NULL
            AND lease_expires_at_ms IS NULL)
        )
      ) WITHOUT ROWID;

      CREATE TABLE checkpoint_manifests (
        run_id TEXT NOT NULL,
        checkpoint_id TEXT NOT NULL,
        manifest_json TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        PRIMARY KEY (run_id, checkpoint_id),
        FOREIGN KEY (run_id)
          REFERENCES run_manifests(run_id)
          ON DELETE CASCADE
      ) WITHOUT ROWID;

      CREATE INDEX frontier_entries_bfs
        ON frontier_entries(run_id, status, depth, frontier_id);
      CREATE INDEX frontier_entries_expired_leases
        ON frontier_entries(run_id, lease_expires_at_ms, frontier_id)
        WHERE status = 'leased';
    `
  }),
  Object.freeze({
    version: 4,
    name: "rekey_semantic_frontier_identity",
    sql: `
      SELECT 1;
    `,
    dataMigration: "semantic-frontier-identity-v1"
  })
]);

export const LATEST_SCHEMA_VERSION =
  GRAPH_MIGRATIONS[GRAPH_MIGRATIONS.length - 1]?.version ?? 0;

interface AppliedMigrationRow {
  readonly version: number;
  readonly name: string;
  readonly checksum: string;
}

interface ContractParser<T> {
  parse(value: unknown): T;
}

interface FrontierMigrationRow {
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

interface MigrationFrontierEntry {
  readonly frontierId: string;
  readonly runId: string;
  readonly stateId: string;
  readonly depth: number;
  readonly action: Action;
  readonly pathEdgeIds: readonly string[];
}

interface MigratedFrontier {
  readonly entry: MigrationFrontierEntry;
  readonly status: "completed" | "pending";
  readonly attempt: number;
}

interface MigrationPathEdgeRow {
  readonly source_state_id: unknown;
  readonly target_state_id: unknown;
}

const MIGRATION_LEASE_TOKEN_PATTERN = /^lease_[0-9a-f]{64}$/u;

function checksum(migration: GraphMigration): string {
  return sha256(
    migration.dataMigration === undefined
      ? migration.sql
      : `${migration.sql}\n-- data-migration:${migration.dataMigration}`
  );
}

function migrationRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new GraphMigrationIntegrityError(
      "legacy frontier entry JSON is not an object"
    );
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new GraphMigrationIntegrityError(
      "legacy frontier entry JSON is not a plain object"
    );
  }
  return value as Record<string, unknown>;
}

function migrationExactKeys(
  value: Record<string, unknown>,
  expected: readonly string[]
): void {
  const expectedKeys = new Set(expected);
  if (
    Object.keys(value).some((key) => !expectedKeys.has(key)) ||
    expected.some((key) => !(key in value))
  ) {
    throw new GraphMigrationIntegrityError(
      "legacy frontier entry fields do not match the version-3 contract"
    );
  }
}

function migrationString(value: unknown, detail: string): string {
  if (typeof value !== "string") {
    throw new GraphMigrationIntegrityError(detail);
  }
  return value;
}

function migrationInteger(value: unknown, detail: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    throw new GraphMigrationIntegrityError(detail);
  }
  return value as number;
}

function migrationContract<T>(
  parser: ContractParser<T>,
  value: unknown,
  detail: string
): T {
  try {
    return parser.parse(value);
  } catch {
    throw new GraphMigrationIntegrityError(detail);
  }
}

function semanticFrontierId(
  entry: Pick<MigrationFrontierEntry, "action" | "runId" | "stateId">
): string {
  return `frontier_${sha256(
    stableJson({
      runId: entry.runId,
      stateId: entry.stateId,
      action: entry.action
    })
  )}`;
}

function migrationPathPrecedes(
  candidate: MigrationFrontierEntry,
  existing: MigrationFrontierEntry
): boolean {
  if (candidate.depth !== existing.depth) {
    return candidate.depth < existing.depth;
  }
  return stableJson(candidate.pathEdgeIds) < stableJson(existing.pathEdgeIds);
}

function validateMigrationReplayPath(
  database: Database.Database,
  entry: MigrationFrontierEntry
): void {
  let previousTarget: string | null = null;
  for (const [index, edgeId] of entry.pathEdgeIds.entries()) {
    const edge = database
      .prepare(
        `SELECT source_state_id, target_state_id FROM graph_edges
         WHERE run_id = ? AND edge_id = ?`
      )
      .get(entry.runId, edgeId) as MigrationPathEdgeRow | undefined;
    if (edge === undefined) {
      throw new GraphMigrationIntegrityError(
        "legacy frontier replay path references a missing edge"
      );
    }
    const source = migrationString(
      edge.source_state_id,
      "legacy frontier replay edge source is invalid"
    );
    if (edge.target_state_id === null) {
      throw new GraphMigrationIntegrityError(
        "legacy frontier replay path contains an edge without a target"
      );
    }
    const target = migrationString(
      edge.target_state_id,
      "legacy frontier replay edge target is invalid"
    );
    if (index > 0 && previousTarget !== source) {
      throw new GraphMigrationIntegrityError(
        "legacy frontier replay path is disconnected"
      );
    }
    previousTarget = target;
  }
  if (previousTarget !== null && previousTarget !== entry.stateId) {
    throw new GraphMigrationIntegrityError(
      "legacy frontier replay path does not terminate at its state"
    );
  }
}

function parseFrontierMigrationRow(
  database: Database.Database,
  row: FrontierMigrationRow
): {
  readonly entry: MigrationFrontierEntry;
  readonly status: "completed" | "pending";
  readonly attempt: number;
} {
  const json = migrationString(
    row.entry_json,
    "legacy frontier entry JSON is not text"
  );
  const contentHash = migrationString(
    row.content_hash,
    "legacy frontier content hash is not text"
  );
  if (sha256(json) !== contentHash) {
    throw new GraphMigrationIntegrityError(
      "legacy frontier content hash does not match"
    );
  }

  let parsedValue: unknown;
  try {
    parsedValue = JSON.parse(json) as unknown;
  } catch {
    throw new GraphMigrationIntegrityError(
      "legacy frontier entry JSON cannot be parsed"
    );
  }
  const parsed = migrationRecord(parsedValue);
  migrationExactKeys(parsed, [
    "frontierId",
    "runId",
    "stateId",
    "depth",
    "action",
    "pathEdgeIds"
  ]);
  if (stableJson(parsed) !== json) {
    throw new GraphMigrationIntegrityError(
      "legacy frontier entry JSON is not canonical"
    );
  }

  const runId = migrationContract(
    RunIdSchema,
    parsed.runId,
    "legacy frontier run ID is invalid"
  );
  const stateId = migrationContract(
    StateIdSchema,
    parsed.stateId,
    "legacy frontier state ID is invalid"
  );
  const originalDepth = migrationInteger(
    parsed.depth,
    "legacy frontier depth is invalid"
  );
  const action = migrationContract(
    ActionSchema,
    parsed.action,
    "legacy frontier action is invalid"
  );
  if (!Array.isArray(parsed.pathEdgeIds)) {
    throw new GraphMigrationIntegrityError(
      "legacy frontier replay path is not an array"
    );
  }
  const pathEdgeIds = parsed.pathEdgeIds.map((edgeId) =>
    migrationContract(
      EdgeIdSchema,
      edgeId,
      "legacy frontier replay edge ID is invalid"
    )
  );
  if (new Set(pathEdgeIds).size !== pathEdgeIds.length) {
    throw new GraphMigrationIntegrityError(
      "legacy frontier replay path repeats an edge"
    );
  }

  const persistedId = migrationString(
    parsed.frontierId,
    "legacy frontier ID is invalid"
  );
  const legacyIdentity = {
    runId,
    stateId,
    depth: originalDepth,
    action,
    pathEdgeIds
  };
  const legacyId = `frontier_${sha256(stableJson(legacyIdentity))}`;
  const newId = semanticFrontierId(legacyIdentity);
  if (persistedId !== legacyId && persistedId !== newId) {
    throw new GraphMigrationIntegrityError(
      "legacy frontier identity does not match its content"
    );
  }
  if (
    row.run_id !== runId ||
    row.frontier_id !== persistedId ||
    row.state_id !== stateId ||
    row.depth !== originalDepth
  ) {
    throw new GraphMigrationIntegrityError(
      "legacy frontier entry does not match its indexed values"
    );
  }

  const entry: MigrationFrontierEntry = {
    frontierId: newId,
    runId,
    stateId,
    depth: pathEdgeIds.length,
    action,
    pathEdgeIds
  };
  validateMigrationReplayPath(database, entry);

  if (
    row.status !== "completed" &&
    row.status !== "leased" &&
    row.status !== "pending"
  ) {
    throw new GraphMigrationIntegrityError(
      "legacy frontier status is invalid"
    );
  }
  if (row.status === "leased") {
    throw new GraphMigrationIntegrityError(
      "legacy frontier has an outstanding lease; recover or requeue it with the version-3 runtime before upgrading"
    );
  }
  if (row.lease_owner !== null || row.lease_expires_at_ms !== null) {
    throw new GraphMigrationIntegrityError(
      "inactive legacy frontier retains active lease metadata"
    );
  }
  if (
    row.lease_token !== null &&
    (typeof row.lease_token !== "string" ||
      !MIGRATION_LEASE_TOKEN_PATTERN.test(row.lease_token))
  ) {
    throw new GraphMigrationIntegrityError(
      "legacy frontier lease token is invalid"
    );
  }
  return {
    entry,
    status: row.status,
    attempt: migrationInteger(
      row.attempt,
      "legacy frontier attempt is invalid"
    )
  };
}

function migrateSemanticFrontierIdentity(database: Database.Database): void {
  const rows = database
    .prepare(
      `SELECT run_id, frontier_id, state_id, depth, entry_json, content_hash,
              status, attempt, lease_owner, lease_token, lease_expires_at_ms
       FROM frontier_entries ORDER BY run_id, frontier_id`
    )
    .all() as FrontierMigrationRow[];
  const migrated = new Map<string, MigratedFrontier>();

  for (const row of rows) {
    const candidate = parseFrontierMigrationRow(database, row);
    const key = `${candidate.entry.runId}:${candidate.entry.frontierId}`;
    const existing = migrated.get(key);
    if (existing === undefined) {
      migrated.set(key, {
        entry: candidate.entry,
        status: candidate.status === "completed" ? "completed" : "pending",
        attempt: candidate.attempt
      });
      continue;
    }
    if (
      stableJson({
        runId: existing.entry.runId,
        stateId: existing.entry.stateId,
        action: existing.entry.action
      }) !==
      stableJson({
        runId: candidate.entry.runId,
        stateId: candidate.entry.stateId,
        action: candidate.entry.action
      })
    ) {
      throw new GraphMigrationIntegrityError(
        "semantic frontier identity collision detected"
      );
    }
    migrated.set(key, {
      entry: migrationPathPrecedes(candidate.entry, existing.entry)
        ? candidate.entry
        : existing.entry,
      status:
        existing.status === "completed" || candidate.status === "completed"
          ? "completed"
          : "pending",
      attempt: Math.max(existing.attempt, candidate.attempt)
    });
  }

  database.prepare("DELETE FROM frontier_entries").run();
  const insert = database.prepare(
    `INSERT INTO frontier_entries
      (run_id, frontier_id, state_id, depth, entry_json, content_hash,
       status, attempt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const frontier of [...migrated.values()].sort((left, right) =>
    left.entry.runId === right.entry.runId
      ? left.entry.frontierId < right.entry.frontierId
        ? -1
        : left.entry.frontierId > right.entry.frontierId
          ? 1
          : 0
      : left.entry.runId < right.entry.runId
        ? -1
        : 1
  )) {
    const json = stableJson(frontier.entry);
    insert.run(
      frontier.entry.runId,
      frontier.entry.frontierId,
      frontier.entry.stateId,
      frontier.entry.depth,
      json,
      sha256(json),
      frontier.status,
      frontier.attempt
    );
  }
}

function applyDataMigration(
  database: Database.Database,
  migration: GraphMigration
): void {
  if (migration.dataMigration === "semantic-frontier-identity-v1") {
    migrateSemanticFrontierIdentity(database);
  }
}

function configureDatabase(database: Database.Database): void {
  if (database.inTransaction) {
    throw new GraphMigrationIntegrityError(
      "migrations cannot start inside an existing transaction"
    );
  }

  const journalMode = database.pragma("journal_mode = WAL", { simple: true });
  if (journalMode !== "wal") {
    throw new GraphMigrationIntegrityError(
      `WAL journal mode is unavailable (received ${String(journalMode)})`
    );
  }
  database.pragma("foreign_keys = ON");
  database.pragma("busy_timeout = 5000");
}

function validateLedger(rows: readonly AppliedMigrationRow[]): void {
  for (const [index, row] of rows.entries()) {
    const migration = GRAPH_MIGRATIONS[index];
    if (migration === undefined || row.version !== migration.version) {
      throw new GraphMigrationIntegrityError(
        `unknown or non-contiguous migration version ${row.version}`
      );
    }
    if (row.name !== migration.name || row.checksum !== checksum(migration)) {
      throw new GraphMigrationIntegrityError(
        `migration ${row.version} does not match the registered definition`
      );
    }
  }
}

/** Configure SQLite and apply every pending schema migration in one transaction. */
export function applyMigrations(database: Database.Database): void {
  configureDatabase(database);

  database.transaction(() => {
    database.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        checksum TEXT NOT NULL
      );
    `);

    const rows = database
      .prepare(
        "SELECT version, name, checksum FROM schema_migrations ORDER BY version"
      )
      .all() as AppliedMigrationRow[];
    validateLedger(rows);

    const record = database.prepare(
      "INSERT INTO schema_migrations (version, name, checksum) VALUES (?, ?, ?)"
    );
    for (const migration of GRAPH_MIGRATIONS.slice(rows.length)) {
      database.exec(migration.sql);
      applyDataMigration(database, migration);
      record.run(migration.version, migration.name, checksum(migration));
    }
  })();
}
