# Feature Specification: ReproAtlas

**Feature ID**: `001-reproatlas`

**Created**: 2026-07-16

**Status**: M0 implemented and clean-clone verified 2026-07-17; operator
checkpoint review and later milestones remain gated

**Repository**: `jpleva91/reproatlas`

**License**: MIT

## Assumptions accepted for planning

1. ReproAtlas is a standalone open-source product, not a module inside
   ReadyBench or Spec Factory.
2. The local repository is `/home/red/reproatlas`; the GitHub owner is
   `jpleva91`.
3. Node >= 20, TypeScript strict mode, pnpm workspaces, and Playwright are the
   implementation baseline.
4. ReadyBench is the first proving ground. Next.js and Angular are first-class
   v1 adapter targets.
5. ReadyBench remains untouched until the operator clears its active agents.
   Benchmarking then uses a pinned, dedicated worktree.
6. LLMs are optional enhancements. No crawl, replay, report, or CI behavior may
   require an LLM.
7. M0 TypeScript extension APIs are explicitly experimental. JSON artifacts
   and normalization rules are versioned from their first persisted form; the
   public API stability promise begins at v1.

## Objective

ReproAtlas converts a runnable full-stack web repository into an executable,
evidence-backed product map. It maximizes defect discovery within a declared
run scope, records every explored and unexplored surface, produces exact
replays for findings, and compiles observed behavior into maintainable tests,
documentation, and a production-readiness dossier.

ReproAtlas does **not** claim an application is bug-free. Its governing promise
is:

> Prove exactly what was explored, what happened, what can be replayed, and
> what remains unknown.

The first user is the ReadyBench founder preparing the product for production
and investor diligence. The standalone product must later work in unfamiliar
repositories and integrate as a thin capability within Spec Factory and Claude
Code.

## User scenarios

### US1 — Zero trusted tests or documentation to an evidence-backed map (P1)

Given a local runnable repository, ReproAtlas discovers its routes, APIs,
actors, forms, entities, background jobs, and runtime actions; explores the
reachable state space under declared caps; and emits an evidence graph and
residual-frontier ledger.

**Independent acceptance**:

- A run can exclude all existing tests and documentation from analyzer access.
- Every discovered claim is marked `declared`, `observed`, `inferred`, or
  `verified` with source/evidence provenance.
- The report distinguishes reached, attempted, blocked, excluded, and
  unexplored surfaces.

### US2 — Every finding is independently reproducible (P1)

When an oracle identifies a failure, ReproAtlas creates a stable finding with
the exact run manifest, graph path, input set, safe screenshots (or suppression
receipts), console/network/server logs, domain mutations, and a standalone
replay recipe.

**Independent acceptance**:

- Every gating finding replays successfully three times from the same frozen
  seed before it may gate CI.
- A failed replay downgrades the finding to non-gating and records why.
- Cookies, tokens, credentials, and configured sensitive data never appear in
  persisted evidence.

### US3 — Observed behavior compiles into durable tests and documentation (P1)

ReproAtlas selects evidence-backed paths and compiles them into Playwright
characterization tests, workflow documentation, route/API/role inventories,
and traceability data.

**Independent acceptance**:

- Every generated assertion links to graph evidence.
- Finding paths remain quarantined until replay passes after a fix.
- Characterization tests are not labeled regression tests until intent is
  explicitly approved.
- Generated tests survive a non-semantic copy/layout refactor and fail on a
  seeded behavior regression.
- The machine-readable graph retains every reached state, executed edge, and
  attempted candidate. Any observed edge omitted from the curated workflow set
  appears in a deterministic projection ledger with its reason and evidence
  links.

### US4 — Builds can be compared without hiding uncertainty (P2)

Given a compatible baseline artifact, ReproAtlas classifies new/fixed findings,
new/vanished states, changed mutations, changed reachability, and incompatible
normalization or adapter versions.

**Independent acceptance**:

- Incompatible baselines fail with a clear migration/recrawl instruction.
- Canonical graph identity excludes timestamps and nondeterministic binary
  artifact bytes.
- CI exit behavior distinguishes findings, regressions, and infrastructure
  failures.

### US5 — The engine remains standalone while integrations stay thin (P2)

