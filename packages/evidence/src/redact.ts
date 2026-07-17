export const REDACTED_VALUE = "[REDACTED]";

export interface RedactionOptions {
  readonly replacement?: string;
  readonly secrets?: readonly string[];
  readonly sensitiveKeys?: readonly string[];
}

export type RedactedValue =
  | null
  | boolean
  | number
  | string
  | RedactedValue[]
  | { [key: string]: RedactedValue };

interface LiteralReplacement {
  readonly literal: string;
  readonly replacement: string;
}

interface RedactionContext {
  readonly literalReplacements: readonly LiteralReplacement[];
  readonly replacement: string;
  readonly sensitiveKeys: ReadonlySet<string>;
  readonly seen: WeakSet<object>;
}

const DEFAULT_SENSITIVE_KEYS = [
  "access-token",
  "api-key",
  "auth",
  "authorization",
  "cookie",
  "cookies",
  "credential",
  "credentials",
  "database-url",
  "id-token",
  "password",
  "passwd",
  "passphrase",
  "private-key",
  "proxy-authorization",
  "refresh-token",
  "secret",
  "session",
  "session-id",
  "session-token",
  "signature",
  "set-cookie",
  "token"
] as const;

const SENSITIVE_PARAMETER_KEYS = new Set(["code"]);
const SENSITIVE_LOG_HEADER_PATTERN =
  /\b(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key)\s*:\s*[^\r\n]*/giu;
const AUTH_SCHEME_PATTERN = /\b(bearer|basic)\s+[a-z\d._~+/=-]+/giu;
const SENSITIVE_LOG_PARAMETER_PATTERN =
  /\b(access[_-]?token|refresh[_-]?token|id[_-]?token|csrf[_-]?token|session(?:[_-]?(?:id|token))?|password|passwd|passphrase|secret|api[_-]?key|code)\s*=\s*[^&;\s,]+/giu;
const URL_USERINFO_PATTERN =
  /\b([a-z][a-z\d+.-]*:\/\/)[^/?#@\s]+@/giu;

export function redactEvidence(
  evidence: unknown,
  options: RedactionOptions = {}
): RedactedValue {
  return redactValue(evidence, createContext(options));
}

export function serializeRedactedEvidence(
  evidence: unknown,
  options: RedactionOptions = {}
): string {
  return JSON.stringify(redactEvidence(evidence, options));
}

function createContext(options: RedactionOptions): RedactionContext {
  const replacement = options.replacement ?? REDACTED_VALUE;
  const secrets = [...new Set(options.secrets ?? [])]
    .filter((secret) => secret.length > 0)
    .sort((left, right) => right.length - left.length || compareText(left, right));

  if (secrets.some((secret) => replacement.includes(secret))) {
    throw new Error("The redaction replacement must not contain a configured secret");
  }

  const literalReplacements = secrets
    .flatMap((secret): LiteralReplacement[] => {
      const encodedSecret = encodeURIComponent(secret);
      const encodedReplacement = encodeURIComponent(replacement);
      const replacements = [{ literal: secret, replacement }];

      if (encodedSecret !== secret) {
        replacements.push({
          literal: encodedSecret,
          replacement: encodedReplacement
        });
      }

      const formEncodedSecret = encodedSecret.replaceAll("%20", "+");
      if (formEncodedSecret !== secret && formEncodedSecret !== encodedSecret) {
        replacements.push({
          literal: formEncodedSecret,
          replacement: encodedReplacement
        });
      }

      return replacements;
    })
    .sort(
      (left, right) =>
        right.literal.length - left.literal.length ||
        compareText(left.literal, right.literal)
    );

  const sensitiveKeys = new Set(
    [...DEFAULT_SENSITIVE_KEYS, ...(options.sensitiveKeys ?? [])].map(compactKey)
  );

  return {
    literalReplacements,
    replacement,
    seen: new WeakSet<object>(),
    sensitiveKeys
  };
}

function redactValue(value: unknown, context: RedactionContext): RedactedValue {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === "string") {
    return scrubText(value, context);
  }

  if (typeof value === "boolean") {
    return value;
  }

  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value === "bigint") {
    return scrubText(value.toString(), context);
  }

  if (typeof value === "symbol" || typeof value === "function") {
    return `[UNSERIALIZABLE:${typeof value}]`;
  }

  if (context.seen.has(value)) {
    return "[CIRCULAR]";
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString();
  }

  if (value instanceof URL) {
    return redactUrl(value.toString(), context);
  }

  context.seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => redactValue(item, context));
    }

    if (value instanceof Error) {
      return redactRecord(
        {
          message: value.message,
          name: value.name,
          stack: value.stack
        },
        context
      );
    }

    return redactRecord(value as Record<string, unknown>, context);
  } finally {
    context.seen.delete(value);
  }
}

function redactRecord(
  record: Record<string, unknown>,
  context: RedactionContext
): { [key: string]: RedactedValue } {
  const redacted: { [key: string]: RedactedValue } = Object.create(null) as {
    [key: string]: RedactedValue;
  };

  for (const key of Object.keys(record).sort(compareText)) {
    const outputKey = uniqueOutputKey(scrubText(key, context), redacted);
    const value = record[key];

    if (isSensitiveKey(key, context)) {
      redacted[outputKey] = context.replacement;
    } else if (isUrlKey(key) && typeof value === "string") {
      redacted[outputKey] = redactUrl(value, context);
    } else if (isHeaderContainerKey(key)) {
      redacted[outputKey] = redactHeaders(value, context);
    } else if (isBodyKey(key)) {
      redacted[outputKey] = redactBody(value, context);
    } else {
      redacted[outputKey] = redactValue(value, context);
    }
  }

  return redacted;
}

