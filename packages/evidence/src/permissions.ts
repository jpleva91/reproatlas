import { chmod, mkdir } from "node:fs/promises";

export const EVIDENCE_DIRECTORY_MODE = 0o700;
export const EVIDENCE_FILE_MODE = 0o600;

export async function ensurePrivateDirectory(directory: string): Promise<void> {
  await mkdir(directory, {
    mode: EVIDENCE_DIRECTORY_MODE,
    recursive: true
  });

  if (process.platform !== "win32") {
    await chmod(directory, EVIDENCE_DIRECTORY_MODE);
  }
}

export async function ensurePrivateFile(file: string): Promise<void> {
  if (process.platform !== "win32") {
    await chmod(file, EVIDENCE_FILE_MODE);
  }
}