The npm CLI and SDK own execution, storage, evidence, and compilers. Spec
Factory and Claude Code integrations invoke commands and consume versioned
artifacts without importing engine internals or duplicating lifecycle logic.

**Independent acceptance**:

- A Spec Factory fixture invokes the installed ReproAtlas CLI as a subprocess
  and consumes only its versioned JSON/artifact-manifest contracts.
- The capability can start a run, retrieve findings/coverage/unknowns, and
  answer an impact query through a stable CLI/SDK query without reading SQLite
  or importing engine packages directly.
- Removing the integration changes no crawler, replay, storage, or compiler
  behavior; its contract test also runs against a previously produced dossier.
- A clean Spec Factory fixture installs a versioned `reproatlas-qa` skill,
  validates its provider-agnostic capability manifest (`provider: other`, role
  `QA Engineer`, `side_effect_policy: worktree_write`), binds it as a leaf under
  a stage, and invokes it end to end through Spec Factory's normalized result
  envelope and provenance journal. Remote targets, triage `--apply`, and other
  external writes are unavailable through this skill.

### US6 — Angular is a first-class adapter target (P2)

An Angular workspace can contribute its routes, guards, resolvers, forms,
HttpClient surfaces, SSR/hydration boundaries, and runtime observations to the
same Surface IR and evidence graph used by other frameworks.

**Independent acceptance**:

- Standard Angular CLI and Nx workspaces are both detected.
- Standalone and NgModule applications are supported.
- Nested, parameterized, redirected, and lazy `loadChildren`/`loadComponent`
  routes are represented.
- Guard and resolver outcomes are observed per actor.
- Reactive and template-driven forms produce input hints.
- Zone-based and zoneless applications settle deterministically.
- SSR/hydration failures feed the common oracle lifecycle.

## Goals

- Deterministic, resumable, bounded state exploration.
- Environment-level branch isolation across every mutable state domain.
- Stable evidence, finding, graph, and baseline formats.
- Honest multi-dimensional coverage and residual-risk accounting.
- Pluggable discovery adapters, state domains, oracles, prioritizers, input
  generators, and compilers.
- Install-to-first-local-finding in under ten minutes for a supported stack
  once v1 is complete.
- No telemetry, hosted account, or mandatory external network dependency.

## Non-goals

- Formal proof that arbitrary software contains no bugs.
- Mobile-native application testing in v1.
- Self-healing or maintenance of an existing hand-authored test suite.
- Production crawling by default.
- Treating source coverage as behavioral correctness.
- Treating inferred or observed behavior as approved product intent.
- Executing untrusted third-party adapters/oracles in a security sandbox.
  Extensions are trusted code and must be labeled accordingly.

## Core model

### Run scope

A versioned manifest declaring the target commit and environment, actors,
tenants, feature flags, browser projects/viewports, allowed origins and
endpoints, excluded files/surfaces, state/action/time caps, adapter versions,
normalization version, oracle set, seed identity, and tool version.

### Surface IR

A normalized, provenance-tagged inventory of routes, APIs, actors, forms,
schemas, entities, jobs, feature flags, and source locations emitted by
capability adapters. Static discovery supplies hypotheses and crawl seeds;
runtime observation is authoritative.

### State

Canonical identity includes:

- actor/profile and tenant;
- feature flags;
- browser project and viewport class;
- canonical URL plus allowlisted query parameters;
- normalized accessibility/semantic DOM digest;
- relevant composite environment-domain fingerprints;
- normalization version.

Raw DOM, screenshots, logs, and other evidence are stored separately from the
normalized identity.

### Action

Canonical identity includes action kind, target semantics, accessible name,
route/surface provenance, and input-set ID. DOM path is fallback evidence, not
the primary stable identity. Browser ARIA role and application authorization
role are always distinct fields. Action kinds include browser interaction,
actor/session switch, deterministic job advancement, inbound effect injection,
and transcript-derived navigation. System actions are explicit graph edges,
never invisible crawler side effects.

### Actor and session

An actor is a stable authorization-role/tenant persona with provenance and a
secret-free provisioning recipe. An `ActorProvider` may import a Playwright
profile, execute a configured local login/seed recipe, or use adapter-emitted
hints; it never guesses credentials or persists secret values. Each actor owns
an isolated browser context while sharing the checkpointed application
environment. Failure to provision an actor is a blocked residual, not silent
coverage loss.

