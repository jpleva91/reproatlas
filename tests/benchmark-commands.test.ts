import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  BENCHMARK_REGISTRY,
  benchmarkIdForScript,
  runBenchmarkCommand
} from "../scripts/run-benchmark.js";

const root = resolve(import.meta.dirname, "..");

describe("benchmark command registry", () => {
  it("registers every benchmark command named by the executable task plan", async () => {
    const tasks = await readFile(
      resolve(root, "specs/001-reproatlas/tasks.md"),
      "utf8"
    );
    const packageManifest = JSON.parse(
      await readFile(resolve(root, "package.json"), "utf8")
    ) as { scripts: Record<string, string> };
    const documentedScripts = [
      ...tasks.matchAll(/rtk pnpm (benchmark:[a-z0-9:-]+)/gu)
    ]
      .map((match) => match[1])
      .filter((value): value is string => value !== undefined)
      .sort();

    expect(Object.keys(BENCHMARK_REGISTRY).sort()).toEqual(
      documentedScripts.map((script) => script.slice("benchmark:".length))
    );
    for (const script of documentedScripts) {
      const id = benchmarkIdForScript(script);
      expect(id).not.toBeNull();
      expect(packageManifest.scripts[script]).toBe(
        `tsx scripts/run-benchmark.ts ${id}`
      );
    }
  });

  it("fails a registered future benchmark clearly instead of silently passing", async () => {
    const output: string[] = [];

    const exitCode = await runBenchmarkCommand(["angular"], (line) =>
      output.push(line)
    );

    expect(exitCode).toBe(3);
    expect(output).toEqual([
      '{"code":"BENCHMARK_NOT_IMPLEMENTED","status":"unavailable"}'
    ]);
  });

  it("rejects unknown or extra command input without reflecting it", async () => {
    const secret = "benchmark-secret-canary";
    for (const argv of [[secret], ["angular", secret]]) {
      const output: string[] = [];

      expect(
        await runBenchmarkCommand(argv, (line) => output.push(line))
      ).toBe(3);
      expect(output.join("\n")).toBe(
        '{"code":"BENCHMARK_COMMAND_INVALID","status":"unavailable"}'
      );
      expect(output.join("\n")).not.toContain(secret);
    }
  });
});
