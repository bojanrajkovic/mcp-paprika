import { Writable } from "node:stream";

import type { ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type {
  CallToolResult,
  ClientCapabilities,
  ElicitRequestFormParams,
  ElicitResult,
} from "@modelcontextprotocol/sdk/types.js";
import type { ResultAsync } from "neverthrow";
import pino from "pino";
import type { Logger } from "pino";
import { vi } from "vitest";

import type { Notifier } from "../../src/server/notifier.js";
import type { ToolCallExtra } from "../../src/shared/elicit.js";

/** A client's answer to a form elicitation; capable iff a responder is present. */
export type ElicitResponder = (params: ElicitRequestFormParams) => ElicitResult | Promise<ElicitResult>;

const FORM_CAPABLE = { elicitation: { form: {} } } as unknown as ClientCapabilities;

/**
 * Shape returned by `makePinoCapture()`. `log` is the capture logger;
 * `records` is the live array of parsed JSON records; `clear()` empties it
 * between assertions without recreating the logger.
 */
export type PinoCapture = {
  readonly log: Logger;
  readonly records: ReadonlyArray<Record<string, unknown>>;
  clear(): void;
};

/**
 * Builds a pino logger that writes newline-delimited JSON to an in-memory
 * array. Useful in unit tests for asserting on structured log records without
 * wiring up the full `createLogger` fan-out.
 *
 * Default level is `"trace"` so every record is captured regardless of
 * severity. Pass a narrower level to restrict captured records.
 *
 * Usage:
 * ```ts
 * const { log, records } = makePinoCapture();
 * // ... exercise code that uses log ...
 * expect(records.find((r) => r["msg"] === "sync complete")).toBeDefined();
 * ```
 */
export function makePinoCapture(level: pino.Level = "trace"): PinoCapture {
  const records: Array<Record<string, unknown>> = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc: BufferEncoding, cb: () => void) {
      try {
        const line = (chunk as Buffer).toString("utf8").trim();
        if (line.length > 0) records.push(JSON.parse(line) as Record<string, unknown>);
      } catch {
        /* malformed chunk — drop */
      }
      cb();
    },
  });
  const log = pino({ level }, stream);
  return {
    log,
    records,
    clear() {
      records.length = 0;
    },
  };
}

type ResourceEntry = {
  list: (() => Promise<unknown>) | undefined;
  read: (uri: URL, variables: Record<string, string | string[]>) => Promise<unknown>;
};

/** Stub Notifier with vi.fn spies on each method, for assertions in tests. */
export function makeStubNotifier(): {
  notifier: Notifier;
  loggingMessage: ReturnType<typeof vi.fn>;
} {
  const loggingMessage = vi.fn().mockResolvedValue(undefined);
  return {
    notifier: { loggingMessage },
    loggingMessage,
  };
}

type ToolHandler = (args: Record<string, unknown>, extra: ToolCallExtra) => Promise<CallToolResult>;

/**
 * Stubs McpServer to capture registered tool and resource handlers for direct invocation in tests.
 *
 * `callTool` passes the arguments straight to the handler and skips the tool's Zod `inputSchema`. An
 * omitted argument therefore arrives as undefined even if the schema has a default, and a `.strict()`
 * schema doesn't reject extra keys. Test defaults and extra keys on the exported schema.
 */
