export type CliFetch = (
  input: string | URL,
  init?: RequestInit
) => Promise<Response>;

export interface CliDependencies {
  readonly cwd: string;
  readonly environment: Readonly<Record<string, string | undefined>>;
  readonly fetch: CliFetch;
  readonly nodeVersion: string;
  readonly stderr: (line: string) => void;
  readonly stdout: (line: string) => void;
}

export class CliInfrastructureError extends Error {
  readonly classification = "infrastructure" as const;

  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "CliInfrastructureError";
  }
}
