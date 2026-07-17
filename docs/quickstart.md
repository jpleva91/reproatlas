# ReproAtlas M0 quickstart

M0 proves the local installation and configuration path. It can inspect a
repository, generate a secret-free configuration with explicit permission,
and verify that a local target is reachable. Crawling, findings, flow export,
and coverage claims begin in later milestones.

## Prerequisites

- Node.js 20.9 or newer
- pnpm 10.33.0 (the version pinned by the root `packageManager` field)
- Linux or macOS (Windows ACL hardening is not part of M0)
- a local target application you are authorized to test

## Verify a fresh checkout

From the ReproAtlas repository root:

```bash
pnpm install --frozen-lockfile
pnpm check
pnpm --filter @reproatlas/bug-zoo test:doctor
```

The final command is an isolated, loopback-only M0 release proof. It packs the
CLI and its workspace dependencies, installs those tarballs into an empty
temporary project using a reviewed proof lock and strict offline/frozen mode,
copies the built Bug Zoo into another temporary directory, and starts the
fixture on an ephemeral `127.0.0.1` port. It then invokes the installed
`reproatlas` bin shim for `init --write`, `doctor`, and `surface`. The harness
checks the discovered root route, removes every temporary project, and verifies
that the checked-in fixture configuration was never changed.

A successful integration run ends with:

```json
{"fixture":"bug-zoo","status":"healthy"}
```

## Run M0 against another local app

First start the target application on loopback. Then preview initialization;
this command does not write anything:

```bash
node /path/to/reproatlas/packages/cli/dist/main.js init \
  --root /path/to/target-app \
  --base-url http://localhost:3000
```

Review the detected adapters and proposed path. When it is correct, add the
explicit write flag:

```bash
node /path/to/reproatlas/packages/cli/dist/main.js init \
  --write \
  --root /path/to/target-app \
  --base-url http://localhost:3000
```

If the generated configuration contains an environment reference such as
`DATABASE_URL`, define it in the invoking environment. Never paste the secret
value into `reproatlas.config.ts`. With the target still running:

```bash
node /path/to/reproatlas/packages/cli/dist/main.js doctor \
  --root /path/to/target-app
```

`doctor` exits `0` only when the runtime, project manifest, validated config,
required environment references, and target health check pass. Configuration
or infrastructure failures exit `3` with a machine-classified diagnostic.
Remote targets are refused by default.

## Minimal Bug Zoo

The M0 fixture exposes a JSON health endpoint at `/health`, serves its
discovery page at `/`, and links to `/bugs/client-crash`. Clicking its button raises the cataloged
`BUG_ZOO_CLIENT_CRASH` browser error. The fault proves that the fixture is
reachable and benchmark-ready; M0 `doctor` checks health only and does not yet
claim to detect the fault.
