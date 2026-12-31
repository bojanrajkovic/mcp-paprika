import type { ClientCapabilities, ElicitRequestFormParams, ElicitResult } from "@modelcontextprotocol/sdk/types.js";
import { err, ok } from "neverthrow";
import pino from "pino";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import type { ElicitationServer } from "./elicit.js";

import { getText } from "../../test/support/tool-test-utils.js";
import { RecipeUidSchema } from "../domains/recipe/ids.js";
import {
  commitFailure,
  confirmOrCancel,
  formatLookupOutcome,
  imageResult,
  integer,
  type LookupOutcome,
  resolveLookup,
  resolveOrPick,
  toolResult,
  uidOrTextLookupSchema,
} from "./tools.js";

const extra = { requestId: 7, signal: new AbortController().signal };

/**
 * A stub {@link ElicitationServer}: a responder marks the client form-capable and
 * answers the pick; omitting it models a client that never advertised elicitation
 * (so the lookup returns the list of matches without asking).
 */
function elicitServer(respond?: (params: ElicitRequestFormParams) => ElicitResult): ElicitationServer {
  return {
    getClientCapabilities: () =>
      respond ? ({ elicitation: { form: {} } } as unknown as ClientCapabilities) : undefined,
    elicitInput: (params) =>
      respond ? Promise.resolve(params).then(respond) : Promise.reject(new Error("unreachable: no responder")),
  };
}

describe("shared helper functions", () => {
  describe("toolResult wraps a string in the MCP wire envelope", () => {
    it("toolResult('hello') returns { content: [{ type: 'text', text: 'hello' }] }", () => {
      const result = toolResult("hello");
      expect(result).toEqual({ content: [{ type: "text", text: "hello" }] });
    });

    it("toolResult('') returns { content: [{ type: 'text', text: '' }] } (empty string is valid)", () => {
      const result = toolResult("");
      expect(result).toEqual({ content: [{ type: "text", text: "" }] });
    });

    it("the two-argument form carries structuredContent alongside the text block", () => {
      const result = toolResult("Pasta", { uid: "abc", name: "Pasta" });
      expect(result).toEqual({
        content: [{ type: "text", text: "Pasta" }],
        structuredContent: { uid: "abc", name: "Pasta" },
      });
    });
  });

  describe("imageResult carries a text block plus a JPEG image content block", () => {
    it("inlines the bytes as base64 with mimeType image/jpeg, no isError", () => {
      const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x01]);
      const result = imageResult("attached", jpeg);
      expect(result).toEqual({
        content: [
          { type: "text", text: "attached" },
          { type: "image", data: jpeg.toString("base64"), mimeType: "image/jpeg" },
        ],
      });
    });
  });
});

// Shared uid-or-text lookup helpers (#142). Tested generically with a toy
// entity so the contract is independent of any one store/tool.
interface ToyEntity {
  readonly id: string;
  readonly label: string;
}

describe("uidOrTextLookupSchema", () => {
  const schema = uidOrTextLookupSchema({
    uidSchema: RecipeUidSchema,
    textKey: "title",
    entityLabel: "recipe",
    textExample: "Chocolate Cake",
  });

  it("accepts the {uid} shape", () => {
    expect(schema.parse({ uid: "ABC-123" })).toEqual({ uid: "ABC-123" });
  });

  it("accepts the {textKey} shape", () => {
    expect(schema.parse({ title: "Cake" })).toEqual({ title: "Cake" });
  });

  it("rejects supplying both keys at once (strict union, no overlap)", () => {
    expect(() => schema.parse({ uid: "ABC-123", title: "Cake" })).toThrow();
  });

  it("rejects an unknown key (strict objects)", () => {
    expect(() => schema.parse({ uid: "ABC-123", extra: "x" })).toThrow();
  });

  it("rejects an empty text value (min(1) survives the brand swap)", () => {
    expect(() => schema.parse({ title: "" })).toThrow();
  });

  it("rejects an empty uid (branded schema enforces .min(1))", () => {
    // #142 regression guard: the branded uid member must keep the non-empty
    // constraint the pre-refactor inline z.string().min(1) enforced.
    expect(() => schema.parse({ uid: "" })).toThrow();
  });

  it("templates per-entity describe text from the config", () => {
    // The union-level description names the alternate shapes; the text key is
    // interpolated so each entity reads naturally.
    expect(schema.description).toBe('Pick exactly one shape: {"uid": "..."} or {"title": "..."}.');
  });
});

