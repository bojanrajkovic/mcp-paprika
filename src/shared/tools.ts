import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Result } from "neverthrow";
import type { Logger } from "pino";
import { z } from "zod";

import type { ElicitationServer, ToolCallExtra } from "./elicit.js";

import { confirmGate, pickOne } from "./elicit.js";

/**
 * The typed return envelope for schema-bearing tools. When `O` is a
 * concrete record type (the tool declared `outputSchema`), the handler must return
 * EITHER a success result carrying `structuredContent: O` OR an `isError: true`
 * error result — enforced at the TypeScript level so the SDK's `validateToolOutput`
 * always passes. When `O = void` (no `outputSchema` declared), this collapses to
 * plain `CallToolResult`, so non-schema tools are completely unchanged.
 */
export type TypedCallToolResult<O extends Record<string, unknown> | void> =
  O extends Record<string, unknown>
    ? | { content: CallToolResult["content"]; structuredContent: O }
      | { content: CallToolResult["content"]; isError: true }
    : CallToolResult;

/**
 * The precise type {@link errorResult} returns: a text-only result with `isError`
 * pinned to the literal `true`. Pinning the literal (rather than `CallToolResult`'s
 * `isError?: boolean`) is what lets an error branch satisfy the `{ …; isError: true }`
 * arm of {@link TypedCallToolResult} — so a schema-bearing handler can return an
 * `errorResult` on its non-success branches and still typecheck. A terminal-result
 * seam that only ever produces `errorResult`s (e.g. `resolveOrPick`'s `result`)
 * carries this type, not the broad `CallToolResult`, for the same reason.
 */
export type ErrorResult = { content: [{ type: "text"; text: string }]; isError: true };

/**
 * An integer schema for a tool's input or output, with optional inclusive bounds.
 *
 * zod 4 publishes every `.int()` with `minimum`/`maximum` of ±(2^53 - 1) in the
 * tool's JSON Schema. Those numbers cost tokens on every `tools/list` and tell the
 * agent nothing, so this publishes only the bounds passed here. Validation still
 * rejects non-integers and values outside the given bounds.
 *
 * Pass bounds as arguments, not as chained `.min()`/`.max()` calls. The implicit
 * bounds are cleared with `.meta()`, which overrides any bound chained after it.
 * `test/conformance/published-int-bounds.test.ts` fails on any implicit bound.
 *
 * In an output schema, don't set a bound that's narrower than the stored data. The SDK checks every
 * result, so one stored value outside the bound fails the whole call.
 *
 * @example
 * integer({ min: 0 }) // a count: publishes `{ type: "integer", minimum: 0 }`
 * integer({ min: 1, max: 50 }) // a page size
 */
export function integer(bounds: { readonly min?: number; readonly max?: number } = {}) {
  const { min, max } = bounds;
  const lower = min === undefined ? z.number().int() : z.number().int().min(min);
  const bounded = max === undefined ? lower : lower.max(max);
  return bounded.meta({
    ...(min === undefined && { minimum: undefined }),
    ...(max === undefined && { maximum: undefined }),
  });
}

/**
 * The MCP wire envelope every tool returns. The one-argument form carries only
 * the human-readable text block; the two-argument form additionally carries a
 * `structuredContent` record on MCP's parallel structured channel — clean prose
 * for the person, machine identifiers for the model driving the next call (and,
 * later, a `ui://` widget's data). The text block is always present: MCP has no
 * structured-only result, so this augments `content`, it does not replace it.
 *
 * A tool that returns the two-argument form must also declare an `outputSchema`
 * on its `ToolSpec`. That coupling runs both ways at the SDK boundary: once a
 * schema is declared the SDK requires `structuredContent` on every non-error
 * result and validates it against the schema (an error result is exempt), so a
 * schema-bearing tool returns the two-argument form on all of its success
 * branches. `S extends Record<string, unknown>` matches the SDK's record-typed
 * `structuredContent`, so a list read wraps its rows as `{ items: [...] }`
 * rather than a bare array.
 */
export function toolResult(text: string): { content: [{ type: "text"; text: string }] };
export function toolResult<S extends Record<string, unknown>>(
  text: string,
  structuredContent: S,
): { content: [{ type: "text"; text: string }]; structuredContent: S };
export function toolResult(text: string, structuredContent?: Record<string, unknown>): CallToolResult {
  return structuredContent === undefined
    ? ({ content: [{ type: "text" as const, text }] } satisfies CallToolResult)
    : ({ content: [{ type: "text" as const, text }], structuredContent } satisfies CallToolResult);
}

