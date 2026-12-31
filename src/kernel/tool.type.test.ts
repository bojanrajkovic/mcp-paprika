/**
 * Compile-time (type-level) contract for {@link defineTool}'s schema-bearing handler
 * constraint.
 *
 * `tool.e2e.test.ts` pins the RUNTIME half — the SDK's `validateToolOutput` rejecting a
 * non-error result with no `structuredContent` over the real transport. This file pins the
 * COMPILE-TIME half: once a tool declares an `outputSchema` (so `O` is a concrete record
 * type), the handler's return type is `TypedCallToolResult<O>`, which makes returning a
 * bare `toolResult(text)` a type error. The `@ts-expect-error` markers below FAIL the build
 * if that enforcement ever regresses: an unused/ineffective `@ts-expect-error` is itself a
 * compile error, so `pnpm typecheck` (the real gate — this file sits under
 * `tsconfig.test.json`'s include) breaks the moment the guard stops catching one of these.
 * The `.test.ts` suffix also lets vitest collect the module so it is part of the normal run;
 * the single `it` has no runtime assertions because the contract is entirely compile-time.
 */

import { describe, it } from "vitest";
import { z } from "zod";

import type { DomainCtx } from "./registry.js";

import { toolResult } from "../shared/tools.js";
import { defineTool } from "./tool.js";

const outputSchema = z.object({ echoed: z.string() });

describe("defineTool — schema-bearing handler return-type guard (compile-time)", () => {
  it("is enforced at the type level (no runtime body)", () => {
    // POSITIVE: a schema-bearing handler that returns a success result carrying
    // structuredContent: O compiles cleanly.
    defineTool(
      {
        name: "ok_structured",
        title: "OK (structured)",
        description: "Returns a structured payload — satisfies TypedCallToolResult<O>.",
        annotations: { readOnlyHint: true },
        inputSchema: { query: z.string() },
        outputSchema,
      },
      (_ctx: DomainCtx<unknown, never>) => (args) => toolResult(`echo:${args.query}`, { echoed: args.query }),
    );

    // NEGATIVE: a schema-bearing handler that returns a bare toolResult(text) — no
    // structured payload — must NOT compile (the success branch lacks structuredContent: O).
    defineTool(
      {
        name: "bad_bare_text",
        title: "Bad (bare text)",
        description: "Returns bare toolResult(text) under a declared outputSchema — a type error.",
        annotations: { readOnlyHint: true },
        inputSchema: { query: z.string() },
        outputSchema,
      },
      // @ts-expect-error a schema-bearing handler may not return a structuredContent-less result
      (_ctx: DomainCtx<unknown, never>) => (args) => toolResult(`echo:${args.query}`),
    );

    // UNIONS: `outputSchema` is a non-distributive conditional, so a union output keeps a
    // union schema. A distributive one turned `ZodType<A | B>` into `ZodType<A> | ZodType<B>`,
    // which no union schema satisfies, so a tool couldn't declare a union output at all.
    const armA = z.object({ kind: z.literal("a"), a: z.string() });
    const armB = z.object({ kind: z.literal("b"), b: z.number() });

    // POSITIVE: a union schema accepts a handler returning either arm.
    defineTool(
      {
        name: "ok_union",
        title: "OK (union)",
        description: "Declares a union outputSchema and returns its second arm.",
        annotations: { readOnlyHint: true },
        inputSchema: {},
        outputSchema: z.union([armA, armB]),
      },
      (_ctx: DomainCtx<unknown, never>) => () => toolResult("b", { kind: "b" as const, b: 1 }),
    );

    // NEGATIVE: a single-arm schema rejects a handler returning the other arm. `O` is
    // inferred from the schema, so the handler is held to that arm alone.
    defineTool(
      {
        name: "bad_other_arm",
        title: "Bad (other arm)",
        description: "Declares one arm and returns the other, a type error.",
        annotations: { readOnlyHint: true },
        inputSchema: {},
        outputSchema: armA,
      },
      // @ts-expect-error the handler returns arm B under a schema that only produces arm A
      (_ctx: DomainCtx<unknown, never>) => () => toolResult("b", { kind: "b" as const, b: 1 }),
    );
  });
});
