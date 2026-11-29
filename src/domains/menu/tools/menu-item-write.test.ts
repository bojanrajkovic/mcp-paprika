import { errAsync, okAsync } from "neverthrow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { MealTypeUid } from "../../meal-type/ids.js";
import type { RecipeUid } from "../../recipe/ids.js";
import type { MenuItemUid, MenuUid } from "../ids.js";
import type { MenuItem } from "../menu-item/types.js";
import type { MenuState } from "../module.js";
import type { Menu } from "../types.js";

import { makeMealType } from "../../../../test/domains/meal-type/__fixtures__/meal-types.js";
import { makeMenu, makeMenuItem } from "../../../../test/domains/menu/__fixtures__/menus.js";
import { makeRecipe } from "../../../../test/domains/recipe/__fixtures__/recipes.js";
import { useKernelHarness } from "../../../../test/support/kernel-harness.js";
import { getText } from "../../../../test/support/tool-test-utils.js";
import { updateMenuItemInputSchema } from "./menu-item-update.js";
import { addMenuItemsInputSchema } from "./menu-item-write.js";

const TACOS_UID = "recipe-tacos" as RecipeUid;
const SOUP_UID = "recipe-soup" as RecipeUid;

// Seed the common recipes + mealTypes used across most cases.
// opts.menus and opts.menuItems default to [] when provided; omit opts to leave
// menu/menuItem stores cold (for the "stores not loaded" guard test).
function seedBase(kh: ReturnType<typeof useKernelHarness>, opts?: { menus?: Menu[]; menuItems?: MenuItem[] }): void {
  kh.seed({
    recipes: [makeRecipe({ uid: TACOS_UID, name: "Tacos" }), makeRecipe({ uid: SOUP_UID, name: "Soup" })],
    mealTypes: [
      makeMealType({ uid: "breakfast-uid" as MealTypeUid, name: "Breakfast", orderFlag: 0, originalType: 0 }),
      makeMealType({ uid: "dinner-uid" as MealTypeUid, name: "Dinner", orderFlag: 2, originalType: 2 }),
    ],
    ...(opts !== undefined
      ? {
          menus: opts.menus ?? [],
          menuItems: opts.menuItems ?? [],
        }
      : {}),
  });
}

