# Implementation Plan: ReproAtlas

**Implementation branch**: `codex/m0-foundation`

**Date**: 2026-07-16

**Spec**: [spec.md](spec.md)

**Implementation status**: M0 implemented and clean-clone verified 2026-07-17;
operator checkpoint review, M1, and RB0 remain gated

## Summary

Build ReproAtlas as a framework-neutral production-evidence engine. Static
capability adapters discover a normalized Surface IR. A deterministic
Playwright crawler explores runtime states against atomically restorable
environment domains. The evidence graph is the sole intermediate
representation consumed by findings, replays, tests, documentation, diffs,
and the production dossier.

The riskiest bet is not browser automation. It is fast, verified isolation of
all mutable application state. Work therefore proceeds contract-first and
risk-first: schemas and canonical identity, then environment isolation, then
one complete explore-to-replay slice, and only afterward broad adapters and
reporting.

## Technical context

| Area | Decision |
|---|---|
| Runtime | Node >= 20, ESM |
| Language | strict TypeScript |
| Workspace | pnpm workspaces |
| Unit/integration tests | Vitest |
| Browser | Playwright Chromium first; other projects remain manifest dimensions |
| Graph metadata | SQLite behind a storage interface; driver chosen by M0 spike |
| Evidence | content-addressed local directory with restrictive permissions |
| Persisted contracts | JSON Schema plus generated TypeScript types where useful |
| External effects | deterministic intercept/inject/transcript harnesses; unknown egress blocked |
| Initial target | ReadyBench local formal stack, only after operator clearance |
| First-party adapters | ReadyBench capability bundle, Next.js, Angular |
| Optional intelligence | provider-neutral LLM package with no core dependency |

## Architecture decisions

### A1 — The evidence graph is the only product IR

Crawler, adapters, oracles, and state domains write versioned graph facts and
evidence references. Compilers consume that API only. This prevents each
exporter or plugin from inventing a parallel model.

### A2 — Static discovery is hypothesis; runtime observation is authority

Adapters emit provenance-tagged Surface IR. Dynamic routes or endpoints that
cannot be resolved statically remain inferred/unknown until observed.

### A3 — ReadyBench is a preset, not a special engine

`preset-readybench` composes Nx, React Router, Express, Prisma, and Inngest
capabilities plus target configuration hints. Each capability must be useful
outside ReadyBench and pass the common adapter conformance kit.

### A4 — Angular is first-class v1 breadth

Angular support covers standard Angular CLI and Nx, standalone and NgModule
apps, lazy/nested/parameterized routes, guards/resolvers, forms, HttpClient,
SSR/hydration, and zone/zoneless settling. It follows the ReadyBench proof so
the core engine is tested before breadth is added.

### A5 — Environment isolation is composable and fail-closed

`EnvironmentController` coordinates `StateDomain`s. A branch is valid only
after every configured domain restores and re-fingerprints successfully. A
partial restore taints and ends the run. Destructive restore requires an
ownership sentinel.

### A6 — Characterization and intent are different products

Observed flows compile to characterization tests. They become approved
regression assertions only after review. Finding paths remain quarantined until
the fix replay passes.

### A7 — Determinism is defined canonically

The same frozen run manifest must produce identical canonical node/edge/
finding IDs. Wall-clock timestamps, storage paths, and binary artifact encoding
are explicitly excluded from canonical identity. Cross-build semantic flow
signatures exclude the run manifest; run-bound occurrence IDs retain exact
evidence provenance.

### A8 — External writes are explicit

Remote targets are refused by default. GitHub triage is dry-run unless
`--apply` is present. LLM suggestions are cached inputs; replay never calls a
model.

### A9 — Extension APIs are experimental until exercised

Persisted schemas are versioned immediately. TypeScript extension stability is
not promised until at least ReadyBench, Next.js, and Angular have exercised the
contracts.

### A10 — Blind means process isolation, not an in-process denylist

The ReadyBench runner receives a read-only source projection with no `.git`,
tests, QA/spec documents, truth data, or host filesystem. It runs in a
restricted container/VM. A separate offline scorer sees the frozen run output
and truth corpus only after crawling completes.

### A11 — External systems are explorable through deterministic effects

Target processes start behind an egress enforcement boundary. First-party
effect harnesses return frozen responses, inject inbound webhooks/events, join
checkpoint/restore, and emit semantic transcripts. Unknown effects fail
closed, so payment, email, AI, and messaging paths are either safely modeled or
explicitly reported blocked.

### A12 — Bundle consistency and origin trust are separate

The dossier has one Merkle-style root over its manifest and referenced
artifacts. Self-contained verification proves consistency/corruption only.
Pitch/CI tamper verification supplies the expected root out of band from a
protected CI attestation or separately published digest. Optional signatures
can wrap the same root later.

### A13 — Product lifecycles are multi-actor state paths

Actors use isolated browser contexts over one checkpointed environment. Actor
switches, job advancement, inbound events, and transcript-derived links are
typed graph actions, so cross-role lifecycles replay as one path. Missing actor
provisioning is reported as residual coverage rather than quietly skipped.

