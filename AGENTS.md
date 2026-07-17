# ReproAtlas agent instructions

## Current gate

M0 implementation was approved by the operator on 2026-07-17. Read
`specs/001-reproatlas/spec.md`, `plan.md`, and `tasks.md` before implementation.
Only M0 tasks T001 through T013A are authorized. M1 and ReadyBench RB0 retain
their separate approval gates.

## Commands

Always prefix shell commands with `rtk`, including every command in a chain.
Once the workspace exists, the required verification commands will be:

```bash
rtk pnpm install --frozen-lockfile
rtk pnpm lint
rtk pnpm typecheck
rtk pnpm test
rtk pnpm build
```

## Engineering rules

- Node >= 20, TypeScript strict mode, pnpm workspaces.
- Write a failing test before implementing behavior.
- Keep public contracts in `packages/contracts`; version schemas explicitly.
- Framework adapters emit Surface IR. They never own crawling, evidence,
  graph persistence, or reporting.
- Large evidence belongs in the content-addressed artifact store, not SQLite.
- Every claim is labeled `declared`, `observed`, `inferred`, or `verified`.
- Characterization tests are not approved regression tests until reviewed.
- Unknown or partial environment restore fails closed as infrastructure error.
- Scrub cookies, authorization headers, tokens, and secret values before any
  evidence reaches disk.

## Safety boundaries

- Never target production or a non-localhost URL without explicit per-run
  operator authorization.
- Never follow off-origin links.
- Never perform an uncontrolled external side effect.
- Do not modify `/home/red/bench-devs-platform` or any ReadyBench worktree
  without explicit operator clearance. The first benchmark uses a dedicated,
  pinned worktree and writes outputs outside the target repository.
- Do not publish packages, create releases, or change repository visibility
  without explicit operator approval.

## Git

- `main` stays green.
- Use short-lived `feat/*`, `fix/*`, `docs/*`, or `chore/*` branches.
- Commit one verified increment at a time with Conventional Commits.
- Never force-push or bypass hooks.
