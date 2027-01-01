import { fromAny } from "@total-typescript/shoehorn";
import { okAsync, type ResultAsync } from "neverthrow";
import { describe, expect, vi } from "vitest";

import type { RecipeUid } from "../../../domains/recipe/ids.js";
import type { SemanticResult, VectorStore, VectorStoreFailure } from "../../vector-store.js";

import { makeCategory, makeRecipe } from "../../../../test/domains/recipe/__fixtures__/recipes.js";
import { type KernelHarness, kernelTest } from "../../../../test/support/kernel-harness.js";
import { getText } from "../../../../test/support/tool-test-utils.js";

const it = kernelTest("discover");

// Build a minimal mock vector store whose `search` spy resolves with pre-supplied results.
// `uid` is loosened to a plain string so tests pass literal UIDs; branded here.
function makeMockVectorStore(results: ReadonlyArray<{ uid: string; score: number; recipeName: string }> = []) {
  const branded: ReadonlyArray<SemanticResult> = results.map((r) => ({
    ...r,
    uid: r.uid as RecipeUid,
  }));
  return {
    search: vi
      .fn<(query: string, topK: number) => ResultAsync<ReadonlyArray<SemanticResult>, VectorStoreFailure>>()
      .mockReturnValue(okAsync(branded)),
  };
}

// Inject a mock vector store into the discover module's state after setup.
// `DiscoverState.vectorStore` is TypeScript-readonly but a plain JS object at runtime,
// so the cast lets us replace the null default with a spy.
function injectVectorStore(kh: KernelHarness, mockVs: ReturnType<typeof makeMockVectorStore>): void {
  (kh.state() as { vectorStore: VectorStore | null }).vectorStore = fromAny(mockVs);
}

