import type { MenuItemRow, MenuReadStructured, RecipeRow } from "../shared/server-types.js";

export type MenuItem = Pick<MenuItemRow, "uid" | "name" | "typeName" | "recipeUid"> & {
  readonly day: number;
  readonly recipe: Pick<RecipeRow, "rating" | "prepTime" | "cookTime" | "totalTime" | "photoResourceUri"> | null;
};

export type Menu = Pick<MenuReadStructured, "name" | "days" | "notes"> & { readonly items: readonly MenuItem[] };

/** Consecutive days shown under one heading. `from` and `to` differ only for a run of empty days. */
export interface MenuSection {
  readonly from: number;
  readonly to: number;
  readonly items: readonly MenuItem[];
}

/** Returns the menu from a `read_menu` result, or null when the result isn't a menu. */
export function parseMenu(data: Record<string, unknown> | undefined): Menu | null {
  if (typeof data?.["name"] !== "string" || typeof data["days"] !== "number" || !Array.isArray(data["items"])) {
    return null;
  }
  // The shape matches, so trust the remaining fields.
  const { name, days, notes, items } = data as unknown as MenuReadStructured;
  return { name, notes, days: wholeDay(days, 0), items: items.map(toItem) };
}

function toItem({ uid, name, typeName, recipeUid, day, recipe }: MenuItemRow): MenuItem {
  // An item without a day shows on day 1. `?? null` covers a host that drops null fields.
  return { uid, name, typeName, recipeUid, day: wholeDay(day ?? 1, 1), recipe: recipe ?? null };
}

/** Rounds `day` down to a whole number that's at least `min`. NaN and infinity become `min`. */
const wholeDay = (day: number, min: number): number => (Number.isFinite(day) ? Math.max(min, Math.trunc(day)) : min);

/** Returns the number of days to show, which includes the day of an item past the menu's last day. */
export const daySpan = (menu: Menu): number => Math.max(menu.days, ...menu.items.map((item) => item.day));

/**
 * Groups the menu's items by day, in the server's order. Consecutive empty days merge into one
 * section, so a sparse 30-day menu doesn't repeat "No meals planned" for every day.
 */
export function menuSections(menu: Menu): readonly MenuSection[] {
  const byDay = new Map<number, MenuItem[]>();
  for (const item of menu.items) byDay.set(item.day, [...(byDay.get(item.day) ?? []), item]);

  const sections: MenuSection[] = [];
  for (let day = 1; day <= daySpan(menu); day += 1) {
    const items = byDay.get(day) ?? [];
    const last = sections.at(-1);
    if (items.length === 0 && last?.items.length === 0) sections[sections.length - 1] = { ...last, to: day };
    else sections.push({ from: day, to: day, items });
  }
  return sections;
}
