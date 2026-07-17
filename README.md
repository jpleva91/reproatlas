# ReproAtlas

**Map every reachable behavior. Reproduce every failure. Prove what was tested.**

ReproAtlas is an autonomous production-evidence engine for full-stack web
applications. Given a runnable repository, it builds an evidence-backed map of
reachable behavior, finds reproducible defects, compiles observed flows into
Playwright tests and documentation, and reports both verified coverage and
what remains unknown.

The complete bounded-run graph remains machine-readable. Human workflow docs
are a deterministic projection, with every omitted observed edge and every
unexecuted candidate retained in a linked ledger.

Cross-role sessions, background jobs, webhooks, and modeled external effects
are explicit graph actions. Branch isolation covers browser state, PostgreSQL,
SQLite, MySQL, queues, object storage, files, process caches, and fixed time.

The crawler is deterministic and does not require an LLM. Optional language
models may improve input generation, semantic judgment, and triage, but they
never own execution, evidence, or CI authority.

## Status

M0 foundation is implemented and clean-clone verified. It ships the versioned
artifact contracts, canonical identity and redaction primitives,
content-addressed evidence storage, transactional/resumable SQLite graph
metadata, adapter conformance and Surface IR reconciliation, the safe
`init`/`doctor`/`surface` CLI slice, and a Bug Zoo proof driven through a
locally packed and installed release set.

M0 does **not** yet crawl a browser, isolate an application's mutable runtime,
emit bug findings, generate Playwright tests or flow documentation, or make a
coverage claim. M1 environment isolation and the separate ReadyBench blind
evaluation gate remain closed pending operator checkpoint review.
M0 supports Linux and macOS; Windows remains gated until evidence-store ACL
hardening is implemented and verified.

The reviewed product contract is recorded in:

- [Product specification](specs/001-reproatlas/spec.md)
- [Architecture and implementation plan](specs/001-reproatlas/plan.md)
- [Executable task breakdown](specs/001-reproatlas/tasks.md)
- [M0 verification evidence](docs/m0-evidence.md)
- [Original product one-pager](docs/ideas/reproatlas.md)

The first proving ground will be a blind evaluation against ReadyBench: ReproAtlas
may inspect application source and a local runtime, but not ReadyBench's
existing tests, QA documentation, or flow inventories until scoring time.

## Product shape

```text
runnable repository + isolated environment
                    ↓
        static surface discovery
                    +
      deterministic state exploration
                    ↓
             evidence graph
      ┌─────────────┼─────────────┐
      ↓             ↓             ↓
  findings      tests/docs    release dossier
```

First-class adapters are planned for:

- ReadyBench: Nx, React Router, Express, Prisma, and Inngest
- Next.js: App Router, Pages Router, route handlers, and server actions
- Angular: standalone and NgModule routing, lazy routes, guards, forms,
  HttpClient, and both Nx and standard Angular workspaces
- Prisma data isolation: PostgreSQL, SQLite, and MySQL qualified end to end

## Safety

ReproAtlas refuses remote targets by default, never follows off-origin links,
redacts secrets before persistence, and treats incomplete environment restore
as an infrastructure failure. It proves the declared exploration scope; it
does not claim that an application is bug-free.

## License

[MIT](LICENSE)
