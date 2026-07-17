import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";

import { runSqliteDriverSpike } from "../src/spike.js";

const require = createRequire(import.meta.url);
const installedDriver = require("better-sqlite3/package.json") as {
  readonly version: string;
};
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { force: true, recursive: true })
    )
  );
});

describe("better-sqlite3 driver spike", () => {
  it("commits, rolls back, reopens durably, enforces foreign keys, and uses WAL", async () => {
    const directory = await mkdtemp(join(tmpdir(), "reproatlas-sqlite-spike-"));
    temporaryDirectories.push(directory);
    const databasePath = join(directory, "graph.sqlite");

    const report = runSqliteDriverSpike(databasePath);

    const databaseStats = await stat(databasePath);
    expect(databaseStats.isFile()).toBe(true);
    expect(report.selection).toEqual({
      driver: "better-sqlite3",
      version: "12.11.1"
    });
    expect(report.transaction).toEqual({
      committedLabels: ["committed"],
      rolledBackLabels: []
    });
    expect(report.durability).toEqual({
      closedAndReopened: true,
      persistedRowCount: 1
    });
    expect(report.foreignKeys).toEqual({
      enabled: true,
      invalidInsertRejected: true,
      errorCode: "SQLITE_CONSTRAINT_FOREIGNKEY"
    });
    expect(report.sqlite.journalMode).toBe("wal");
    expect(report.sqlite.version).toMatch(/^3\./);
    expect(report.install).toEqual({
      nativeAddon: true,
      strategy: "prebuilt-or-node-gyp-fallback"
    });
    expect(report.runtime).toMatchObject({
      node: process.versions.node,
      platform: process.platform,
      architecture: process.arch,
      modulesAbi: process.versions.modules
    });
    expect(report.runtime.napi).toBe(process.versions.napi ?? null);
    expect(installedDriver.version).toBe("12.11.1");

    const reopened = new Database(databasePath);
    try {
      reopened.pragma("foreign_keys = ON");
      const labels = reopened
        .prepare("SELECT label FROM graph_event ORDER BY id")
        .pluck()
        .all();
      expect(labels).toEqual(["committed"]);
      expect(reopened.pragma("journal_mode", { simple: true })).toBe("wal");
      expect(() =>
        reopened
          .prepare(
            "INSERT INTO graph_event (parent_id, label) VALUES (?, ?)"
          )
          .run(999, "invalid-parent")
      ).toThrowError(
        expect.objectContaining({ code: "SQLITE_CONSTRAINT_FOREIGNKEY" })
      );
    } finally {
      reopened.close();
    }
  });
});