Paths may switch actors and advance configured system effects. This allows one
flow to represent, for example, a buyer mutation, worker job, captured email
link, candidate action, and administrator verification with exact replay.

### Evidence graph

- **Node**: canonical state, provenance, coverage snapshot, evidence refs.
- **Edge**: action, source/target, replay recipe, domain mutations, coverage
  delta, settle telemetry, evidence refs, findings.
- **Claim**: `declared | observed | inferred | verified` plus provenance.
- **Residual frontier**: every candidate not executed, with the reason.

SQLite stores indexed graph metadata. Large artifacts live in a
content-addressed evidence directory. Both are schema-versioned.

### Finding

A versioned signature, oracle identity/version, severity, confidence, gating
policy, route/surface, affected graph path, evidence packet, replay status,
redaction record, and first/last-seen baseline identity. Deduplication is
configurable but defaults to oracle + normalized message + route + actor.

### Flow projection

The evidence graph is the complete machine representation for a bounded run;
human workflow documents are a deterministic projection, not a claim that all
possible paths were enumerated. An observed path is an ordered list of edge IDs
from an actor/start state. A cross-build `flowSignature` binds the ordered
actor-role sequence, start surface, ordered semantic action/input signatures,
and terminal outcome while excluding commit/tool/run identity. A
`flowOccurrenceId` binds
that signature to the run manifest and concrete edge IDs. Generated test names
use `flowSignature`; evidence and replay links use `flowOccurrenceId`.

Terminals include findings, configured business checkpoints, unique mutation
signatures, and each surface's deepest reached outcome. Loops are represented
as bounded repeat segments. The default compiler uses a stable set-cover
ordering to cover every reached state, executed edge, unique mutation, finding,
and terminal; operator caps may limit rendered workflow documents, but never
remove facts from the graph. Every non-rendered observed edge and every
unexecuted candidate is listed in the projection/residual ledger.

## Experimental extension contracts

```ts
interface StateDomain {
  id: string;
  dependencies?: string[];
  quiesce(ctx: DomainContext): Promise<void>;
  checkpoint(ctx: DomainContext): Promise<CheckpointRef>;
  restore(ref: CheckpointRef, ctx: DomainContext): Promise<void>;
  fingerprint(ctx: DomainContext): Promise<DomainFingerprint>;
  diff(before: DomainFingerprint, after: DomainFingerprint): Promise<Mutation[]>;
  dispose(ctx: DomainContext): Promise<void>;
}

interface CapabilityAdapter {
  id: string;
  capabilities: AdapterCapability[];
  discover(ctx: DiscoveryContext): Promise<SurfaceFragment>;
}

interface ActorProvider {
  id: string;
  discover(ctx: ActorDiscoveryContext): Promise<ActorDefinition[]>;
  provision(actor: ActorDefinition, ctx: ActorContext): Promise<ActorSession>;
  dispose(session: ActorSession, ctx: ActorContext): Promise<void>;
}

interface ExternalEffectHarness extends StateDomain {
  install(ctx: EffectContext): Promise<void>;
  inject(event: InboundEffect, ctx: EffectContext): Promise<EffectResult>;
  transcript(ctx: EffectContext): Promise<EffectTranscript>;
}

interface Oracle {
  id: string;
  version: string;
  hooks: Partial<{
    onRunStart(ctx: RunContext): Promise<Finding[]>;
    onState(ctx: StateContext): Promise<Finding[]>;
    beforeAction(ctx: ActionContext): Promise<Finding[]>;
    afterAction(ctx: ActionContext): Promise<Finding[]>;
    onSettled(ctx: SettledContext): Promise<Finding[]>;
    onRunEnd(ctx: RunContext): Promise<Finding[]>;
  }>;
}

interface Prioritizer {
  next(entries: readonly FrontierEntry[], ctx: PrioritizerContext): FrontierEntry;
}

interface InputGenerator {
  forForm(form: FormModel, ctx: InputContext): Promise<InputSet[]>;
}

interface Compiler<TOptions> {
  id: string;
  compile(graph: EvidenceGraph, options: TOptions): Promise<CompiledArtifact[]>;
}

interface LlmClient {
  complete(request: LlmRequest): Promise<LlmResponse>;
}
```

