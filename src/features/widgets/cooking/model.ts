import type { CookRecipeStructured } from "../shared/server-types.js";

export type Ingredient = CookRecipeStructured["ingredients"][number];

/** A step, with its position in the recipe. */
export type Step = CookRecipeStructured["steps"][number] & { readonly index: number };

export type Recipe = Omit<CookRecipeStructured, "steps"> & { readonly steps: readonly Step[] };

/** The ingredients and prep steps that the user has checked or crossed out, by key. */
export interface Marks {
  readonly has: (key: string) => boolean;
  readonly toggle: (key: string) => void;
}

const wholeMinutes = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;

/** Removes duplicates, because the assistant can list the same ingredient twice in one step. */
const unique = <T>(items: readonly T[]): T[] => (Array.isArray(items) ? [...new Set<T>(items)] : []);

/** Reads the output of `cook_recipe`. Returns null when `data` is something else, or has no steps. */
export function parseRecipe(data: Record<string, unknown> | undefined): Recipe | null {
  if (
    typeof data?.["recipe_uid"] !== "string" ||
    !Array.isArray(data["steps"]) ||
    data["steps"].length === 0 ||
    !Array.isArray(data["ingredients"])
  ) {
    return null;
  }

  // Give the nested fields defaults, because reading a missing one throws. The other fields are used
  // without validation.
  const recipe = data as unknown as CookRecipeStructured;
  const prep = recipe.prep as Partial<CookRecipeStructured["prep"]> | undefined;
  return {
    ...recipe,
    prep: { activeMin: wholeMinutes(prep?.activeMin), passiveWaitMin: wholeMinutes(prep?.passiveWaitMin) },
    steps: recipe.steps.map((step, index) => ({
      ...step,
      index,
      ingredientRefs: unique(step.ingredientRefs),
      usesIntermediate: unique(step.usesIntermediate),
    })),
  };
}

export const stepsIn = (recipe: Recipe, phase: Step["phase"]): readonly Step[] =>
  recipe.steps.filter((step) => step.phase === phase);

/**
 * Returns the number of the done screen, which is the last screen in the Cook tab. Screen 0 is the
 * prep screen, and each cook-phase step has the next number.
 */
export const doneScreen = (recipe: Recipe): number => stepsIn(recipe, "cook").length + 1;

/** Returns the step that produces `name`, for example "lemon sauce". */
export const producerOf = (recipe: Recipe, name: string): Step | undefined =>
  recipe.steps.find((step) => step.produces === name);

/** Returns the number of the Cook screen that shows `step`. The prep screen shows every prep-phase step. */
export const screenOf = (recipe: Recipe, step: Step): number =>
  step.phase === "prep" ? 0 : stepsIn(recipe, "cook").indexOf(step) + 1;

/** Formats whole minutes, for example "45 min", "1 hr", or "1 hr 30 min". */
export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} hr${rest === 0 ? "" : ` ${rest} min`}`;
}

/** Reads the names from the output of `list_meal_types`. Returns null when there aren't any. */
export function parseMealTypes(data: Record<string, unknown> | undefined): readonly string[] | null {
  const items: unknown = data?.["items"];
  if (!Array.isArray(items)) return null;
  const names = items
    .map((item: { name?: unknown } | null) => item?.name)
    .filter((name): name is string => typeof name === "string" && name !== "");
  return names.length === 0 ? null : names;
}

/**
 * Returns the user's choice if the list still has it. Otherwise returns "Dinner", or the first name
 * if the list doesn't include "Dinner".
 */
export function selectedMealType(names: readonly string[], chosen: string | null): string {
  if (chosen !== null && names.includes(chosen)) return chosen;
  return names.includes("Dinner") ? "Dinner" : (names[0] ?? "Dinner");
}
