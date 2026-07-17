import { sha256 } from "@reproatlas/core";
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
  })
]);

export const LATEST_SCHEMA_VERSION =
  GRAPH_MIGRATIONS[GRAPH_MIGRATIONS.length - 1]?.version ?? 0;

interface AppliedMigrationRow {
  readonly version: number;
  readonly name: string;
  readonly checksum: string;
}

function checksum(migration: GraphMigration): string {
  return sha256(migration.sql);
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
      record.run(migration.version, migration.name, checksum(migration));
    }
  })();
}