export function makeTestServer(): {
  server: McpServer;
  callTool: (name: string, args: Record<string, unknown>) => Promise<CallToolResult>;
  callResourceList: (name: string) => Promise<unknown>;
  callResource: (name: string, uid: string, uri?: string) => Promise<unknown>;
  setElicitResponder: (responder?: ElicitResponder) => void;
} {
  const handlers = new Map<string, ToolHandler>();
  const resourceHandlers = new Map<string, ResourceEntry>();
  // Without a responder, the stub client can't show questions (ADR-0012). A tool then goes ahead
  // with its action, or returns the list of matches for an ambiguous name.
  let elicitResponder: ElicitResponder | undefined;

  const server = {
    registerTool(name: string, _config: unknown, handler: ToolHandler) {
      handlers.set(name, handler);
    },
    registerResource(
      name: string,
      template: ResourceTemplate,
      _config: unknown,
      readCallback: (uri: URL, variables: Record<string, string | string[]>, extra: unknown) => Promise<unknown>,
    ) {
      resourceHandlers.set(name, {
        list: template.listCallback ? async () => template.listCallback!({} as never) : undefined,
        read: (uri, variables) => readCallback(uri, variables, {}),
      });
    },
    // The base Server slice the elicitation helpers (ADR-0012) read off `ctx.server.server`.
    server: {
      getClientCapabilities: () => (elicitResponder ? FORM_CAPABLE : undefined),
      elicitInput: async (params: ElicitRequestFormParams) => {
        if (!elicitResponder) throw new Error("makeTestServer: no elicit responder set");
        return elicitResponder(params);
      },
    },
  } as unknown as McpServer;

  return {
    server,
    callTool: (name, args) => {
      const handler = handlers.get(name);
      if (!handler) throw new Error(`Tool not registered: ${name}`);
      return handler(args, { requestId: 1, signal: new AbortController().signal });
    },
    callResourceList: (name) => {
      const entry = resourceHandlers.get(name);
      if (!entry) throw new Error(`Resource not registered: ${name}`);
      if (!entry.list) throw new Error(`Resource has no list callback: ${name}`);
      return entry.list();
    },
    callResource: (name, uid, uri) => {
      const entry = resourceHandlers.get(name);
      if (!entry) throw new Error(`Resource not registered: ${name}`);
      const url = new URL(uri ?? `ui://recipe/${uid}/photo`);
      return entry.read(url, { uid } as Record<string, string | string[]>);
    },
    setElicitResponder: (responder) => {
      elicitResponder = responder;
    },
  };
}

/** Extracts the text string from a CallToolResult's first content block. */
export function getText(result: CallToolResult): string {
  const first = result.content[0];
  if (!first || first.type !== "text") throw new Error("Expected text content");
  return first.text;
}

/**
 * Parse a schema-bearing tool's text block as JSON. The text channel of a
 * schema-bearing tool carries the structured payload as compact JSON (the universal
 * floor that reaches the model on every host), so a test asserts on the parsed object.
 */
export function getJson<T = Record<string, unknown>>(result: CallToolResult): T {
  return JSON.parse(getText(result)) as T;
}

/**
 * Logging-config shape that suppresses all output. Use for transport-test
 * setups (or anywhere a config literal is needed but logger noise isn't).
 * `notifyLevel: "fatal"` blocks fan-out at any sub-fatal level — no level
 * the production code emits today will reach the notifier through this.
 */
export const SILENT_LOGGING_CONFIG = {
  level: "silent" as const,
  notifyLevel: "fatal" as const,
  pretty: false as const,
};

/**
 * Default logging-config shape matching the schema defaults from
 * `paprikaConfigSchema`. Use when tests want production-like log behavior
 * but as a literal rather than going through `loadConfig()`.
 */
export const DEFAULT_LOGGING_CONFIG = {
  level: "info" as const,
  notifyLevel: "warn" as const,
  pretty: "auto" as const,
};

/**
 * Drives the given async call 5 times under fake timers so cockatiel's
 * consecutive-failure circuit breaker (`ConsecutiveBreaker(5)`) trips open.
 * The caller is responsible for activating fake timers
 * (`vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] })`)
 * and restoring them in `afterEach`. Each call's failure is swallowed so
 * the loop can proceed; `await vi.runAllTimersAsync()` between calls drains
 * the retry backoff queue.
 *
 * Used by both `paprika/client.test.ts` and `features/embeddings.test.ts`
 * because both clients compose the same `wrap(breaker, retry)` pattern.
 */
export async function tripBreaker(makeCall: () => Promise<unknown> | ResultAsync<unknown, unknown>): Promise<void> {
  for (let i = 0; i < 5; i++) {
    // Promise.resolve() absorbs both shapes: the paprika client's ResultAsync
    // (which settles to a Result and never rejects) and the feature clients'
    // plain rejecting promises (the .catch is for those — #265 converts them).
    const p = Promise.resolve(makeCall()).catch(() => {
      /* expected — call is meant to fail */
    });
    await vi.runAllTimersAsync();
    await p;
  }
}
