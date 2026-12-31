import type { RequestHandlerExtra, RequestOptions } from "@modelcontextprotocol/sdk/shared/protocol.js";
import type {
  ClientCapabilities,
  ElicitRequestFormParams,
  ElicitResult,
  ServerNotification,
  ServerRequest,
} from "@modelcontextprotocol/sdk/types.js";
import { SpanKind, trace } from "@opentelemetry/api";
import type { Logger } from "pino";

import { ATTR_MCP_PAPRIKA_ELICITATION_ACTION } from "../telemetry/instruments.js";
import { getTracer } from "../telemetry/scope.js";
import { ATTR_MCP_METHOD_NAME } from "../telemetry/semconv.js";
import { tracePromise } from "../telemetry/trace-result.js";

/**
 * The part of the session's MCP server that these functions use. `ctx.server.server`
 * satisfies it.
 */
export interface ElicitationServer {
  getClientCapabilities(): ClientCapabilities | undefined;
  elicitInput(
    params: ElicitRequestFormParams,
    options: Pick<RequestOptions, "relatedRequestId" | "signal">,
  ): Promise<ElicitResult>;
}

/**
 * Returns whether this session's client can show a form. The SDK's `elicitInput` makes the
 * same check, and throws if the client can't.
 */
export function supportsForm(server: ElicitationServer): boolean {
  return server.getClientCapabilities()?.elicitation?.form !== undefined;
}

/**
 * The request ID and abort signal of the tool call that asks a question. A tool handler's
 * second argument satisfies this type.
 */
export type ToolCallExtra = Pick<RequestHandlerExtra<ServerRequest, ServerNotification>, "requestId" | "signal">;

/**
 * Sends a question to the client and returns the answer. The promise rejects if the request
 * fails, times out, or is cancelled.
 *
 * With `relatedRequestId`, the HTTP transport sends the question in the response to the tool
 * call. Without it, the transport sends the question on the client's GET stream, and drops the
 * question if that stream isn't open. `signal` cancels the question when the client cancels the
 * tool call.
 */
function ask(
  server: ElicitationServer,
  extra: ToolCallExtra,
  message: string,
  requestedSchema: ElicitRequestFormParams["requestedSchema"],
): Promise<ElicitResult> {
  const span = { kind: SpanKind.CLIENT, attributes: { [ATTR_MCP_METHOD_NAME]: "elicitation/create" } };
  return tracePromise(getTracer(), "elicitation/create", span, async () => {
    const result = await server.elicitInput(
      { message, requestedSchema },
      { relatedRequestId: extra.requestId, signal: extra.signal },
    );
    trace.getActiveSpan()?.setAttribute(ATTR_MCP_PAPRIKA_ELICITATION_ACTION, result.action);
    return result;
  });
}

/**
 * The result of a {@link confirmGate} call. `unanswered` means that the server asked but
 * didn't get an answer. `unsupported` means that the client can't show questions.
 */
export type ConfirmOutcome = "proceed" | "declined" | "unanswered" | "unsupported";

/**
 * Asks the user to confirm an action (ADR-0012). The caller should go ahead only if this
 * returns `proceed` or `unsupported`.
 *
 * Returns `unanswered` if the request fails, if the SDK's 60-second timeout expires, or if the
 * client cancels the tool call.
 */
export async function confirmGate(
  server: ElicitationServer,
  opts: { readonly extra: ToolCallExtra; readonly message: string; readonly log: Logger },
): Promise<ConfirmOutcome> {
  if (!supportsForm(server)) return "unsupported";
  try {
    const result = await ask(server, opts.extra, opts.message, { type: "object", properties: {} });
    return result.action === "accept" ? "proceed" : "declined";
  } catch (err) {
    opts.log.warn({ err }, "confirmation request failed or timed out, so the action didn't run");
    return "unanswered";
  }
}

/** The result of a {@link pickOne} call: the chosen item, or the reason that it didn't return one. */
export type PickOutcome<T> = { readonly chosen: T } | "declined" | "unsupported";

/**
 * Ask the human to pick one of several matches (ADR-0012). `resolveOrPick`
 * calls this for a `text_many` lookup. Returns the `chosen` item on
 * accept, `declined` on decline/cancel, and `unsupported` when the client
 * cannot be asked, the request errors, or the returned choice is off-list — so
 * the caller falls back to its disambiguation prose in every non-pick case.
 *
 * Candidates render as an enum over their opaque UIDs with the human-readable
 * labels carried in `enumNames`; the accepted `choice` is one of those UIDs,
 * mapped back to its item. Keeping the pick SHORT (a candidate cap) is the
 * caller's policy — this helper renders whatever it is given, and treats an
 * empty candidate set as nothing-to-pick (`unsupported`).
 */
export async function pickOne<T>(
  server: ElicitationServer,
  opts: {
    readonly extra: ToolCallExtra;
    readonly message: string;
    readonly candidates: ReadonlyArray<T>;
    readonly describe: (item: T) => { readonly uid: string; readonly label: string };
    readonly log?: Logger;
  },
): Promise<PickOutcome<T>> {
  if (opts.candidates.length === 0 || !supportsForm(server)) return "unsupported";
  const described = opts.candidates.map((item) => ({ item, ...opts.describe(item) }));
  try {
    const result = await ask(server, opts.extra, opts.message, {
      type: "object",
      properties: {
        choice: {
          type: "string",
          enum: described.map((d) => d.uid),
          enumNames: described.map((d) => d.label),
        },
      },
      required: ["choice"],
    });
    if (result.action !== "accept") return "declined";
    const hit = described.find((d) => d.uid === result.content?.["choice"]);
    return hit ? { chosen: hit.item } : "unsupported";
  } catch (err) {
    opts.log?.debug({ err }, "pick elicitation failed; falling back");
    return "unsupported";
  }
}
