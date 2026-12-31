import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { errAsync, okAsync } from "neverthrow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CategoryUid, RecipeUid } from "./ids.js";
import type { RecipeState, RecipeWrites } from "./module.js";

import { makeCategory, makeRecipe } from "../../../test/domains/recipe/__fixtures__/recipes.js";
import { useKernelHarness } from "../../../test/support/kernel-harness.js";

/**
 * Tests the recipe domain's save functions (`commitRecipe` and `commitCategoryUpsert`)
 * once, instead of in each tool's tests. They cover a failed disk write and the index
 * events that keep `discover_recipes` up to date (#177).
 */
describe("recipe commit chokepoints", () => {
  const kh = useKernelHarness<RecipeState, RecipeWrites>("recipe");
  beforeEach(kh.setup);
  afterEach(kh.teardown);

  describe("when the disk write fails", () => {
    it("keeps the first edit, so a second edit doesn't undo it in Paprika", async () => {
      const recipe = makeRecipe({ uid: "r-1" as RecipeUid, rating: 0, notes: "old notes" });
      kh.seed({ recipes: [recipe] });
      const state = kh.state();
      const saveRecipe = vi.mocked(kh.client().saveRecipe).mockImplementation((r) => okAsync(r));
      const flush = vi
        .spyOn(state.recipe.cache, "flush")
        .mockReturnValue(errAsync({ context: "flush", message: "disk full", cause: undefined }));

      await kh.callTool("rate_recipe", { uid: recipe.uid, rating: 5 });
      await kh.callTool("update_recipe", { uid: recipe.uid, notes: "new notes" });

      expect(saveRecipe.mock.lastCall?.[0]).toMatchObject({ rating: 5, notes: "new notes" });

      flush.mockRestore();
      (await state.recipe.cache.flush())._unsafeUnwrap();
      const file = await readFile(join(kh.infra().cacheDir, "recipes", `${recipe.uid}.json`), "utf-8");
      expect(JSON.parse(file)).toMatchObject({ rating: 5, notes: "new notes" });
    });

    it("keeps a recipe that was refreshed from Paprika", async () => {
      const recipe = makeRecipe({ uid: "r-1" as RecipeUid, name: "Old", hash: "h1" });
      kh.seed({ recipes: [recipe] });
      const state = kh.state();
      vi.spyOn(state.recipe.cache, "flush").mockReturnValue(
        errAsync({ context: "flush", message: "disk full", cause: undefined }),
      );

      await kh.writes().reconcileLocalRecipe({ ...recipe, name: "New", hash: "h2" });
      expect(state.recipe.store.get(recipe.uid)?.name).toBe("New");

      await kh.writes().reconcileLocalRecipeAbsent(recipe.uid);
      expect(state.recipe.store.get(recipe.uid)).toBeUndefined();
    });
  });

  describe("re-index seam emits (#177)", () => {
    it("commitRecipe emits recipe-changed for a live recipe", async () => {
      kh.seed({ recipes: [] });
      const writes = kh.writes();
      const emit = vi.spyOn(kh.infra().indexEvents, "emit");
      const saved = makeRecipe({ uid: "r-live" as RecipeUid, name: "Live", hash: "h" });

      await writes.commitRecipe(saved);

      expect(emit).toHaveBeenCalledWith({ type: "recipe-changed", recipes: [saved] });
    });

    it("commitRecipe emits recipe-removed for a trashed recipe", async () => {
      kh.seed({ recipes: [] });
      const writes = kh.writes();
      const emit = vi.spyOn(kh.infra().indexEvents, "emit");
      const trashed = makeRecipe({ uid: "r-trash" as RecipeUid, name: "Trashed", hash: "h", inTrash: true });

      await writes.commitRecipe(trashed);

      expect(emit).toHaveBeenCalledWith({ type: "recipe-removed", uids: [trashed.uid] });
    });

    it("commitCategoryUpsert emits category-changed (the rename re-embed path)", async () => {
      kh.seed({ categories: [] });
      const writes = kh.writes();
      const emit = vi.spyOn(kh.infra().indexEvents, "emit");
      const category = makeCategory({ uid: "c-rename" as CategoryUid, name: "Renamed" });

      await writes.commitCategoryUpsert(category);

      expect(emit).toHaveBeenCalledWith({ type: "category-changed", uids: [category.uid] });
    });
  });
});
