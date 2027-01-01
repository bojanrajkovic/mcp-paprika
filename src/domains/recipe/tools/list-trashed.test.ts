import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeRecipe } from "../../../../test/domains/recipe/__fixtures__/recipes.js";
import { useKernelHarness } from "../../../../test/support/kernel-harness.js";

describe("list_trashed_recipes tool", () => {
  const kh = useKernelHarness("recipe");
  beforeEach(kh.setup);
  afterEach(kh.teardown);

  it("lists only trashed recipes, sorted by name", async () => {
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

  it("returns an empty list when the trash is empty", async () => {
    kh.seed({ recipes: [makeRecipe()] });

    expect(await kh.callToolJson("list_trashed_recipes", {})).toEqual({ items: [] });
  });
});