describe("add_menu_items tool", () => {
  const kh = useKernelHarness<MenuState>("menu");
  beforeEach(kh.setup);
  afterEach(kh.teardown);

  it("returns sync-not-ready message when stores not loaded", async () => {
    // Omit opts entirely → menus/menuItems stores stay cold
    seedBase(kh);
    const text = await kh.callToolText("add_menu_items", {
      menu: { uid: "m-1" },
      items: [{ recipe_uid: TACOS_UID, day: 1, type: { name: "Dinner" } }],
    });
    expect(text.toLowerCase()).toContain("not yet synced");
  });

  it("adds a batch of items and denormalizes the recipe name", async () => {
    const menu = makeMenu({ uid: "m-1" as MenuUid, name: "Holiday", days: 2 });
    seedBase(kh, { menus: [menu] });
    vi.mocked(kh.client().saveMenuItems).mockImplementation((items: ReadonlyArray<MenuItem>) => okAsync([...items]));

    const text = await kh.callToolText("add_menu_items", {
      menu: { uid: "m-1" },
      items: [
        { recipe_uid: TACOS_UID, day: 1, type: { name: "Dinner" } },
        { recipe_uid: SOUP_UID, day: 2, type: { builtin: 0 } },
      ],
    });

    expect(kh.client().saveMenus).not.toHaveBeenCalled(); // no auto-expand needed (days=2)
    expect(kh.client().saveMenuItems).toHaveBeenCalledOnce();
    const saved = vi.mocked(kh.client().saveMenuItems).mock.calls[0]![0] as MenuItem[];
    expect(saved).toHaveLength(2);
    expect(saved[0]!.name).toBe("Tacos");
    expect(saved[0]!.recipeUid).toBe(TACOS_UID);
    expect(saved[0]!.menuUid).toBe("m-1");
    expect(saved[0]!.typeUid).toBe("dinner-uid");
    expect(saved[0]!.uid).toMatch(/^[0-9A-F-]{36}$/);
    expect(saved[1]!.name).toBe("Soup");
    expect(saved[1]!.typeUid).toBe("breakfast-uid");
    expect(saved.every((i) => !i.deleted)).toBe(true);
    expect((JSON.parse(text) as { items: Array<unknown> }).items).toHaveLength(2);
    expect(kh.state().items.store.getByMenuUid("m-1" as MenuUid)).toHaveLength(2);
  });

  it("carries the new item rows + parent menuUid on the structured channel (B1/#321)", async () => {
    const menu = makeMenu({ uid: "m-1" as MenuUid, name: "Holiday", days: 2 });
    seedBase(kh, { menus: [menu] });
    vi.mocked(kh.client().saveMenuItems).mockImplementation((items: ReadonlyArray<MenuItem>) => okAsync([...items]));

    const result = await kh.callTool("add_menu_items", {
      menu: { uid: "m-1" },
      items: [
        { recipe_uid: TACOS_UID, day: 1, type: { name: "Dinner" } },
        { name: "Leftover Night", day: 2, type: { name: "Dinner" } },
      ],
    });

    expect(result.isError).toBeUndefined();
    const structured = result.structuredContent as {
      menuUid: string;
      items: ReadonlyArray<{ uid: string; name: string; recipeUid: string | null; typeName: string | null }>;
    };
    expect(structured.menuUid).toBe("m-1");
    expect(structured.items).toHaveLength(2);
    expect(structured.items[0]).toMatchObject({ name: "Tacos", recipeUid: TACOS_UID, typeName: "Dinner" });
    expect(structured.items[1]).toMatchObject({ name: "Leftover Night", recipeUid: null, typeName: "Dinner" });
    // Each new item carries a uid so the model can chain update_menu_item / delete_menu_item.
    expect(structured.items.every((i) => typeof i.uid === "string" && i.uid.length > 0)).toBe(true);
  });

  it("an invalid item (unknown recipe_uid) is an isError with no structuredContent (B1/#321)", async () => {
    const menu = makeMenu({ uid: "m-1" as MenuUid, name: "Holiday", days: 1 });
    seedBase(kh, { menus: [menu] });

    const result = await kh.callTool("add_menu_items", {
      menu: { uid: "m-1" },
      items: [{ recipe_uid: "recipe-ghost", day: 1, type: { name: "Dinner" } }],
    });

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
  });

  it("adds a freeform menuitem (name, no recipe_uid) materializing recipeUid null", async () => {
    const menu = makeMenu({ uid: "m-1" as MenuUid, name: "Holiday", days: 1 });
    seedBase(kh, { menus: [menu] });
    vi.mocked(kh.client().saveMenuItems).mockImplementation((items: ReadonlyArray<MenuItem>) => okAsync([...items]));

    const text = await kh.callToolText("add_menu_items", {
      menu: { uid: "m-1" },
      items: [{ name: "Leftover Surprise", day: 1, type: { name: "Dinner" } }],
    });

    expect(kh.client().saveMenuItems).toHaveBeenCalledOnce();
    const saved = vi.mocked(kh.client().saveMenuItems).mock.calls[0]![0] as MenuItem[];
    expect(saved).toHaveLength(1);
    expect(saved[0]!.recipeUid).toBe(null);
    expect(saved[0]!.name).toBe("Leftover Surprise");
    expect(saved[0]!.typeUid).toBe("dinner-uid");
    expect(saved[0]!.deleted).toBe(false);
    expect(text).toContain("Leftover Surprise");
  });

  it("mixes recipe-linked and freeform items in one batch", async () => {
    const menu = makeMenu({ uid: "m-1" as MenuUid, name: "Holiday", days: 1 });
    seedBase(kh, { menus: [menu] });
    vi.mocked(kh.client().saveMenuItems).mockImplementation((items: ReadonlyArray<MenuItem>) => okAsync([...items]));

    await kh.callTool("add_menu_items", {
      menu: { uid: "m-1" },
      items: [
        { recipe_uid: TACOS_UID, day: 1, type: { name: "Dinner" } },
        { name: "Leftovers", day: 1, type: { name: "Dinner" } },
      ],
    });

    const saved = vi.mocked(kh.client().saveMenuItems).mock.calls[0]![0] as MenuItem[];
    expect(saved[0]!.recipeUid).toBe(TACOS_UID);
    expect(saved[0]!.name).toBe("Tacos");
    expect(saved[1]!.recipeUid).toBe(null);
    expect(saved[1]!.name).toBe("Leftovers");
  });

  it("schema accepts recipe-only and freeform variants, rejects both-at-once", () => {
    const base = { menu: { uid: "m-1" } };
    expect(
      addMenuItemsInputSchema.safeParse({ ...base, items: [{ recipe_uid: "r", day: 1, type: { name: "Dinner" } }] })
        .success,
    ).toBe(true);
    expect(
      addMenuItemsInputSchema.safeParse({ ...base, items: [{ name: "Leftovers", day: 1, type: { name: "Dinner" } }] })
        .success,
    ).toBe(true);
    expect(
      addMenuItemsInputSchema.safeParse({
        ...base,
        items: [{ recipe_uid: "r", name: "Both", day: 1, type: { name: "Dinner" } }],
      }).success,
    ).toBe(false);
  });

  it("assigns menu-wide sequential order_flag, seeded from the existing menu max", async () => {
    const menu = makeMenu({ uid: "m-1" as MenuUid, name: "Plan", days: 1 });
    // Existing item holds the menu-wide max orderFlag 0 → new items start at 1.
    const existing = makeMenuItem({ uid: "mi-existing" as MenuItemUid, menuUid: "m-1", day: 1, orderFlag: 0 });
    seedBase(kh, { menus: [menu], menuItems: [existing] });
    vi.mocked(kh.client().saveMenuItems).mockImplementation((items: ReadonlyArray<MenuItem>) => okAsync([...items]));

    await kh.callTool("add_menu_items", {
      menu: { uid: "m-1" },
      items: [
        { recipe_uid: TACOS_UID, day: 1, type: { name: "Dinner" } },
        { recipe_uid: SOUP_UID, day: 1, type: { name: "Dinner" } },
      ],
    });

    const saved = vi.mocked(kh.client().saveMenuItems).mock.calls[0]![0] as MenuItem[];
    expect(saved.map((i) => i.orderFlag)).toEqual([1, 2]);
  });

  it("numbers order_flag menu-wide across days, not per-day (matches the wire capture)", async () => {
    const menu = makeMenu({ uid: "m-1" as MenuUid, name: "Plan", days: 3 });
    seedBase(kh, { menus: [menu] });
    vi.mocked(kh.client().saveMenuItems).mockImplementation((items: ReadonlyArray<MenuItem>) => okAsync([...items]));

    await kh.callTool("add_menu_items", {
      menu: { uid: "m-1" },
      items: [
        { recipe_uid: TACOS_UID, day: 1, type: { name: "Dinner" } },
        { recipe_uid: SOUP_UID, day: 3, type: { name: "Dinner" } },
      ],
    });

    // day-1 item = 0, day-3 item = 1 (menu-wide), mirroring menus.har.json's multi-day menu.
    const saved = vi.mocked(kh.client().saveMenuItems).mock.calls[0]![0] as MenuItem[];
    expect(saved.find((i) => i.day === 1)!.orderFlag).toBe(0);
    expect(saved.find((i) => i.day === 3)!.orderFlag).toBe(1);
  });

  it("auto-expands the menu day span when an item overflows it, committing the menu first", async () => {
    const menu = makeMenu({ uid: "m-1" as MenuUid, name: "Holiday", days: 1 });
    seedBase(kh, { menus: [menu] });
    vi.mocked(kh.client().saveMenus).mockImplementation((items: ReadonlyArray<Menu>) => okAsync([...items]));
    vi.mocked(kh.client().saveMenuItems).mockImplementation((items: ReadonlyArray<MenuItem>) => okAsync([...items]));

    const text = await kh.callToolText("add_menu_items", {
      menu: { uid: "m-1" },
      items: [{ recipe_uid: TACOS_UID, day: 3, type: { name: "Dinner" } }],
    });

    // Menu extended to 3 days and saved BEFORE the items.
    expect(kh.client().saveMenus).toHaveBeenCalledOnce();
    const savedMenu = (vi.mocked(kh.client().saveMenus).mock.calls[0]![0] as Menu[])[0]!;
    expect(savedMenu.days).toBe(3);
    expect(kh.client().saveMenuItems).toHaveBeenCalledOnce();
    expect(vi.mocked(kh.client().saveMenus).mock.invocationCallOrder[0]!).toBeLessThan(
      vi.mocked(kh.client().saveMenuItems).mock.invocationCallOrder[0]!,
    );
    // The auto-extend advisory is gone; the added item landed on day 3 in the JSON payload.
    expect((JSON.parse(text) as { items: Array<{ day: number }> }).items[0]!.day).toBe(3);
    expect(kh.state().menus.store.get("m-1" as MenuUid)!.days).toBe(3);
  });

  it("does NOT expand the menu when all days are in range", async () => {
    const menu = makeMenu({ uid: "m-1" as MenuUid, name: "Holiday", days: 5 });
    seedBase(kh, { menus: [menu] });
    vi.mocked(kh.client().saveMenuItems).mockImplementation((items: ReadonlyArray<MenuItem>) => okAsync([...items]));

    await kh.callTool("add_menu_items", {
      menu: { uid: "m-1" },
      items: [{ recipe_uid: TACOS_UID, day: 5, type: { name: "Dinner" } }],
    });

    expect(kh.client().saveMenus).not.toHaveBeenCalled();
  });

  it("a menu with days: null uses its items' span: no expand within it, expand past it", async () => {
    const menu = makeMenu({ uid: "m-1" as MenuUid, name: "Holiday", days: null });
    const existing = makeMenuItem({ uid: "mi-existing" as MenuItemUid, menuUid: "m-1", day: 3, orderFlag: 0 });
    seedBase(kh, { menus: [menu], menuItems: [existing] });
    vi.mocked(kh.client().saveMenus).mockImplementation((items: ReadonlyArray<Menu>) => okAsync([...items]));
    vi.mocked(kh.client().saveMenuItems).mockImplementation((items: ReadonlyArray<MenuItem>) => okAsync([...items]));

    await kh.callTool("add_menu_items", {
      menu: { uid: "m-1" },
      items: [{ recipe_uid: TACOS_UID, day: 2, type: { name: "Dinner" } }],
    });
    expect(kh.client().saveMenus).not.toHaveBeenCalled();

    await kh.callTool("add_menu_items", {
      menu: { uid: "m-1" },
      items: [{ recipe_uid: SOUP_UID, day: 4, type: { name: "Dinner" } }],
    });
    expect(kh.client().saveMenus).toHaveBeenCalledOnce();
    expect((vi.mocked(kh.client().saveMenus).mock.calls[0]![0] as Menu[])[0]!.days).toBe(4);
  });

  it("collects ALL per-index errors (unknown recipe + unknown type) and saves nothing", async () => {
    const menu = makeMenu({ uid: "m-1" as MenuUid, name: "Plan", days: 3 });
    seedBase(kh, { menus: [menu] });

    const text = await kh.callToolText("add_menu_items", {
      menu: { uid: "m-1" },
      items: [
        { recipe_uid: "recipe-ghost" as RecipeUid, day: 1, type: { name: "Dinner" } },
        { recipe_uid: TACOS_UID, day: 2, type: { uid: "NOPE" as MealTypeUid } },
      ],
    });

    expect(text).toContain("Could not add 2 menu items:");
    expect(text).toContain('Item 0: recipe_uid "recipe-ghost" is not known');
    expect(text).toContain('Item 1: unknown meal type UID "NOPE"');
    expect(kh.client().saveMenuItems).not.toHaveBeenCalled();
    expect(kh.client().saveMenus).not.toHaveBeenCalled();
  });

  it("reports a menu UID miss without saving", async () => {
    seedBase(kh, {});

    const result = await kh.callTool("add_menu_items", {
      menu: { uid: "ghost" },
      items: [{ recipe_uid: TACOS_UID, day: 1, type: { name: "Dinner" } }],
    });
    expect(result.isError).toBe(true);
    expect(getText(result)).toBe(
      'No menu found with UID "ghost" (it may not exist or was already deleted). Use list_menus to find it.',
    );
    expect(kh.client().saveMenuItems).not.toHaveBeenCalled();
  });

  it("unknown type {name} auto-creates a custom type and adds the item with it", async () => {
    const menu = makeMenu({ uid: "m-1" as MenuUid, name: "Plan", days: 3 });
    seedBase(kh, { menus: [menu] });
    vi.mocked(kh.client().saveMenuItems).mockImplementation((items: ReadonlyArray<MenuItem>) => okAsync([...items]));
    vi.mocked(kh.client().saveMealType).mockImplementation((mt) => okAsync(mt));

    await kh.callTool("add_menu_items", {
      menu: { uid: "m-1" },
      items: [{ recipe_uid: TACOS_UID, day: 1, type: { name: "Brunch" } }],
    });

    expect(kh.client().saveMealType).toHaveBeenCalledOnce();
    const createdType = vi.mocked(kh.client().saveMealType).mock.calls[0]![0];
    expect(createdType.name).toBe("Brunch");
    expect(createdType.originalType).toBeNull();

    const savedItem = vi.mocked(kh.client().saveMenuItems).mock.calls[0]![0][0]!;
    expect(savedItem.typeUid).toBe(createdType.uid);
  });

  it("a batch rejected in validation creates NO meal type (pure-validate-first)", async () => {
    const menu = makeMenu({ uid: "m-1" as MenuUid, name: "Plan", days: 3 });
    seedBase(kh, { menus: [menu] });
    vi.mocked(kh.client().saveMenuItems).mockImplementation((items: ReadonlyArray<MenuItem>) => okAsync([...items]));
    vi.mocked(kh.client().saveMealType).mockImplementation((mt) => okAsync(mt));

    const text = await kh.callToolText("add_menu_items", {
      menu: { uid: "m-1" },
      items: [
        { recipe_uid: TACOS_UID, day: 1, type: { name: "Brunch" } },
        { recipe_uid: "recipe-ghost" as RecipeUid, day: 2, type: { builtin: 2 } },
      ],
    });

    expect(text).toContain("Could not add");
    expect(kh.client().saveMealType).not.toHaveBeenCalled();
    expect(kh.client().saveMenuItems).not.toHaveBeenCalled();
  });

  it("a failed menu auto-expand creates NO meal type (expand runs before create)", async () => {
    const menu = makeMenu({ uid: "m-1" as MenuUid, name: "Plan", days: 1 });
    seedBase(kh, { menus: [menu] });
    vi.mocked(kh.client().saveMealType).mockImplementation((mt) => okAsync(mt));
    vi.mocked(kh.client().saveMenus).mockReturnValue(errAsync(new Error("network")));

    const text = await kh.callToolText("add_menu_items", {
      menu: { uid: "m-1" },
      items: [{ recipe_uid: TACOS_UID, day: 3, type: { name: "Brunch" } }], // day 3 > 1 → triggers expand
    });

    expect(text).toContain("Failed to extend menu");
    expect(kh.client().saveMealType).not.toHaveBeenCalled(); // expand failed before any create
    expect(kh.client().saveMenuItems).not.toHaveBeenCalled();
  });
});

