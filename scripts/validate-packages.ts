import { access, readdir, readFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const workspaceDirectories = ["packages", "apps"] as const;

export type PackageValidationCode =
  | "PACKAGE_BUILD_MISSING"
  | "PACKAGE_EXPORTS_INVALID"
  | "PACKAGE_EXPORTS_MISSING"
  | "PACKAGE_FILES_INVALID"
  | "PACKAGE_MANIFEST_INVALID"
  | "PACKAGE_NAME_INVALID"
  | "PACKAGE_TEST_MISSING"
  | "PACKAGE_TSCONFIG_INVALID"
  | "PACKAGE_TSCONFIG_MISSING"
  | "PACKAGE_TYPE_INVALID"
  | "PACKAGE_TYPES_INVALID"
  | "PACKAGE_TYPES_MISSING";

export interface PackageValidationIssue {
  readonly code: PackageValidationCode;
  readonly message: string;
  readonly packageDirectory: string;
  readonly packageName: string;
}

export interface PackageValidationResult {
  readonly issues: PackageValidationIssue[];
  readonly packageCount: number;
}

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function packageLabel(manifest: JsonObject, packageDirectory: string): string {
  return typeof manifest.name === "string" && manifest.name.length > 0
    ? manifest.name
    : packageDirectory;
}

function issue(
  code: PackageValidationCode,
  message: string,
  packageDirectory: string,
  packageName: string
): PackageValidationIssue {
  return { code, message, packageDirectory, packageName };
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function discoverPackageDirectories(root: string): Promise<string[]> {
  const directories: string[] = [];

  for (const workspaceDirectory of workspaceDirectories) {
    const workspaceRoot = resolve(root, workspaceDirectory);
    let entries;
    try {
      entries = await readdir(workspaceRoot, { withFileTypes: true });
    } catch (error) {
      const code = isObject(error) ? error.code : undefined;
      if (code === "ENOENT") continue;
      throw error;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const packageDirectory = resolve(workspaceRoot, entry.name);
      if (await fileExists(resolve(packageDirectory, "package.json"))) {
        directories.push(packageDirectory);
      }
    }
  }

  return directories.sort();
}

async function validatePackage(
  root: string,
  absolutePackageDirectory: string
): Promise<PackageValidationIssue[]> {
  const packageDirectory = relative(root, absolutePackageDirectory).replaceAll(
    "\\",
    "/"
  );
  const manifestPath = resolve(absolutePackageDirectory, "package.json");
  let manifest: JsonObject;

  try {
    const parsed: unknown = JSON.parse(await readFile(manifestPath, "utf8"));
    if (!isObject(parsed)) throw new TypeError("manifest root must be an object");
    manifest = parsed;
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown parse error";
    return [
      issue(
        "PACKAGE_MANIFEST_INVALID",
        `package.json is not valid JSON: ${message}`,
        packageDirectory,
        packageDirectory
      )
    ];
  }

  const packageName = packageLabel(manifest, packageDirectory);
  const issues: PackageValidationIssue[] = [];
  const add = (code: PackageValidationCode, message: string): void => {
    issues.push(issue(code, message, packageDirectory, packageName));
  };

  if (typeof manifest.name !== "string" || !manifest.name.startsWith("@reproatlas/")) {
    add("PACKAGE_NAME_INVALID", "name must use the @reproatlas/* scope");
  }
  if (manifest.type !== "module") {
    add("PACKAGE_TYPE_INVALID", 'type must be "module"');
  }
  if (!Array.isArray(manifest.files) || !manifest.files.includes("dist")) {
    add("PACKAGE_FILES_INVALID", 'files must include "dist"');
  }

  if (manifest.types === undefined) {
    add("PACKAGE_TYPES_MISSING", "types must point at a declaration in dist");
  } else if (
    typeof manifest.types !== "string" ||
    !manifest.types.startsWith("./dist/") ||
    !manifest.types.endsWith(".d.ts")
  ) {
    add("PACKAGE_TYPES_INVALID", "types must be a ./dist/*.d.ts path");
  }

  if (manifest.exports === undefined) {
    add("PACKAGE_EXPORTS_MISSING", "exports must define the public package surface");
  } else if (!isObject(manifest.exports)) {
    add("PACKAGE_EXPORTS_INVALID", "exports must be an object");
  } else {
    const rootExport = manifest.exports["."];
    if (
      !isObject(rootExport) ||
      typeof rootExport.types !== "string" ||
      typeof rootExport.import !== "string" ||
      !rootExport.types.startsWith("./dist/") ||
      !rootExport.import.startsWith("./dist/")
    ) {
      add(
        "PACKAGE_EXPORTS_INVALID",
        'exports["."] must define dist-backed types and import conditions'
      );
    }
  }

  const scripts = isObject(manifest.scripts) ? manifest.scripts : {};
  if (typeof scripts.build !== "string" || scripts.build.trim().length === 0) {
    add("PACKAGE_BUILD_MISSING", "scripts.build is required");
  }
  if (typeof scripts.test !== "string" || scripts.test.trim().length === 0) {
    add("PACKAGE_TEST_MISSING", "scripts.test is required");
  }

  const tsconfigPath = resolve(absolutePackageDirectory, "tsconfig.json");
  if (!(await fileExists(tsconfigPath))) {
    add("PACKAGE_TSCONFIG_MISSING", "tsconfig.json is required");
  } else {
    try {
      const parsed: unknown = JSON.parse(await readFile(tsconfigPath, "utf8"));
      if (!isObject(parsed) || parsed.extends !== "../../tsconfig.base.json") {
        add(
          "PACKAGE_TSCONFIG_INVALID",
          "tsconfig.json must extend ../../tsconfig.base.json"
        );
      }
    } catch {
      add("PACKAGE_TSCONFIG_INVALID", "tsconfig.json must contain valid JSON");
    }
  }

  return issues;
}

export async function validateWorkspacePackages(
  root = process.cwd()
): Promise<PackageValidationResult> {
  const packageDirectories = await discoverPackageDirectories(root);
  const issues = (
    await Promise.all(
      packageDirectories.map((directory) => validatePackage(root, directory))
    )
  )
    .flat()
    .sort((left, right) =>
      `${left.packageDirectory}:${left.code}`.localeCompare(
        `${right.packageDirectory}:${right.code}`
      )
    );

  return { issues, packageCount: packageDirectories.length };
}

async function main(): Promise<void> {
  const result = await validateWorkspacePackages();
  if (result.issues.length === 0) {
    process.stdout.write(`Validated ${result.packageCount} workspace packages.\n`);
    return;
  }

  for (const validationIssue of result.issues) {
    process.stderr.write(
      `${validationIssue.packageName} (${validationIssue.packageDirectory}) ` +
        `[${validationIssue.code}] ${validationIssue.message}\n`
    );
  }
  process.exitCode = 1;
}

const entrypoint = process.argv[1];
if (entrypoint !== undefined && import.meta.url === pathToFileURL(entrypoint).href) {
  await main();
}
