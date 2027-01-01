import { errAsync, okAsync } from "neverthrow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PantryItemUid } from "../../pantry/ids.js";
import type { GroceryItemUid, GroceryListUid } from "../ids.js";
import type { GroceryState } from "../module.js";

import { makeGroceryItem } from "../../../../test/domains/grocery/__fixtures__/grocery-items.js";
import { makeGroceryList } from "../../../../test/domains/grocery/__fixtures__/grocery-lists.js";
import { useKernelHarness } from "../../../../test/support/kernel-harness.js";
import { getJson, getText } from "../../../../test/support/tool-test-utils.js";
import { NO_AISLE_UID } from "../../aisle/ids.js";

const WEEKLY_LIST = makeGroceryList({ uid: "LIST-1" as GroceryListUid, name: "Weekly" });

describe("move_grocery_items_to_pantry tool", () => {
  const kh = useKernelHarness<GroceryState>("grocery");
  beforeEach(kh.setup);
  afterEach(kh.teardown);

  it.each([
    { answer: "decline", respond: () => ({ action: "decline" as const }), text: "still on the grocery list" },
    {
      answer: "no answer",
      respond: () => {
        throw new Error("Request timed out");
      },
      text: "nothing was changed",
    },
  ])("leaves the item on the grocery list and says why ($answer)", async ({ respond, text }) => {
    const item = makeGroceryItem({
      uid: "ITEM-1" as GroceryItemUid,
      ingredient: "Apples",
      aisle: "Produce",
      aisleUid: "AISLE-1",
      listUid: "LIST-1",
    });
    kh.seed({ pantry: [], groceryLists: [WEEKLY_LIST], groceryItems: [item] });

    kh.setElicitResponder(respond);

    const result = await kh.callTool("move_grocery_items_to_pantry", { uids: ["ITEM-1"] });

    expect(getText(result)).toContain(text);
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ items: [] });
    expect(kh.client().savePantryItems).not.toHaveBeenCalled();
    expect(kh.client().saveGroceryItems).not.toHaveBeenCalled();
  });

  it("moves the latest copy of an item, and skips an item that was deleted while the question was open", async () => {
    const renamed = makeGroceryItem({ uid: "ITEM-1" as GroceryItemUid, ingredient: "Apples", listUid: "LIST-1" });
    const gone = makeGroceryItem({ uid: "ITEM-2" as GroceryItemUid, ingredient: "Milk", listUid: "LIST-1" });
    kh.seed({ pantry: [], groceryLists: [WEEKLY_LIST], groceryItems: [renamed, gone] });
    vi.mocked(kh.client().savePantryItems).mockImplementation((items) => okAsync(items));
    vi.mocked(kh.client().saveGroceryItems).mockImplementation((items) => okAsync(items));
    kh.setElicitResponder(() => {
      kh.state().items.store.set({ ...renamed, ingredient: "Pears" });
      kh.state().items.store.delete(gone.uid);
      return { action: "accept" };
    });

    const result = await kh.callTool("move_grocery_items_to_pantry", { uids: ["ITEM-1", "ITEM-2"] });

    const moved = getJson<{ items: Array<{ ingredient: string }> }>(result).items;
    expect(moved.map((item) => item.ingredient)).toEqual(["Pears"]);
    expect(kh.client().saveGroceryItems).toHaveBeenCalledExactlyOnceWith([
      { ...renamed, ingredient: "Pears", deleted: true },
    ]);
  });

  it("returns without saving when every item was deleted while the question was open", async () => {
    const item = makeGroceryItem({ uid: "ITEM-1" as GroceryItemUid, listUid: "LIST-1" });
    kh.seed({ pantry: [], groceryLists: [WEEKLY_LIST], groceryItems: [item] });
    kh.setElicitResponder(() => {
      kh.state().items.store.delete(item.uid);
      return { action: "accept" };
    });

    const result = await kh.callTool("move_grocery_items_to_pantry", { uids: ["ITEM-1"] });

    expect(result.isError).toBeFalsy();
    expect(getText(result)).toContain("Nothing was moved");
    expect(result.structuredContent).toEqual({ items: [] });
    expect(kh.client().savePantryItems).not.toHaveBeenCalled();
    expect(kh.client().saveGroceryItems).not.toHaveBeenCalled();
  });

  it("single UID creates pantry item then deletes grocery item", async () => {
    const item = makeGroceryItem({
      uid: "ITEM-1" as GroceryItemUid,
      ingredient: "Apples",
      aisle: "Produce",
      aisleUid: "AISLE-1",
      listUid: "LIST-1",
    });
    kh.seed({ pantry: [], groceryLists: [WEEKLY_LIST], groceryItems: [item] });

    // savePantryItems must return items — pantry createItems uses the returned items
    vi.mocked(kh.client().savePantryItems).mockReturnValue(
      okAsync([
        {
          uid: "PANTRY-ITEM-1" as PantryItemUid,
          ingredient: "Apples",
          aisle: "Produce",
          aisleUid: NO_AISLE_UID,
          quantity: "",
          expirationDate: null,
          hasExpiration: false,
          inStock: true,
          purchaseDate: "2026-01-01 00:00:00",
          notes: null,
          deleted: false,
        },
      ]),
    );
    vi.mocked(kh.client().saveGroceryItems).mockReturnValue(okAsync([{ ...item, deleted: true }]));

    const result = await kh.callTool("move_grocery_items_to_pantry", { uids: ["ITEM-1"] });
    const json = getJson<{ items: Array<{ uid: string; ingredient: string }> }>(result);

    // Response carries the pantry items that were created.
    expect(json.items).toHaveLength(1);
    expect(json.items[0]!.ingredient.toLowerCase()).toContain("apples");

    // Pantry save called with correct fields
    expect(kh.client().savePantryItems).toHaveBeenCalledOnce();
    const savedPantryItems = vi.mocked(kh.client().savePantryItems).mock.calls[0]?.[0] as unknown as Array<{
      ingredient: string;
      aisle: string;
      aisleUid: string;
      quantity: string;
      deleted: boolean;
      inStock: boolean;
      expirationDate: null;
      hasExpiration: boolean;
    }>;
    expect(savedPantryItems).toHaveLength(1);
    const pantryItem = savedPantryItems[0];
    expect(pantryItem?.ingredient).toBe("Apples");
    expect(pantryItem?.aisle).toBe("Produce");
    expect(pantryItem?.aisleUid).toBe("AISLE-1");
    expect(pantryItem?.quantity).toBe("");
    expect(pantryItem?.deleted).toBe(false);
    expect(pantryItem?.inStock).toBe(true);
    expect(pantryItem?.expirationDate).toBeNull();
    expect(pantryItem?.hasExpiration).toBe(false);

    // purchaseDate is today in Paprika wire format
    const purchaseDateField = (savedPantryItems[0] as Record<string, unknown>)["purchaseDate"];
    expect(typeof purchaseDateField).toBe("string");
    expect(purchaseDateField).toMatch(/^\d{4}-\d{2}-\d{2} 00:00:00$/);

    // Grocery delete called with deleted:true
    expect(kh.client().saveGroceryItems).toHaveBeenCalledOnce();
    const savedGroceryItems = vi.mocked(kh.client().saveGroceryItems).mock.calls[0]?.[0] as unknown as Array<{
      uid: string;
      deleted: boolean;
    }>;
    expect(savedGroceryItems).toHaveLength(1);
    const groceryItem = savedGroceryItems[0];
    expect(groceryItem?.uid).toBe("ITEM-1");
    expect(groceryItem?.deleted).toBe(true);

    // Create-first ordering: pantry save must be called before grocery delete
    const pantryCallOrder = vi.mocked(kh.client().savePantryItems).mock.invocationCallOrder[0];
    const groceryCallOrder = vi.mocked(kh.client().saveGroceryItems).mock.invocationCallOrder[0];
    expect(pantryCallOrder).toBeDefined();
    expect(groceryCallOrder).toBeDefined();
    expect(pantryCallOrder!).toBeLessThan(groceryCallOrder!);

    // Grocery item removed from the store (committed via commitGroceryItemsBatch)
    expect(kh.state().items.store.get("ITEM-1" as GroceryItemUid)).toBeUndefined();

    // The CREATED pantry side rides structuredContent so the model can chain on it.
    const structured = result.structuredContent as { items: ReadonlyArray<{ uid: string; ingredient: string }> };
    expect(structured.items).toHaveLength(1);
    expect(structured.items[0]!.uid).toBe("PANTRY-ITEM-1");
    expect(structured.items[0]!.ingredient).toBe("Apples");
  });

  it("batch of 3 UIDs calls savePantryItems once then saveGroceryItems once (create-first)", async () => {
    const items = [
      makeGroceryItem({ uid: "BATCH-1" as GroceryItemUid, ingredient: "Apples", listUid: "LIST-1" }),
      makeGroceryItem({ uid: "BATCH-2" as GroceryItemUid, ingredient: "Milk", listUid: "LIST-1" }),
      makeGroceryItem({ uid: "BATCH-3" as GroceryItemUid, ingredient: "Eggs", listUid: "LIST-1" }),
    ];
    kh.seed({ pantry: [], groceryLists: [WEEKLY_LIST], groceryItems: items });

    vi.mocked(kh.client().savePantryItems).mockReturnValue(
      okAsync(
        items.map((item, i) => ({
          uid: `PANTRY-BATCH-${(i + 1).toString()}` as PantryItemUid,
          ingredient: item.ingredient,
          aisle: "",
          aisleUid: NO_AISLE_UID,
          quantity: "",
          expirationDate: null,
          hasExpiration: false,
          inStock: true,
          purchaseDate: "2026-01-01 00:00:00",
          notes: null,
          deleted: false,
        })),
      ),
    );
    vi.mocked(kh.client().saveGroceryItems).mockReturnValue(okAsync(items.map((gi) => ({ ...gi, deleted: true }))));

    const result = await kh.callTool("move_grocery_items_to_pantry", {
      uids: ["BATCH-1", "BATCH-2", "BATCH-3"],
    });
    const json = getJson<{ items: Array<{ uid: string; ingredient: string }> }>(result);
    expect(json.items).toHaveLength(3);

    // Single batch save for pantry
    expect(kh.client().savePantryItems).toHaveBeenCalledOnce();
    const savedPantryBatch = vi.mocked(kh.client().savePantryItems).mock.calls[0]?.[0] as Array<unknown>;
    expect(savedPantryBatch).toHaveLength(3);

    // Single batch save for grocery delete
    expect(kh.client().saveGroceryItems).toHaveBeenCalledOnce();
    const savedGroceryBatch = vi.mocked(kh.client().saveGroceryItems).mock.calls[0]?.[0] as unknown as Array<{
      deleted: boolean;
    }>;
    expect(savedGroceryBatch).toHaveLength(3);
    for (const gi of savedGroceryBatch) {
      expect(gi.deleted).toBe(true);
    }

    // Create-first ordering: pantry save before grocery delete
    const pantryCallOrder = vi.mocked(kh.client().savePantryItems).mock.invocationCallOrder[0];
    const groceryCallOrder = vi.mocked(kh.client().saveGroceryItems).mock.invocationCallOrder[0];
    expect(pantryCallOrder!).toBeLessThan(groceryCallOrder!);

    // All three grocery items removed from the store
    const grocerySelf = kh.state();
    expect(grocerySelf.items.store.get("BATCH-1" as GroceryItemUid)).toBeUndefined();
    expect(grocerySelf.items.store.get("BATCH-2" as GroceryItemUid)).toBeUndefined();
    expect(grocerySelf.items.store.get("BATCH-3" as GroceryItemUid)).toBeUndefined();
  });

  it("already-deleted UID returns already-deleted without calling saves", async () => {
    const item = makeGroceryItem({ uid: "TOMB-1" as GroceryItemUid, ingredient: "Milk" });
    kh.seed({ pantry: [], groceryLists: [WEEKLY_LIST], groceryItems: [item] });
    // Remove the item from the store after seeding
    kh.state().items.store.delete("TOMB-1" as GroceryItemUid);

    const result = await kh.callTool("move_grocery_items_to_pantry", { uids: ["TOMB-1"] });
    const text = getText(result);

    expect(text.toLowerCase()).toContain("already deleted");
    // Unknown/already-deleted UID is a not-a-result branch → isError, no structuredContent.
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(kh.client().savePantryItems).not.toHaveBeenCalled();
    expect(kh.client().saveGroceryItems).not.toHaveBeenCalled();
  });

  it("partial failure returns structured message with created pantry UIDs", async () => {
    const item = makeGroceryItem({
      uid: "PFAIL-1" as GroceryItemUid,
      ingredient: "Butter",
      listUid: "LIST-1",
    });
    kh.seed({ pantry: [], groceryLists: [WEEKLY_LIST], groceryItems: [item] });

    // Pantry save succeeds
    vi.mocked(kh.client().savePantryItems).mockReturnValue(
      okAsync([
        {
          uid: "PANTRY-UID-PFAIL" as PantryItemUid,
          ingredient: "Butter",
          aisle: "",
          aisleUid: NO_AISLE_UID,
          quantity: "",
          expirationDate: null,
          hasExpiration: false,
          inStock: true,
          purchaseDate: "2026-01-01 00:00:00",
          notes: null,
          deleted: false,
        },
      ]),
    );
    // Grocery delete fails
    vi.mocked(kh.client().saveGroceryItems).mockReturnValue(errAsync(new Error("network timeout")));

    const result = await kh.callTool("move_grocery_items_to_pantry", { uids: ["PFAIL-1"] });
    const text = getText(result);

    // Response mentions partial failure
    expect(text.toLowerCase()).toContain("partial failure");
    // Mentions that pantry items were created
    expect(text.toLowerCase()).toContain("pantry item(s) were created");
    // Mentions the failure reason
    expect(text.toLowerCase()).toContain("network timeout");
    // Pantry UIDs included
    expect(text.toLowerCase()).toContain("uids:");

    // Pantry save was called and succeeded
    expect(kh.client().savePantryItems).toHaveBeenCalledOnce();
    // Grocery save was called and failed
    expect(kh.client().saveGroceryItems).toHaveBeenCalledOnce();
    // Grocery item still in the store (failed grocery delete)
    expect(kh.state().items.store.get("PFAIL-1" as GroceryItemUid)).toBeDefined();

    // Pantry was created — the entity this tool mints — so this is success-with-structured,
    // NOT isError, and the created pantry UID rides the structured channel.
    expect(result.isError).toBeFalsy();
    const structured = result.structuredContent as { items: ReadonlyArray<{ uid: string }> };
    expect(structured.items.map((i) => i.uid)).toEqual(["PANTRY-UID-PFAIL"]);
  });

  it("pantry-not-synced guard returns pantry sync message", async () => {
    // grocery stores synced, pantry omitted → hasSynced false
    kh.seed({ groceryLists: [WEEKLY_LIST], groceryItems: [] });

    const result = await kh.callTool("move_grocery_items_to_pantry", { uids: ["ITEM-1"] });
    const text = getText(result);

    expect(text.toLowerCase()).toContain("pantry is not yet synced");
    expect(kh.client().savePantryItems).not.toHaveBeenCalled();
    expect(kh.client().saveGroceryItems).not.toHaveBeenCalled();
  });

  it("grocery-not-synced guard returns grocery sync message", async () => {
    // pantry synced, grocery omitted → groceryStartGuard fires
    kh.seed({ pantry: [] });

    const result = await kh.callTool("move_grocery_items_to_pantry", { uids: ["ITEM-1"] });
    const text = getText(result);

    expect(text.toLowerCase()).toContain("grocery data is not yet synced");
    expect(kh.client().savePantryItems).not.toHaveBeenCalled();
    expect(kh.client().saveGroceryItems).not.toHaveBeenCalled();
  });

  it("unknown UID returns not-found message without touching saves", async () => {
    kh.seed({ pantry: [], groceryLists: [WEEKLY_LIST], groceryItems: [] });

    const result = await kh.callTool("move_grocery_items_to_pantry", { uids: ["NEVER-EXISTED"] });
    const text = getText(result);

    expect(text.toLowerCase()).toContain("no grocery item found");
    // Unknown UID before any create → isError, no structuredContent.
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(kh.client().savePantryItems).not.toHaveBeenCalled();
    expect(kh.client().saveGroceryItems).not.toHaveBeenCalled();
  });

  it("duplicate UIDs are deduplicated — only one pantry item created per unique UID", async () => {
    const item = makeGroceryItem({
      uid: "DUP-1" as GroceryItemUid,
      ingredient: "Butter",
      listUid: "LIST-1",
    });
    kh.seed({ pantry: [], groceryLists: [WEEKLY_LIST], groceryItems: [item] });

    vi.mocked(kh.client().savePantryItems).mockReturnValue(
      okAsync([
        {
          uid: "PANTRY-DUP" as PantryItemUid,
          ingredient: "Butter",
          aisle: "",
          aisleUid: NO_AISLE_UID,
          quantity: "",
          expirationDate: null,
          hasExpiration: false,
          inStock: true,
          purchaseDate: "2026-01-01 00:00:00",
          notes: null,
          deleted: false,
        },
      ]),
    );
    vi.mocked(kh.client().saveGroceryItems).mockReturnValue(okAsync([{ ...item, deleted: true }]));

    const result = await kh.callTool("move_grocery_items_to_pantry", { uids: ["DUP-1", "DUP-1", "DUP-1"] });
    const json = getJson<{ items: Array<{ uid: string; ingredient: string }> }>(result);

    expect(json.items).toHaveLength(1);
    expect(kh.client().savePantryItems).toHaveBeenCalledOnce();
    const savedPantry = vi.mocked(kh.client().savePantryItems).mock.calls[0]?.[0] as Array<unknown>;
    expect(savedPantry).toHaveLength(1);
    expect(kh.client().saveGroceryItems).toHaveBeenCalledOnce();
    const savedGrocery = vi.mocked(kh.client().saveGroceryItems).mock.calls[0]?.[0] as Array<unknown>;
    expect(savedGrocery).toHaveLength(1);
  });

  it("pantry-create failure returns structured error without deleting grocery items", async () => {
    const item = makeGroceryItem({
      uid: "PFAIL-3" as GroceryItemUid,
      ingredient: "Chicken",
      listUid: "LIST-1",
    });
    kh.seed({ pantry: [], groceryLists: [WEEKLY_LIST], groceryItems: [item] });

    vi.mocked(kh.client().savePantryItems).mockReturnValue(errAsync(new Error("pantry API down")));

    const result = await kh.callTool("move_grocery_items_to_pantry", { uids: ["PFAIL-3"] });
    const text = getText(result);

    expect(text.toLowerCase()).toContain("failed to create pantry items");
    expect(text.toLowerCase()).toContain("pantry api down");
    expect(text.toLowerCase()).toContain("no grocery items were deleted");
    // Paprika created nothing, so the tool returns an error without structuredContent.
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(kh.client().saveGroceryItems).not.toHaveBeenCalled();
    // Grocery item still present (not deleted)
    expect(kh.state().items.store.get("PFAIL-3" as GroceryItemUid)).toBeDefined();
  });

  it("partial failure message includes the pantry UIDs returned by savePantryItems", async () => {
    const item = makeGroceryItem({
      uid: "PFAIL-2" as GroceryItemUid,
      ingredient: "Cheese",
      listUid: "LIST-1",
    });
    kh.seed({ pantry: [], groceryLists: [WEEKLY_LIST], groceryItems: [item] });

    const knownPantryUid = "PANTRY-UID-KNOWN" as PantryItemUid;
    vi.mocked(kh.client().savePantryItems).mockReturnValue(
      okAsync([
        {
          uid: knownPantryUid,
          ingredient: "Cheese",
          aisle: "",
          aisleUid: NO_AISLE_UID,
          quantity: "",
          expirationDate: null,
          hasExpiration: false,
          inStock: true,
          purchaseDate: "2026-01-01 00:00:00",
          notes: null,
          deleted: false,
        },
      ]),
    );
    vi.mocked(kh.client().saveGroceryItems).mockReturnValue(errAsync(new Error("server error")));

    const result = await kh.callTool("move_grocery_items_to_pantry", { uids: ["PFAIL-2"] });
    const text = getText(result);

    expect(text).toContain("PANTRY-UID-KNOWN");
  });
});