describe("resolveLookup", () => {
  const alpha: ToyEntity = { id: "A", label: "Alpha" };
  const beta: ToyEntity = { id: "B", label: "Alphabet" };

  const ops = {
    get: (uid: string) => (uid === "A" ? alpha : undefined),
    findByText: (text: string) => [alpha, beta].filter((e) => e.label.toLowerCase().includes(text.toLowerCase())),
  };

  it("uid present and found → uid_hit with the entity", () => {
    expect(resolveLookup({ uid: "A" }, ops)).toEqual({ kind: "uid_hit", entity: alpha });
  });

  it("uid present and missing → uid_miss carrying the uid", () => {
    expect(resolveLookup({ uid: "Z" }, ops)).toEqual({ kind: "uid_miss", uid: "Z" });
  });

  it("text with no matches → text_none carrying the query", () => {
    expect(resolveLookup({ text: "zzz" }, ops)).toEqual({ kind: "text_none", text: "zzz" });
  });

  it("text with exactly one match → text_one with the entity", () => {
    expect(resolveLookup({ text: "Alphabet" }, ops)).toEqual({ kind: "text_one", entity: beta });
  });

  it("text with multiple matches → text_many with all matches", () => {
    const outcome = resolveLookup({ text: "Alpha" }, ops);
    expect(outcome).toEqual({ kind: "text_many", text: "Alpha", matches: [alpha, beta] });
  });
});

describe("formatLookupOutcome (no elicitation → isError + findWith hint for every non-happy arm)", () => {
  const entity: ToyEntity = { id: "A", label: "Alpha" };
  const config = {
    extra,
    entityNoun: "recipe",
    describe: (e: ToyEntity) => ({ uid: e.id, label: e.label }),
    renderOne: (e: ToyEntity) => `# ${e.label}`,
    findWith: "search_recipes",
  };
  const noElicit = elicitServer();
  const run = async (outcome: LookupOutcome<ToyEntity>) => formatLookupOutcome(noElicit, outcome, config);

  it("uid_hit and text_one both render via renderOne (success, not isError)", async () => {
    const hit = await run({ kind: "uid_hit", entity });
    expect(getText(hit)).toBe("# Alpha");
    expect(hit.isError).toBeUndefined();
    expect(getText(await run({ kind: "text_one", entity }))).toBe("# Alpha");
  });

  it("uid_miss → isError, singular noun, soft-delete hint + the findWith verb", async () => {
    const result = await run({ kind: "uid_miss", uid: "Z" });
    expect(result.isError).toBe(true);
    expect(getText(result)).toBe(
      'No recipe found with UID "Z" (it may not exist or was already deleted). Use search_recipes to find it.',
    );
  });

  it("text_none → isError, pluralized noun + the findWith verb", async () => {
    const result = await run({ kind: "text_none", text: "zzz" });
    expect(result.isError).toBe(true);
    expect(getText(result)).toBe('No recipes found matching "zzz". Use search_recipes to find it.');
  });

  it("text_many → isError list of matches, prompting for a specific uid", async () => {
    const beta: ToyEntity = { id: "B", label: "Alphabet" };
    const result = await run({ kind: "text_many", text: "Alpha", matches: [entity, beta] });
    expect(result.isError).toBe(true);
    const text = getText(result);
    expect(text).toContain('Multiple recipes match "Alpha":');
    expect(text).toContain("- **Alpha** (uid: `A`)");
    expect(text).toContain("- **Alphabet** (uid: `B`)");
    expect(text).toContain("Re-invoke with a specific uid");
  });
});

describe("resolveOrPick (text_many → disambiguation PICK, ADR-0012; non-happy → isError)", () => {
  const alpha: ToyEntity = { id: "A", label: "Alpha" };
  const beta: ToyEntity = { id: "B", label: "Alphabet" };
  // No findWith → the generic remediation fallback.
  const config = { extra, entityNoun: "recipe", describe: (e: ToyEntity) => ({ uid: e.id, label: e.label }) };
  const many: LookupOutcome<ToyEntity> = { kind: "text_many", text: "Alpha", matches: [alpha, beta] };

  it("the happy arms pass straight through as { entity }", async () => {
    expect(await resolveOrPick(elicitServer(), { kind: "uid_hit", entity: alpha }, config)).toEqual({ entity: alpha });
    expect(await resolveOrPick(elicitServer(), { kind: "text_one", entity: beta }, config)).toEqual({ entity: beta });
  });

  it("uid_miss → isError with the generic hint when findWith is unset", async () => {
    const resolved = await resolveOrPick(elicitServer(), { kind: "uid_miss", uid: "Z" }, config);
    expect("result" in resolved).toBe(true);
    if ("result" in resolved) {
      expect(resolved.result.isError).toBe(true);
      expect(getText(resolved.result)).toBe(
        'No recipe found with UID "Z" (it may not exist or was already deleted). Supply an exact UID, or look it up by name.',
      );
    }
  });

  it("returns the chosen entity when the user picks from text_many", async () => {
    const server = elicitServer(() => ({ action: "accept", content: { choice: "B" } }));
    expect(await resolveOrPick(server, many, config)).toEqual({ entity: beta });
  });

  it("falls back to an isError disambiguation list when the user declines", async () => {
    const resolved = await resolveOrPick(
      elicitServer(() => ({ action: "decline" })),
      many,
      config,
    );
    expect("result" in resolved).toBe(true);
    if ("result" in resolved) {
      expect(resolved.result.isError).toBe(true);
      expect(getText(resolved.result)).toContain('Multiple recipes match "Alpha":');
    }
  });

  it("falls back to an isError list without eliciting when the client cannot be asked", async () => {
    const resolved = await resolveOrPick(elicitServer(), many, config);
    expect("result" in resolved).toBe(true);
    if ("result" in resolved) {
      expect(resolved.result.isError).toBe(true);
      expect(getText(resolved.result)).toContain("Re-invoke with a specific uid");
    }
  });

  it("skips the pick and lists when the match set exceeds the cap", async () => {
    const matches: ToyEntity[] = Array.from({ length: 9 }, (_, i) => ({ id: `U${i}`, label: `Item ${i}` }));
    let asked = false;
    const server = elicitServer(() => {
      asked = true;
      return { action: "accept", content: { choice: "U0" } };
    });
    const resolved = await resolveOrPick(server, { kind: "text_many", text: "Item", matches }, config);
    expect(asked).toBe(false);
    expect("result" in resolved && resolved.result.isError).toBe(true);
  });
});