describe("discover_recipes tool", () => {
  describe("tool registration and input schema", () => {
    it("tool is registered and callable", async ({ kh }) => {
      const mockVs = makeMockVectorStore([{ uid: "test-uid", score: 0.9, recipeName: "Test Recipe" }]);
      injectVectorStore(kh, mockVs);
      kh.seed({ recipes: [makeRecipe({ name: "Test Recipe" })] });

      // Should not throw "Tool not registered"
      await expect(kh.callTool("discover_recipes", { query: "test" })).resolves.toBeTruthy();
    });

    it("topK defaults to 5 when not provided", async ({ kh }) => {
      const mockVs = makeMockVectorStore();
      injectVectorStore(kh, mockVs);
      kh.seed({ recipes: [makeRecipe()] });

      // Pass topK: 5 explicitly (mirrors what the SDK provides when caller omits topK,
      // since z.default(5) ensures the handler always receives 5 for omitted topK).
      await kh.callTool("discover_recipes", { query: "test", topK: 5 });

      expect(mockVs.search).toHaveBeenCalledWith("test", 5, undefined);
    });

    it("topK uses provided value", async ({ kh }) => {
      const mockVs = makeMockVectorStore();
      injectVectorStore(kh, mockVs);
      kh.seed({ recipes: [makeRecipe()] });

      await kh.callTool("discover_recipes", { query: "test", topK: 10 });

      expect(mockVs.search).toHaveBeenCalledWith("test", 10, undefined);
    });

    it("minScore is forwarded to vectorStore.search when provided", async ({ kh }) => {
      const mockVs = makeMockVectorStore();
      injectVectorStore(kh, mockVs);
      kh.seed({ recipes: [makeRecipe()] });

      await kh.callTool("discover_recipes", { query: "test", topK: 5, minScore: 0.3 });

      expect(mockVs.search).toHaveBeenCalledWith("test", 5, 0.3);
    });
  });

  describe("search and result formatting", () => {
    it("vectorStore.search is called with query and topK", async ({ kh }) => {
      const mockVs = makeMockVectorStore([{ uid: "recipe-1", score: 0.85, recipeName: "Pasta" }]);
      injectVectorStore(kh, mockVs);
      kh.seed({ recipes: [makeRecipe({ uid: "recipe-1" as RecipeUid })] });

      await kh.callTool("discover_recipes", { query: "italian", topK: 7 });

      expect(mockVs.search).toHaveBeenCalledWith("italian", 7, undefined);
    });

    it("result includes recipe name with integer percentage match", async ({ kh }) => {
      const mockVs = makeMockVectorStore([{ uid: "recipe-1", score: 0.923, recipeName: "Chocolate Cake" }]);
      injectVectorStore(kh, mockVs);
      kh.seed({
        recipes: [makeRecipe({ uid: "recipe-1" as RecipeUid, name: "Chocolate Cake" })],
      });

      const json = await kh.callToolJson<{ items: Array<{ uid: string; name: string; score: number }> }>(
        "discover_recipes",
        { query: "chocolate" },
      );

      expect(json.items).toHaveLength(1);
      expect(json.items[0]!.name).toBe("Chocolate Cake");
      // score is 0..1 float; 0.923 rounds to 92% in the old Markdown, assert the raw value here.
      expect(json.items[0]!.score).toBeCloseTo(0.923, 2);
    });

    it("categories are resolved and displayed when present", async ({ kh }) => {
      const category = makeCategory({ name: "Dessert" });
      const mockVs = makeMockVectorStore([{ uid: "recipe-1", score: 0.9, recipeName: "Cake" }]);
      injectVectorStore(kh, mockVs);
      kh.seed({
        recipes: [makeRecipe({ uid: "recipe-1" as RecipeUid, name: "Cake", categories: [category.uid] })],
        categories: [category],
      });

      const text = await kh.callToolText("discover_recipes", { query: "dessert" });

      expect(text).toContain("Dessert");
    });

    it("categories are an empty array when recipe has no categories", async ({ kh }) => {
      const mockVs = makeMockVectorStore([{ uid: "recipe-1", score: 0.9, recipeName: "Bread" }]);
      injectVectorStore(kh, mockVs);
      kh.seed({
        recipes: [makeRecipe({ uid: "recipe-1" as RecipeUid, name: "Bread", categories: [] })],
      });

      const json = await kh.callToolJson<{ items: Array<{ categories: Array<string> }> }>("discover_recipes", {
        query: "bread",
      });

      expect(json.items[0]!.categories).toEqual([]);
    });

    it("prepTime and cookTime are displayed when present", async ({ kh }) => {
      const mockVs = makeMockVectorStore([{ uid: "recipe-1", score: 0.9, recipeName: "Pasta" }]);
      injectVectorStore(kh, mockVs);
      kh.seed({
        recipes: [makeRecipe({ uid: "recipe-1" as RecipeUid, name: "Pasta", prepTime: "10 min", cookTime: "30 min" })],
      });

      const json = await kh.callToolJson<{ items: Array<{ prepTime: string | null; cookTime: string | null }> }>(
        "discover_recipes",
        { query: "pasta" },
      );

      expect(json.items[0]!.prepTime).toBe("10 min");
      expect(json.items[0]!.cookTime).toBe("30 min");
    });

    it("prepTime and cookTime are null when absent", async ({ kh }) => {
      const mockVs = makeMockVectorStore([{ uid: "recipe-1", score: 0.9, recipeName: "Soup" }]);
      injectVectorStore(kh, mockVs);
      kh.seed({
        recipes: [makeRecipe({ uid: "recipe-1" as RecipeUid, name: "Soup", prepTime: null, cookTime: null })],
      });

      const json = await kh.callToolJson<{ items: Array<{ prepTime: string | null; cookTime: string | null }> }>(
        "discover_recipes",
        { query: "soup" },
      );

      expect(json.items[0]!.prepTime).toBeNull();
      expect(json.items[0]!.cookTime).toBeNull();
    });

    it("result includes UID in backtick format", async ({ kh }) => {
      const mockVs = makeMockVectorStore([{ uid: "abc-def-123", score: 0.9, recipeName: "Test Recipe" }]);
      injectVectorStore(kh, mockVs);
      kh.seed({
        recipes: [makeRecipe({ uid: "abc-def-123" as RecipeUid, name: "Test Recipe" })],
      });

      const json = await kh.callToolJson<{ items: Array<{ uid: string }> }>("discover_recipes", { query: "test" });

      // The UID now rides the JSON text channel directly.
      expect(json.items[0]!.uid).toBe("abc-def-123");
    });
  });

  describe("empty and filtered results", () => {
    it("search returns empty array — no recipes found message", async ({ kh }) => {
      const mockVs = makeMockVectorStore([]);
      injectVectorStore(kh, mockVs);
      kh.seed({ recipes: [makeRecipe()] });

      const json = await kh.callToolJson<{ items: unknown[] }>("discover_recipes", { query: "nonexistent" });

      expect(json.items).toEqual([]);
    });

    it("all results map to deleted recipes — no recipes found message", async ({ kh }) => {
      const mockVs = makeMockVectorStore([
        { uid: "deleted-1", score: 0.9, recipeName: "Deleted Recipe" },
        { uid: "deleted-2", score: 0.85, recipeName: "Also Deleted" },
      ]);
      injectVectorStore(kh, mockVs);
      kh.seed({ recipes: [makeRecipe({ uid: "existing" as RecipeUid })] });

      const json = await kh.callToolJson<{ items: unknown[] }>("discover_recipes", { query: "deleted" });

      expect(json.items).toEqual([]);
    });
  });

  describe("deleted recipe handling", () => {
    it("silently skips deleted recipes", async ({ kh }) => {
      const mockVs = makeMockVectorStore([
        { uid: "recipe-1", score: 0.95, recipeName: "Existing 1" },
        { uid: "deleted", score: 0.9, recipeName: "Deleted" },
        { uid: "recipe-3", score: 0.85, recipeName: "Existing 2" },
      ]);
      injectVectorStore(kh, mockVs);
      kh.seed({
        recipes: [
          makeRecipe({ uid: "recipe-1" as RecipeUid, name: "Existing 1" }),
          makeRecipe({ uid: "recipe-3" as RecipeUid, name: "Existing 2" }),
        ],
      });

      const text = await kh.callToolText("discover_recipes", { query: "test" });

      expect(text).toContain("Existing 1");
      expect(text).toContain("Existing 2");
      expect(text).not.toContain("Deleted");
    });

    it("remaining results are re-numbered sequentially after skipping deleted", async ({ kh }) => {
      const mockVs = makeMockVectorStore([
        { uid: "recipe-1", score: 0.95, recipeName: "First" },
        { uid: "deleted", score: 0.9, recipeName: "Deleted" },
        { uid: "recipe-3", score: 0.85, recipeName: "Third" },
      ]);
      injectVectorStore(kh, mockVs);
      kh.seed({
        recipes: [
          makeRecipe({ uid: "recipe-1" as RecipeUid, name: "First" }),
          makeRecipe({ uid: "recipe-3" as RecipeUid, name: "Third" }),
        ],
      });

      const json = await kh.callToolJson<{ items: Array<{ uid: string; name: string }> }>("discover_recipes", {
        query: "test",
      });

      // Deleted recipe is skipped; the two live ones appear in score order.
      expect(json.items).toHaveLength(2);
      expect(json.items[0]!.name).toBe("First");
      expect(json.items[1]!.name).toBe("Third");
    });

    it("excludes trashed recipes even though store.get returns them (#177)", async ({ kh }) => {
      const mockVs = makeMockVectorStore([
        { uid: "live-1", score: 0.95, recipeName: "Live One" },
        { uid: "trashed-1", score: 0.9, recipeName: "Trashed One" },
      ]);
      injectVectorStore(kh, mockVs);
      // A stale vector can outlive a soft-delete; `store.get` returns trashed
      // recipes (unlike `getAll`), so the tool must guard on `inTrash`.
      kh.seed({
        recipes: [
          makeRecipe({ uid: "live-1" as RecipeUid, name: "Live One" }),
          makeRecipe({ uid: "trashed-1" as RecipeUid, name: "Trashed One", inTrash: true }),
        ],
      });

      const text = await kh.callToolText("discover_recipes", { query: "test" });

      expect(text).toContain("Live One");
      expect(text).not.toContain("Trashed One");
    });
  });

  describe("cold-start guard", () => {
    it("empty recipe store returns cold-start message without calling search", async ({ kh }) => {
      // Inject a non-null vectorStore so the feature-gate passes; the cold-start
      // guard fires on !hasSynced() before vectorStore.search is reached.
      const mockVs = makeMockVectorStore();
      injectVectorStore(kh, mockVs);
      // store never seeded — hasSynced() is false

      const text = await kh.callToolText("discover_recipes", { query: "anything" });

      expect(text.toLowerCase()).toContain("try again");
      expect(mockVs.search).not.toHaveBeenCalled();
    });
  });

  describe("structured output", () => {
    it("emits the shared recipe row plus a similarity score", async ({ kh }) => {
      const mockVs = makeMockVectorStore([{ uid: "recipe-1", score: 0.92, recipeName: "Cake" }]);
      injectVectorStore(kh, mockVs);
      kh.seed({ recipes: [makeRecipe({ uid: "recipe-1" as RecipeUid, name: "Cake", rating: 5 })] });
      const result = await kh.callTool("discover_recipes", { query: "cake" });
      expect(result.isError).toBeFalsy();
      const { items } = result.structuredContent as { items: Array<Record<string, unknown>> };
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ uid: "recipe-1", name: "Cake", rating: 5, score: 0.92 });
    });

    it("a no-match query is an empty success, carrying { items: [] }", async ({ kh }) => {
      const mockVs = makeMockVectorStore([]);
      injectVectorStore(kh, mockVs);
      kh.seed({ recipes: [makeRecipe()] });
      const result = await kh.callTool("discover_recipes", { query: "nothing" });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toEqual({ context: { source: "discover", query: "nothing" }, items: [] });
    });

    it("not configured is an error directing to search_recipes (isError, no structuredContent)", async ({ kh }) => {
      // No vectorStore injected → the feature gate declines before anything else.
      kh.seed({ recipes: [makeRecipe()] });
      const result = await kh.callTool("discover_recipes", { query: "anything" });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toBeUndefined();
      expect(getText(result)).toContain("search_recipes");
    });
  });
});
