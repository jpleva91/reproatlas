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
  installs into an empty project from a reviewed lock in strict offline/frozen
  mode, and exposes a working `reproatlas` bin shim.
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
- 169 passing tests
- `{"fixture":"bug-zoo","status":"healthy"}` from the packed-install
  integration
- no lockfile or tracked-source changes

CI repeats the proof on Ubuntu 24.04 and macOS 14. Fail-fast is disabled so
every platform reports its result; any failed platform fails the workflow.
Windows is intentionally unsupported in M0 because restrictive evidence ACLs
are not yet implemented or verified there.

## Safety assertions exercised

- Remote targets fail closed unless the exact approval contract is present.
- Raw secrets are rejected from config; evidence canaries are scrubbed before
  hashing or disk persistence.
- Surface discovery blocks traversal, symlink escape, secret files, generated
  trees, oversized source reads, and secret-bearing adapter claims before
  hashing or output.
- Graph writes and checkpoint publication are transactional; stale work can be
  recovered without duplicate states, edges, frontier entries, or findings.
- Frontier identity is semantic (`run + state + action`); replay paths must
  match depth, remain connected, and terminate at the candidate state.
- The version-3 frontier format migrates transactionally to semantic IDs,
  deduplicates converging work, and fails closed if an old worker still owns a
  lease or lease metadata is corrupt.
- Finding identity includes the actor, oracle, message signature, and route.
- Infrastructure and unavailable-command failures use exit code `3`.

## Deliberate boundary

M0 does not run Playwright exploration, restore application databases or other
mutable domains, detect the Bug Zoo's browser fault, export tests/docs, or
claim behavioral coverage. The package proof installs a complete set of local
workspace tarballs; it does not claim npm-registry installability while those
dependencies remain private. Registry publishing/versioning and its
no-override install proof belong to the later release gate. Those capabilities
remain gated.