/**
 * The dual-channel result for a schema-bearing tool: the structured payload travels
 * on BOTH channels — `structuredContent` (verbatim, the widget feed and the channel
 * surfacing hosts give the model) and the text block as compact JSON. The text block
 * is the universal floor: it is the ONLY channel guaranteed to reach the model on
 * every host, because whether a host forwards `structuredContent` to the model is a
 * per-host choice the server cannot detect at the handshake (Claude Code and ChatGPT
 * do; Claude Desktop hands the model only the text). Carrying the same payload as JSON
 * in the text means a follow-up's identifiers reach the model everywhere, and a
 * non-widget host still has a complete machine-readable result the model renders its
 * own human view from.
 *
 * This replaces the former "clean Markdown text beside structuredContent" split: a
 * hand-authored Markdown view per tool was a second source of truth that drifted from
 * the structured payload (and dropped the UIDs the model needs). There is now one
 * source — the structured payload — and the text is derived from it.
 *
 * The per-tool emit stays localized here so dropping the structured channel on a
 * non-widget tool later is a one-line change (this call → `toolResult(JSON.stringify(s))`,
 * plus removing its `outputSchema` — the SDK requires `structuredContent` once a schema
 * is declared). The text is compact (`JSON.stringify`, no indentation): the model reads
 * either form, and hosts that surface read results collapse them, so legibility buys
 * little against the per-result token cost. As with `toolResult`'s two-argument form, a
 * tool using this must declare a matching `outputSchema` on its `ToolSpec`.
 */
export function structuredResult<S extends Record<string, unknown>>(
  structuredContent: S,
): { content: [{ type: "text"; text: string }]; structuredContent: S } {
  return toolResult(JSON.stringify(structuredContent), structuredContent);
}

/**
 * The error envelope: a text-only result flagged `isError`, carrying NO
 * `structuredContent`. The split from {@link toolResult} mirrors the SDK's own
 * contract — once a tool declares an `outputSchema`, the SDK's `validateToolOutput`
 * requires valid `structuredContent` on every NON-error result but returns early on
 * an error one. So a schema-bearing tool returns this on the branches that are not a
 * successful answer — a precondition gate that is not yet ready, an unknown UID, an
 * unparseable argument — without fabricating a schema-valid payload for a non-result,
 * and the friendly text + remediation hint survives intact instead of being replaced
 * by the validator's generic schema error. That keeps "found nothing" (a real empty
 * success — `toolResult(text, { items: [] })`) distinct from "your input was wrong /
 * I am not ready" (this), which the model must not parse as data. Pure construction,
 * no throw (ADR-0013; the contract is pinned in `src/kernel/tool.e2e.test.ts`).
 */
export function errorResult(text: string): ErrorResult {
  return { content: [{ type: "text" as const, text }], isError: true as const };
}

/**
 * The text that a tool returns when it asks for confirmation and doesn't get an answer. The
 * client may never have shown the question.
 */
export const UNANSWERED =
  "The server didn't get an answer to the confirmation, so nothing was changed. Ask the user before you try again.";

/**
 * Calls {@link confirmGate} to ask the user to confirm an action. Returns `undefined` if the
 * action can go ahead. Otherwise returns the result that the tool should return:
 *
 *     const stop = await confirmOrCancel(ctx.server.server, { extra, … });
 *     if (stop) return stop;
 *
 * `message` must include the item's name or the number of items. `cancelled` is the text to
 * return when the user declines, and must say that nothing was changed. ADR-0012 lists the kinds of action that need a confirmation.
 */
export async function confirmOrCancel(
  server: ElicitationServer,
  opts: {
    readonly extra: ToolCallExtra;
    readonly message: string;
    readonly cancelled: string;
    readonly log: Logger;
  },
): Promise<CallToolResult | undefined> {
  switch (await confirmGate(server, opts)) {
    case "proceed":
    case "unsupported":
      return undefined;
    case "declined":
      return toolResult(opts.cancelled);
    case "unanswered":
      return toolResult(UNANSWERED);
  }
}

