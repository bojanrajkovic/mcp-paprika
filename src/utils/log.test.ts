import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createLogger, resolvePrimaryDestination } from "./log.js";

let dir: string;
let stderrIsTTY: PropertyDescriptor | undefined;

function setTerminal(value: boolean): void {
  Object.defineProperty(process.stderr, "isTTY", { configurable: true, value });
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "mcp-paprika-log-"));
  vi.stubEnv("XDG_STATE_HOME", dir);
  stderrIsTTY = Object.getOwnPropertyDescriptor(process.stderr, "isTTY");
  setTerminal(false);
});

afterEach(() => {
  if (stderrIsTTY === undefined) Reflect.deleteProperty(process.stderr, "isTTY");
  else Object.defineProperty(process.stderr, "isTTY", stderrIsTTY);
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("resolvePrimaryDestination", () => {
  it.each([true, false])("uses stdout over HTTP (stderr is a terminal: %s)", (terminal) => {
    setTerminal(terminal);
    expect(resolvePrimaryDestination({ transport: "http", level: "info" })).toBe(process.stdout);
  });

  it("under stdio in a terminal, doesn't use stdout or create a file", () => {
    setTerminal(true);
    const file = join(dir, "app.log");

    expect(resolvePrimaryDestination({ transport: "stdio", level: "info", file })).not.toBe(process.stdout);
    expect(existsSync(file)).toBe(false);
  });

  it("creates the log file in the state directory by default", () => {
    resolvePrimaryDestination({ transport: "stdio", level: "info" });
    expect(existsSync(join(dir, "mcp-paprika", "mcp-paprika.log"))).toBe(true);
  });

  it("creates the configured log file and its parent directories", () => {
    const file = join(dir, "a", "b", "app.log");
    resolvePrimaryDestination({ transport: "stdio", level: "info", file });
    expect(existsSync(file)).toBe(true);
  });

  it("throws when it can't create the log file", () => {
    expect(() => resolvePrimaryDestination({ transport: "stdio", level: "info", file: "/dev/null/app.log" })).toThrow();
  });
});

describe("createLogger", () => {
  it("writes JSON to the log file under stdio, without pid or hostname", () => {
    const file = join(dir, "app.log");
    const log = createLogger({ transport: "stdio", level: "info", file });

    log.debug("below the level");
    log.warn({ uid: "abc" }, "saved");

    const record = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    expect(record).toEqual({
      level: "warn",
      time: expect.any(Number),
      service: "mcp-paprika",
      uid: "abc",
      msg: "saved",
    });
  });
});