Oracle hooks run in stable configured order with explicit timeouts. Timeout,
exception, or nondeterministic output is recorded and cannot silently pass.

## Environment isolation

An `EnvironmentController` coordinates a dependency-ordered set of
`StateDomain`s and emits one atomic checkpoint manifest. Initial domains:

- Postgres, SQLite, and MySQL content digests, mutation capture, and verified
  provider-appropriate restore;
- per-actor browser cookies, local/session storage, IndexedDB, cache state,
  service workers, and fixed time;
- Inngest queues/workers and deduplication state;
- S3/MinIO object storage;
- filesystem state;
- application process caches;
- deterministic external-effect harnesses and transcripts;
- external-side-effect guard and runtime egress policy.

External-effect harnesses intercept target-server outbound traffic before the
application starts, return frozen fixture responses, capture semantic
transcripts, and inject deterministic inbound events such as webhooks. Service
adapters may model payment, email, AI, messaging, error-reporting, and similar
protocols. Unknown outbound effects are blocked and recorded, never passed
through. Harness state participates in checkpoint/restore like every other
domain.

Restore semantics:

1. Quiesce every domain in dependency order.
2. Verify a disposable-environment ownership sentinel before destructive
   restore operations.
3. Restore in the domain-declared order.
4. Reconnect/restart target processes as required.
5. Re-fingerprint every domain.
6. If any fingerprint diverges, taint and stop the run with infrastructure exit
   status. Never continue from a partial restore.

A mutating action is blocked if any affected state domain is not configured as
disposable and restorable.

## Capability adapters

Adapters are composable; a product preset selects a bundle.

- `adapter-nx`: project graph, targets, package boundaries.
- `adapter-react-router`: static and lazy client routes.
- `adapter-express`: routers, endpoints, middleware hints.
- `adapter-prisma`: models, relations, validation/mutation hints.
- `adapter-inngest`: functions, events, schedules, async-side-effect hints.
- `preset-readybench`: composes the five adapters above plus local stack and
  actor hints; it owns no separate crawl engine.
- `adapter-nextjs`: App/Pages Router, layouts, middleware, route handlers,
  server actions, hydration boundaries, and framework form hints.
- `adapter-angular`: Angular CLI/Nx detection, standalone/NgModule routes,
  nested/lazy/parameterized routes, redirects, guards, resolvers, reactive and
  template forms, HttpClient/interceptors, SSR/hydration, and zone/zoneless
  settling hints.

The browser crawler remains useful without any source adapter.

## Crawl semantics

1. Materialize and hash the run manifest.
2. Discover Surface IR using filesystem access constrained by the manifest.
3. Create or verify the seed environment checkpoint.
4. Provision every declared/discovered actor and capture each actor/start
   state; unprovisionable actors enter the residual ledger.
5. Select the next frontier entry using deterministic BFS by default.
   Coverage guidance may rank equal-depth entries using stable tie-breaking.
6. Restore the environment checkpoint and replay the state's shortest path.
7. Verify its expected composite fingerprint; otherwise emit `FLAKY_PATH` and
   do not branch from it.
8. Execute one browser, actor-switch, job, or effect action while collecting
   browser, network, console, server, coverage, and state-domain evidence.
9. Settle only after browser quiet and environment quiescence.
10. Fingerprint, diff, run ordered oracle hooks, persist graph/evidence, and
    enqueue a new state if unseen. Transcript-derived links/events may create
    deterministic candidate actions for the same or another actor.
11. Persist every unexecuted candidate and stop reason in the residual frontier.

LLM suggestions must be recorded and cached as run inputs before they may
affect scheduling or input generation. Replaying a run never calls an LLM.

## CLI

```text
reproatlas init
reproatlas doctor
reproatlas surface
reproatlas crawl [--baseline]
reproatlas report
reproatlas replay <finding-id>
reproatlas verify <dossier-or-artifact> [--expect <sha256-root>]
reproatlas export [--format playwright|workflow|junit|html|mermaid|dossier]
reproatlas diff <baseline>
reproatlas query impact <source-or-surface> # later integration milestone
reproatlas fuzz                    # later milestone
reproatlas triage [--github]       # dry-run by default
reproatlas triage --github --apply # explicit external write
```

CI exit codes:

- `0`: no new gating findings or regressions;
- `1`: new gating findings;
- `2`: regression versus compatible baseline;
- `3`: infrastructure, restore, configuration, or baseline-compatibility error.

## Configuration

Configuration is a TypeScript file validated into a versioned run manifest.
It declares target startup/health commands, allowed origins, actors, state
domains, adapters/preset, start routes, auth profiles, crawl caps, blocklist,
query allowlist, oracle settings, compiler settings, and optional LLM.

All destructive or external behaviors default off. `triage` and remote target
access require explicit apply/allow flags and confirmation where interactive.

## Built-in deterministic oracles

Initial core:

- page error and unhandled rejection;
- console error with configurable noise filters;
- same-origin HTTP >= 400 and request failure;
- hydration/SSR mismatch patterns;
- framework error overlays/boundaries;
- dead action with no state, navigation, or mutation effect;
- mutation smell;
- authorization/tenant-boundary invariant violations supplied by configuration;
- `FLAKY_PATH` and `NONDETERMINISM`;
- incomplete restore or uncontrolled egress.

Later packs include axe-core, visual comparison, metamorphic/differential
invariants, security probes, performance budgets, and optional semantic judges.
An LLM-only finding is advisory and never gates CI by itself.

## Compilers

- Playwright characterization suite;
- reviewed regression suite and finding quarantine;
- pinned, version-adapted qa-skills workflow-document schema;
- route/API/role/entity/flow documentation;
- HTML, JUnit XML, Mermaid, and machine-readable JSON;
- content-addressed baseline artifacts;
- production evidence dossier.

Compiler output never introspects arbitrary installed skill instructions at
runtime. qa-skills format compatibility uses explicit, pinned adapters and a
converter contract fixture; a new upstream format requires a reviewed adapter.

## Coverage reporting

Never blend coverage into one percentage. Report independently:

- eligible static route precision/recall;
- observed route and actor reachability;
- action/state/mutation coverage;
- recovered eligible workflow coverage;
- browser V8 coverage;
- server coverage when instrumented;
- oracle-eligible sealed-defect recall and false-positive rate;
- residual frontier by reason.

## Safety and evidence handling

- Localhost-only targets by default. Remote targets require `--allow-remote`
  plus explicit interactive confirmation.
- Same-origin browsing and runtime egress allowlists apply to redirects,
  frames, workers, service workers, WebSockets, and target-server outbound
  traffic.
- A default destructive-action lexicon and hard caps are always active.
- Ownership sentinels guard drops/restores; partial restore fails closed.
- Redaction covers URLs/query strings, request/response bodies, headers, DOM
  text, screenshots, logs, DB/domain diffs, storage state, and repro source.
- Screenshot capture masks sensitive inputs, configured selectors, and matching
  DOM text before rasterization, then runs image canary/OCR checks. Canvas,
  video, CSS/background images, cross-origin frames, QR/barcodes, and other
  uninspectable raster surfaces make full-page capture unsafe by default; the
  screenshot is suppressed unless an explicit reviewed region policy excludes
  or trusts them. OCR is defense in depth, not the trust boundary. If safety
  cannot be verified, the screenshot is omitted with a redaction receipt.
- Evidence directories use restrictive permissions.
- Secrets are read from environment only and never copied into config.
- No telemetry or unrelated network calls.
- User adapters and oracles execute as trusted local code and are identified in
  the run manifest.

## Blind ReadyBench benchmark

The benchmark manifest freezes:

- ReadyBench commit and lockfile;
- container image digests;
- seed and configuration;
- actor/profile set;
- ReproAtlas version and adapter versions;
- normalization version;
- browser version;
- machine/hardware identity and resource caps.

Before crawling, a protected preregistration manifest binds the source
projection, actor/configuration, journey/QA eligibility ledger, fault campaign,
and scorer-version roots. Its digest is stored out of band. Crawl artifacts,
the offline scorer, and the final dossier must all reference and verify those
exact roots; substitution or drift is infrastructure failure, not a new score.

A benchmark builder creates a content-addressed, source-only projection of the
pinned commit. Tests, `docs/qa`, specs, flow inventories, readiness reports,
`.git`, and truth artifacts are excluded before execution. Discovery and crawl
run in a restricted container/VM with only that read-only projection,
disposable services, an output volume, and an allowlisted runtime network; the
host filesystem, Git object store/CLI, and scorer inputs are absent. All target
reads are audited. A separate offline scorer receives only the frozen output
artifact and truth corpus after crawling ends.