/**
 * A result carrying the human text PLUS a JPEG image content block (ADR-0013). MCP's `content` array holds multiple blocks, so the person
 * sees the rendered image inline — e.g. the thumbnail just attached to or generated for
 * a recipe — instead of confirming a photo landed from prose alone. The bytes are
 * inlined as base64; callers pass a small normalized JPEG thumbnail (the full image
 * stays server-side). Pure construction, no throw.
 *
 * The three-argument form additionally carries a `structuredContent` record beside the
 * image block — the same parallel structured channel as {@link toolResult}'s two-argument
 * form — so a schema-bearing photo tool surfaces the recipe + photo (or pending
 * generation) identifiers the model chains on without a re-read. As with `toolResult`, a
 * tool using it must declare a matching `outputSchema` on its `ToolSpec`.
 */
export function imageResult(text: string, jpeg: Buffer): CallToolResult;
export function imageResult<S extends Record<string, unknown>>(
  text: string,
  jpeg: Buffer,
  structuredContent: S,
): { content: CallToolResult["content"]; structuredContent: S };
export function imageResult(text: string, jpeg: Buffer, structuredContent?: Record<string, unknown>): CallToolResult {
  const content = [
    { type: "text" as const, text },
    { type: "image" as const, data: jpeg.toString("base64"), mimeType: "image/jpeg" },
  ];
  return structuredContent === undefined
    ? ({ content } satisfies CallToolResult)
    : ({ content, structuredContent } satisfies CallToolResult);
}

/**
 * Consume a commit chokepoint's `Result` in a write tool: `undefined` when the
 * commit landed, or the uniform "persisted to Paprika, local commit failed"
 * response to return as-is. The two-line guard —
 * `const commitErr = commitFailure("recipe", await ctx.writes.commitX(saved));
 * if (commitErr) return commitErr;` — keeps the tool's success tail flat.
 *
 * The wording is deliberate: by the time a chokepoint runs, the Paprika POST
 * already succeeded, so a failure here is LOCAL divergence (cache/store).
 * Telling the agent the write itself failed would invite a harmful retry (a
 * duplicate write). HOW the divergence resolves differs by sync strategy:
 * replace-all entities genuinely reload every cycle (`selfHealing` default),
 * but recipes sync by diffing the hash index that `RecipeDiskCache.put()`
 * already advanced before the failed flush — the next diff believes the local
 * copy is current, so a recipe's tools pass `selfHealing: false` and the
 * message stops promising a repair the diff cannot deliver.
 *
 * A schema-bearing write tool passes `structuredContent` — built from the
 * just-saved entity, which is in hand even when the local flush failed — so this
 * degraded branch stays a valid NON-error success under a declared `outputSchema`.
 * The SDK requires `structuredContent` on every non-error result, and the write did
 * land on Paprika; marking it `isError` would wrongly read as a failed write and
 * invite the harmful retry the message warns against. Non-schema callers omit it and
 * are unchanged.
 */
// Typed overload: structuredContent required → return type carries O
export function commitFailure<O extends Record<string, unknown>>(
  entity: string,
  result: Result<void, { readonly message: string }>,
  opts: { readonly structuredContent: O; readonly selfHealing?: boolean },
): TypedCallToolResult<O> | undefined;
// Untyped overload: non-schema callers, structuredContent absent
export function commitFailure(
  entity: string,
  result: Result<void, { readonly message: string }>,
  opts?: { readonly selfHealing?: boolean },
): CallToolResult | undefined;
// Implementation signature (covers both): keep the existing union opts shape
export function commitFailure(
  entity: string,
  result: Result<void, { readonly message: string }>,
  opts: { readonly selfHealing?: boolean; readonly structuredContent?: Record<string, unknown> } = {},
): CallToolResult | undefined {
  const tail =
    (opts.selfHealing ?? true)
      ? "the local view will correct itself on the next sync."
      : "the local copy may remain stale until it next changes on the server or the server restarts — " +
        "the change itself is already saved, so do not re-submit it.";
  return result.match(
    () => undefined,
    (e) => {
      const text = `The change was saved to Paprika, but updating the local ${entity} cache failed (${e.message}); ${tail}`;
      return opts.structuredContent ? toolResult(text, opts.structuredContent) : toolResult(text);
    },
  );
}

