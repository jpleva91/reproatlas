import Database from "better-sqlite3";

export const SELECTED_SQLITE_DRIVER = "better-sqlite3" as const;
export const SELECTED_SQLITE_DRIVER_VERSION = "12.11.1" as const;

export interface SqliteDriverSpikeReport {
  readonly databasePath: string;
  readonly selection: {
    readonly driver: typeof SELECTED_SQLITE_DRIVER;
    readonly version: typeof SELECTED_SQLITE_DRIVER_VERSION;
  };
  readonly runtime: {
    readonly node: string;
    readonly platform: NodeJS.Platform;
    readonly architecture: string;
    readonly modulesAbi: string | null;
    readonly napi: string | null;
  };
  readonly install: {
    readonly nativeAddon: true;
    readonly strategy: "prebuilt-or-node-gyp-fallback";
  };
  readonly sqlite: {
    readonly version: string;
    readonly journalMode: "wal";
  };
  readonly transaction: {
    readonly committedLabels: readonly string[];
    readonly rolledBackLabels: readonly string[];
  };
  readonly durability: {
    readonly closedAndReopened: true;
    readonly persistedRowCount: number;
  };
  readonly foreignKeys: {
    readonly enabled: boolean;
    readonly invalidInsertRejected: boolean;
    readonly errorCode: string | null;
  };
}

function stringValue(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new TypeError(`${label} must be a string.`);
  }
  return value;
}

function numberValue(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new TypeError(`${label} must be a safe integer.`);
  }
  return value;
}

function errorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return null;
  }
  return typeof error.code === "string" ? error.code : null;
}

function rollbackIfNeeded(database: Database.Database): void {
  if (database.inTransaction) {
    database.exec("ROLLBACK");
  }
}

export function runSqliteDriverSpike(
  databasePath: string
): SqliteDriverSpikeReport {
  let foreignKeysEnabled = false;
  let committedLabels: readonly string[] = [];
  let rolledBackLabels: readonly string[] = [];

  const database = new Database(databasePath);
  try {
    database.pragma("journal_mode = WAL");
    database.pragma("foreign_keys = ON");
    foreignKeysEnabled =
      numberValue(
        database.pragma("foreign_keys", { simple: true }),
        "foreign_keys pragma"
      ) === 1;

    database.exec(`
      CREATE TABLE graph_parent (
        id INTEGER PRIMARY KEY
      );
      CREATE TABLE graph_event (
        id INTEGER PRIMARY KEY,
        parent_id INTEGER NOT NULL REFERENCES graph_parent(id),
        label TEXT NOT NULL UNIQUE
      );
      INSERT INTO graph_parent (id) VALUES (1);
    `);

    const insert = database.prepare(
      "INSERT INTO graph_event (parent_id, label) VALUES (?, ?)"
    );

    database.exec("BEGIN IMMEDIATE");
    try {
      insert.run(1, "committed");
      database.exec("COMMIT");
    } catch (error) {
      rollbackIfNeeded(database);
      throw error;
    }

    database.exec("BEGIN IMMEDIATE");
    try {
      insert.run(1, "rolled-back");
      database.exec("ROLLBACK");
    } catch (error) {
      rollbackIfNeeded(database);
      throw error;
    }

    const labels = database
      .prepare("SELECT label FROM graph_event ORDER BY id")
      .pluck()
      .all();
    committedLabels = labels.map((label) =>
      stringValue(label, "committed transaction label")
    );
    rolledBackLabels = committedLabels.filter(
      (label) => label === "rolled-back"
    );
  } finally {
    database.close();
  }

  const reopened = new Database(databasePath);
  try {
    reopened.pragma("foreign_keys = ON");
    const journalMode = stringValue(
      reopened.pragma("journal_mode", { simple: true }),
      "journal_mode pragma"
    );
    if (journalMode !== "wal") {
      throw new Error(`Expected WAL journal mode, received ${journalMode}.`);
    }

    const persistedRowCount = numberValue(
      reopened.prepare("SELECT count(*) FROM graph_event").pluck().get(),
      "persisted graph row count"
    );
    const sqliteVersion = stringValue(
      reopened.prepare("SELECT sqlite_version()").pluck().get(),
      "SQLite runtime version"
    );

    let invalidInsertRejected = false;
    let invalidInsertErrorCode: string | null = null;
    try {
      reopened
        .prepare("INSERT INTO graph_event (parent_id, label) VALUES (?, ?)")
        .run(999, "invalid-parent");
    } catch (error) {
      invalidInsertErrorCode = errorCode(error);
      if (invalidInsertErrorCode !== "SQLITE_CONSTRAINT_FOREIGNKEY") {
        throw error;
      }
      invalidInsertRejected = true;
    }

    return {
      databasePath,
      selection: {
        driver: SELECTED_SQLITE_DRIVER,
        version: SELECTED_SQLITE_DRIVER_VERSION
      },
      runtime: {
        node: process.versions.node,
        platform: process.platform,
        architecture: process.arch,
        modulesAbi: process.versions.modules ?? null,
        napi: process.versions.napi ?? null
      },
      install: {
        nativeAddon: true,
        strategy: "prebuilt-or-node-gyp-fallback"
      },
      sqlite: {
        version: sqliteVersion,
        journalMode
      },
      transaction: {
        committedLabels,
        rolledBackLabels
      },
      durability: {
        closedAndReopened: true,
        persistedRowCount
      },
      foreignKeys: {
        enabled: foreignKeysEnabled,
        invalidInsertRejected,
        errorCode: invalidInsertErrorCode
      }
    };
  } finally {
    reopened.close();
  }
}
