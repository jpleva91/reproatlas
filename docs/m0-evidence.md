# M0 verification evidence

**Verified:** 2026-07-17

**Decision state:** implementation complete; operator checkpoint review is
still required before M1 or ReadyBench access begins.

## What M0 proves

- The pnpm workspace installs from its committed lockfile and builds from a
  checkout with no generated `dist` directories.
- Seven workspace packages satisfy the shared ESM, strict TypeScript, export,
  build, and test conventions.
- Versioned public artifacts, canonical IDs, evidence redaction/CAS, SQLite
  graph persistence, migrations, resume leases, deduplication, and adapter
  reconciliation pass their executable contracts.
- The CLI package builds during packing, includes its README and MIT license,
  installs into an empty project, and exposes a working `reproatlas` bin shim.
- The installed bin initializes an isolated Bug Zoo copy, diagnoses its local
  runtime, discovers canonical Surface IR, and leaves the source fixture
  untouched.

## Reproduction

From a fresh checkout:

```bash
pnpm install --frozen-lockfile
pnpm check
pnpm --filter @reproatlas/bug-zoo test:doctor
```

The verified clean-checkout run produced:

- 7 validated workspace packages
- 16 passing test files
- 163 passing tests
- `{"fixture":"bug-zoo","status":"healthy"}` from the packed-install
  integration
- no lockfile or tracked-source changes

CI repeats the proof on Linux, macOS, and Windows. Fail-fast is disabled so
every platform reports its result; any failed platform fails the workflow.

## Safety assertions exercised

- Remote targets fail closed unless the exact approval contract is present.
- Raw secrets are rejected from config; evidence canaries are scrubbed before
  hashing or disk persistence.
- Surface discovery blocks traversal, symlink escape, secret files, generated
  trees, and oversized source reads.
- Graph writes and checkpoint publication are transactional; stale work can be
  recovered without duplicate states, edges, frontier entries, or findings.
- Finding identity includes the actor, oracle, message signature, and route.
- Infrastructure and unavailable-command failures use exit code `3`.

## Deliberate boundary

M0 does not run Playwright exploration, restore application databases or other
mutable domains, detect the Bug Zoo's browser fault, export tests/docs, or
claim behavioral coverage. Those are later milestone claims and remain gated.
