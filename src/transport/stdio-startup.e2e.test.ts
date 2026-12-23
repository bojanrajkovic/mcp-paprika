/**
 * Startup and shutdown of the real entry point (`src/index.ts`) over stdio while Paprika
 * misbehaves. The MCP client's patience is the constraint: it drops every tool of a server
 * that hasn't answered within its startup timeout.
 */
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useTempDir } from "../../test/support/disk-caches.js";

// Far under any client's startup timeout and any Paprika stall, with room for a slow
// runner to compile the source.
const LISTS_TOOLS_WITHIN_MS = 10_000;
const EXITS_WITHIN_MS = 2_000;

const tmp = useTempDir("mcp-paprika-startup-");
let child: ChildProcessWithoutNullStreams | undefined;
beforeEach(async () => {
  await tmp.setup();
});
afterEach(async () => {
  child?.kill("SIGKILL");
  await tmp.teardown();
});

function start(mode: string): ChildProcessWithoutNullStreams {
  child = spawn(
    process.execPath,
    ["--import", "tsx", "--import", "./test/support/fake-paprika-preload.ts", "src/index.ts"],
    {
      env: {
        ...process.env,
        PAPRIKA_EMAIL: "test@example.com",
        PAPRIKA_PASSWORD: "testpass",
        XDG_CACHE_HOME: tmp.dir(),
        XDG_CONFIG_HOME: tmp.dir(),
        FAKE_PAPRIKA: mode,
        FAKE_PAPRIKA_LOGIN_LOG: join(tmp.dir(), "logins"),
      },
    },
  );
  child.stderr.resume();
  return child;
}

/** Handshake, then resolve with the number of tools listed. */
async function listTools(server: ChildProcessWithoutNullStreams): Promise<number> {
  const send = (message: object): void => {
    server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  };
  const clientInfo = { name: "test", version: "1" };
  send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo } });
  send({ method: "notifications/initialized" });
  send({ id: 2, method: "tools/list" });
  for await (const line of createInterface({ input: server.stdout })) {
    const message = JSON.parse(line) as { id?: number; result?: { tools: Array<unknown> } };
    if (message.id === 2) return message.result?.tools.length ?? 0;
  }
  throw new Error("server exited before listing tools");
}

const exitCode = (server: ChildProcessWithoutNullStreams): Promise<number | null> =>
  new Promise((resolve) => server.once("exit", resolve));

describe("stdio startup while Paprika misbehaves", () => {
  it.each(["sync-stalls", "login-stalls", "login-throttled"])(
    "%s: lists tools promptly, and exits when stdin closes",
    async (mode) => {
      const server = start(mode);
      expect(await listTools(server)).toBeGreaterThan(0);

      const exited = exitCode(server);
      const closedAt = Date.now();
      server.stdin.end();
      expect(await exited).toBe(0);
      expect(Date.now() - closedAt).toBeLessThan(EXITS_WITHIN_MS);
    },
    LISTS_TOOLS_WITHIN_MS + EXITS_WITHIN_MS,
  );

  it("login-rejected: exits non-zero after one login", async () => {
    expect(await exitCode(start("login-rejected"))).toBe(1);
    expect(await readFile(join(tmp.dir(), "logins"), "utf8")).toBe("login\n");
  }, 15_000);
});
