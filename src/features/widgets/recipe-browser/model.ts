import type { BrowseContext, RecipeRow } from "../shared/server-types.js";

export type Recipe = Pick<
  RecipeRow,
  "uid" | "name" | "categories" | "rating" | "prepTime" | "cookTime" | "totalTime" | "servings" | "photoResourceUri"
>;

export type Browse = Pick<BrowseContext, "source"> & {
  readonly query: string | null;
  readonly recipes: readonly Recipe[];
};

/** Parses a list, search, or discover result. Returns null for any other payload. */
export function parseBrowse(data: Record<string, unknown> | undefined): Browse | null {
  const context = data?.["context"] as Partial<BrowseContext> | null | undefined;
  const items = data?.["items"];
  const source = context?.source;
  if ((source !== "list" && source !== "search" && source !== "discover") || !Array.isArray(items)) return null;

  // The payload has the expected shape, so use the recipes as they are. `refine` reads
  // `categories`, so replace a missing one with an empty array.
  const recipes = (items as Recipe[]).map((recipe) =>
    Array.isArray(recipe.categories) ? recipe : { ...recipe, categories: [] },
  );
  return { source, recipes, query: context?.query || null };
}

/**
 * Returns the recipe's first category. Its row shows this category, and the category buttons filter
 * by it.
 */
export const primaryCategory = (recipe: Recipe): string | null => recipe.categories[0] || null;

export const primaryCategories = (recipes: readonly Recipe[]): readonly string[] => [
  ...new Set(recipes.map(primaryCategory).filter((category) => category !== null)),
];

export interface Refinement {
  /** If null, `refine` includes every category. */
  readonly category: string | null;
  readonly search: string;
  readonly sort: "name" | "rating";
}

/**
 * Filters the recipes, and sorts a library list by name or rating. Search and discover results stay
 * in the server's relevance order.
 */
export function refine({ source, recipes }: Browse, { category, search, sort }: Refinement): readonly Recipe[] {
  const text = search.trim().toLowerCase();
  const matches = recipes.filter(
    (recipe) =>
      (category === null || primaryCategory(recipe) === category) &&
      [recipe.name, ...recipe.categories].some((value) => value.toLowerCase().includes(text)),
  );
  if (source !== "list") return matches;

  const byName = (a: Recipe, b: Recipe): number => a.name.localeCompare(b.name);
  return matches.sort(sort === "name" ? byName : (a, b) => b.rating - a.rating || byName(a, b));
}
