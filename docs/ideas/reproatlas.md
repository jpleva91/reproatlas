# ReproAtlas: Production Evidence Engine

## Problem Statement

How might we turn a runnable full-stack repository with no trusted tests or
documentation into an executable map of its behavior, maximize defect
discovery, and produce auditable evidence of what works, what fails, and what
remains unknown?

## Recommended Direction

Build ReproAtlas as a standalone TypeScript product whose central artifact is
a provenance-rich evidence graph. Nodes describe application and environment
states. Edges describe user or system actions. Both link to screenshots, logs,
network traffic, coverage, and mutations across databases, queues, object
storage, filesystems, process state, and browser state.

The graph is an intermediate representation compiled into reproducible
findings, Playwright tests, workflow documentation, route/API/role inventories,
build diffs, and a production-readiness dossier. Framework adapters normalize
source-level discovery into a common Surface IR. ReadyBench, Next.js, and
Angular are first-class adapters; the execution and evidence engine remains
framework-neutral.

Every generated claim is labeled `declared`, `observed`, `inferred`, or
`verified`. Observed behavior begins as characterization, never silently as
approved intent.

## Key Assumptions to Validate

- [ ] Blind discovery recovers meaningful ReadyBench behavior. Validate by
  hiding its tests and QA docs, then score against its sealed truth set.
- [ ] Environment branches can restore Postgres, queues/workers, object
  storage, files, caches, browser state, and time atomically enough to crawl.
- [ ] Stable state and action identities produce identical normalized graphs
  across identical seeded runs.
- [ ] Generated tests survive harmless copy/layout changes while detecting
  genuine behavior regressions.
- [ ] A fresh reviewer can reproduce and explain a finding from its evidence
  packet without access to crawler internals.
- [ ] The adapter boundary survives implementation against a second,
  unfamiliar application without redesigning the evidence graph.

## MVP Scope

The first proof blindly reconstructs and verifies ReadyBench from a pinned,
isolated worktree. It includes source discovery for Nx, React Router, Express,
Prisma, and Inngest; deterministic exploration across its principal roles;
environment-level checkpoint/restore; core deterministic oracles; exact
replay; Playwright and workflow-doc compilation; a coverage/unknowns ledger;
deterministic external-effect fixtures/transcripts; and a content-addressed,
offline-verifiable production dossier.

The crawl runs in an isolated source-only projection with no tests, QA/spec
documents, `.git`, host filesystem, or truth corpus. The proof is scored only
after crawling against ReadyBench's sealed route, journey, QA-case, Playwright,
and independently escrowed fault inventories.

## Not Doing Yet (and Why)

- **Production access** — the local formal stack is sufficient to validate the
  engine without risking real data or side effects.
- **Hosted service and accounts** — neither tests the central technical bet.
- **Universal framework support** — adapter contracts are generic, but only
  ReadyBench, Next.js, and Angular are committed first-party targets.
- **LLM runtime dependency** — optional enhancement must not weaken
  deterministic execution or offline use.
- **Automatic intent approval** — generated characterization requires review
  before promotion to regression assertions.
- **GitHub triage, broad API fuzzing, and marketplace packaging** — these ship
  after isolation, exploration, replay, and compilation are trustworthy.
- **Changes to an active ReadyBench worktree** — benchmark work begins only in
  a dedicated worktree after operator clearance.

## Open Questions

- Which ReadyBench commit becomes the frozen benchmark baseline?
- What date must the first production/VC dossier be ready?
- Which second repository proves that the adapter boundary generalizes?
- When should `reproatlas` be reserved on npm?
- Does the name require trademark and domain clearance before announcement?
