import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse
} from "node:http";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const BUG_ZOO_HOST = "127.0.0.1" as const;
export const DEFAULT_BUG_ZOO_PORT = 4310;

const ROOT_PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>ReproAtlas Bug Zoo</title>
  </head>
  <body>
    <main>
      <h1>ReproAtlas Bug Zoo</h1>
      <p role="status">Fixture health: ready</p>
      <nav aria-label="Cataloged faults">
        <a href="/bugs/client-crash">Cataloged client crash</a>
      </nav>
    </main>
  </body>
</html>`;

const CLIENT_CRASH_PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Cataloged client crash</title>
  </head>
  <body>
    <main>
      <h1>Cataloged client crash</h1>
      <button id="client-crash" type="button">Trigger cataloged client error</button>
      <p><a href="/">Return to fixture health</a></p>
    </main>
    <script>
      document.getElementById("client-crash").addEventListener("click", () => {
        setTimeout(() => {
          throw new Error("BUG_ZOO_CLIENT_CRASH");
        }, 0);
      });
    </script>
  </body>
</html>`;

export interface StartedBugZoo {
  readonly origin: string;
  readonly server: Server;
}

/** Create the dependency-free fixture without binding a socket. */
export function createBugZooServer(): Server {
  return createServer((request, response) => routeRequest(request, response));
}

/** Bind the fixture to IPv4 loopback only. Port zero selects an ephemeral port. */
export async function startBugZooServer(
  port = DEFAULT_BUG_ZOO_PORT
): Promise<StartedBugZoo> {
  assertPort(port);
  const server = createBugZooServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, BUG_ZOO_HOST, () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    server.close();
    throw new Error("BUG_ZOO_TCP_BIND_FAILED");
  }
  return Object.freeze({
    origin: `http://${BUG_ZOO_HOST}:${address.port}`,
    server
  });
}

function routeRequest(request: IncomingMessage, response: ServerResponse): void {
  if (request.method !== "GET") {
    response.setHeader("allow", "GET");
    writeText(response, 405, "Method Not Allowed");
    return;
  }

  let pathname: string;
  try {
    pathname = new URL(request.url ?? "/", "http://bug-zoo.invalid").pathname;
  } catch {
    writeText(response, 400, "Bad Request");
    return;
  }

  if (pathname === "/") {
    writeHtml(response, ROOT_PAGE);
    return;
  }
  if (pathname === "/health") {
    writeJson(response, { status: "healthy" });
    return;
  }
  if (pathname === "/bugs/client-crash") {
    writeHtml(response, CLIENT_CRASH_PAGE);
    return;
  }
  writeText(response, 404, "Not Found");
}

function writeHtml(response: ServerResponse, body: string): void {
  response.statusCode = 200;
  response.setHeader("cache-control", "no-store");
  response.setHeader(
    "content-security-policy",
    "default-src 'none'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
  );
  response.setHeader("content-type", "text/html; charset=utf-8");
  response.setHeader("x-content-type-options", "nosniff");
  response.end(body);
}

function writeText(response: ServerResponse, status: number, body: string): void {
  response.statusCode = status;
  response.setHeader("cache-control", "no-store");
  response.setHeader("content-type", "text/plain; charset=utf-8");
  response.setHeader("x-content-type-options", "nosniff");
  response.end(body);
}

function writeJson(
  response: ServerResponse,
  body: Readonly<Record<string, string>>
): void {
  response.statusCode = 200;
  response.setHeader("cache-control", "no-store");
  response.setHeader("content-type", "application/json; charset=utf-8");
  response.setHeader("x-content-type-options", "nosniff");
  response.end(JSON.stringify(body));
}

function assertPort(port: number): void {
  if (!Number.isSafeInteger(port) || port < 0 || port > 65_535) {
    throw new RangeError("BUG_ZOO_PORT_INVALID");
  }
}

function portFromEnvironment(value: string | undefined): number {
  if (value === undefined) return DEFAULT_BUG_ZOO_PORT;
  if (!/^\d{1,5}$/u.test(value)) throw new RangeError("BUG_ZOO_PORT_INVALID");
  const port = Number(value);
  assertPort(port);
  return port;
}

async function runEntrypoint(): Promise<void> {
  try {
    const started = await startBugZooServer(portFromEnvironment(process.env.PORT));
    process.stdout.write(
      `${JSON.stringify({ event: "listening", origin: started.origin })}\n`
    );

    const shutdown = (): void => {
      started.server.close(() => {
        process.exitCode = 0;
      });
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  } catch {
    process.stderr.write('{"code":"BUG_ZOO_START_FAILED"}\n');
    process.exitCode = 1;
  }
}

const entrypoint = process.argv[1];
if (
  entrypoint !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(entrypoint)).href
) {
  await runEntrypoint();
}
