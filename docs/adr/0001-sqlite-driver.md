# ADR 0001: Use better-sqlite3 for graph metadata

- **Status:** Accepted
- **Date:** 2026-07-17
- **Decision owner:** ReproAtlas M0

## Context

ReproAtlas needs a local, transactional graph store for canonical states,
edges, residual frontier entries, findings, and resumable crawl checkpoints.
The repository supports Node 20, so the driver must work on that runtime today,
survive close/reopen cycles, enforce foreign keys, and support SQLite WAL mode.
The store is a single-process control-plane database, not a public request-path
database.

## Options considered

| Option | Node 20 | Maintenance and distribution | Fit |
|---|---:|---|---|
| [`better-sqlite3` 12.11.1](https://github.com/WiseLibs/better-sqlite3) | Yes | Maintained native addon; prebuilt binaries for supported LTS releases with a `node-gyp` source-build fallback | Best fit |
| [`node:sqlite`](https://nodejs.org/api/sqlite.html) | No | Built into Node beginning in 22.5.0, so adopting it would violate the Node 20 runtime contract | Revisit when Node 20 support ends |
| [`node-sqlite3`](https://github.com/TryGhost/node-sqlite3) | Yes | The official repository is deprecated/unmaintained; callback-oriented native API | Rejected |
| [`sql.js`](https://github.com/sql-js/sql.js) | Yes | Maintained WebAssembly build, but its normal model loads/exports a database image instead of exercising native file locking and WAL durability | Rejected |

## Decision

Pin `better-sqlite3` at `12.11.1` and its TypeScript declarations at
`@types/better-sqlite3` `7.6.13`. Enable `PRAGMA foreign_keys = ON` on every
connection and use WAL for the graph repository. The executable spike proves a
file-backed commit, rollback, close/reopen durability, foreign-key rejection,
and WAL mode on the supported runtime.

`node:sqlite` is not a viable baseline while ReproAtlas supports Node 20. The
[Node API history](https://nodejs.org/api/sqlite.html) records its introduction
in Node 22.5.0. It should be reevaluated when the minimum runtime moves beyond
Node 20 and its portability/performance are measured against this spike.

## Native installation tradeoff

The selected package is a native addon. Its
[`install` path](https://github.com/WiseLibs/better-sqlite3/blob/v12.11.1/package.json)
first requests a prebuilt binary and falls back to a local `node-gyp` release
build. The prebuilt path keeps supported LTS installs fast. The fallback makes
unusual platforms possible, but requires a working compiler toolchain, Python,
and SQLite addon build prerequisites. Clean-machine CI and release rehearsals
must cover supported OS/architecture combinations; `doctor` should report an
actionable infrastructure error when the binding cannot load.

This tradeoff is accepted because `better-sqlite3` explicitly supports Node 20
and supplies the native file-backed semantics required by the graph. Pinning the
exact version prevents an unnoticed native ABI or bundled-SQLite change.

## M0 platform support

The authoritative M0 matrix is Linux and macOS. Windows is excluded at the CLI
package metadata boundary: Node's POSIX-style `chmod` behavior does not provide
the restrictive Windows ACL guarantee required by the evidence store. Windows
support may be added only with explicit DACL hardening, an executable ACL test,
and a clean-machine native-driver rehearsal. Until then, refusing installation
is safer than silently persisting evidence under inherited broad permissions.

## Synchronous API implications

`better-sqlite3` executes statements synchronously and therefore blocks the
Node event loop while a query runs. ReproAtlas must keep statements small,
indexed, and transaction-batched; expensive reporting queries can move to a
worker thread if measurements justify it. It must not place the graph store on
an unrelated HTTP request path.

The tradeoff fits this workload: the crawler already serializes branch
selection, graph mutation, and checkpoint publication, while SQLite serializes
writes. Synchronous transaction boundaries make ordering and crash recovery
easier to reason about, and graph rows are compact metadata rather than large
evidence blobs. Large artifacts remain in the content-addressed evidence store.
The selected project also recommends WAL for performance; see its
[performance guidance](https://github.com/WiseLibs/better-sqlite3/blob/v12.11.1/docs/performance.md)
and SQLite's [WAL documentation](https://www.sqlite.org/wal.html).

## Consequences

- M0 gains a deterministic, file-backed transactional prototype on Node 20.
- The graph repository must open connections with foreign keys enabled and
  verify WAL rather than assuming either setting.
- Native installability becomes part of the supported-platform test matrix.
- Long-running synchronous SQL is a defect; query latency must be measured and
  kept outside browser/event observation loops.
- A future migration to `node:sqlite` remains possible behind the graph storage
  interface, but only after a compatibility and performance spike.