The existing 77 journeys and 313 QA cases measure eligible flow recovery, not
defect recall. Defect recall is measured against sealed injected faults plus an
independent Bug Zoo. Every truth item is classified as reachable, automatable,
and (for defects) oracle-detectable before it enters a denominator. The frozen
rubric reports total/eligible/excluded counts by actor and priority, with one
evidence-backed exclusion reason per item and independent review of exclusions.
Journeys and QA cases are always scored as separate populations.

Every shipped same-origin route/API truth item in the frozen source projection
is included; unsupported syntax or failed discovery counts as a miss, not an
eligibility exclusion. Only preregistered non-product development/health
surfaces may be out of scope. The sealed fault campaign contains at least two
valid faults in each of client, server, authorization/tenant, data integrity,
async processing, business invariant, and external-effect categories, with at
least six critical faults spanning three or more categories. Injected faults
are 100% eligible by construction; an invalid injection is replaced before the
crawl, never excluded afterward. Accessibility/visual and later oracle packs
receive separate category gates when those packs qualify.

Production/VC proof gates are preregistered against the eligible truth set
before the engine sees scorer inputs:

- 100% successful isolation verification after every explored branch;
- every emitted gating finding replays 3/3;
- identical canonical graph IDs across two seeded runs;
- at least 90% of P0 and 80% of P1 flow truth items are eligible; falling below
  either floor in either the journey or QA-case corpus is automatically
  `not-production-ready`, regardless of recovery percentages;
- eligible static route/API precision >=95% and recall >=90%, reported
  separately;
- for journeys and QA cases independently: eligible P0 recovery >=90%, P1
  recovery >=80%, and total recovery >=80%, reported per actor;
- 100% recall for critical sealed faults, severity-weighted sealed-fault recall
  >=90%, and gating false-positive rate <=5% across the category-balanced
  core campaign;
- generated tests compile and pass 5/5, nuisance failure rate under registered
  non-semantic refactors <=5%, and eligible behavior-mutant detection >=90%;
- zero uncontrolled external side effects;
- explicit residual-frontier ledger.

Eligibility and severity are frozen independently before the scored crawl; a
post-run reclassification cannot improve a score. Any failed gate marks the
dossier `not-production-ready` and remains visible rather than being averaged
into a composite score.

The dossier root hash covers the canonical bundle manifest and all referenced
artifact hashes. `reproatlas verify` without an expectation proves schema and
internal content consistency only. Tamper/origin verification requires
`--expect <root>` supplied out of band (for example, a protected CI attestation
or separately published digest); the ReadyBench proof gate requires that trust
anchor. Optional signing may be added later without changing bundle identity.

Finding an unknown real ReadyBench defect is a demo bonus, not a release gate.

## Bug Zoo

Fixtures contain cataloged faults with hidden scoring metadata across client,
server, authorization, data integrity, async processing, business invariants,
accessibility, and visual behavior. Some faults remain blind to the implementer
to reduce benchmark overfitting. The final ReadyBench sealed-fault campaign is
created or escrowed after the relevant engine/oracle contracts freeze and is
mounted only into the independent scorer/fixture builder, never the crawler.

Two identical fixture crawls must produce identical canonical graphs. Generated
tests are additionally evaluated against non-semantic refactors and seeded
behavior mutants.

## Tech stack and commands

- Node >= 20
- TypeScript strict mode
- pnpm workspaces
- Playwright
- Vitest
- SQLite implementation selected during M0 after a native-dependency spike
- JSON Schema for persisted/public artifacts

Planned root commands:

```bash
pnpm install --frozen-lockfile
pnpm check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:integration
pnpm test:fixtures
```

## Project structure

```text
packages/
├── contracts/
├── core/
├── graph-sqlite/
├── environment/
├── actors/
├── crawler-playwright/
├── evidence/
├── oracles/
├── adapter-sdk/
├── adapter-nx/
├── adapter-react-router/
├── adapter-express/
├── adapter-prisma/
├── adapter-inngest/
├── preset-readybench/
├── adapter-nextjs/
├── adapter-angular/
├── compilers/
├── diff/
├── cli/
└── llm/
integrations/
├── spec-factory/
└── claude-code-plugin/
apps/
├── bug-zoo/
├── fixture-prisma/
├── fixture-nextjs/
└── fixture-angular/
docs/
specs/
```

