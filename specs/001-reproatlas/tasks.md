# Tasks: ReproAtlas

**Input**: [spec.md](spec.md) and [plan.md](plan.md)

**Status**: M0 implementation complete and clean-clone verified 2026-07-17;
operator checkpoint review gates M1 and RB0

**Rule**: Every behavioral task is test-first, independently committable, and
touches no more than five hand-authored files. Generated artifacts are not
committed unless a task explicitly defines a reviewed fixture. Lockfiles and
generated public JSON Schemas explicitly named by a task are reviewed build
inputs and do not count as hand-authored files.

**Recorded M0 process exceptions**: T012A and T013 each touched eight
hand-authored files in their implementation commits, exceeding the five-file
task target. Their acceptance contracts remain independently verified, but the
exception is retained here rather than rewritten out of history. Later work
must split at the boundary before implementation when a task grows past five
files.

## Format

`[ID] [P?] Description — Acceptance — Verification — Likely files`

`[P]` means safe to execute in parallel after listed dependencies.

## Phase 0 — Workspace and contracts

- [x] **T001 Workspace bootstrap** — Configure Node >=20, pnpm workspaces,
  strict shared TypeScript, Vitest, lint/typecheck/test/build scripts, and a
  root `check` aggregate.

  **Acceptance**: create and commit the lockfile with one non-frozen install;
  a subsequent clean frozen install and empty validation suite succeed.

  **Verify**: `rtk pnpm install --frozen-lockfile && rtk pnpm check`.

  **Files**: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`,
  `vitest.workspace.ts`, `eslint.config.js`, generated `pnpm-lock.yaml`.

- [x] **T001A Package convention and export validator** *(T001)* — Define one
  ESM/strict-TypeScript package shape, build output, exports, tests, and public
  schema convention; add a root validator.

  **Acceptance**: a conforming fixture passes and missing exports/types/build
  config fails with package context.

  **Verify**: `rtk vitest run tests/package-conventions.test.ts`.

  **Files**: `docs/package-conventions.md`, `scripts/validate-packages.ts`,
  `tests/package-conventions.test.ts`.

- [x] **T002 [P] Artifact schema foundation** *(T001A)* — Add schema-version and
  claim provenance contracts with failing round-trip tests first.

  **Acceptance**: invalid version/provenance values fail deterministically.

  **Verify**: `rtk pnpm --filter @reproatlas/contracts test`.

  **Files**: `packages/contracts/package.json`, `src/provenance.ts`,
  `src/version.ts`, `test/provenance.test.ts`.

- [x] **T003 [P] Stable JSON and hashing** *(T001A)* — Implement canonical JSON,
  SHA-256 IDs, and branded identifiers.

  **Acceptance**: property-order changes preserve IDs; semantic changes do not.

  **Verify**: `rtk vitest run packages/core/test/canonical.test.ts`.

  **Files**: `packages/core/package.json`, `src/canonical.ts`, `src/ids.ts`,
  `test/canonical.test.ts`.

- [x] **T004 Public artifact schemas** *(T002,T003)* — Define versioned run
  manifest, Surface IR, graph, finding, checkpoint, and evidence-reference
  schemas, including semantic flow signatures versus run-bound occurrences,
  then generate checked-in JSON Schema artifacts.

  **Acceptance**: valid fixtures round-trip; unknown required fields and invalid
  versions fail clearly; generated schemas match TypeScript validators and
  package exports.

  **Verify**: `rtk vitest run packages/contracts/test/schemas.test.ts`.

  **Files**: `src/run-manifest.ts`, `src/surface-ir.ts`, `src/graph.ts`,
  `src/finding.ts`, `test/schemas.test.ts`, generated `schemas/*.schema.json`.

- [x] **T005 [P] Redaction core** *(T001A)* — Write canary tests, then redact
  URL/query, headers, bodies, logs, DOM text, storage, and structured diffs.

  **Acceptance**: no configured canary appears in serialized output.

  **Verify**: `rtk pnpm --filter @reproatlas/evidence test`.

  **Files**: `packages/evidence/package.json`, `src/redact.ts`,
  `test/redact.test.ts`, `test/canaries.ts`.

- [x] **T006 Content-addressed evidence store** *(T003,T005)* — Persist redacted
  bytes by digest with restrictive permissions and integrity verification.

  **Acceptance**: duplicate content dedups; tampering fails verification.

  **Verify**: `rtk vitest run packages/evidence/test/store.test.ts`.

  **Files**: `src/store.ts`, `src/permissions.ts`, `test/store.test.ts`.

- [x] **T007 SQLite driver spike** *(T001,T004)* — Compare viable drivers for
  Node 20 portability, transactions, install friction, and performance; record
  an ADR and select one.

  **Acceptance**: clean-machine install rehearsal plus transactional prototype.

  **Verify**: `rtk vitest run packages/graph-sqlite/test/spike.test.ts`.

  **Files**: `docs/adr/0001-sqlite-driver.md`, `packages/graph-sqlite/package.json`,
  `src/spike.ts`, `test/spike.test.ts`.

- [x] **T008 Graph migrations and repository** *(T004,T007)* — Add schema
  migrations and transactional state/edge/finding persistence.

  **Acceptance**: write, close, reopen, and validate without loss.

  **Verify**: `rtk vitest run packages/graph-sqlite/test/repository.test.ts`.

  **Files**: `src/migrations.ts`, `src/repository.ts`, `test/repository.test.ts`.

- [x] **T009 Resume and dedup** *(T008)* — Add idempotent inserts, frontier
  checkpoints, and finding signatures.

  **Acceptance**: injected interruption and resume add no duplicate records.

  **Verify**: `rtk vitest run packages/graph-sqlite/test/resume.test.ts`.

  **Files**: `src/resume.ts`, `src/signatures.ts`, `test/resume.test.ts`.

- [x] **T010 Adapter SDK and conformance kit** *(T004)* — Define capability
  adapter/Surface IR contracts and reusable tests.

  **Acceptance**: a fake adapter passes; malformed fragments fail with source
  context.

  **Verify**: `rtk vitest run packages/adapter-sdk/test/conformance.test.ts`.

  **Files**: `packages/adapter-sdk/package.json`, `src/index.ts`,
  `src/conformance.ts`, `test/conformance.test.ts`.

- [x] **T010A Surface IR merge and reconciliation** *(T010)* — Deterministically
  load adapter fragments, preserve provenance, resolve duplicate/conflicting
  claims, and keep static hypotheses distinct from runtime observations.

  **Acceptance**: adapter-order permutations produce one canonical IR; conflicts
  remain visible with confidence/source context.

  **Verify**: `rtk vitest run packages/adapter-sdk/test/merge.test.ts`.

  **Files**: `packages/adapter-sdk/src/merge.ts`, `src/reconcile.ts`,
  `test/merge.test.ts`.

- [x] **T011 Config and safety validation** *(T004)* — Add typed configuration,
  environment references, caps, localhost default, and remote-confirm contract.

  **Acceptance**: raw secrets, invalid caps, and unapproved remote targets fail.

  **Verify**: `rtk vitest run packages/core/test/config.test.ts`.

  **Files**: `packages/core/src/config.ts`, `src/safety.ts`,
  `test/config.test.ts`.

- [x] **T012 CLI init/doctor vertical slice** *(T010A,T011)* — Detect a fixture,
  write config only with explicit output permission, and validate runtime
  prerequisites.

  **Acceptance**: `init && doctor` pass locally; infrastructure failure exits 3.

  **Verify**: `rtk vitest run packages/cli/test/cli.test.ts`.

  **Files**: `packages/cli/package.json`, `src/main.ts`, `src/init.ts`,
  `src/doctor.ts`, `test/cli.test.ts`.

- [x] **T012A Adapter loader and `surface` CLI** *(T010A,T012)* — Resolve
  configured/discovered adapters, emit canonical Surface IR, and expose
  machine-readable diagnostics.

  **Acceptance**: a zero-doc fixture produces deterministic IR through the
  installed CLI; adapter failure exits 3 with provenance.

  **Verify**: `rtk vitest run packages/cli/test/surface.test.ts`.

  **Files**: `packages/cli/src/adapters.ts`, `src/surface.ts`,
  `test/surface.test.ts`.

- [x] **T013 Minimal Bug Zoo and CI** *(T012A)* — Add one reachable local
  fixture with a startup command and health endpoint plus CI
  verification for M0.

  **Acceptance**: fresh clone executes the documented root checks and
  `reproatlas init && reproatlas doctor` against the running fixture.

  **Verify**: `rtk pnpm check && rtk pnpm --filter @reproatlas/bug-zoo test:doctor`.

  **Files**: `apps/bug-zoo/package.json`, `apps/bug-zoo/src/server.ts`,
  `apps/bug-zoo/bugs.yaml`, `.github/workflows/ci.yml`, `docs/quickstart.md`.

- [x] **T013A Benchmark command registry** *(T013)* — Register one root-safe
  dispatcher for every named Bug Zoo, ReadyBench, durability, Angular, and
  Next.js/Prisma-provider benchmark command used below.

  **Acceptance**: all documented script names resolve to a declared benchmark
  ID; unavailable future handlers fail clearly instead of silently passing.

  **Verify**: `rtk vitest run tests/benchmark-commands.test.ts`.

  **Files**: `package.json`, `scripts/run-benchmark.ts`,
  `tests/benchmark-commands.test.ts`.

### Checkpoint M0

- [x] Clean install, lint, typecheck, test, and build pass.
- [x] Persisted schemas are versioned and deterministic.
- [x] Redaction canaries never reach disk.
- [x] `reproatlas init && reproatlas doctor` pass on the fixture.
- [ ] Operator reviews M0 evidence before M1.

## Phase 1 — Environment isolation

- [ ] **T014 StateDomain SDK** *(T004)* — Define quiesce/checkpoint/restore/
  fingerprint/diff/dispose plus dependency metadata, external-effect harness,
  and conformance tests.

  **Acceptance**: fake domain/effect harness pass and timeout/failure cases
  classify.

  **Verify**: `rtk vitest run packages/environment/test/domain.test.ts`.

  **Files**: `packages/environment/package.json`, `src/domain.ts`,
  `src/effects.ts`, `src/conformance.ts`, `test/domain.test.ts`.

- [ ] **T014A ActorProvider and system-action contracts** *(T004)* — Define
  actor discovery/provision/dispose, isolated session references, and typed
  actor-switch/job/effect/transcript-derived action schemas with conformance
  tests.

  **Acceptance**: a fake two-actor provider passes; credentials in returned
  data fail validation; action serialization is deterministic.

  **Verify**: `rtk vitest run packages/actors/test/provider.test.ts`.

  **Files**: `packages/actors/package.json`, `src/provider.ts`, `src/actions.ts`,
  `test/provider.test.ts`.

- [ ] **T015 EnvironmentController** *(T014)* — Coordinate dependency order,
  ownership sentinel, atomic manifest, re-fingerprint, and taint-on-failure.

  **Acceptance**: partial restore never exposes a usable mixed environment.

  **Verify**: `rtk vitest run packages/environment/test/controller.test.ts`.

  **Files**: `src/controller.ts`, `src/sentinel.ts`, `test/controller.test.ts`.

- [ ] **T016 [P] Postgres domain** *(T014)* — Implement disposable database
  checkpoint/restore, pool rebinding, content-sensitive digests, and timings.

  **Acceptance**: same-count replacement is detected and restored.

  **Verify**: `rtk vitest run packages/environment/test/postgres.test.ts`.

  **Files**: `src/domains/postgres.ts`, `src/digests/postgres.ts`,
  `test/postgres.test.ts`.

- [ ] **T016A [P] SQLite domain** *(T014)* — Implement quiesced database/WAL
  checkpoint, content-sensitive digest, scoped file restore, and timing.

  **Acceptance**: WAL mutations and same-count row replacements are detected;
  restore never overwrites a database without the ownership sentinel.

  **Verify**: `rtk vitest run packages/environment/test/sqlite.test.ts`.

  **Files**: `src/domains/sqlite.ts`, `src/digests/sqlite.ts`,
  `test/sqlite.test.ts`.

- [ ] **T016B [P] MySQL domain** *(T014)* — Implement disposable schema
  checkpoint/restore, pool rebinding, content-sensitive digests, and timing.

  **Acceptance**: same-count replacements are detected and containerized
  restore matches the seed fingerprint.

  **Verify**: `rtk vitest run packages/environment/test/mysql.test.ts`.

  **Files**: `src/domains/mysql.ts`, `src/digests/mysql.ts`,
  `test/mysql.test.ts`.

- [ ] **T017 [P] Browser/time domain** *(T014,T014A)* — Restore per-actor
  cookies, storage, IndexedDB, service-worker/cache state, fixed time, and
  animation policy.

  **Acceptance**: repeated restoration yields identical fingerprints for every
  actor without cross-session storage leakage.

  **Verify**: `rtk vitest run packages/environment/test/browser.test.ts`.

  **Files**: `src/domains/browser.ts`, `src/domains/clock.ts`,
  `test/browser.test.ts`.

- [ ] **T018 [P] Filesystem and object-store domains** *(T014)* — Add scoped
  filesystem and MinIO/S3-compatible snapshot/diff/restore.

  **Acceptance**: create/update/delete restore with no escaped paths.

  **Verify**: `rtk vitest run packages/environment/test/filesystem.test.ts packages/environment/test/object-store.test.ts`.

  **Files**: `src/domains/filesystem.ts`, `src/domains/object-store.ts`,
  `test/filesystem.test.ts`, `test/object-store.test.ts`.

- [ ] **T019 [P] Inngest and process-state domains** *(T014)* — Quiesce/drain
  workers, reset queue/dedup state, restart process caches, and health-check.

  **Acceptance**: queued work and cache state do not leak between branches.

  **Verify**: `rtk vitest run packages/environment/test/inngest.test.ts packages/environment/test/process.test.ts`.

  **Files**: `src/domains/inngest.ts`, `src/domains/process.ts`,
  `test/inngest.test.ts`, `test/process.test.ts`.

- [ ] **T020 Target process supervisor and server observation** *(T011,T014)* —
  Start/stop app and worker processes inside an enforceable boundary; health
  check them and timestamp stdout/stderr plus optional server coverage.

  **Acceptance**: child/process-tree exits are contained; late server errors
  correlate to the triggering action; failed containment is infrastructure
  exit 3.

  **Verify**: `rtk vitest run packages/environment/test/supervisor.test.ts`.

  **Files**: `src/supervisor.ts`, `src/server-observe.ts`,
  `test/supervisor.test.ts`.

- [ ] **T020A Runtime egress and deterministic effect harness** *(T014,T015,T020)* —
  Enforce browser/server allowlists across redirects, frames, workers, service
  workers, WebSockets, and outbound target traffic; intercept modeled effects,
  return frozen responses, inject inbound events, and record transcripts.

  **Acceptance**: adversarial processes cannot reach undeclared origins;
  outbound payment/email/AI-like calls and inbound webhooks replay identically;
  unknown effects fail closed.

  **Verify**: `rtk vitest run packages/environment/test/egress-effects.test.ts`.

  **Files**: `src/egress.ts`, `src/effect-runtime.ts`,
  `src/domains/network.ts`, `test/egress-effects.test.ts`.

### Checkpoint isolation

- [ ] Every configured domain mutates, restores, and re-fingerprints.
- [ ] Partial restore and missing disposable sentinel fail with exit 3.
- [ ] Target processes cannot bypass egress enforcement; modeled effects have
      deterministic intercept/inject transcripts.
- [ ] Per-domain and aggregate p50/p95 timings are reported.

## Phase 2 — Deterministic crawler vertical slice

- [ ] **T021 Browser safety driver** *(T011,T020A)* — Same-origin navigation,
  off-origin refusal, destructive blocklist, and hard caps.

  **Acceptance**: blocked actions never execute.

  **Verify**: `rtk playwright test packages/crawler-playwright/test/safety-driver.test.ts`.

  **Files**: `packages/crawler-playwright/package.json`, `src/safety-driver.ts`,
  `test/safety-driver.test.ts`.

- [ ] **T022 State and action canonicalization** *(T003,T004,T021)* — Include
  actor/tenant/flags/browser/domain dimensions and semantic action/input IDs.

  **Acceptance**: volatile noise stays stable; meaningful paired states differ.

  **Verify**: `rtk vitest run packages/core/test/state.test.ts packages/core/test/action.test.ts`.

  **Files**: `packages/core/src/state.ts`, `src/action.ts`,
  `test/state.test.ts`, `test/action.test.ts`.

- [ ] **T023 Action/form discovery** *(T022)* — Enumerate accessible navigation,
  click, toggle, and fill/submit actions with DOM path only as fallback.

  **Acceptance**: reorder/copy noise does not unnecessarily churn IDs.

  **Verify**: `rtk playwright test packages/crawler-playwright/test/enumerate.test.ts`.

  **Files**: `src/enumerate.ts`, `src/forms.ts`, `test/enumerate.test.ts`.

- [ ] **T024 Deterministic input generator** *(T023)* — Add valid, empty,
  min/max, negative/zero/large, schema-informed, and safe file-upload corpus
  sets without an LLM.

  **Acceptance**: fixture validation-gated states become reachable.

  **Verify**: `rtk vitest run packages/crawler-playwright/test/input-generator.test.ts`.

  **Files**: `src/input-generator.ts`, `test/input-generator.test.ts`.

- [ ] **T024A Actor profile provisioning** *(T011,T014A,T017)* — Implement
  imported Playwright profiles plus configured local login/seed recipes using
  environment secret references, never raw credentials in config/evidence.

  **Acceptance**: two roles provision isolated contexts and replay logins; a
  missing/invalid actor becomes a typed blocked residual with no secret leak.

  **Verify**: `rtk playwright test packages/actors/test/provision.test.ts`.

  **Files**: `packages/actors/src/profile-provider.ts`, `src/provision.ts`,
  `test/provision.test.ts`.

- [ ] **T024B Cross-actor and system-action scheduler** *(T019,T020A,T024A)* —
  Enumerate deterministic actor switches, configured job advancement, inbound
  effects, and links/events derived from effect transcripts.

  **Acceptance**: a buyer mutation -> worker/email transcript -> candidate link
  fixture forms one replayable typed path; stable tie-breaking prevents actor
  fan-out nondeterminism.

  **Verify**: `rtk playwright test packages/crawler-playwright/test/system-actions.test.ts`.

  **Files**: `packages/crawler-playwright/src/actor-scheduler.ts`,
  `src/system-actions.ts`, `test/system-actions.test.ts`.

- [ ] **T025 Settle and observation bus** *(T015,T020,T021)* — Capture
  timestamped page,
  console, network, server, coverage, and mutation events; require DOM quiet plus
  environment quiescence.

  **Acceptance**: late mutations are captured and hanging work times out.

  **Verify**: `rtk playwright test packages/crawler-playwright/test/settle.test.ts`.

  **Files**: `src/observe.ts`, `src/settle.ts`, `test/settle.test.ts`.

- [ ] **T025A Screenshot safety pipeline** *(T005,T021,T025)* — Mask sensitive
  inputs, configured selectors, and matching DOM text before capture; detect
  canvas, video, CSS/background images, cross-origin frames, QR/barcodes, and
  other uninspectable rasters; run post-capture image-canary/OCR checks and
  suppress unsafe/unverifiable full-page screenshots unless an explicit
  reviewed region policy excludes or trusts those surfaces.

  **Acceptance**: adversarial text/input/canvas/video/background/frame/QR
  canaries never appear in stored rasters; uncertainty produces a suppression
  receipt, never an unsafe screenshot.

  **Verify**: `rtk playwright test packages/evidence/test/screenshot-redaction.test.ts`.

  **Files**: `packages/evidence/src/screenshot.ts`, `src/image-scan.ts`,
  `test/screenshot-redaction.test.ts`.

- [ ] **T026 Oracle lifecycle** *(T004,T025)* — Stable hook ordering, timeouts,
  confidence, severity, and gating policy.

  **Acceptance**: oracle failure cannot silently pass or reorder findings.

  **Verify**: `rtk vitest run packages/oracles/test/lifecycle.test.ts`.

  **Files**: `packages/oracles/package.json`, `src/lifecycle.ts`,
  `test/lifecycle.test.ts`.

- [ ] **T027 Branch executor and replay** *(T014A,T015,T016,T016A,T016B,T017,T018,T019,T020,T020A,T022,T023,T024,T024A,T024B,T025,T026)* — Restore,
  replay, verify fingerprint, execute one action, settle, persist, and classify
  `FLAKY_PATH`; the isolation checkpoint is a hard prerequisite.

  **Acceptance**: mismatched paths never expand; exact replay is deterministic.

  **Verify**: `rtk playwright test packages/crawler-playwright/test/executor.test.ts`.

  **Files**: `src/executor.ts`, `src/replay.ts`, `test/executor.test.ts`.

- [ ] **T028 BFS frontier, roles, caps, and resume** *(T009,T027)* — Add stable
  BFS, actor starts/transitions, prioritizer hook, caps, and persisted frontier.

  **Acceptance**: crash/resume graph equals uninterrupted graph.

  **Verify**: `rtk vitest run packages/core/test/frontier.test.ts`.

  **Files**: `packages/core/src/frontier.ts`, `src/prioritizer.ts`,
  `test/frontier.test.ts`.

- [ ] **T029 Finding persistence and evidence packets** *(T006,T025A,T026,T027,T028)* —
  Signatures, dedup, screenshots/logs/diffs, replay status, and repro source.

  **Acceptance**: every gating packet replays 3/3 and contains no canary.

  **Verify**: `rtk playwright test packages/evidence/test/packet.test.ts`.

  **Files**: `packages/evidence/src/packet.ts`, `src/repro.ts`,
  `test/packet.test.ts`.

- [ ] **T030A Runtime failure oracles** *(T026,T029)* — Page errors, unhandled
  rejections, console errors, same-origin network failures, SSR/hydration
  mismatches, and framework boundary/overlay failures.

  **Acceptance**: each cataloged runtime fault emits one stable deduped finding.

  **Verify**: `rtk playwright test packages/oracles/test/runtime.test.ts`.

  **Files**: `packages/oracles/src/runtime.ts`, `src/framework-boundary.ts`,
  `test/runtime.test.ts`.

- [ ] **T030B Behavioral mutation oracles** *(T026,T029)* — Dead actions,
  mutating-label/no-write, and unexpected-write smells using environment diffs.

  **Acceptance**: positive and negative paired fixtures classify without
  relying on button text alone.

  **Verify**: `rtk playwright test packages/oracles/test/mutation.test.ts`.

  **Files**: `packages/oracles/src/dead-action.ts`, `src/mutation-smell.ts`,
  `test/mutation.test.ts`.

- [ ] **T030C Invariant and determinism oracles** *(T026,T029)* — Configured
  authorization/tenant differentials, `FLAKY_PATH`, `NONDETERMINISM`, restore
  failure, and uncontrolled-egress findings.

  **Acceptance**: invariant violations gate only with configured comparison
  evidence; unstable paths report once and never expand.

  **Verify**: `rtk playwright test packages/oracles/test/invariants.test.ts`.

  **Files**: `packages/oracles/src/invariants.ts`, `src/determinism.ts`,
  `test/invariants.test.ts`.

- [ ] **T031 Minimal report and replay CLI** *(T012A,T029,T030A,T030B,T030C)* —
  Expose crawl, replay, and concise HTML/Mermaid report for the vertical
  fixture.

  **Acceptance**: a fresh process can replay from persisted evidence alone.

  **Verify**: `rtk playwright test packages/cli/test/crawl.test.ts`.

  **Files**: `packages/cli/src/crawl.ts`, `src/replay.ts`, `src/report.ts`,
  `test/crawl.test.ts`.

- [ ] **T032A Bug Zoo core fault catalog** *(T013,T030A,T030B,T030C)* — Add one isolated
  fixture fault per core oracle family with eligibility, severity, and hidden
  expected signature metadata.

  **Acceptance**: each fault is independently enableable and the clean control
  emits no matching finding.

  **Verify**: `rtk vitest run apps/bug-zoo/test/catalog.test.ts`.

  **Files**: `apps/bug-zoo/src/faults.ts`, `bugs.yaml`, `src/control.ts`,
  `test/catalog.test.ts`.

- [ ] **T032B Bug Zoo blind scorer and crash accounting** *(T031,T032A)* — Run
  eligible faults without exposing signatures to the crawler; compute
  severity-weighted recall, false positives, and crawler/infra crash classes.

  **Acceptance**: scorer math and blindness pass adversarial fixtures.

  **Verify**: `rtk vitest run benchmarks/bug-zoo/test/scorer.test.ts`.

  **Files**: `benchmarks/bug-zoo/scorer.ts`, `runner.ts`,
  `test/scorer.test.ts`.

- [ ] **T032C Bug Zoo determinism gate** *(T032B)* — Run two seeded crawls and
  3/3 replay verification, then enforce the M2 gate.

  **Acceptance**: eligible severity-weighted recall >=80%, zero crawler
  crashes, every gating finding replays 3/3, and canonical graphs are equal.

  **Verify**: `rtk pnpm benchmark:bug-zoo`.

  **Files**: `benchmarks/bug-zoo/gate.ts`, `test/gate.test.ts`.

## Phase 3 — ReadyBench adapters and blind benchmark

- [ ] **T033 [P] Nx adapter** *(T010)* — Discover projects, targets, roots, and
  startup hints without executing workspace code.

  **Acceptance**: mixed Nx fixture matches golden Surface IR.

  **Verify**: `rtk vitest run packages/adapter-nx/test/index.test.ts`.

  **Files**: `packages/adapter-nx/{package.json,src/index.ts,test/index.test.ts}`.

- [ ] **T034 [P] React Router adapter** *(T010)* — JSX/data-router, nested,
  lazy, redirected, and parameterized routes.

  **Acceptance**: fixture route tree and confidence labels match.

  **Verify**: `rtk vitest run packages/adapter-react-router/test/index.test.ts`.

  **Files**: `packages/adapter-react-router/{package.json,src/index.ts,test/index.test.ts}`.

- [ ] **T035 [P] Express adapter** *(T010)* — Mounted routers, verbs,
  parameters, and middleware hints.

  **Acceptance**: composed endpoint inventory retains source provenance.

  **Verify**: `rtk vitest run packages/adapter-express/test/index.test.ts`.

  **Files**: `packages/adapter-express/{package.json,src/index.ts,test/index.test.ts}`.

- [ ] **T036 [P] Prisma adapter** *(T010)* — Provider, models, relations,
  constraints, seed hints, and mutation surfaces.

  **Acceptance**: fixture schema produces expected deterministic IR.

  **Verify**: `rtk vitest run packages/adapter-prisma/test/index.test.ts`.

  **Files**: `packages/adapter-prisma/{package.json,src/index.ts,test/index.test.ts}`.

- [ ] **T037 [P] Inngest adapter** *(T010)* — Functions, events, schedules, and
  async-side-effect hints.

  **Acceptance**: fixture jobs join the common IR with provenance.

  **Verify**: `rtk vitest run packages/adapter-inngest/test/index.test.ts`.

  **Files**: `packages/adapter-inngest/{package.json,src/index.ts,test/index.test.ts}`.

- [ ] **T038 ReadyBench preset** *(T010A,T033,T034,T035,T036,T037)* — Compose adapters and local
  target hints without special engine logic.

  **Acceptance**: one invocation emits deterministic unified IR.

  **Verify**: `rtk vitest run packages/preset-readybench/test/index.test.ts`.

  **Files**: `packages/preset-readybench/{package.json,src/index.ts,test/index.test.ts}`.

- [ ] **RB0 Operator clearance and frozen worktree** — Do nothing until the
  operator confirms ReadyBench agents are finished; then pin SHA and create a
  disposable worktree.

  **Acceptance**: active worktree untouched; baseline manifest records SHA.

  **Verify**: `rtk pnpm benchmark:readybench:preflight`.

  **Files**: benchmark manifest only.

- [ ] **RB1 Isolated blind-run projection** *(RB0)* — Build a
  content-addressed source-only projection, excluding tests, QA docs, specs,
  flow/readiness inventories, `.git`, and truth data; mount it read-only in a
  restricted container/VM with no host filesystem or scorer inputs.

  **Acceptance**: adversarial Node, shell, Git-object, parent-path, symlink, and
  process-spawn probes cannot read forbidden material; all target reads are
  audited.

  **Verify**: `rtk pnpm benchmark:readybench:blindness`.

  **Files**: `benchmarks/readybench/projection.ts`, `runner.Dockerfile`,
  `manifest.ts`, `test/blindness.test.ts`, `projection-allowlist.json`.

- [ ] **RB2 Formal environment profile** *(T014A,T015,T016,T017,T018,T019,T020,T020A,T024A,T024B,RB1)* — Configure
  Postgres, Inngest, object/filesystem, browser/time, process, and egress
  domains plus seeded ReadyBench actor provisioning.

  **Acceptance**: complete fingerprint restores identically across 100 cycles.

  **Verify**: `rtk pnpm benchmark:readybench:isolation`.

  **Files**: `benchmarks/readybench/environment.ts`, `actors.ts`,
  `test/isolation.test.ts`.

- [ ] **RB2A ReadyBench external-effect fabric** *(T020A,RB2)* — Model Stripe,
  S3, SendGrid, LinkedIn, configured AI providers, Slack, Sentry, and inbound
  webhooks/events with frozen fixtures and semantic transcripts.

  **Acceptance**: principal success/failure callbacks replay identically; no
  target-server call bypasses the effect boundary.

  **Verify**: `rtk pnpm benchmark:readybench:effects`.

  **Files**: `benchmarks/readybench/effects.ts`, `effect-fixtures.ts`,
  `test/effects.test.ts`.

- [ ] **RB2B Escrowed sealed-fault campaign** *(T032C,RB1)* — After core oracle
  contracts freeze, create or import independently reviewed ReadyBench faults,
  preregister eligibility/severity, and expose details only to the projection
  builder and offline scorer.

  **Acceptance**: at least two valid 100%-eligible faults cover each of client,
  server, auth/tenant, data integrity, async, business invariant, and external
  effect, with >=6 critical faults across >=3 categories; crawler mounts contain
  no signatures/expected outcomes; invalid injections are replaced pre-crawl.

  **Verify**: `rtk pnpm benchmark:readybench:fault-seal`.

  **Files**: scorer-only `benchmarks/readybench/fault-campaign.ts`,
  `fault-eligibility.ts`, `test/fault-seal.test.ts`.

- [ ] **RB2C Preregistered truth eligibility ledger** *(RB0,RB1)* — In the
  scorer-only boundary, classify every route, API, journey, and QA case by
  actor, priority, reachability, automation eligibility, and evidence-backed
  exclusion reason; independently review and freeze the root digest before the
  crawl.

  **Acceptance**: total/eligible/excluded counts reconcile to the complete
  77-journey and 313-case corpora separately; each has P0 eligible share >=90%
  and P1 >=80% or the proof is preregistered `not-production-ready`; every
  shipped in-scope route/API is included and misses cannot be reclassified;
  the crawler cannot mount the ledger.

  **Verify**: `rtk pnpm benchmark:readybench:eligibility`.

  **Files**: scorer-only `benchmarks/readybench/truth-eligibility.ts`,
  `eligibility-rubric.json`, `test/truth-eligibility.test.ts`.

- [ ] **RB2S Frozen scorer implementation and contract** *(RB2B,RB2C)* —
  Implement deterministic eligibility, precision/recall, recovery,
  severity-weighted fault, false-positive, and residual-ledger calculations
  before crawling; validate them against synthetic sealed fixtures.

  **Acceptance**: scorer output is deterministic, schema-versioned, rejects
  missing/duplicate truth IDs, and cannot read the target source/runtime; its
  implementation root is available for preregistration.

  **Verify**: `rtk pnpm benchmark:readybench:scorer-contract`.

  **Files**: scorer-only `benchmarks/readybench/scorer.ts`,
  `score-contract.schema.json`, `test/scorer-contract.test.ts`.

- [ ] **RB2D Protected benchmark preregistration root** *(RB2A,RB2B,RB2C,RB2S)* —
  Bind source-projection, actor/config, effect-fixture, truth-eligibility,
  fault-campaign, and scorer-version roots into one canonical manifest; emit
  its digest to a protected out-of-band CI/benchmark record before crawling.

  **Acceptance**: any root/version substitution is rejected; the runner and
  scorer receive only immutable expected roots, never a mutable path alias.

  **Verify**: `rtk pnpm benchmark:readybench:preregister`.

  **Files**: `benchmarks/readybench/preregister.ts`,
  `preregistration.schema.json`, `test/preregister.test.ts`.

- [ ] **RB3 Blind crawl** *(T032C,T038,RB2A,RB2B,RB2C,RB2D)* — Explore eligible
  ReadyBench actors
  and critical lifecycle surfaces in two identical seeded runs; freeze both
  artifact roots before offline scoring.

  **Acceptance**: both artifacts bind/verify the protected preregistration
  digest, canonical graph IDs match, every gating finding replays 3/3,
  principal cross-role lifecycles remain connected paths, and no uncontrolled
  external side effect occurs.

  **Verify**: `rtk pnpm benchmark:readybench:crawl`.

  **Files**: benchmark runner/config <=5 files; generated artifacts ignored.

- [ ] **RB4 Execute frozen offline scorer** *(RB3,RB2S)* — After crawling, run
  the preregistered scorer implementation against sealed route/API/journey/case
  and fault truth sets.

  **Acceptance**: every truth item has actor/priority/eligibility/reason counts,
  exclusions are independently reviewed, journey and QA-case eligible shares
  separately meet P0 >=90% and P1 >=80%; route/API precision >=95% and recall
  >=90% over every shipped in-scope item; journey and QA-case recovery each meet
  P0/P1/overall >=90%/>=80%/>=80%; critical fault recall 100%,
  severity-weighted fault recall >=90%, and gating false positives <=5%; every
  metric/residual is evidence-linked; any preregistered root mismatch exits 3
  without producing a score.

  **Verify**: `rtk pnpm benchmark:readybench:score`.

  **Files**: `benchmarks/readybench/run-score.ts`, `preregistered-input.ts`,
  `test/run-score.test.ts`.

## Phase 4 — Compilers and diff

- [ ] **T038A Compiler workspace bootstrap** *(T001A,T029)* — Create the
  compilers package, ESM exports, graph-read boundary, template-loading
  convention, and conformance smoke test.

  **Acceptance**: the package reads only public evidence-graph APIs and a fake
  compiler passes the common artifact contract.

  **Verify**: `rtk vitest run packages/compilers/test/package.test.ts`.

  **Files**: `packages/compilers/package.json`, `tsconfig.json`, `src/index.ts`,
  `test/package.test.ts`.

- [ ] **T039 Playwright compiler** *(T038A)* — Select paths by mutation/surface
  coverage and the flow-projection contract; emit characterization plus
  quarantine suites.

  **Acceptance**: semantic flow/test IDs remain stable across a non-semantic
  target commit while occurrence IDs change; generated tests pass, assertions
  trace to evidence, and no observed behavior is labeled approved intent.

  **Verify**: `rtk playwright test packages/compilers/test/playwright.test.ts`.

  **Files**: `packages/compilers/src/playwright.ts`, `src/select-flows.ts`,
  `test/playwright.test.ts`, templates.

- [ ] **T040A Workflow and inventory compilers** *(T038A)* — Emit the pinned
  qa-skills-compatible workflow schema adapter plus route/API/actor/entity
  inventories and deterministic projection/omission ledger.

  **Acceptance**: every reached state/edge is either represented in a workflow
  or linked from the ledger; every assertion/reference resolves to evidence;
  the pinned qa-skills converter fixture accepts the emitted document.

  **Verify**: `rtk vitest run packages/compilers/test/workflow.test.ts`.

  **Files**: `packages/compilers/src/workflow.ts`, `src/inventories.ts`,
  `test/workflow.test.ts`, pinned schema.

- [ ] **T040B Report compilers** *(T038A)* — Emit HTML, JUnit XML, Mermaid, and
  machine-readable coverage/residual reports from graph APIs only.

  **Acceptance**: golden outputs are stable and never collapse coverage
  dimensions into one score.

  **Verify**: `rtk vitest run packages/compilers/test/reports.test.ts`.

  **Files**: `packages/compilers/src/reports.ts`, `src/templates.ts`,
  `test/reports.test.ts`.

- [ ] **T040C `export` CLI wiring** *(T039,T040A,T040B)* — Expose compiler
  selection, output manifests, overwrite safety, and machine-readable errors.

  **Acceptance**: every documented format exports through the installed CLI;
  unsafe overwrite fails without partial output.

  **Verify**: `rtk vitest run packages/cli/test/export.test.ts`.

  **Files**: `packages/cli/src/export.ts`, `src/output.ts`,
  `test/export.test.ts`.

- [ ] **T041 Production dossier and `verify` command** *(T006,T040C)* — Bind
  commit, environment,
  graph, findings, replays, tests, coverage dimensions, and unknowns into a
  content-addressed bundle manifest and expose offline integrity verification.

  **Acceptance**: self-contained `reproatlas verify` validates internal hashes,
  target/tool/run identity, schema, and redaction receipts without claiming
  origin; `verify --expect <root>` fails on any changed/rehashed bundle using an
  out-of-band expected root.

  **Verify**: `rtk vitest run packages/compilers/test/dossier.test.ts packages/cli/test/verify.test.ts`.

  **Files**: `packages/compilers/src/dossier.ts`, schema,
  `packages/cli/src/verify.ts`, `test/dossier.test.ts`, `test/verify.test.ts`.

- [ ] **T042 Baseline compatibility and diff** *(T008,T041)* — Classify graph,
  finding, mutation, and reachability changes with schema/version gates.

  **Acceptance**: seeded regression exits 2; incompatible artifact exits 3.

  **Verify**: `rtk vitest run packages/diff/test/index.test.ts`.

  **Files**: `packages/diff/{package.json,src/index.ts,src/compat.ts,test/index.test.ts}`.

- [ ] **T042A Baseline/diff CLI wiring** *(T042)* — Implement
  `crawl --baseline` artifact emission and `diff <baseline>` with exit codes
  0/1/2/3.

  **Acceptance**: seeded regression exits 2; incompatible baseline and corrupt
  artifact exit 3 without mutating either input.

  **Verify**: `rtk vitest run packages/cli/test/diff.test.ts`.

  **Files**: `packages/cli/src/baseline.ts`, `src/diff.ts`,
  `test/diff.test.ts`.

- [ ] **T043A Non-semantic durability harness** *(T039)* — Apply registered
  copy, layout, and DOM-order refactors without changing behavior.

  **Acceptance**: the harness proves fixture outcomes are unchanged and reports
  generated-test nuisance failures separately.

  **Verify**: `rtk pnpm benchmark:durability:nuisance`.

  **Files**: `benchmarks/durability/nuisance.ts`, `fixture-patches.ts`,
  `test/nuisance.test.ts`.

- [ ] **T043B Behavior-mutant durability gate** *(T039,T043A)* — Apply
  independently registered behavior mutants and score generated-test
  detections.

  **Acceptance**: nuisance failure rate <=5% and eligible behavior-mutant
  detection >=90%, reported with per-mutant evidence.

  **Verify**: `rtk pnpm benchmark:durability`.

  **Files**: `benchmarks/durability/mutants.ts`, `gate.ts`,
  `test/mutants.test.ts`.

- [ ] **RB5 Proof dossier gate** *(RB4,T041,T042A,T043B)* — Require two
  identical canonical graphs, verified replays, generated tests/docs,
  sealed-fault detection, diff compatibility, durability results, and dossier
  integrity.

  **Acceptance**: every quantitative proof threshold passes, coverage remains
  unblended, the dossier binds the exact benchmark preregistration digest,
  `reproatlas verify --expect <protected-root>` succeeds, and any failure marks
  the dossier `not-production-ready`.

  **Verify**: `rtk pnpm benchmark:readybench`.

  **Files**: `benchmarks/readybench/gate.ts`, `test/gate.test.ts`.

## Phase 5 — Angular, Next.js, and data-provider qualification

- [ ] **D001 Prisma provider fixture matrix** *(RB5,T036)* — Generate and pin a
  minimal runnable full-stack fixture in PostgreSQL, SQLite, and MySQL variants
  with the same schema, seed, form mutation, visible outcome, and cataloged
  fault.

  **Acceptance**: all three variants start locally and expose provider-neutral
  expected Surface IR plus independent before/after database truth.

  **Verify**: `rtk vitest run apps/fixture-prisma/test/fixtures.test.ts`.

  **Files**: `apps/fixture-prisma/scripts/generate.ts`,
  `provider-manifest.json`, `bugs.yaml`, `test/fixtures.test.ts`, plus the
  task-defined generated fixture trees.

- [ ] **D001A Prisma provider-to-domain resolver** *(T011,T012A,T016,T016A,T016B,T036,D001)* —
  Resolve validated config plus Prisma Surface IR into exactly one Postgres,
  SQLite, or MySQL StateDomain factory and wire the same resolver through
  `init`, `doctor`, and `crawl`.

  **Acceptance**: every provider resolves automatically; ambiguous,
  unsupported, or config/schema-mismatched providers fail with exit 3 and an
  actionable diagnostic before mutation.

  **Verify**: `rtk vitest run packages/cli/test/db-provider.test.ts`.

  **Files**: `packages/core/src/db-provider.ts`,
  `packages/cli/src/domain-loader.ts`, `test/db-provider.test.ts`.

- [ ] **D002 Prisma provider end-to-end qualification** *(T013A,T031,D001A)* —
  Run the installed CLI against every provider from a clean target.

  **Acceptance**: `init` auto-detects the Prisma provider and StateDomain;
  `doctor` validates it; crawl mutates; restore returns the seed fingerprint;
  replay reproduces the path; two seeded canonical graphs match for each
  provider.

  **Verify**: `rtk pnpm benchmark:prisma-providers`.

  **Files**: `benchmarks/prisma-providers/runner.ts`, `gate.ts`,
  `test/gate.test.ts`.

- [ ] **A000A Standard Angular fixture matrix** *(RB5)* — Generate and pin a
  standard Angular CLI workspace containing standalone and NgModule apps,
  nested/lazy/parameterized routes, guards/resolvers, reactive/template forms,
  HttpClient/interceptors, SSR/hydration, and zone/zoneless variants.

  **Acceptance**: every variant starts locally with deterministic seeds and a
  cataloged clean/fault expectation; generated fixture trees are reviewed and
  contain no external egress.

  **Verify**: `rtk vitest run apps/fixture-angular/test/standard.test.ts`.

  **Files**: `apps/fixture-angular/scripts/generate-standard.ts`,
  `standard.manifest.json`, `bugs.standard.yaml`, `test/standard.test.ts`, plus
  the task-defined generated workspace tree.

- [ ] **A000B Nx Angular fixture matrix** *(A000A,T033)* — Generate and pin an
  Nx workspace that exercises Angular app/library boundaries and the same core
  routing/runtime variants.

  **Acceptance**: workspace targets start deterministically and cataloged Nx
  project/route expectations are independent of adapter output.

  **Verify**: `rtk vitest run apps/fixture-angular/test/nx.test.ts`.

  **Files**: `apps/fixture-angular/scripts/generate-nx.ts`, `nx.manifest.json`,
  `bugs.nx.yaml`, `test/nx.test.ts`, plus the generated workspace tree.

- [ ] **A001 Angular workspace discovery** *(T010,T033,A000A,A000B)* — Detect standard
  CLI and Nx Angular apps/libraries/targets.

  **Acceptance**: both fixture workspaces emit expected project IR.

  **Verify**: `rtk vitest run packages/adapter-angular/test/workspace.test.ts`.

  **Files**: `packages/adapter-angular/package.json`, `src/workspace.ts`,
  `test/workspace.test.ts`.

- [ ] **A002 Angular Router discovery** *(A001)* — `provideRouter`,
  `RouterModule`, standalone/NgModule, nested/lazy/parameterized routes,
  redirects, guards, and resolvers.

  **Acceptance**: expected route/guard tree with confidence/provenance.

  **Verify**: `rtk vitest run packages/adapter-angular/test/router.test.ts`.

  **Files**: `src/router.ts`, `src/ast.ts`, `test/router.test.ts`.

- [ ] **A003 Angular form and HttpClient hints** *(A002)* — Reactive/template
  form fields plus HttpClient/interceptor endpoint hints.

  **Acceptance**: hints enrich inputs/surfaces but remain inferred until seen.

  **Verify**: `rtk vitest run packages/adapter-angular/test/forms-http.test.ts`.

  **Files**: `src/forms.ts`, `src/http.ts`, `test/forms-http.test.ts`.

- [ ] **A004 Angular runtime settling and hydration** *(A002,T027,T030A)* —
  Support zone/zoneless quiescence and SSR/hydration observations.

  **Acceptance**: both modes settle deterministically and the shared runtime
  oracle finds the cataloged hydration fault without Angular-specific finding
  logic.

  **Verify**: `rtk playwright test packages/adapter-angular/test/runtime.test.ts`.

  **Files**: `src/runtime.ts`, `test/runtime.test.ts`.

- [ ] **A005 Angular conformance benchmark** *(A003,A004,T031)* — Run unchanged
  core crawler across standard and Nx Angular fixtures.

  **Acceptance**: per-actor guard/resolver outcomes are observed; form inputs
  unlock expected states; interceptor-derived endpoints reconcile with runtime
  calls; static/runtime differences remain provenance-labeled; the complete
  CLI/Nx, standalone/NgModule, SSR, and zone/zoneless matrix is green.

  **Verify**: `rtk pnpm benchmark:angular`.

  **Files**: benchmark runner, manifest, expected inventory.

- [ ] **N000A Next.js App Router fixture** *(RB5)* — Generate and pin a local
  App Router fixture with layouts, dynamic routes, middleware, route handlers,
  server actions/forms, error boundaries, and SSR/hydration clean/fault cases.

  **Acceptance**: deterministic seeds and cataloged source/runtime outcomes run
  without external egress.

  **Verify**: `rtk vitest run apps/fixture-nextjs/test/app-router.test.ts`.

  **Files**: `apps/fixture-nextjs/scripts/generate-app.ts`,
  `app.manifest.json`, `bugs.app.yaml`, `test/app-router.test.ts`, plus the
  generated fixture tree.

- [ ] **N000B Next.js Pages Router fixture** *(N000A)* — Generate and pin a
  Pages Router/API-routes fixture with middleware, forms, error boundaries, and
  hydration clean/fault cases.

  **Acceptance**: deterministic seeds and cataloged source/runtime outcomes run
  without external egress.

  **Verify**: `rtk vitest run apps/fixture-nextjs/test/pages-router.test.ts`.

  **Files**: `apps/fixture-nextjs/scripts/generate-pages.ts`,
  `pages.manifest.json`, `bugs.pages.yaml`, `test/pages-router.test.ts`, plus the
  generated fixture tree.

- [ ] **N001 Next.js workspace and route discovery** *(T010,N000A,N000B)* — Detect
  App/Pages Router projects, layouts, nested/dynamic routes, middleware, and
  source provenance.

  **Acceptance**: App and Pages fixtures emit deterministic common Surface IR.

  **Verify**: `rtk vitest run packages/adapter-nextjs/test/routes.test.ts`.

  **Files**: `packages/adapter-nextjs/package.json`, `src/workspace.ts`,
  `src/routes.ts`, `test/routes.test.ts`.

- [ ] **N002 Next.js server surfaces and forms** *(N001)* — Discover route
  handlers, server actions, framework forms, validation hints, and middleware
  relationships.

  **Acceptance**: static hints retain confidence/provenance and remain inferred
  until a later runtime observation verifies them.

  **Verify**: `rtk vitest run packages/adapter-nextjs/test/server.test.ts`.

  **Files**: `src/server.ts`, `src/actions.ts`, `src/forms.ts`,
  `test/server.test.ts`.

- [ ] **N003 Next.js runtime and hydration qualification** *(N002,T027,T030A)*
  — Observe App/Pages navigation, server-action completion, error boundaries,
  and hydration through the common settle/oracle lifecycle.

  **Acceptance**: cataloged hydration and server-action faults replay through
  core findings without framework-specific engine logic.

  **Verify**: `rtk playwright test packages/adapter-nextjs/test/runtime.test.ts`.

  **Files**: `src/runtime.ts`, `test/runtime.test.ts`.

- [ ] **N004 Next.js conformance benchmark** *(N003,T031)* — Run unchanged core
  crawler against App and Pages Router fixture matrices.

  **Acceptance**: source/runtime reconciliation, actor reachability, generated
  evidence, and the full adapter qualification matrix are green.

  **Verify**: `rtk pnpm benchmark:nextjs`.

  **Files**: benchmark runner, manifest, expected inventory.

## Phase 6 — Extended product

- [ ] **E001 Optional LLM layer** — Provider contracts, enhanced inputs,
  advisory judge, cached suggestions; `llm:null` parity gate.
- [ ] **E002 Axe and visual pack** — Component-pattern dedup and calibrated
  visual thresholds with documented noise.
- [ ] **E003 Differential/metamorphic pack** — role/build/browser/round-trip
  invariants with explicit confidence.
- [ ] **E003A Security oracle pack** — local-only authorization/tenant, session,
  CSRF, injection, secret-exposure, and security-header probes through the same
  isolation/egress guard; no exploit traffic to remote targets.
- [ ] **E003B Performance, responsive, and cross-browser pack** — explicit
  budgets, Chromium V8 coverage, Firefox/WebKit behavior diffs, viewport
  matrices, and replayable timing evidence with calibrated noise.
- [ ] **E004 API fuzzing** — schema-derived HTTP/server-action fuzzing through
  environment isolation and UI/API reachability comparison.
- [ ] **E005 Safe GitHub triage** — dry-run default; `--apply` issue lifecycle
  with mocked GitHub contract tests.
- [ ] **E006 Thin integrations** — Spec Factory capability and Claude Code
  plugin consume CLI/artifacts only. Ship versioned
  `integrations/spec-factory/SKILL.md` plus a capability manifest conforming to
  Spec Factory's provider-agnostic schema (`provider: other`,
  `skill: reproatlas-qa`, role `QA Engineer`,
  `side_effect_policy: worktree_write`; external writes unavailable). A clean
  fixture installs/registers it, binds it as a stage leaf,
  starts a run, persists a normalized envelope/provenance journal event, reads
  findings/coverage/unknowns, and answers impact queries from a prior dossier
  without importing engine internals.
- [ ] **E007 Release** — npm packages, docs, benchmark README, clean-machine
  rehearsal, compatibility matrix, and install-to-first-finding <10 minutes.

Every Phase 6 item must be decomposed into <=5-file, test-first tasks in a new
reviewed spec before implementation.

## Dependency summary

- T001 -> T001A -> T002/T003/T005; those contracts feed T004/T006/T007,
  followed by T008, T009, T010, T010A, T011, T012, T012A, T013, and T013A.
- T010 -> T010A -> T012/T012A; T012A -> T013.
- T004 -> T014/T014A -> T015/T016/T016A/T016B/T017/T018/T019/T020/T020A; the
  isolation checkpoint blocks T027.
- T021/T022/T023/T024/T024A/T024B/T025/T025A/T026 -> T027 -> T028/T029 ->
  T030A/T030B/T030C -> T031 -> T032A/T032B/T032C.
- T010 -> T033/T034/T035/T036/T037; those plus T010A feed T038.
- T032C + T038 + RB clearance -> RB1/RB2/RB2A/RB2B/RB2C/RB2S -> RB2D -> RB3 -> RB4.
- T029 -> T038A -> T039/T040A/T040B -> T040C/T041; T041 -> T042 -> T042A;
  T039 -> T043A/T043B; RB4 + T041 + T042A + T043B -> RB5.
- RB5 freezes core contracts before A000A/A000B/A001/A002/A003/A004/A005 and
  N000A/N000B/N001/N002/N003/N004, plus D001/D001A/D002 provider qualification.
- Phase 6 starts only after ReadyBench, Angular, Next.js, and Prisma-provider
  qualification.

## Implementation approval

- [x] Operator approved `spec.md`, `plan.md`, and this task list for M0 on
      2026-07-17.
- [ ] Separate operator clearance is recorded before RB0.