/**
 * Builds the "look up an entity by exact UID OR by a fuzzy text field" input
 * schema shared across the uid-or-text lookup tools — the `read_*` reads and the
 * menu/grocery action tools that resolve an entity by name (the callers of
 * `resolveLookup`). A `z.union` of two `.strict()` objects dispatched by property
 * presence — the same shape (and the same rationale) as `mealTypeSpecSchema` in
 * meal-helpers.
 *
 * The UID member is branded (e.g. `RecipeUidSchema`), so `args.lookup.uid` is
 * already brand-typed after parse — no cast at the store lookup. The text key
 * stays per-entity (`title` / `ingredient` / `name`) because each is the
 * accurate label for its entity. The text-member description defaults to a
 * template built from `entityLabel`/`textKey`/`textExample`; pass `textDescribe`
 * to override it verbatim when the template reads awkwardly (e.g. pantry, whose
 * natural phrasing is "Ingredient name fuzzy match", not "Pantry item ingredient
 * fuzzy match").
 */
export function uidOrTextLookupSchema<UidSchema extends z.ZodType, TextKey extends string>(config: {
  readonly uidSchema: UidSchema;
  readonly textKey: TextKey;
  readonly entityLabel: string;
  readonly textExample?: string;
  readonly textDescribe?: string;
}) {
  const { uidSchema, textKey, entityLabel, textExample, textDescribe } = config;
  const capitalized = entityLabel.charAt(0).toUpperCase() + entityLabel.slice(1);
  const uidMember = z.object({ uid: uidSchema }).strict().describe(`Exact ${entityLabel} UID, e.g. {"uid": "..."}.`);
  const textMember = z
    .object({ [textKey]: z.string().min(1) } as { [P in TextKey]: z.ZodString })
    .strict()
    .describe(textDescribe ?? `${capitalized} ${textKey} fuzzy match, e.g. {"${textKey}": "${textExample}"}.`);
  return z.union([uidMember, textMember]).describe(`Pick exactly one shape: {"uid": "..."} or {"${textKey}": "..."}.`);
}

/**
 * Normalized lookup query a caller derives from a `uidOrTextLookupSchema`
 * value: it does the type-safe `"uid" in lookup` narrowing against its own
 * concrete text key, then hands `resolveLookup` a uniform `{uid}|{text}` so
 * the resolver never needs to know the per-entity key name.
 */
export type LookupQuery<U extends string> = { readonly uid: U } | { readonly text: string };

/**
 * Structured outcome of a uid-or-text lookup. Mirrors `MealTypeResolveResult`:
 * the resolver classifies, callers format. `text_many` carries the matches so
 * the caller can render its own disambiguation lines.
 */
export type LookupOutcome<T> =
  | { readonly kind: "uid_hit"; readonly entity: T }
  | { readonly kind: "uid_miss"; readonly uid: string }
  | { readonly kind: "text_none"; readonly text: string }
  | { readonly kind: "text_one"; readonly entity: T }
  | { readonly kind: "text_many"; readonly text: string; readonly matches: ReadonlyArray<T> };

/**
 * Resolves a normalized lookup query against an entity store's `get` (exact,
 * branded UID) and `findByText` (fuzzy, 0/1/many) operations. Never formats
 * user-facing text — see `formatLookupOutcome`.
 */
export function resolveLookup<T, U extends string>(
  query: LookupQuery<U>,
  ops: { get(uid: U): T | undefined; findByText(text: string): ReadonlyArray<T> },
): LookupOutcome<T> {
  if ("uid" in query) {
    const entity = ops.get(query.uid);
    return entity === undefined ? { kind: "uid_miss", uid: query.uid } : { kind: "uid_hit", entity };
  }
  const matches = ops.findByText(query.text);
  if (matches.length === 0) return { kind: "text_none", text: query.text };
  if (matches.length === 1) return { kind: "text_one", entity: matches[0]! };
  return { kind: "text_many", text: query.text, matches };
}

/**
 * Default ceiling on a `text_many` PICK: above it an enum is an unusable picker,
 * so the disambiguation prose is shown instead of an elicitation (ADR-0012).
 */
const PICK_CAP = 8;

