import { describe, expect, it } from "vitest";

import {
  ConfigValidationError,
  DEFAULT_CRAWL_CAPS,
  SafetyViolationError,
  assertSameOrigin,
  createRemoteTargetApproval,
  env,
  parseConfig
} from "../src/index.js";

const localConfig = {
  baseUrl: "http://localhost:3000",
  start: ["/", "/projects"],
  auth: { profilesDir: ".playwright/profiles" },
  db: {
    provider: "auto",
    url: { env: "DATABASE_URL" },
    seed: "pnpm db:seed"
  },
  crawl: { maxStates: 500 },
  blocklist: [
    { source: "log ?out", flags: "iu" },
    { source: "delete account", flags: "iu" }
  ],
  queryParamAllowlist: ["page", "tab"],
  adapters: ["config-start"],
  oracles: { disable: ["visual-diff"] }
};

describe("typed configuration", () => {
  it("applies deterministic hard-capped defaults to a localhost target", () => {
    const parsed = parseConfig(localConfig);

    expect(parsed.baseUrl).toBe("http://localhost:3000/");
    expect(parsed.crawl).toEqual({
      ...DEFAULT_CRAWL_CAPS,
      maxStates: 500
    });
    expect(parsed.db?.url).toEqual(env("DATABASE_URL"));
    expect(Object.isFrozen(parsed)).toBe(true);
  });

  it("keeps the destructive-action lexicon active when callers omit blocklist", () => {
    const withoutBlocklist: Record<string, unknown> = { ...localConfig };
    delete withoutBlocklist.blocklist;
    const parsed = parseConfig(withoutBlocklist);

    expect(parsed.blocklist).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: "delete account" }),
        expect.objectContaining({ source: "log ?out" })
      ])
    );
  });

  it.each([
    ["http://127.0.0.1:3000", "http://127.0.0.1:3000/"],
    ["http://[::1]:3000", "http://[::1]:3000/"],
    ["https://localhost", "https://localhost/"]
  ])("allows loopback URL %s without remote approval", (baseUrl, expected) => {
    expect(parseConfig({ ...localConfig, baseUrl }).baseUrl).toBe(expected);
  });

  it("rejects raw secrets and never echoes them in errors", () => {
    const secret = "postgres://admin:do-not-leak@db.example/app";

    expect.assertions(4);
    try {
      parseConfig({
        ...localConfig,
        db: { provider: "postgres", url: secret }
      });
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigValidationError);
      expect(error).toMatchObject({
        classification: "configuration",
        code: "CONFIG_INVALID"
      });
      expect(JSON.stringify(error)).not.toContain(secret);
      expect((error as Error).message).not.toContain(secret);
    }
  });

  it.each([
    [{ maxStates: 0 }, "crawl.maxStates"],
    [{ maxStates: 10_001 }, "crawl.maxStates"],
    [{ maxActionsPerState: 101 }, "crawl.maxActionsPerState"],
    [{ wallClockMs: 86_400_001 }, "crawl.wallClockMs"],
    [{ settleMs: -1 }, "crawl.settleMs"]
  ])("rejects unsafe cap override %#", (crawl, path) => {
    expect(() => parseConfig({ ...localConfig, crawl })).toThrowError(
      expect.objectContaining({
        code: "CONFIG_INVALID",
        issues: expect.arrayContaining([expect.objectContaining({ path })])
      })
    );
  });

  it("rejects URL credentials and reusable allowRemote booleans", () => {
    expect(() =>
      parseConfig({
        ...localConfig,
        baseUrl: "http://user:password@localhost:3000"
      })
    ).toThrowError(expect.objectContaining({ code: "CONFIG_INVALID" }));

    expect(() =>
      parseConfig({
        ...localConfig,
        baseUrl: "https://preview.example.test",
        allowRemote: true
      })
    ).toThrowError(
      expect.objectContaining({ code: "REMOTE_TARGET_APPROVAL_REQUIRED" })
    );
  });

  it("rejects off-origin path tricks and profile paths outside the target repo", () => {
    expect(() =>
      parseConfig({ ...localConfig, start: ["/\\evil.example/path"] })
    ).toThrowError(expect.objectContaining({ code: "CONFIG_INVALID" }));

    for (const profilesDir of [
      "../outside/profiles",
      "profiles\\..\\..\\outside"
    ]) {
      expect(() =>
        parseConfig({
          ...localConfig,
          auth: { profilesDir }
        })
      ).toThrowError(expect.objectContaining({ code: "CONFIG_INVALID" }));
    }
  });

  it("binds remote approval to the exact normalized origin and run nonce", () => {
    const baseUrl = "https://preview.example.test/app";
    const runNonce = "run-nonce-a";
    const approval = createRemoteTargetApproval({
      confirmedOrigin: "https://preview.example.test",
      runNonce
    });

    expect(() =>
      parseConfig(
        { ...localConfig, baseUrl },
        {
          runNonce: "run-nonce-b",
          remoteApproval: approval
        }
      )
    ).toThrowError(
      expect.objectContaining({ code: "REMOTE_TARGET_APPROVAL_REQUIRED" })
    );

    expect(() =>
      parseConfig(
        { ...localConfig, baseUrl },
        {
          runNonce,
          remoteApproval: createRemoteTargetApproval({
            confirmedOrigin: "https://other.example.test",
            runNonce
          })
        }
      )
    ).toThrowError(
      expect.objectContaining({ code: "REMOTE_TARGET_APPROVAL_REQUIRED" })
    );

    expect(
      parseConfig(
        { ...localConfig, baseUrl },
        { runNonce, remoteApproval: approval }
      ).baseUrl
    ).toBe("https://preview.example.test/app");
  });
});

describe("navigation safety", () => {
  it("allows same-origin navigation and rejects off-origin or non-http targets", () => {
    expect(
      assertSameOrigin(
        "http://localhost:3000/projects/42",
        "http://localhost:3000"
      ).href
    ).toBe("http://localhost:3000/projects/42");

    for (const target of [
      "https://example.test/projects/42",
      "http://localhost:4000/projects/42",
      "data:text/html,unsafe"
    ]) {
      expect(() => assertSameOrigin(target, "http://localhost:3000")).toThrowError(
        expect.objectContaining({
          classification: "safety",
          code: "OFF_ORIGIN_TARGET"
        })
      );
    }

    expect(() =>
      assertSameOrigin(
        "http://localhost:3000/projects/42",
        "http://user:password@localhost:3000"
      )
    ).toThrowError(expect.objectContaining({ code: "OFF_ORIGIN_TARGET" }));
  });

  it("exposes typed safety errors", () => {
    expect(
      new SafetyViolationError("OFF_ORIGIN_TARGET", "Navigation was blocked.")
    ).toMatchObject({ classification: "safety", code: "OFF_ORIGIN_TARGET" });
  });
});