## Code style

Prefer explicit data and small pure functions. Public input is `unknown` until
validated. Domain vocabulary is used in names.

```ts
export function canonicalStateId(input: unknown): StateId {
  const state = CanonicalStateSchema.parse(input);
  return asStateId(sha256(stableJson(state)));
}
```

- ESM and strict TypeScript.
- No `any` in product code without a documented boundary justification.
- Functional core, imperative shell.
- Errors are typed and machine-classifiable.
- Deterministic sorting before serialization or hashing.

## Testing strategy

- Unit tests for canonicalization, schemas, redaction, graph algorithms,
  prioritization, and diff classification.
- Integration tests for SQLite, artifact storage, state-domain coordination,
  Playwright capture, and compiler output.
- Fixture E2E tests for critical exploration and replay paths.
- Contract tests shared by every adapter, state domain, oracle, and compiler.
- TDD is mandatory for behavior. Tests must fail before implementation.
- No skipped flaky tests; root-cause or classify as an explicit product
  finding.

## Boundaries

### Always

- Run targeted tests after each increment and full verification before push.
- Preserve deterministic ordering and version persisted formats.
- Record unknowns instead of guessing.
- Keep engine logic out of integrations and framework adapters.
- Redact before persistence, not only before presentation.

### Ask first

- Adding runtime dependencies after M0.
- Changing a persisted schema or normalization version.
- Writing into a target repository.
- Any remote target or external write.
- Publishing packages/releases or changing repository visibility.

### Never

- Access production without explicit per-action authorization.
- Continue after partial environment restore.
- Store secrets in evidence.
- Follow off-origin links or permit undeclared egress.
- Claim bug-free status or universal exhaustiveness.
- Let an LLM-only verdict gate CI.

## Milestones

| Milestone | Ships | Acceptance focus |
|---|---|---|
| M0 | Monorepo, contracts, schemas, canonicalization, evidence CAS, graph foundation | deterministic contract tests, resumable storage, and green CI |
| M1 | Graph, frontier, environment coordinator, base state domains | resumable graph and fail-closed isolation |
| M2 | Playwright crawler, replay, core oracles, reports | core Bug Zoo recall and zero crawler crashes |
| M3 | ReadyBench adapter bundle and blind benchmark | deterministic graph, eligible flow recovery, replayable evidence |
| M4 | Playwright/workflow/docs/dossier compilers and ReadyBench proof gate | traceable outputs, durable generated tests, and verified dossier |
| M5 | Baseline diff and CI semantics | seeded regression classified with exit 2 |
| M6 | Next.js/Angular adapters and Prisma provider matrices | adapter/provider qualification suites green |
| M7 | optional LLM, axe/visual, fuzz, safe triage, thin plugins | null-LLM parity and explicit apply gates |
| v1 | packages, docs, benchmarks, marketplace integrations | fresh supported repo to first local finding <10 min |

## Project success criteria

- The blind ReadyBench benchmark meets every benchmark gate above.
- The Bug Zoo reports severity-weighted recall and false-positive rate without
  crawler crashes.
- Next.js and Angular qualification fixtures pass their adapter contracts.
- Prisma/PostgreSQL, Prisma/SQLite, and Prisma/MySQL fixtures each pass
  `init -> doctor -> crawl -> mutate -> restore -> replay` with automatic
  provider/domain selection.
- Generated tests survive a non-semantic change and catch seeded regressions.
- Every dossier exposes proof and residual uncertainty from a frozen run
  manifest.
- A second unfamiliar repository integrates without evidence-graph redesign.
- The full engine runs with `llm: null`.

## Open questions

1. Which ReadyBench SHA becomes the frozen benchmark baseline?
2. What production/VC deadline sets the first benchmark timebox?
3. Which second unfamiliar repository validates generalization?
4. Which SQLite driver meets portability and performance needs without making
   install-to-first-run fragile?
5. When should the unscoped `reproatlas` package be reserved on npm?
6. Is trademark/domain clearance required before public announcement?
