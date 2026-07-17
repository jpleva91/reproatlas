import { readFile } from "node:fs/promises";
import type { Server } from "node:http";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { createBugZooServer } from "../src/server.js";

const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.close((error) => (error === undefined ? resolve() : reject(error)));
        })
    )
  );
});

describe("minimal Bug Zoo", () => {
  it("serves a healthy discovery page from GET /", async () => {
    const origin = await startFixture();

    const response = await fetch(origin);
    const body = await response.text();
    const health = await fetch(`${origin}/health`);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(body).toContain("ReproAtlas Bug Zoo");
    expect(body).toContain('href="/bugs/client-crash"');
    expect(health.status).toBe(200);
    await expect(health.json()).resolves.toEqual({ status: "healthy" });
  });

  it("exposes the cataloged page-error fault through the discovery link", async () => {
    const origin = await startFixture();

    const response = await fetch(`${origin}/bugs/client-crash`);
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(body).toContain("Trigger cataloged client error");
    expect(body).toContain("BUG_ZOO_CLIENT_CRASH");

    const catalogPath = fileURLToPath(new URL("../bugs.yaml", import.meta.url));
    const catalog = await readFile(catalogPath, "utf8");
    expect(catalog).toContain("id: client-crash");
    expect(catalog).toContain("route: /bugs/client-crash");
    expect(catalog).toContain("expectedOracle: pageerror");
  });

  it("fails closed for unsupported methods and unknown routes", async () => {
    const origin = await startFixture();

    await expect(fetch(`${origin}/missing`)).resolves.toMatchObject({ status: 404 });
    await expect(
      fetch(origin, { body: "ignored", method: "POST" })
    ).resolves.toMatchObject({ status: 405 });
  });
});

async function startFixture(): Promise<string> {
  const server = createBugZooServer();
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("Bug Zoo did not bind a TCP address");
  }
  return `http://127.0.0.1:${address.port}`;
}