function redactHeaders(
  headers: unknown,
  context: RedactionContext
): RedactedValue {
  if (!Array.isArray(headers)) {
    return redactValue(headers, context);
  }

  return headers.map((entry) => {
    if (!Array.isArray(entry) || typeof entry[0] !== "string") {
      return redactValue(entry, context);
    }

    const [name, value, ...rest] = entry;
    return [
      scrubText(name, context),
      isSensitiveKey(name, context)
        ? context.replacement
        : redactValue(value, context),
      ...rest.map((item) => redactValue(item, context))
    ];
  });
}

function redactBody(body: unknown, context: RedactionContext): RedactedValue {
  if (typeof body !== "string") {
    return redactValue(body, context);
  }

  const scrubbed = scrubText(body, context);
  const trimmed = scrubbed.trim();

  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return JSON.stringify(redactValue(parsed, context));
    } catch {
      // Malformed JSON remains useful as text after configured literals are scrubbed.
    }
  }

  if (trimmed.includes("=")) {
    return redactParameterString(scrubbed, context);
  }

  return scrubbed;
}

function redactUrl(url: string, context: RedactionContext): string {
  const scrubbed = scrubText(url, context).replace(
    /(\/\/)[^/?#@]+@/u,
    `$1${encodeURIComponent(context.replacement)}@`
  );
  const queryIndex = scrubbed.indexOf("?");

  if (queryIndex === -1) {
    const fragmentIndex = scrubbed.indexOf("#");
    return fragmentIndex === -1
      ? scrubbed
      : redactFragment(scrubbed, fragmentIndex, context);
  }

  const fragmentIndex = scrubbed.indexOf("#", queryIndex);
  const prefix = scrubbed.slice(0, queryIndex + 1);
  const query = scrubbed.slice(
    queryIndex + 1,
    fragmentIndex === -1 ? undefined : fragmentIndex
  );
  const fragment =
    fragmentIndex === -1 ? "" : redactFragment(scrubbed, fragmentIndex, context);

  return `${prefix}${redactParameterString(query, context)}${fragment}`;
}

function redactFragment(
  url: string,
  fragmentIndex: number,
  context: RedactionContext
): string {
  const fragment = url.slice(fragmentIndex + 1);
  return fragment.includes("=")
    ? `#${redactParameterString(fragment, context)}`
    : url.slice(fragmentIndex);
}

function redactParameterString(
  parameters: string,
  context: RedactionContext
): string {
  return parameters
    .split("&")
    .map((parameter) => {
      const separatorIndex = parameter.indexOf("=");
      const rawName =
        separatorIndex === -1 ? parameter : parameter.slice(0, separatorIndex);
      const rawValue =
        separatorIndex === -1 ? "" : parameter.slice(separatorIndex + 1);
      const decodedName = safeDecode(rawName.replaceAll("+", " "));
      const outputName = scrubText(rawName, context);

      if (
        isSensitiveKey(decodedName, context) ||
        SENSITIVE_PARAMETER_KEYS.has(compactKey(decodedName))
      ) {
        return `${outputName}=${encodeURIComponent(context.replacement)}`;
      }

      if (separatorIndex === -1) {
        return outputName;
      }

      return `${outputName}=${scrubText(rawValue, context)}`;
    })
    .join("&");
}

function scrubText(value: string, context: RedactionContext): string {
  let scrubbed = value;

  for (const entry of context.literalReplacements) {
    scrubbed = scrubbed.replaceAll(entry.literal, entry.replacement);
  }

  scrubbed = scrubbed.replace(
    URL_USERINFO_PATTERN,
    (_match, prefix: string) =>
      `${prefix}${encodeURIComponent(context.replacement)}@`
  );
  scrubbed = scrubbed.replace(
    SENSITIVE_LOG_HEADER_PATTERN,
    (_match, name: string) => `${name}: ${context.replacement}`
  );
  scrubbed = scrubbed.replace(
    AUTH_SCHEME_PATTERN,
    (_match, scheme: string) => `${scheme} ${context.replacement}`
  );
  scrubbed = scrubbed.replace(
    SENSITIVE_LOG_PARAMETER_PATTERN,
    (match) => `${match.slice(0, match.indexOf("="))}=${context.replacement}`
  );

  return scrubbed;
}

function isSensitiveKey(key: string, context: RedactionContext): boolean {
  const compact = compactKey(key);
  return [...context.sensitiveKeys].some(
    (sensitiveKey) =>
      compact === sensitiveKey || compact.endsWith(sensitiveKey)
  );
}

function isUrlKey(key: string): boolean {
  const compact = compactKey(key);
  return compact === "url" || compact.endsWith("url");
}

function isHeaderContainerKey(key: string): boolean {
  return compactKey(key).endsWith("headers");
}

function isBodyKey(key: string): boolean {
  return compactKey(key).endsWith("body");
}

function compactKey(key: string): string {
  return key
    .replaceAll(/([a-z\d])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replaceAll(/[^a-z\d]/g, "");
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function uniqueOutputKey(
  preferredKey: string,
  record: { [key: string]: RedactedValue }
): string {
  if (!Object.hasOwn(record, preferredKey)) {
    return preferredKey;
  }

  let suffix = 2;
  while (Object.hasOwn(record, `${preferredKey}#${suffix}`)) {
    suffix += 1;
  }
  return `${preferredKey}#${suffix}`;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