## Dependency graph

```text
contracts + schemas + canonicalization + redaction
                 │
         evidence CAS + graph store
                 │
    adapter SDK  ├──────── state-domain SDK
         │       │                │
 Surface IR      │       EnvironmentController
         └───────┴───────────────┐
                                 │
                    Playwright branch executor
                                 │
                  frontier + replay + core oracles
                                 │
                  findings + reports + compilers
                                 │
               ReadyBench blind benchmark proof
                         ┌───────┴───────┐
                  Angular adapter   Next.js adapter
                         └───────┬───────┘
                       diff / extended packs
                                 │
                      plugins / safe triage / v1
```

## Implementation phases

### Phase 0 — Publishable planning and workspace foundation

Create the workspace, verification scripts, versioned contracts, canonical
serialization, redaction corpus, content-addressed evidence storage, graph
driver spike and resumable repository foundation, adapter conformance kit, and
minimal `init`/`doctor` vertical slice. No browser crawler yet.

**Checkpoint**:

- clean install, lint, typecheck, test, and build;
- schema round trips are deterministic;
- secret canaries cannot reach persisted evidence;
- storage driver choice documented with install/portability evidence;
- graph records survive reopen and resume operations are idempotent;
- `init && doctor` pass against a minimal local fixture.

### Phase 1 — Isolation before exploration

Implement state-domain coordination and the smallest domains needed to prove
atomic restore: fake fault-injection domain, Postgres, browser/time,
SQLite, MySQL, filesystem, MinIO, Inngest, and process state. Add ownership sentinels, a
target-process supervisor, server log/coverage capture, runtime egress
enforcement, and deterministic external-effect intercept/inject/transcripts.

**Checkpoint**:

- every domain mutates, restores, and matches its prior fingerprint;
- a partial restore stops the run;
- queued work and object/file state cannot leak between branches;
- same-count database replacements change the digest;
- Postgres, SQLite (including WAL state), and MySQL restore/provider matrices
  pass their shared domain conformance suite;
- target processes cannot bypass the effect/egress boundary and every modeled
  outbound or injected inbound effect has a replayable transcript;
- p50/p95 restore timings are reported per domain and in aggregate.

### Phase 2 — One complete explore-to-replay slice

Add stable action enumeration, deterministic inputs, settle/quiescence, actor
provisioning, cross-actor/system actions, branch execution, BFS/resume,
evidence capture, redaction, and core oracles.
Deliver one fixture path from start state through mutation, finding, exact
replay, and report.

**Checkpoint**:

- interrupted and uninterrupted runs have identical canonical graphs;
- a seeded buyer -> worker/effect -> candidate fixture replays as one typed
  multi-actor path with isolated session storage;
- `FLAKY_PATH` states never branch;
- every gating finding replays 3/3;
- adversarial canvas/video/background-image/cross-origin/QR screenshot fixtures
  are masked or suppressed with receipts and leak no canary;
- core Bug Zoo recall >= 80%, with severity and eligibility reported;
- zero crawler crashes and uncontrolled external side effects.

### Phase 3 — ReadyBench capability bundle and blind proof

Implement Nx, React Router, Express, Prisma, and Inngest adapters, then compose
them as `preset-readybench`. After explicit operator clearance, freeze a
dedicated ReadyBench worktree and benchmark manifest. Build a source-only
projection and run it inside the restricted blind boundary; tests/docs/truth,
`.git`, and the host filesystem are never mounted. Configure deterministic
effect fixtures, a separately escrowed fault campaign, and an independently
reviewed route/API/journey/case eligibility ledger before the two-run crawl and
offline scoring. Bind their roots into one protected preregistration manifest
that every run, scorer, and dossier verifies.

**Checkpoint**:

- active ReadyBench worktrees are untouched;
- adversarial blind-run probes cannot read excluded files or Git objects;
- all declared ReadyBench actors receive isolated runs;
- canonical graphs match across two seeded runs;
- the eligibility ledger reports every one of the 77 journeys/313 cases by
  actor, priority, status, and reason; journeys and QA cases are separate, and
  each has eligible share >=90% of P0 and >=80% of P1 truth items;
- all shipped in-scope route/API truth items are included, and the sealed fault
  campaign has >=2 valid faults in each required category plus >=6 critical
  faults across >=3 categories;
- eligible static route/API precision >=95% and recall >=90%;
- eligible P0/P1/overall workflow recovery reaches >=90%/>=80%/>=80% for the
  sealed journey and QA-case corpora independently;
- eligible critical fault recall is 100%, severity-weighted recall >=90%, and
  gating false-positive rate <=5% against sealed faults/Bug Zoo;
- the scored crawl and residual frontier are frozen for the proof gate.

### Phase 4 — Compilers and baseline diff

Compile characterization Playwright, pinned workflow docs, inventories,
HTML/JUnit/Mermaid, residual-risk ledger, and dossier. Add compatible baseline
diffing and CI exit semantics, then complete the ReadyBench proof gate against
the frozen blind crawl.