/**
 * Resolve a `LookupOutcome` to the single entity to act on, OR the terminal
 * `CallToolResult` to return as-is — the shared narrow-or-terminate step every
 * uid-or-text tool runs. The happy arms (`uid_hit` / `text_one`) yield
 * `{ entity }`. Every non-happy arm leaves the SUCCESS channel as an
 * `errorResult` (isError, no `structuredContent`): `uid_miss` / `text_none`
 * return a not-found message carrying the `findWith` remediation hint — the
 * discovery verb that resolves the miss (ADR-0006) — so a schema-bearing caller
 * stays valid and the model never parses a "not found" as data.
 * `text_many` first offers a disambiguation PICK (ADR-0012) when the match
 * set fits under `cap`, proceeding with the chosen entity on accept; a decline,
 * an un-elicitable client, or an over-cap set fall back to an `isError`
 * disambiguation list the caller can re-query from. `describe` maps an entity to
 * the picker's opaque-UID value and its human label (also the bullet's label), so
 * the PICK and the wording stay identical across the lookup tools.
 */
export async function resolveOrPick<T>(
  server: ElicitationServer,
  outcome: LookupOutcome<T>,
  config: {
    readonly extra: ToolCallExtra;
    readonly entityNoun: string;
    readonly describe: (entity: T) => { readonly uid: string; readonly label: string };
    readonly findWith?: string;
    readonly cap?: number;
    readonly log?: Logger;
  },
): Promise<{ readonly entity: T } | { readonly result: ErrorResult }> {
  if (outcome.kind === "uid_hit" || outcome.kind === "text_one") return { entity: outcome.entity };

  // Every non-happy arm leaves the SUCCESS channel as an errorResult (isError, no
  // structuredContent), so a schema-bearing caller stays valid and the
  // model never parses a "not found" as data. `findWith` names the discovery verb
  // that resolves the miss (ADR-0006); the seam owns the sentence so the wording
  // stays uniform across tools.
  const findHint = config.findWith
    ? ` Use ${config.findWith} to find it.`
    : " Supply an exact UID, or look it up by name.";
  if (outcome.kind === "uid_miss") {
    return {
      result: errorResult(
        `No ${config.entityNoun} found with UID "${outcome.uid}" (it may not exist or was already deleted).${findHint}`,
      ),
    };
  }
  if (outcome.kind === "text_none") {
    return { result: errorResult(`No ${config.entityNoun}s found matching "${outcome.text}".${findHint}`) };
  }
  if (outcome.matches.length <= (config.cap ?? PICK_CAP)) {
    const picked = await pickOne(server, {
      extra: config.extra,
      message: `More than one ${config.entityNoun} matches "${outcome.text}". Which one did you mean?`,
      candidates: outcome.matches,
      describe: config.describe,
      ...(config.log ? { log: config.log } : {}),
    });
    if (picked !== "declined" && picked !== "unsupported") return { entity: picked.chosen };
  }
  const lines = outcome.matches
    .map((entity) => {
      const { uid, label } = config.describe(entity);
      return `- **${label}** (uid: \`${uid}\`)`;
    })
    .join("\n");
  return {
    result: errorResult(
      `Multiple ${config.entityNoun}s match "${outcome.text}":\n${lines}\n\nRe-invoke with a specific uid.`,
    ),
  };
}

/**
 * Render a `LookupOutcome` to a `CallToolResult` for non-schema read tools: a
 * resolved entity (including one chosen via the {@link resolveOrPick} PICK) renders
 * through `renderOne`; every not-found / disambiguation path returns the shared
 * `errorResult` (isError) with its remediation hint. `entityNoun` is the singular
 * noun; the plural is `entityNoun + "s"`.
 *
 * Schema-bearing reads use {@link resolveOrPick} directly so children are resolved
 * once and projected to both text and structured in a single expression, eliminating
 * the two-closure double-resolve that `renderStructured` would require.
 */
export async function formatLookupOutcome<T>(
  server: ElicitationServer,
  outcome: LookupOutcome<T>,
  config: {
    readonly extra: ToolCallExtra;
    readonly entityNoun: string;
    readonly describe: (entity: T) => { readonly uid: string; readonly label: string };
    readonly renderOne: (entity: T) => string;
    readonly findWith?: string;
    readonly cap?: number;
    readonly log?: Logger;
  },
): Promise<CallToolResult> {
  const resolved = await resolveOrPick(server, outcome, config);
  if (!("entity" in resolved)) return resolved.result;
  return toolResult(config.renderOne(resolved.entity));
}
