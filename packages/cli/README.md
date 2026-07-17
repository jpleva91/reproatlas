# ReproAtlas CLI

ReproAtlas maps reachable behavior in full-stack web applications and records
the evidence needed to reproduce what it observes. The M0 package contains the
safe installation, configuration, environment-diagnostic, and static surface
discovery foundation.

```bash
reproatlas init --root /path/to/app --base-url http://localhost:3000
reproatlas init --write --root /path/to/app --base-url http://localhost:3000
reproatlas doctor --root /path/to/app
reproatlas surface --root /path/to/app
```

`init` is a preview unless `--write` is supplied. Remote targets are refused.
Configuration and infrastructure errors exit `3` with a machine-readable
diagnostic. Secrets must be supplied through environment variables, never
written into `reproatlas.config.ts`.

M0 supports Linux and macOS with Node.js 20.9 or newer. Windows remains gated
until its evidence-directory ACLs are hardened and verified; the package
metadata rejects that platform instead of weakening the persistence contract.

M0 does not yet crawl a browser, emit findings, generate Playwright tests, or
claim application coverage. Those capabilities remain gated behind the
reviewed milestone plan in the
[ReproAtlas repository](https://github.com/jpleva91/reproatlas).

License: MIT
