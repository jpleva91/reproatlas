import { describe, expect, it } from "vitest";

import {
  REDACTED_VALUE,
  redactEvidence,
  serializeRedactedEvidence
} from "../src/redact.js";
import {
  CANARIES,
  CANARY_VALUES,
  findLeakedCanaries
} from "./canaries.js";

const redactionOptions = { secrets: CANARY_VALUES };

describe("evidence redaction", () => {
  it("removes every configured canary across evidence surfaces while preserving safe context", () => {
    const evidence = {
      request: {
        url: `https://app.test/orders/42?tab=history&access_token=${encodeURIComponent(CANARIES.token)}`,
        headers: {
          Authorization: `Bearer ${CANARIES.authorization}`,
          Cookie: `session=${CANARIES.cookie}; theme=dark`,
          "X-Trace-Id": "trace-123"
        },
        body: {
          email: "qa@example.test",
          note: `validation failed near ${CANARIES.token}`,
          password: CANARIES.secret
        }
      },
      response: {
        headers: [
          ["Set-Cookie", `session=${CANARIES.cookie}`],
          ["Content-Type", "application/json"]
        ],
        body: JSON.stringify({
          result: "saved",
          token: CANARIES.token
        })
      },
      logs: [
        {
          level: "error",
          message: `request failed with ${CANARIES.secret}`
        }
      ],
      domText: `Signed in with ${CANARIES.authorization}`,
      storage: {
        localStorage: {
          accessToken: CANARIES.token,
          theme: "dark"
        },
        session: CANARIES.cookie
      },
      structuredDiff: {
        before: {
          authorization: CANARIES.authorization,
          status: "draft"
        },
        after: {
          authorization: CANARIES.authorization,
          status: "sent"
        }
      },
      [`field-${CANARIES.secret}`]: "property-name canary"
    };

    const serialized = serializeRedactedEvidence(evidence, redactionOptions);
    const redacted = JSON.parse(serialized) as Record<string, unknown>;

    expect(findLeakedCanaries(serialized)).toEqual([]);
    expect(serialized).toContain("https://app.test/orders/42");
    expect(serialized).toContain("tab=history");
    expect(serialized).toContain("trace-123");
    expect(serialized).toContain("qa@example.test");
    expect(serialized).toContain("validation failed near [REDACTED]");
    expect(serialized).toContain("application/json");
    expect(serialized).toContain('"status":"draft"');
    expect(serialized).toContain('"status":"sent"');
    expect(Object.keys(redacted)).toContain(`field-${REDACTED_VALUE}`);
  });

  it("redacts sensitive URL, header, body, and storage fields without knowing their values", () => {
    const evidence = {
      url: "/callback?tab=visible&code=unknown-code-value&token=unknown-token-value",
      headers: {
        Authorization: "Bearer unknown-authorization-value",
        "X-Request-Id": "request-7"
      },
      requestBody: '{"password":"unknown-password-value","result":"ok"}',
      storage: {
        apiKey: "unknown-api-key-value",
        locale: "en-US"
      }
    };

    const serialized = serializeRedactedEvidence(evidence);
    const redacted = JSON.parse(serialized) as { requestBody: string };

    expect(serialized).not.toContain("unknown-token-value");
    expect(serialized).not.toContain("unknown-code-value");
    expect(serialized).not.toContain("unknown-authorization-value");
    expect(serialized).not.toContain("unknown-password-value");
    expect(serialized).not.toContain("unknown-api-key-value");
    expect(serialized).toContain("tab=visible");
    expect(serialized).toContain("request-7");
    expect(JSON.parse(redacted.requestBody)).toEqual({
      password: REDACTED_VALUE,
      result: "ok"
    });
    expect(serialized).toContain("en-US");
  });

  it("removes URL credentials and common unconfigured auth/session values", () => {
    const evidence = {
      url:
        "https://alice:plain-password@app.test/callback?code=oauth-code" +
        "#access_token=fragment-token&tab=profile",
      databaseUrl: "postgresql://db-user:db-password@db.test/app",
      storage: {
        csrfToken: "csrf-value",
        session: "session-value"
      }
    };

    const serialized = serializeRedactedEvidence(evidence);

    for (const secret of [
      "alice",
      "plain-password",
      "oauth-code",
      "fragment-token",
      "db-user",
      "db-password",
      "csrf-value",
      "session-value"
    ]) {
      expect(serialized).not.toContain(secret);
    }
    expect(serialized).toContain("https://%5BREDACTED%5D@app.test/callback");
    expect(serialized).toContain("tab=profile");
  });

  it("scrubs unstructured authorization and cookie values from logs", () => {
    const serialized = serializeRedactedEvidence({
      logs: [
        "request failed; Authorization: Bearer raw-bearer-secret",
        "response Set-Cookie: session=raw-cookie-secret; HttpOnly",
        "database postgresql://user:raw-database-password@db.test/app",
        "refresh_token=raw-refresh-token status=denied"
      ]
    });

    for (const secret of [
      "raw-bearer-secret",
      "raw-cookie-secret",
      "user",
      "raw-database-password",
      "raw-refresh-token"
    ]) {
      expect(serialized).not.toContain(secret);
    }
    expect(serialized).toContain("request failed");
    expect(serialized).toContain("status=denied");
  });

  it("serializes equivalent evidence deterministically", () => {
    const first = {
      zeta: "last",
      alpha: {
        zeta: 2,
        authorization: CANARIES.authorization,
        alpha: 1
      }
    };
    const second = {
      alpha: {
        alpha: 1,
        authorization: CANARIES.authorization,
        zeta: 2
      },
      zeta: "last"
    };

    expect(serializeRedactedEvidence(first, redactionOptions)).toBe(
      serializeRedactedEvidence(second, redactionOptions)
    );
  });

  it("does not mutate captured evidence", () => {
    const evidence = {
      headers: { Authorization: CANARIES.authorization },
      nested: { value: CANARIES.secret }
    };
    const before = structuredClone(evidence);

    const redacted = redactEvidence(evidence, redactionOptions);

    expect(evidence).toEqual(before);
    expect(redacted).not.toBe(evidence);
    expect(findLeakedCanaries(JSON.stringify(redacted))).toEqual([]);
  });
});
