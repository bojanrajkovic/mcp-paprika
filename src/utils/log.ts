import { closeSync, mkdirSync, openSync } from "node:fs";
import { dirname, join } from "node:path";

import { trace } from "@opentelemetry/api";
import type { LevelWithSilent } from "pino";
import pino from "pino";
import pretty from "pino-pretty";

import { getLogDir } from "./xdg.js";

/**
 * Extract a human-readable message from an unknown thrown value.
 *
 * `try { ... } catch (e)` lands `e: unknown` in strict mode; almost every site
 * wants `e.message` if it's an Error and a `String(e)` fallback otherwise.
 */
export function toMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Process-wide silent pino logger. Use as the default for optional `log?:
 * Logger` parameters on classes/functions whose tests omit a logger — avoids
 * scattering `pino({ level: "silent" })` calls across production and test code.
 *
 * Safe to share across instances: pino loggers are stateless w.r.t. their
 * level config, and the silent level short-circuits every log method to a
 * no-op so there's no shared-state concern.
 */
export const SILENT_LOG = pino({ level: "silent" });

export interface LoggerOptions {
  readonly transport: "stdio" | "http";
  readonly level: LevelWithSilent;
  readonly file?: string;
}

/**
 * The record shape every pino logger in this process shares: a top-level `service`
 * and `level` as a lowercase name. `base` also drops pino's default `pid`/`hostname`.
 */
export const PINO_BASE = {
  base: { service: "mcp-paprika" },
  formatters: { level: (label: string) => ({ level: label }) },
} satisfies pino.LoggerOptions;

function resolveFilePath(override: string | undefined): string {
  if (override !== undefined && override !== "") return override;
  return join(getLogDir(), "mcp-paprika.log");
}

function ensureWritable(filePath: string): void {
  mkdirSync(dirname(filePath), { recursive: true });
  // Probe writability with an O_CREAT|O_APPEND open; close immediately.
  // pino.destination will reopen for the actual writes.
  closeSync(openSync(filePath, "a"));
}

/** Returns stdout for the HTTP transport. For stdio, returns stderr if it's a terminal, and the log file otherwise. */
export function resolvePrimaryDestination(opts: LoggerOptions): pino.DestinationStream {
  if (opts.transport === "http") return process.stdout;

  if (process.stderr.isTTY) return pretty({ sync: true, destination: process.stderr.fd, colorize: true });

  const filePath = resolveFilePath(opts.file);
  ensureWritable(filePath);
  return pino.destination({ dest: filePath, sync: true, mkdir: false });
}

/** Builds the process's root logger. `buildInfraBase` calls this once. */
export function createLogger(
  opts: LoggerOptions,
  primary: pino.DestinationStream = resolvePrimaryDestination(opts),
): pino.Logger {
  return pino(
    {
      level: opts.level,
      // `upload_recipe_photo` takes this single-use token, and the debug log of a tool's arguments
      // would otherwise include it.
      redact: { paths: ["args.source.generation_token"], censor: "[Redacted]" },
      ...PINO_BASE,
      // Trace correlation WITHOUT @opentelemetry/instrumentation-pino: that
      // package patches the pino module, which needs the ESM loader hook the
      // bin/stdio path can't have. A mixin reads the active span at
      // log time — every record inside a tool call or sync cycle carries its
      // trace, and "grep the log, pivot to the trace" works on both transports.
      mixin() {
        const spanContext = trace.getActiveSpan()?.spanContext();
        return spanContext ? { trace_id: spanContext.traceId, span_id: spanContext.spanId } : {};
      },
    },
    primary,
  );
}
