import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { validateWorkspacePackages } from "../scripts/validate-packages.js";

const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryRoots.splice(0).map((root) =>
      rm(root, { force: true, recursive: true })
    )
  );
});

async function makePackage(
  manifest: Record<string, unknown>,
  options: { tsconfig?: boolean } = { tsconfig: true }
): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "reproatlas-packages-"));
  temporaryRoots.push(root);
  const packageDirectory = join(root, "packages", "example");
  await mkdir(packageDirectory, { recursive: true });
  await writeFile(
    join(packageDirectory, "package.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8"
  );
  if (options.tsconfig !== false) {
    await writeFile(
      join(packageDirectory, "tsconfig.json"),
      `${JSON.stringify({ extends: "../../tsconfig.base.json" }, null, 2)}\n`,
      "utf8"
    );
  }
  return root;
}

describe("package convention validator", () => {
  it("builds dependency dist outputs before cross-package checks", async () => {
    const manifest = JSON.parse(
      await readFile(new URL("../package.json", import.meta.url), "utf8")
    ) as { scripts: { check: string } };
    const stages = manifest.scripts.check.split(" && ");

    expect(stages.indexOf("pnpm build")).toBeGreaterThanOrEqual(0);
    expect(stages.indexOf("pnpm build")).toBeLessThan(
      stages.indexOf("pnpm typecheck")
    );
    expect(stages.indexOf("pnpm build")).toBeLessThan(
      stages.indexOf("pnpm test")
    );
  });

  it("accepts a conforming ESM TypeScript package", async () => {
    const root = await makePackage({
      name: "@reproatlas/example",
      version: "0.0.0",
      private: true,
      type: "module",
      files: ["dist"],
      types: "./dist/index.d.ts",
      exports: {
        ".": {
          types: "./dist/index.d.ts",
          import: "./dist/index.js"
        },
        "./package.json": "./package.json"
      },
      scripts: {
        build: "tsc -p tsconfig.json",
        test: "vitest run"
      }
    });

    await expect(validateWorkspacePackages(root)).resolves.toEqual({
      issues: [],
      packageCount: 1
    });
  });

  it("reports missing exports, types, and build config with package context", async () => {
    const root = await makePackage(
      {
        name: "@reproatlas/broken",
        version: "0.0.0",
        private: true,
        type: "module",
        scripts: { test: "vitest run" }
      },
      { tsconfig: false }
    );

    const result = await validateWorkspacePackages(root);

    expect(result.packageCount).toBe(1);
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "PACKAGE_EXPORTS_MISSING",
          packageName: "@reproatlas/broken"
        }),
        expect.objectContaining({
          code: "PACKAGE_TYPES_MISSING",
          packageName: "@reproatlas/broken"
        }),
        expect.objectContaining({
          code: "PACKAGE_BUILD_MISSING",
          packageName: "@reproatlas/broken"
        }),
        expect.objectContaining({
          code: "PACKAGE_TSCONFIG_MISSING",
          packageName: "@reproatlas/broken"
        })
      ])
    );
    expect(result.issues.every((issue) => issue.packageDirectory.length > 0)).toBe(
      true
    );
  });
});
