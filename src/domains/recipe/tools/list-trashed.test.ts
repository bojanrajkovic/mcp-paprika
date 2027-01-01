import { describe, expect } from "vitest";

import { makeRecipe } from "../../../../test/domains/recipe/__fixtures__/recipes.js";
import { kernelTest } from "../../../../test/support/kernel-harness.js";

const it = kernelTest("recipe");

describe("list_trashed_recipes tool", () => {
  it("lists only trashed recipes, sorted by name", async ({ kh }) => {
    const soup = makeRecipe({ name: "Soup", inTrash: true });
    const bread = makeRecipe({ name: "Bread", inTrash: true });
    kh.seed({ recipes: [soup, makeRecipe({ name: "Cake" }), bread] });

    expect(await kh.callToolJson("list_trashed_recipes", {})).toEqual({
      items: [
        { uid: bread.uid, name: "Bread" },
        { uid: soup.uid, name: "Soup" },
      ],
    });
  });

  it("returns an empty list when the trash is empty", async ({ kh }) => {
    kh.seed({ recipes: [makeRecipe()] });

    expect(await kh.callToolJson("list_trashed_recipes", {})).toEqual({ items: [] });
  });
});