describe("update_menu_item tool", () => {
  const kh = useKernelHarness<MenuState>("menu");
  beforeEach(kh.setup);
  afterEach(kh.teardown);

  it("returns sync-not-ready message when stores not loaded", async () => {
    // Omit opts entirely → menus/menuItems stores stay cold
    seedBase(kh);
    const text = await kh.callToolText("update_menu_item", { uid: "mi-1", type: { name: "Dinner" } });
    expect(text.toLowerCase()).toContain("not yet synced");
  });

  it("rejects when no mutable field is provided", async () => {
    const item = makeMenuItem({ uid: "mi-1" as MenuItemUid, menuUid: "m-1" });
    seedBase(kh, { menuItems: [item] });

    const result = await kh.callTool("update_menu_item", { uid: "mi-1" });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(getText(result)).toContain("Nothing to update");
    expect(kh.client().saveMenuItems).not.toHaveBeenCalled();
  });

  it("merges a type change, echoing the whole parent menu over structuredContent", async () => {
    const menu = makeMenu({ uid: "m-1" as MenuUid, name: "Holiday", days: 1 });
    const item = makeMenuItem({
      uid: "mi-1" as MenuItemUid,
      menuUid: "m-1",
      recipeUid: TACOS_UID,
      name: "Tacos",
      day: 1,
      typeUid: "dinner-uid",
      orderFlag: 0,
    });
    seedBase(kh, { menus: [menu], menuItems: [item] });
    vi.mocked(kh.client().saveMenuItems).mockImplementation((items: ReadonlyArray<MenuItem>) => okAsync([...items]));

    const result = await kh.callTool("update_menu_item", { uid: "mi-1", type: { name: "Breakfast" } });

    const saved = (vi.mocked(kh.client().saveMenuItems).mock.calls[0]![0] as MenuItem[])[0]!;
    expect(saved.typeUid).toBe("breakfast-uid");
    expect(saved.day).toBe(1); // unchanged — day-moves go through move_menu_item
    expect(saved.recipeUid).toBe(TACOS_UID); // preserved
    expect(saved.name).toBe("Tacos"); // preserved
    // The whole parent menu (with the edited item substituted in) rides structuredContent.
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toMatchObject({
      uid: "m-1",
      name: "Holiday",
      items: [{ uid: "mi-1", name: "Tacos", typeName: "Breakfast", recipeUid: TACOS_UID }],
    });
  });

  it("re-resolves the display name when recipe_uid changes", async () => {
    const menu = makeMenu({ uid: "m-1" as MenuUid, name: "Holiday", days: 1 });
    const item = makeMenuItem({
      uid: "mi-1" as MenuItemUid,
      menuUid: "m-1",
      recipeUid: TACOS_UID,
      name: "Tacos",
    });
    seedBase(kh, { menus: [menu], menuItems: [item] });
    vi.mocked(kh.client().saveMenuItems).mockImplementation((items: ReadonlyArray<MenuItem>) => okAsync([...items]));

    const result = await kh.callTool("update_menu_item", { uid: "mi-1", recipe_uid: SOUP_UID });

    const saved = (vi.mocked(kh.client().saveMenuItems).mock.calls[0]![0] as MenuItem[])[0]!;
    expect(saved.recipeUid).toBe(SOUP_UID);
    expect(saved.name).toBe("Soup"); // refreshed from recipe store
    // The structured echo reflects the refreshed name + recipe link.
    expect(result.structuredContent).toMatchObject({
      uid: "m-1",
      items: [{ uid: "mi-1", name: "Soup", recipeUid: SOUP_UID }],
    });
  });

  it("an orphaned item (null menuUid) is an isError — no parent menu to echo", async () => {
    const item = makeMenuItem({ uid: "mi-1" as MenuItemUid, menuUid: null, name: "Leftovers" });
    seedBase(kh, { menuItems: [item] });
    vi.mocked(kh.client().saveMenuItems).mockImplementation((items: ReadonlyArray<MenuItem>) => okAsync([...items]));

    const result = await kh.callTool("update_menu_item", { uid: "mi-1", type: { name: "Dinner" } });

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(getText(result)).toContain("has no parent menu to return");
  });

  it("rejects an unknown recipe_uid without saving", async () => {
    const item = makeMenuItem({ uid: "mi-1" as MenuItemUid, menuUid: "m-1" });
    seedBase(kh, { menuItems: [item] });

    const result = await kh.callTool("update_menu_item", { uid: "mi-1", recipe_uid: "recipe-ghost" as RecipeUid });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(getText(result)).toContain("is not known to the local recipe store");
    expect(kh.client().saveMenuItems).not.toHaveBeenCalled();
  });

  it("a rejected update (unknown recipe) with a new type {name} creates NO type", async () => {
    const item = makeMenuItem({ uid: "mi-1" as MenuItemUid, menuUid: "m-1" });
    seedBase(kh, { menuItems: [item] });
    vi.mocked(kh.client().saveMealType).mockImplementation((mt) => okAsync(mt));

    const text = await kh.callToolText("update_menu_item", {
      uid: "mi-1",
      recipe_uid: "recipe-ghost" as RecipeUid,
      type: { name: "Brunch" },
    });
    // The recipe is validated before the type is created → no orphan type.
    expect(text).toContain("is not known to the local recipe store");
    expect(kh.client().saveMealType).not.toHaveBeenCalled();
    expect(kh.client().saveMenuItems).not.toHaveBeenCalled();
  });

  it("reports a UID miss without saving", async () => {
    seedBase(kh, {});

    const result = await kh.callTool("update_menu_item", { uid: "ghost", type: { name: "Dinner" } });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(getText(result)).toContain(
      'No menu item found with UID "ghost" (it may not exist or was already deleted). Use `read_menu` to inspect its menu.',
    );
    expect(kh.client().saveMenuItems).not.toHaveBeenCalled();
  });

  it("rejects a stray day key — day-moves are promoted to move_menu_item", () => {
    expect(updateMenuItemInputSchema.safeParse({ uid: "mi-1", day: 2 }).success).toBe(false);
  });
});

