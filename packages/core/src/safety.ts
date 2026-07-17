export type SafetyViolationCode =
  | "INVALID_REMOTE_APPROVAL"
  | "OFF_ORIGIN_TARGET"
  | "REMOTE_TARGET_APPROVAL_REQUIRED";

export class SafetyViolationError extends Error {
  readonly classification = "safety" as const;
  readonly code: SafetyViolationCode;

  constructor(code: SafetyViolationCode, message: string) {
    super(message);
    this.name = "SafetyViolationError";
    this.code = code;
  }
}

export interface RemoteTargetApproval {
  readonly kind: "remote-target-approval";
  readonly origin: string;
  readonly runNonce: string;
}

export interface RemoteApprovalInput {
  readonly confirmedOrigin: string;
  readonly runNonce: string;
}

export interface TargetAuthorizationContext {
  readonly remoteApproval?: RemoteTargetApproval;
  readonly runNonce?: string;
}

function parseHttpUrl(value: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new SafetyViolationError(
      "INVALID_REMOTE_APPROVAL",
      "Remote target approval requires a valid HTTP(S) origin."
    );
  }

  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username.length > 0 ||
    parsed.password.length > 0
  ) {
    throw new SafetyViolationError(
      "INVALID_REMOTE_APPROVAL",
      "Remote target approval requires a credential-free HTTP(S) origin."
    );
  }
  return parsed;
}

export function createRemoteTargetApproval(
  input: RemoteApprovalInput
): RemoteTargetApproval {
  if (
    typeof input.runNonce !== "string" ||
    input.runNonce.length < 8 ||
    input.runNonce.length > 200
  ) {
    throw new SafetyViolationError(
      "INVALID_REMOTE_APPROVAL",
      "Remote target approval requires a per-run nonce."
    );
  }

  const origin = parseHttpUrl(input.confirmedOrigin).origin;
  return Object.freeze({
    kind: "remote-target-approval",
    origin,
    runNonce: input.runNonce
  });
}

export function isLoopbackTarget(url: URL): boolean {
  return (
    url.hostname === "localhost" ||
    url.hostname.endsWith(".localhost") ||
    url.hostname === "127.0.0.1" ||
    url.hostname === "[::1]" ||
    url.hostname === "::1"
  );
}

export function assertTargetAuthorized(
  target: URL,
  context: TargetAuthorizationContext = {}
): void {
  if (isLoopbackTarget(target)) return;

  const approval = context.remoteApproval;
  if (
    approval?.kind !== "remote-target-approval" ||
    approval.origin !== target.origin ||
    approval.runNonce !== context.runNonce ||
    typeof context.runNonce !== "string" ||
    context.runNonce.length === 0
  ) {
    throw new SafetyViolationError(
      "REMOTE_TARGET_APPROVAL_REQUIRED",
      "Remote targets require approval bound to this exact origin and run."
    );
  }
}

export function assertSameOrigin(target: string, allowedOrigin: string): URL {
  let base: URL;
  let candidate: URL;
  try {
    base = new URL(allowedOrigin);
    candidate = new URL(target, base);
  } catch {
    throw new SafetyViolationError(
      "OFF_ORIGIN_TARGET",
      "Navigation was blocked because the target URL is invalid."
    );
  }

  if (
    (base.protocol !== "http:" && base.protocol !== "https:") ||
    base.username.length > 0 ||
    base.password.length > 0 ||
    (candidate.protocol !== "http:" && candidate.protocol !== "https:") ||
    candidate.username.length > 0 ||
    candidate.password.length > 0 ||
    candidate.origin !== base.origin
  ) {
    throw new SafetyViolationError(
      "OFF_ORIGIN_TARGET",
      "Navigation was blocked because the target is off origin."
    );
  }

  return candidate;
}
