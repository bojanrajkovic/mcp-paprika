import { describe, expect, it } from "vitest";

import type { RecipeRow } from "../shared/server-types.js";

import { parseBrowse, primaryCategories, type Recipe, refine } from "./model.js";

const recipe = (name: string, over: Partial<Recipe> = {}): Recipe => ({
  uid: name as RecipeRow["uid"],
  name,
  categories: ["Dinner"],
  rating: 0,
  prepTime: null,
  cookTime: null,
  totalTime: null,
  servings: null,
  photoResourceUri: null,
  ...over,
});

const names = (recipes: readonly Recipe[]) => recipes.map((r) => r.name);

describe("parseBrowse", () => {
  it("reads the source, query, and recipes", () => {
    const items = [recipe("Tacos")];
    expect(parseBrowse({ context: { source: "search", query: "taco" }, items })).toEqual({
      source: "search",
      query: "taco",
      recipes: items,
    });
  });

  it("parses an empty query as null and missing categories as an empty array", () => {
    const { categories: _, ...uncategorized } = recipe("Tacos");
    const browse = parseBrowse({ context: { source: "list", query: "" }, items: [uncategorized] });
    expect(browse?.query).toBeNull();
    expect(browse?.recipes[0]?.categories).toEqual([]);
  });

  it.each([
    ["no data", undefined],
    ["a null context", { context: null, items: [] }],
    ["an unknown source", { context: { source: "menu" }, items: [] }],
    ["no items", { context: { source: "list" } }],
  ])("returns null for %s", (_label, data) => {
    expect(parseBrowse(data)).toBeNull();
  });
});

describe("primaryCategories", () => {
  it("lists each distinct first category once, in recipe order", () => {
    const recipes = [
      recipe("a", { categories: ["Soup", "Winter"] }),
      recipe("b", { categories: [] }),
      recipe("c", { categories: ["Dinner"] }),
      recipe("d", { categories: ["Soup"] }),
    ];
    expect(primaryCategories(recipes)).toEqual(["Soup", "Dinner"]);
  });
});

describe("refine", () => {
  const recipes = [
    recipe("Chili", { rating: 5, categories: ["Dinner", "Spicy"] }),
    recipe("apple pie", { rating: 3, categories: ["Dessert"] }),
    recipe("Bread", { rating: 5, categories: ["Baking"] }),
  ];
  const all = { category: null, search: "", sort: "name" } as const;
  const list = { source: "list", query: null, recipes } as const;

  it("sorts a library list by name, or by rating and then name", () => {
    expect(names(refine(list, all))).toEqual(["apple pie", "Bread", "Chili"]);
    expect(names(refine(list, { ...all, sort: "rating" }))).toEqual(["Bread", "Chili", "apple pie"]);
    expect(recipes[0]?.name).toBe("Chili");
  });

  it.each(["search", "discover"] as const)("keeps the server's order for %s results", (source) => {
    expect(names(refine({ ...list, source }, { ...all, sort: "rating" }))).toEqual(["Chili", "apple pie", "Bread"]);
  });

  it("matches search text against a recipe's name and all of its categories", () => {
    expect(names(refine(list, { ...all, search: " BREAD " }))).toEqual(["Bread"]);
    expect(names(refine(list, { ...all, search: "spicy" }))).toEqual(["Chili"]);
  });

  it("filters by a recipe's first category", () => {
    expect(names(refine(list, { ...all, category: "Dessert" }))).toEqual(["apple pie"]);
    expect(refine(list, { ...all, category: "Spicy" })).toEqual([]);
  });
});
