import { z } from "zod";

import type { MealType } from "../meal-type/types.js";
import type { RecipeUid } from "../recipe/ids.js";
import type { RecipeRow } from "../recipe/recipe-helpers.js";
import type { Recipe } from "../recipe/types.js";
import type { MenuItem } from "./menu-item/types.js";
import type { Menu } from "./types.js";

import { integer } from "../../shared/tools.js";
import { MealTypeUidSchema } from "../meal-type/ids.js";
import { RecipeUidSchema } from "../recipe/ids.js";
import { recipeRowSchema } from "../recipe/recipe-helpers.js";
import { MenuItemUidSchema, MenuUidSchema } from "./ids.js";

/**
 * The structured-output row for one menu item (ADR-0019, R1, B1/#321) — the
 * machine-readable counterpart to the day-by-day text, and the C3 meal-plan board
 * feed (#335). `uid` drives `update_menu_item` / `delete_menu_item`; `recipeUid` chains
 * to `read_recipe` (null for a freeform item); `typeUid` is the raw FK and `typeName`
 * its resolved label (null when the type is dangling — the raw+resolved split A3 uses).
 *
 * `recipe` is the per-item recipe metadata denormalized from the recipe store at read
 * time (rating, times, cover-photo URI — the same `recipeRowSchema` recipe-browse rows
 * carry), letting the menu widget render rich rows. It is null for a freeform item
 * (`recipeUid: null`) AND for a dangling link (a `recipeUid` whose recipe is gone from
 * the local store) — both degrade the row to name-only.
 */
export const menuItemRowSchema = z.object({
  uid: MenuItemUidSchema,
  day: integer({ min: 0 }).nullable().describe("1-indexed day, or null when the item has no day set."),
  name: z.string(),
  typeUid: MealTypeUidSchema.nullable(),
  typeName: z.string().nullable().describe("Resolved meal-type name, or null when the type is dangling/unknown."),
  recipeUid: RecipeUidSchema.nullable(),
  recipe: recipeRowSchema
    .nullable()
    .describe("Per-recipe metadata for rich rows, or null for a freeform/dangling item."),
});

export type MenuItemRow = z.infer<typeof menuItemRowSchema>;

/** The slice of recipe's contract {@link resolveRecipeRows} needs (`ctx.deps.recipe` satisfies it). */
interface RecipeRowSource {
  get(uid: RecipeUid): Recipe | undefined;
  toRows(recipes: ReadonlyArray<Recipe>): ReadonlyArray<RecipeRow>;
}

/**
 * Denormalize the per-recipe metadata rows for a set of menu items, keyed by `RecipeUid`
 * — the input every menu tool that emits {@link menuReadOutputSchema} feeds into
 * {@link menuItemsToRows} / {@link menuToReadStructured} so the rich widget rows carry
 * each recipe's rating/time/cover photo. Resolves only the distinct linked recipes
 * present in the local store; a freeform item (no `recipeUid`) or a dangling link (a uid
 * the store no longer has) contributes nothing, so its row resolves to `recipe: null`.
 */
export function resolveRecipeRows(
  items: ReadonlyArray<Readonly<MenuItem>>,
  recipes: RecipeRowSource,
): Map<RecipeUid, RecipeRow> {
  const linkedUids = [...new Set(items.map((i) => i.recipeUid).filter((u): u is RecipeUid => u !== null))];
  const present = linkedUids.map((uid) => recipes.get(uid)).filter((r): r is Recipe => r !== undefined);
  return new Map(recipes.toRows(present).map((row) => [row.uid, row]));
}

/** The structured-output payload for `read_menu` / `create_menu` (one shape per entity). */
export const menuReadOutputSchema = z.object({
  uid: MenuUidSchema,
  name: z.string(),
  days: integer({ min: 0 }),
  notes: z.string(),
  items: z.array(menuItemRowSchema),
});

export type MenuReadStructured = z.infer<typeof menuReadOutputSchema>;

/**
 * Map menu items into {@link MenuItemRow}s, resolving each type's name through the
 * meal-type catalog. A dangling or null `typeUid` resolves to `typeName: null`.
 *
 * `recipeRowsByUid` carries the denormalized recipe metadata the caller resolved from
 * the recipe store (keyed by `RecipeUid`); a freeform item or a dangling link (a uid
 * absent from the map) resolves to `recipe: null`.
 */
export function menuItemsToRows(
  items: ReadonlyArray<Readonly<MenuItem>>,
  mealTypes: ReadonlyArray<Readonly<MealType>>,
  recipeRowsByUid: ReadonlyMap<RecipeUid, RecipeRow>,
): Array<MenuItemRow> {
  const UNKNOWN_ORDER = Number.MAX_SAFE_INTEGER;
  const nameByTypeUid = new Map<string, string>();
  const orderByTypeUid = new Map<string, number>();
  for (const mt of mealTypes) {
    nameByTypeUid.set(mt.uid, mt.name);
    orderByTypeUid.set(mt.uid, mt.orderFlag);
  }
  // Emit rows in display order — day ascending, then within a day by meal-type
  // orderFlag (unknown/dangling types last), then item orderFlag — so a widget
  // rendering from structuredContent.items renders in a stable display order
  // (the store can hand us items in insertion/sync order, not display order).
  // Items with no day sort after every dated item.
  const ordered = [...items].sort((a, b) => {
    const dayA = a.day ?? UNKNOWN_ORDER;
    const dayB = b.day ?? UNKNOWN_ORDER;
    if (dayA !== dayB) return dayA - dayB;
    const orderA = (a.typeUid !== null ? orderByTypeUid.get(a.typeUid) : undefined) ?? UNKNOWN_ORDER;
    const orderB = (b.typeUid !== null ? orderByTypeUid.get(b.typeUid) : undefined) ?? UNKNOWN_ORDER;
    if (orderA !== orderB) return orderA - orderB;
    return a.orderFlag - b.orderFlag;
  });
  return ordered.map((item) => ({
    uid: item.uid,
    day: item.day,
    name: item.name,
    typeUid: item.typeUid,
    typeName: (item.typeUid !== null ? nameByTypeUid.get(item.typeUid) : undefined) ?? null,
    recipeUid: item.recipeUid,
    // A freeform item (recipeUid null) or a dangling link (uid not in the map) is name-only.
    recipe: item.recipeUid !== null ? (recipeRowsByUid.get(item.recipeUid) ?? null) : null,
  }));
}

/**
 * The menu's effective day span. `menu.days` is null for some menus on the live
 * sync API; fall back to the highest day any of its items uses (0 for none), so
 * a reader still sees every dated item.
 */
export function menuDaySpan(menu: Readonly<Menu>, items: ReadonlyArray<Readonly<MenuItem>>): number {
  return menu.days ?? items.reduce((max, item) => Math.max(max, item.day ?? 0), 0);
}

/** Map a `Menu` plus its items into the structured read payload. */
export function menuToReadStructured(
  menu: Readonly<Menu>,
  items: ReadonlyArray<Readonly<MenuItem>>,
  mealTypes: ReadonlyArray<Readonly<MealType>>,
  recipeRowsByUid: ReadonlyMap<RecipeUid, RecipeRow>,
): MenuReadStructured {
  return {
    uid: menu.uid,
    name: menu.name,
    days: menuDaySpan(menu, items),
    notes: menu.notes,
    items: menuItemsToRows(items, mealTypes, recipeRowsByUid),
  };
}
