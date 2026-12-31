/**
 * The server's structured-output types that the widgets use. If you rename a server output field, every
 * widget that uses it fails to compile.
 *
 * Re-export with `export type` only (ADR-0016). The build then erases this module, so the widget bundles
 * don't include zod, the kernel, or other server code.
 *
 * Re-export only from files that import nothing but zod and the branded-ID files. The tool files
 * (`cook.ts`, `search.ts`, the recipe and pantry `list.ts`) import the kernel, and
 * `meal/tools/helpers.ts` imports the catalog. Re-exporting from them would add Node-typed server code to
 * the widget typecheck, which uses the DOM lib and would fail. Their output schemas are in
 * `recipe-helpers.ts`, `pantry-helpers.ts`, and `meal-schema.ts` instead.
 *
 * These types don't validate anything. The widgets check a payload's shape and the arrays that they
 * loop over, and trust the rest. A malicious host already controls the iframe, so validating every field
 * wouldn't stop it.
 */

export type {
  BrowseContext,
  CookRecipeStructured,
  RecipeListStructured,
  RecipeReadStructured,
  RecipeRow,
  RecipeSearchStructured,
} from "../../../domains/recipe/recipe-helpers.js";

export type { GroceryItemRow, GroceryListReadStructured } from "../../../domains/grocery/grocery-helpers.js";

export type { MenuItemRow, MenuReadStructured } from "../../../domains/menu/menu-helpers.js";

export type { PantryItemRow, PantryListStructured } from "../../../domains/pantry/pantry-helpers.js";

export type { MealRow, MealTypeRef, MealWeekStructured } from "../../../domains/meal/meal-schema.js";
