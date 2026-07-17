import { pathToFileURL } from "node:url";

export const BENCHMARK_REGISTRY = Object.freeze({
  angular: Object.freeze({ task: "A005", status: "unavailable" as const }),
  "bug-zoo": Object.freeze({ task: "T032C", status: "unavailable" as const }),
  durability: Object.freeze({ task: "T043B", status: "unavailable" as const }),
  "durability:nuisance": Object.freeze({
    task: "T043A",
    status: "unavailable" as const
  }),
  nextjs: Object.freeze({ task: "N004", status: "unavailable" as const }),
  "prisma-providers": Object.freeze({
    task: "D002",
    status: "unavailable" as const
  }),
  readybench: Object.freeze({ task: "RB5", status: "unavailable" as const }),
  "readybench:blindness": Object.freeze({
    task: "RB1",
    status: "unavailable" as const
  }),
  "readybench:crawl": Object.freeze({
    task: "RB3",
    status: "unavailable" as const
  }),
  "readybench:effects": Object.freeze({
    task: "RB2A",
    status: "unavailable" as const
  }),
  "readybench:eligibility": Object.freeze({
    task: "RB2C",
    status: "unavailable" as const
  }),
  "readybench:fault-seal": Object.freeze({
    task: "RB2B",
    status: "unavailable" as const
  }),
  "readybench:isolation": Object.freeze({
    task: "RB2",
    status: "unavailable" as const
  }),
  "readybench:preflight": Object.freeze({
    task: "RB0",
    status: "unavailable" as const
  }),
  "readybench:preregister": Object.freeze({
    task: "RB2D",
    status: "unavailable" as const
  }),
  "readybench:score": Object.freeze({
    task: "RB4",
    status: "unavailable" as const
  }),
  "readybench:scorer-contract": Object.freeze({
    task: "RB2S",
    status: "unavailable" as const
  })
});

export type BenchmarkId = keyof typeof BENCHMARK_REGISTRY;

export function benchmarkIdForScript(scriptName: string): BenchmarkId | null {
  if (!scriptName.startsWith("benchmark:")) return null;
  const candidate = scriptName.slice("benchmark:".length);
  return Object.hasOwn(BENCHMARK_REGISTRY, candidate)
    ? (candidate as BenchmarkId)
    : null;
}

export async function runBenchmarkCommand(
  argv: readonly string[],
  writeDiagnostic: (line: string) => void = (line) =>
    process.stderr.write(`${line}\n`)
): Promise<number> {
  const [candidate, ...extra] = argv;
  if (
    candidate === undefined ||
    extra.length > 0 ||
    !Object.hasOwn(BENCHMARK_REGISTRY, candidate)
  ) {
    writeDiagnostic(
      '{"code":"BENCHMARK_COMMAND_INVALID","status":"unavailable"}'
    );
    return 3;
  }

  writeDiagnostic(
    '{"code":"BENCHMARK_NOT_IMPLEMENTED","status":"unavailable"}'
  );
  return 3;
}

const entrypoint = process.argv[1];
if (
  entrypoint !== undefined &&
  import.meta.url === pathToFileURL(entrypoint).href
) {
  process.exitCode = await runBenchmarkCommand(process.argv.slice(2));
}
