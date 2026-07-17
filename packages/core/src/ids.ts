const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/u;
const ID_PREFIX_PATTERN = /^[a-z][a-z0-9-]*$/u;

declare const idBrand: unique symbol;

/** A nominal string type used for persisted, digest-backed identifiers. */
export type BrandedId<Kind extends string> = string & {
  readonly [idBrand]: Kind;
};

/** A bare content digest. Persisted domain IDs add a human-readable prefix. */
export type Sha256Digest = BrandedId<"sha256">;

/** The wire representation shared by ReproAtlas domain identifiers. */
export type PrefixedDigest<
  Prefix extends string,
  Kind extends string = Prefix
> = `${Prefix}_${string}` & BrandedId<Kind>;

export type RunId = PrefixedDigest<"run">;
export type SeedId = PrefixedDigest<"seed">;
export type StateId = PrefixedDigest<"state">;
export type EdgeId = PrefixedDigest<"edge">;
export type ActionId = PrefixedDigest<"action">;
export type ActionSignature = ActionId;
export type InputSignature = PrefixedDigest<"input">;
export type MutationSignature = PrefixedDigest<"mutation">;
export type FindingSignature = PrefixedDigest<"finding">;
export type FindingOccurrenceId = PrefixedDigest<"finding-occ">;
export type FindingId = FindingOccurrenceId;
export type FlowSignature = PrefixedDigest<"flow">;
export type FlowSignatureId = FlowSignature;
export type FlowOccurrenceId = PrefixedDigest<"flow-occ">;
export type CheckpointId = PrefixedDigest<"checkpoint">;
export type ResidualId = PrefixedDigest<"residual">;
export type EvidenceDigest = BrandedId<"evidence">;

export class InvalidDigestError extends TypeError {
  readonly code = "INVALID_SHA256_DIGEST" as const;

  constructor() {
    super("Expected a SHA-256 digest containing exactly 64 lowercase hexadecimal characters");
    this.name = "InvalidDigestError";
  }
}

export class InvalidIdPrefixError extends TypeError {
  readonly code = "INVALID_ID_PREFIX" as const;

  constructor(prefix: string) {
    super(`Invalid identifier prefix: ${JSON.stringify(prefix)}`);
    this.name = "InvalidIdPrefixError";
  }
}

export class InvalidPrefixedDigestError extends TypeError {
  readonly code = "INVALID_PREFIXED_SHA256_ID" as const;
  readonly prefix: string;

  constructor(prefix: string) {
    super(
      `Expected ${prefix}_ followed by exactly 64 lowercase hexadecimal characters`
    );
    this.name = "InvalidPrefixedDigestError";
    this.prefix = prefix;
  }
}

export function isSha256Digest(value: unknown): value is Sha256Digest {
  return typeof value === "string" && SHA256_HEX_PATTERN.test(value);
}

export function asSha256Digest(value: unknown): Sha256Digest {
  if (!isSha256Digest(value)) throw new InvalidDigestError();
  return value;
}

function assertIdPrefix(prefix: string): void {
  if (!ID_PREFIX_PATTERN.test(prefix)) throw new InvalidIdPrefixError(prefix);
}

/** Build a persisted domain identifier from a bare SHA-256 content digest. */
export function prefixDigest<const Prefix extends string>(
  prefix: Prefix,
  digest: unknown
): PrefixedDigest<Prefix> {
  assertIdPrefix(prefix);
  return `${prefix}_${asSha256Digest(digest)}` as PrefixedDigest<Prefix>;
}

/** Validate an existing persisted identifier without accepting a bare digest. */
export function isPrefixedDigest<const Prefix extends string>(
  prefix: Prefix,
  value: unknown
): value is PrefixedDigest<Prefix> {
  if (!ID_PREFIX_PATTERN.test(prefix) || typeof value !== "string") return false;
  const marker = `${prefix}_`;
  return value.startsWith(marker) && isSha256Digest(value.slice(marker.length));
}

/** Parse an existing persisted identifier, rejecting bare or wrongly-prefixed hashes. */
export function parsePrefixedDigest<const Prefix extends string>(
  prefix: Prefix,
  value: unknown
): PrefixedDigest<Prefix> {
  assertIdPrefix(prefix);
  if (!isPrefixedDigest(prefix, value)) throw new InvalidPrefixedDigestError(prefix);
  return value;
}

function createDomainId<const Prefix extends string>(
  prefix: Prefix,
  digest: unknown
): PrefixedDigest<Prefix> {
  return prefixDigest(prefix, digest);
}

export function asRunId(digest: unknown): RunId {
  return createDomainId("run", digest);
}

export function isRunId(value: unknown): value is RunId {
  return isPrefixedDigest("run", value);
}

export function asSeedId(digest: unknown): SeedId {
  return createDomainId("seed", digest);
}

export function isSeedId(value: unknown): value is SeedId {
  return isPrefixedDigest("seed", value);
}

export function asStateId(digest: unknown): StateId {
  return createDomainId("state", digest);
}

export function isStateId(value: unknown): value is StateId {
  return isPrefixedDigest("state", value);
}

export function asEdgeId(digest: unknown): EdgeId {
  return createDomainId("edge", digest);
}

export function isEdgeId(value: unknown): value is EdgeId {
  return isPrefixedDigest("edge", value);
}

export function asActionId(digest: unknown): ActionId {
  return createDomainId("action", digest);
}

export const asActionSignature = asActionId;

export function isActionId(value: unknown): value is ActionId {
  return isPrefixedDigest("action", value);
}

export const isActionSignature = isActionId;

export function asInputSignature(digest: unknown): InputSignature {
  return createDomainId("input", digest);
}

export function isInputSignature(value: unknown): value is InputSignature {
  return isPrefixedDigest("input", value);
}

export function asMutationSignature(digest: unknown): MutationSignature {
  return createDomainId("mutation", digest);
}

export function isMutationSignature(value: unknown): value is MutationSignature {
  return isPrefixedDigest("mutation", value);
}

export function asFindingSignature(digest: unknown): FindingSignature {
  return createDomainId("finding", digest);
}

export function isFindingSignature(value: unknown): value is FindingSignature {
  return isPrefixedDigest("finding", value);
}

export function asFindingOccurrenceId(digest: unknown): FindingOccurrenceId {
  return createDomainId("finding-occ", digest);
}

export function isFindingOccurrenceId(value: unknown): value is FindingOccurrenceId {
  return isPrefixedDigest("finding-occ", value);
}

export const asFindingId = asFindingOccurrenceId;
export const isFindingId = isFindingOccurrenceId;

export function asFlowSignature(digest: unknown): FlowSignature {
  return createDomainId("flow", digest);
}

export function isFlowSignature(value: unknown): value is FlowSignature {
  return isPrefixedDigest("flow", value);
}

export function asFlowOccurrenceId(digest: unknown): FlowOccurrenceId {
  return createDomainId("flow-occ", digest);
}

export function isFlowOccurrenceId(value: unknown): value is FlowOccurrenceId {
  return isPrefixedDigest("flow-occ", value);
}

export function asCheckpointId(digest: unknown): CheckpointId {
  return createDomainId("checkpoint", digest);
}

export function isCheckpointId(value: unknown): value is CheckpointId {
  return isPrefixedDigest("checkpoint", value);
}

export function asResidualId(digest: unknown): ResidualId {
  return createDomainId("residual", digest);
}

export function isResidualId(value: unknown): value is ResidualId {
  return isPrefixedDigest("residual", value);
}

export function asEvidenceDigest(value: unknown): EvidenceDigest {
  return asSha256Digest(value) as unknown as EvidenceDigest;
}