describe("delete_menu_item tool", () => {
  const kh = useKernelHarness<MenuState>("menu");
  beforeEach(kh.setup);
  afterEach(kh.teardown);

  it("removes the item from the store and reports deletion", async () => {
    const item = makeMenuItem({ uid: "mi-1" as MenuItemUid, menuUid: "m-1", name: "Turkey" });
    kh.seed({ menus: [], menuItems: [item], mealTypes: [] });
    vi.mocked(kh.client().saveMenuItems).mockImplementation((items: ReadonlyArray<MenuItem>) => okAsync([...items]));

    const text = await kh.callToolText("delete_menu_item", { uid: "mi-1" });

    expect(text).toContain('Menu item "Turkey" has been deleted.');
    const saved = (vi.mocked(kh.client().saveMenuItems).mock.calls[0]![0] as MenuItem[])[0]!;
    expect(saved.deleted).toBe(true);
    expect(kh.state().items.store.get("mi-1" as MenuItemUid)).toBeUndefined();
  });

  it("is idempotent: a second delete returns 'already deleted' without re-POSTing", async () => {
    const item = makeMenuItem({ uid: "mi-1" as MenuItemUid, menuUid: "m-1", name: "Turkey" });
    kh.seed({ menus: [], menuItems: [item], mealTypes: [] });
    vi.mocked(kh.client().saveMenuItems).mockImplementation((items: ReadonlyArray<MenuItem>) => okAsync([...items]));

    await kh.callTool("delete_menu_item", { uid: "mi-1" });
    expect(kh.client().saveMenuItems).toHaveBeenCalledOnce();

    const text = await kh.callToolText("delete_menu_item", { uid: "mi-1" });
    expect(text).toContain('No menu item found with UID "mi-1" (it may not exist or was already deleted).');
    expect(kh.client().saveMenuItems).toHaveBeenCalledOnce(); // not called a second time
  });

  it("reports a UID miss (never existed) without saving", async () => {
    kh.seed({ menus: [], menuItems: [], mealTypes: [] });

    const text = await kh.callToolText("delete_menu_item", { uid: "ghost" });
    expect(text).toContain('No menu item found with UID "ghost" (it may not exist or was already deleted).');
    expect(kh.client().saveMenuItems).not.toHaveBeenCalled();
  });
});
