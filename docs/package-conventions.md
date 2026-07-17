# Package conventions

Every `packages/*` and `apps/*` workspace is an ESM, strict-TypeScript package.
The root validator rejects packages that drift from this baseline before lint,
tests, or publishing can hide the mismatch.

## Required package shape

- Names use the `@reproatlas/*` scope, versions begin at `0.0.0`, and packages
  remain private until a release milestone explicitly approves publication.
- `type` is `module`; source imports use NodeNext-compatible `.js` specifiers.
- `files` includes `dist`, `types` points to `./dist/*.d.ts`, and the root
  `exports` condition exposes both `types` and ESM `import` paths in `dist`.
- Every package has `build` and `test` scripts. Builds use `tsc -p
  tsconfig.json`; tests use Vitest.
- `tsconfig.json` extends `../../tsconfig.base.json`, emits declarations and
  JavaScript into `dist`, and limits build inputs to `src`.

A minimal manifest is:

```json
{
  "name": "@reproatlas/example",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "files": ["dist"],
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js"
    },
    "./package.json": "./package.json"
  },
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "test": "vitest run"
  }
}
```

## Tests and public schemas

Unit tests live in `test/**/*.test.ts` beside the package and do not enter the
published build. Versioned public JSON Schemas live in a checked-in `schemas/`
directory, are generated deterministically from the package's runtime
validators, and are exposed through explicit `exports` entries. Generated
schema drift is a test failure; consumers never depend on internal `src` paths.

Run `pnpm validate:packages` locally. The root `pnpm check` command runs the
same validator before the rest of the validation suite.
