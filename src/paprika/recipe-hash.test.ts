import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import type { Recipe } from "../domains/recipe/types.js";

import { RECIPE_HASH_FIXTURES } from "../../test/paprika/__fixtures__/recipe-hashes.js";
import { RecipeSchema, RecipeStoredSchema } from "../domains/recipe/types.js";
import { computeRecipeHash } from "./recipe-hash.js";

const parse = (raw: Record<string, unknown>): Recipe => RecipeStoredSchema.parse(raw);

describe("computeRecipeHash", () => {
  // Each fixture's expectedHash is the authoritative output of the shipped
  // Paprika.framework's Recipe.hashValues + SHA-256, captured over an in-memory
  // Core Data recipe (#167). Matching all of them pins the NSJSON / slash-escape /
  // category-sort / empty-vs-null replication to real framework behavior.
  describe("framework ground-truth parity", () => {
    for (const fixture of RECIPE_HASH_FIXTURES) {
      it(`reproduces the framework hash for "${fixture.name}"`, () => {
        expect(computeRecipeHash(parse(fixture.recipe))).toBe(fixture.expectedHash);
      });
    }
  });

  it("matches the hashes that the Paprika app sent when it created, edited, and trashed a recipe", () => {
    const har = JSON.parse(
      readFileSync(new URL("../../docs/wire-captures/writes.har.json", import.meta.url), "utf8"),
    ) as { log: { entries: Array<{ request: { method: string; url: string; postData?: { text: string } } }> } };
    const writes = har.log.entries
      .filter(({ request }) => request.method === "POST" && request.url.includes("/sync/recipe/"))
      // The write that uploads a photo is an array: the recipe, then the photo's bytes.
      .map(({ request }) => [JSON.parse(request.postData!.text)].flat()[0] as Record<string, unknown>)
      // A permanent delete repeats the stored hash, so there's nothing to compute.
      .filter((write) => write["deleted"] !== true);

    let previous = "";
    for (const write of writes) {
      const recipe = RecipeSchema.parse({ photo_url: null, on_grocery_list: false, ...write });
      expect(computeRecipeHash({ ...recipe, hash: previous })).toBe(recipe.hash);
      previous = recipe.hash;
    }
    expect(writes.map((write) => write["in_trash"])).toEqual([false, false, false, false, true]);
  });

  const base = (): Recipe =>
    parse({
      uid: "RECIPE-UID",
      hash: "",
      name: "Test",
      categories: [],
      ingredients: "x",
      directions: "y",
      description: null,
      notes: null,
      prepTime: null,
      cookTime: null,
      totalTime: null,
      servings: null,
      difficulty: null,
      rating: 0,
      created: "2024-03-14 05:26:53",
      imageUrl: "",
      photo: null,
      photoHash: null,
      photoLarge: null,
      photoUrl: null,
      source: null,
      sourceUrl: null,
      onFavorites: false,
      inTrash: false,
      isPinned: false,
      onGroceryList: false,
      scale: null,
      nutritionalInfo: null,
      deleted: false,
    });

  it("is a 64-char uppercase hex digest", () => {
    expect(computeRecipeHash(base())).toMatch(/^[0-9A-F]{64}$/);
  });

  it("is independent of category insertion order (canonicalized by sort)", () => {
    const cats = ["F3830F75-CAT", "81ED2F6A-CAT", "8adefad1-cat", "Zebra-CAT", "apple-cat"];
    const forward = computeRecipeHash(parse({ ...base(), categories: cats }));
    const reversed = computeRecipeHash(parse({ ...base(), categories: [...cats].reverse() }));
    expect(forward).toBe(reversed);
  });

  it("returns a new hash for a restored recipe that an older version of this server trashed", () => {
    // Older versions left the trash state out of the hash, so a recipe had the same hash
    // before and after a restore.
    const trashed = { ...base(), hash: computeRecipeHash(base()), inTrash: true };
    expect(computeRecipeHash({ ...trashed, inTrash: false })).not.toBe(trashed.hash);
  });

  it("distinguishes null from empty-string for nullable fields (no coercion)", () => {
    const nullScale = computeRecipeHash({ ...base(), scale: null });
    const emptyScale = computeRecipeHash({ ...base(), scale: "" });
    expect(nullScale).not.toBe(emptyScale);
  });

  it("changes when a hashed content field changes", () => {
    expect(computeRecipeHash(base())).not.toBe(computeRecipeHash({ ...base(), name: "Different" }));
  });
});