describe("confirmOrCancel (ADR-0012)", () => {
  const opts = {
    extra,
    message: "Permanently delete X?",
    cancelled: "Cancelled — X was not deleted.",
    log: pino({ enabled: false }),
  };

  it("returns the plain cancel result (not isError) when the user declines", async () => {
    const stop = await confirmOrCancel(
      elicitServer(() => ({ action: "decline" })),
      opts,
    );
    expect(stop ? getText(stop) : "").toBe("Cancelled — X was not deleted.");
    expect(stop?.isError).toBeUndefined();
  });

  it("returns undefined (proceed) when the user accepts", async () => {
    expect(
      await confirmOrCancel(
        elicitServer(() => ({ action: "accept" })),
        opts,
      ),
    ).toBeUndefined();
  });

  it("returns a normal result that says nothing was changed when nobody answers", async () => {
    const stop = await confirmOrCancel(
      elicitServer(() => {
        throw new Error("Request timed out");
      }),
      opts,
    );
    expect(stop ? getText(stop) : "").toContain("nothing was changed");
    expect(stop?.isError).toBeUndefined();
  });

  it("returns undefined (proceed) when the client can't show questions", async () => {
    expect(await confirmOrCancel(elicitServer(), opts)).toBeUndefined();
  });
});

describe("commitFailure", () => {
  it("returns undefined when the commit succeeded", () => {
    expect(commitFailure("recipe", ok(undefined))).toBeUndefined();
  });

  it("renders the persisted-but-local-commit-failed response on err", () => {
    const result = commitFailure("grocery list", err({ message: "disk full" }));
    expect(result).toBeDefined();
    const text = getText(result!);
    expect(text).toContain("saved to Paprika");
    expect(text).toContain("local grocery list cache failed (disk full)");
    expect(text).toContain("next sync");
  });

  it("drops the self-heal promise for diff-synced entities", () => {
    const result = commitFailure("recipe", err({ message: "disk full" }), { selfHealing: false });
    const text = getText(result!);
    expect(text).toContain("may remain stale");
    expect(text).toContain("do not re-submit");
    expect(text).not.toContain("next sync.");
  });

  it("carries structuredContent on the degraded branch when a schema-bearing caller passes it", () => {
    const payload = { uid: "L1", name: "Weekly" };
    const result = commitFailure("grocery list", err({ message: "disk full" }), { structuredContent: payload });
    // result is TypedCallToolResult<O> | undefined — narrow to the success branch for the assertion
    const asRecord = result as { structuredContent?: unknown } | undefined;
    expect(asRecord?.structuredContent).toEqual(payload);
    expect(getText(result!)).toContain("saved to Paprika");
  });

  it("omits structuredContent when not passed (non-schema caller unaffected)", () => {
    const result = commitFailure("grocery list", err({ message: "disk full" }));
    expect(result?.structuredContent).toBeUndefined();
  });
});

describe("integer", () => {
  const published = (schema: z.ZodType) => {
    const { $schema: _, ...rest } = z.toJSONSchema(schema);
    return rest;
  };

  it("publishes only the bounds it is given", () => {
    expect(published(integer())).toEqual({ type: "integer" });
    expect(published(integer({ min: 0 }))).toEqual({ type: "integer", minimum: 0 });
    expect(published(integer({ min: 1, max: 50 }))).toEqual({ type: "integer", minimum: 1, maximum: 50 });
  });

  it("still validates integers and the given bounds", () => {
    const count = integer({ min: 0, max: 3 });
    expect(count.safeParse(2).success).toBe(true);
    expect(count.safeParse(2.5).success).toBe(false);
    expect(count.safeParse(-1).success).toBe(false);
    expect(count.safeParse(4).success).toBe(false);
  });
});