**Checkpoint**:

- every assertion traces to evidence;
- generated tests pass 5/5, keep nuisance failures <=5%, and detect >=90% of
  eligible registered behavior mutants;
- seeded regression exits 2;
- incompatible baseline fails with an actionable error;
- the verified ReadyBench dossier binds the frozen run, scores, replays,
  generated outputs, coverage dimensions, and unknowns, and `reproatlas verify
  --expect <protected-root>` rejects any changed bundle.

### Phase 5 — Angular, Next.js, and data-provider qualification

Implement Angular and Next.js adapters against dedicated fixtures and the
common conformance kit. Qualify Prisma/PostgreSQL, Prisma/SQLite, and
Prisma/MySQL through the installed CLI and complete mutation/restore/replay
path. The core crawler must remain unchanged.

**Checkpoint**:

- Angular CLI and Nx, standalone and NgModule, lazy routes, guards, forms,
  HttpClient, SSR/hydration, and zone/zoneless fixtures pass;
- Next App and Pages Router, route-handler, server-action, middleware, and
  hydration fixtures pass;
- Prisma/PostgreSQL, Prisma/SQLite, and Prisma/MySQL each pass automatic
  provider selection and the full init/doctor/crawl/mutate/restore/replay path;
- adapter output reconciles with runtime observation.

### Phase 6 — Full product breadth

Add optional LLM inputs/judges, axe/visual/metamorphic packs, API fuzzing,
safe GitHub triage, an installable Spec Factory `reproatlas-qa` skill/capability,
Claude Code plugin, documentation, release hardening, and npm distribution.

**Checkpoint**:

- `llm: null` parity remains green;
- LLM-only findings never gate;
- triage dry-run is default and lifecycle applies only with explicit `--apply`;
- integrations contain no engine logic;
- a clean Spec Factory fixture installs `SKILL.md` plus a schema-valid
  `provider: other`/`QA Engineer` capability manifest, binds it as a stage leaf,
  enforces `side_effect_policy: worktree_write`, drives the installed CLI,
  persists the normalized envelope/provenance event, and answers impact
  questions using only public artifacts/query commands;
- clean supported repository reaches its first local finding in under ten
  minutes.

## Parallelization

After contract/schema decisions land:

- canonicalization and redaction can proceed in parallel;
- graph store and evidence CAS can proceed in parallel;
- independent state domains can proceed after the coordinator contract;
- Nx/React Router/Express/Prisma/Inngest adapters can proceed after Surface IR;
- Angular and Next.js adapters can proceed in parallel after the ReadyBench
  proof freezes core contracts;
- compilers can proceed independently once evidence-graph read APIs stabilize.

Sequential gates:

- canonical identities before graph migrations;
- state-domain contract before concrete domains;
- verified isolation before mutating crawl branches;
- one vertical crawler slice before broad oracles;
- ReadyBench blind harness before any target QA corpus is read;
- benchmark proof before claiming framework breadth or production readiness.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| State explosion | High | hard caps, residual frontier, semantic normalization, deterministic prioritization |
| False state merges | High | actor/tenant/flag/browser dimensions, domain digests, adversarial paired-state fixtures |
| Partial restore | Critical | ownership sentinel, quiescence, dependency order, re-fingerprint, taint-and-stop |
| Uncontrolled side effect | Critical | egress allowlist, disposable-domain requirement, mock fabric, fail-closed action policy |
| Evidence leaks secrets | Critical | redact before persistence across every medium, canary corpus, restrictive permissions |
| Screenshot bypass | Critical | unsafe raster surfaces suppressed by default, adversarial visual canaries, receipts |
| Generated tests canonize bugs | High | characterization label, quarantine, explicit intent approval |
| Artifact swamp | Medium | finding dedup, ranked flow selection, concise dossier plus drill-down evidence |
| Benchmark leakage | High | source-only projection, truth corpus outside runner, audited reads |
| Eligibility gaming | High | preregistered rubric, per-item counts/reasons, independent review, minimum eligible-share gates |
| Blind-run escape | Critical | source-only projection, restricted container/VM, no host/Git/scorer mounts |
| Third-party effects block flows | High | deterministic effect harnesses, inbound injection, semantic transcripts |
| Overfit Bug Zoo | High | sealed faults, unknown ReadyBench bonus, second unfamiliar repository |
| Premature API stability | Medium | experimental TS contracts, versioned persisted formats, conformance fixtures |
| Native SQLite install friction | Medium | M0 driver spike and clean-machine rehearsal before commitment |

## Verification policy

Each task follows RED -> GREEN -> REFACTOR when it adds behavior. After each
increment run the narrowest relevant test, typecheck/build when package
boundaries change, and commit only a green logical slice. Full root
verification is required before push, not repeated without intervening changes.

## Approval gate

Implementation begins only after the operator reviews this plan and
`tasks.md`. Approval authorizes M0 only; ReadyBench access still has its own
explicit RB.0 clearance gate.
