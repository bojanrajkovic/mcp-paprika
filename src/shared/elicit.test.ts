import type { ClientCapabilities, ElicitRequestFormParams, ElicitResult } from "@modelcontextprotocol/sdk/types.js";
import pino from "pino";
import { describe, expect, it } from "vitest";

import type { ElicitationServer } from "./elicit.js";

import { confirmGate, pickOne } from "./elicit.js";

const extra = { requestId: 7, signal: new AbortController().signal };
const log = pino({ enabled: false });

/**
 * Returns a stub {@link ElicitationServer}. `respond` returns the client's answer, or throws to
 * simulate a failed request. `calls` records the questions, and `options` records the request options.
 */
function makeServer(opts: {
  readonly capabilities?: ClientCapabilities;
  readonly respond?: (params: ElicitRequestFormParams) => ElicitResult | Promise<ElicitResult>;
}): ElicitationServer & { readonly calls: ElicitRequestFormParams[]; readonly options: unknown[] } {
  const calls: ElicitRequestFormParams[] = [];
  const options: unknown[] = [];
  return {
    calls,
    options,
    getClientCapabilities() {
      return opts.capabilities;
    },
    async elicitInput(params, callOptions) {
      calls.push(params);
      options.push(callOptions);
      if (!opts.respond) throw new Error("no responder configured");
      return opts.respond(params);
    },
  };
}

const FORM_CAPABLE = { elicitation: { form: {} } } as unknown as ClientCapabilities;
const ELICIT_NO_FORM = { elicitation: {} } as unknown as ClientCapabilities;

describe("confirmGate", () => {
  it("returns unsupported without asking when the client advertises no elicitation", async () => {
    const server = makeServer({});
    expect(await confirmGate(server, { extra, message: "Delete?", log })).toBe("unsupported");
    expect(server.calls).toHaveLength(0);
  });

  it("returns unsupported without asking when elicitation lacks form mode", async () => {
    const server = makeServer({ capabilities: ELICIT_NO_FORM });
    expect(await confirmGate(server, { extra, message: "Delete?", log })).toBe("unsupported");
    expect(server.calls).toHaveLength(0);
  });

  it("returns proceed on accept, sending the message and an empty requested schema", async () => {
    const server = makeServer({ capabilities: FORM_CAPABLE, respond: () => ({ action: "accept" }) });
    expect(await confirmGate(server, { extra, message: "Permanently delete X?", log })).toBe("proceed");
    expect(server.calls).toHaveLength(1);
    expect(server.calls[0]!.message).toBe("Permanently delete X?");
    expect(server.calls[0]!.requestedSchema.properties).toEqual({});
    expect(server.options).toEqual([{ relatedRequestId: 7, signal: extra.signal }]);
  });

  it("returns declined on decline", async () => {
    const server = makeServer({ capabilities: FORM_CAPABLE, respond: () => ({ action: "decline" }) });
    expect(await confirmGate(server, { extra, message: "Delete?", log })).toBe("declined");
  });

  it("returns declined on cancel (a dismissal is still a no)", async () => {
    const server = makeServer({ capabilities: FORM_CAPABLE, respond: () => ({ action: "cancel" }) });
    expect(await confirmGate(server, { extra, message: "Delete?", log })).toBe("declined");
  });

  it("returns unanswered when the request fails or times out", async () => {
    const server = makeServer({
      capabilities: FORM_CAPABLE,
      respond: () => {
        throw new Error("Request timed out");
      },
    });
    expect(await confirmGate(server, { extra, message: "Delete?", log })).toBe("unanswered");
    expect(server.calls).toHaveLength(1);
  });
});

interface Match {
  readonly uid: string;
  readonly name: string;
}
const MATCHES: ReadonlyArray<Match> = [
  { uid: "uid-a", name: "Apple Pie" },
  { uid: "uid-b", name: "Banana Bread" },
  { uid: "uid-c", name: "Cherry Tart" },
];
const describeMatch = (m: Match) => ({ uid: m.uid, label: m.name });

describe("pickOne", () => {
  it("returns unsupported without asking when the client cannot be elicited", async () => {
    const server = makeServer({ capabilities: ELICIT_NO_FORM });
    expect(await pickOne(server, { extra, message: "Which?", candidates: MATCHES, describe: describeMatch })).toBe(
      "unsupported",
    );
    expect(server.calls).toHaveLength(0);
  });

  it("returns unsupported for an empty candidate set without asking", async () => {
    const server = makeServer({ capabilities: FORM_CAPABLE });
    expect(await pickOne(server, { extra, message: "Which?", candidates: [], describe: describeMatch })).toBe(
      "unsupported",
    );
    expect(server.calls).toHaveLength(0);
  });

  it("returns the chosen item on accept, rendering uids as the enum and labels as enumNames", async () => {
    const server = makeServer({
      capabilities: FORM_CAPABLE,
      respond: () => ({ action: "accept", content: { choice: "uid-b" } }),
    });
    const outcome = await pickOne(server, {
      extra,
      message: "Which recipe?",
      candidates: MATCHES,
      describe: describeMatch,
    });
    expect(outcome).toEqual({ chosen: MATCHES[1] });

    const choice = server.calls[0]!.requestedSchema.properties["choice"] as {
      enum: string[];
      enumNames: string[];
    };
    expect(choice.enum).toEqual(["uid-a", "uid-b", "uid-c"]);
    expect(choice.enumNames).toEqual(["Apple Pie", "Banana Bread", "Cherry Tart"]);
    expect(server.options).toEqual([{ relatedRequestId: 7, signal: extra.signal }]);
  });

  it("returns declined on decline", async () => {
    const server = makeServer({ capabilities: FORM_CAPABLE, respond: () => ({ action: "decline" }) });
    expect(await pickOne(server, { extra, message: "Which?", candidates: MATCHES, describe: describeMatch })).toBe(
      "declined",
    );
  });

  it("returns unsupported when the accepted choice is not one of the candidates", async () => {
    const server = makeServer({
      capabilities: FORM_CAPABLE,
      respond: () => ({ action: "accept", content: { choice: "uid-zzz" } }),
    });
    expect(await pickOne(server, { extra, message: "Which?", candidates: MATCHES, describe: describeMatch })).toBe(
      "unsupported",
    );
  });

  it("returns unsupported when the request fails", async () => {
    const server = makeServer({
      capabilities: FORM_CAPABLE,
      respond: () => {
        throw new Error("transport gone");
      },
    });
    expect(await pickOne(server, { extra, message: "Which?", candidates: MATCHES, describe: describeMatch })).toBe(
      "unsupported",
    );
  });
});
