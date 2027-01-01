import { errAsync, okAsync } from "neverthrow";
import { describe, expect, vi } from "vitest";

import type { PantryItemUid } from "../ids.js";
import type { PantryState } from "../module.js";

import { makePantryItem } from "../../../../test/domains/pantry/__fixtures__/pantry.js";
import { kernelTest } from "../../../../test/support/kernel-harness.js";
import { getText } from "../../../../test/support/tool-test-utils.js";
import { markPantryItemOutOfStockInputSchema, restockPantryItemInputSchema } from "./stock.js";

const it = kernelTest<PantryState>("pantry");

describe("mark_pantry_item_out_of_stock tool", () => {
  it("marks an in-stock item as out of stock", async ({ kh }) => {
    const item = makePantryItem({ uid: "uid-1" as PantryItemUid, ingredient: "Milk", inStock: true });
    vi.mocked(kh.client().savePantryItems).mockImplementation((items) =>
      okAsync(items.map((i) => ({ ...i, inStock: false }))),
    );
    kh.seed({ pantry: [item] });

    const result = await kh.callTool("mark_pantry_item_out_of_stock", { uid: "uid-1" });
    const parsed = JSON.parse(getText(result)) as { uid: string; ingredient: string; inStock: boolean };

    expect(parsed.ingredient).toBe("Milk");
    expect(parsed.inStock).toBe(false);
    expect(kh.client().savePantryItems).toHaveBeenCalledWith([expect.objectContaining({ inStock: false })]);
    // The updated item rides both structuredContent and the JSON text channel.
    expect(result.isError).toBeUndefined();
    const structured = result.structuredContent as { uid: string; inStock: boolean };
    expect(structured.uid).toBe("uid-1");
    expect(structured.inStock).toBe(false);
  });

  it("unknown UID returns no-item-found message, client not called", async ({ kh }) => {
    kh.seed({ pantry: [] });

    const result = await kh.callTool("mark_pantry_item_out_of_stock", { uid: "missing" });
    const text = getText(result);

    expect(text).toContain(
      'No pantry item found with UID "missing" (it may not exist or was already deleted). Use `list_pantry_items` to find it.',
    );
    // A not-found is an isError with no structuredContent under the declared schema.
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(kh.client().savePantryItems).not.toHaveBeenCalled();
  });

  it("schema hard-reject: inStock field rejected on markPantryItemOutOfStockInputSchema", () => {
    expect(markPantryItemOutOfStockInputSchema.safeParse({ uid: "X", inStock: false }).success).toBe(false);
  });

  it("save error returns error message, store not mutated", async ({ kh }) => {
    const item = makePantryItem({ uid: "uid-1" as PantryItemUid, ingredient: "Eggs", inStock: true });
    vi.mocked(kh.client().savePantryItems).mockReturnValue(errAsync(new Error("server timeout")));
    kh.seed({ pantry: [item] });

    const result = await kh.callTool("mark_pantry_item_out_of_stock", { uid: "uid-1" });
    const text = getText(result);

    expect(text).toContain("Failed to update pantry item");
    expect(text).toContain("server timeout");
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    // Store retains original in-stock state.
    const after = kh.state().store.get("uid-1" as PantryItemUid);
    expect(after?.inStock).toBe(true);
  });

  it("cold-start guard blocks call before pantry synced", async ({ kh }) => {
    // store never seeded → hasSynced === false
    const text = await kh.callToolText("mark_pantry_item_out_of_stock", { uid: "uid-1" });

    expect(text.toLowerCase()).toContain("not yet synced");
    expect(kh.client().savePantryItems).not.toHaveBeenCalled();
  });
});

describe("restock_pantry_item tool", () => {
  it("marks an out-of-stock item as in stock", async ({ kh }) => {
    const item = makePantryItem({ uid: "uid-2" as PantryItemUid, ingredient: "Butter", inStock: false });
    vi.mocked(kh.client().savePantryItems).mockImplementation((items) =>
      okAsync(items.map((i) => ({ ...i, inStock: true }))),
    );
    kh.seed({ pantry: [item] });

    const result = await kh.callTool("restock_pantry_item", { uid: "uid-2" });
    const parsed = JSON.parse(getText(result)) as { uid: string; ingredient: string; inStock: boolean };

    expect(parsed.ingredient).toBe("Butter");
    expect(parsed.inStock).toBe(true);
    expect(kh.client().savePantryItems).toHaveBeenCalledWith([expect.objectContaining({ inStock: true })]);
    // The updated item rides both structuredContent and the JSON text channel.
    expect(result.isError).toBeUndefined();
    const structured = result.structuredContent as { uid: string; inStock: boolean };
    expect(structured.uid).toBe("uid-2");
    expect(structured.inStock).toBe(true);
  });

  it("unknown UID returns no-item-found message, client not called", async ({ kh }) => {
    kh.seed({ pantry: [] });

    const result = await kh.callTool("restock_pantry_item", { uid: "missing" });
    const text = getText(result);

    expect(text).toContain(
      'No pantry item found with UID "missing" (it may not exist or was already deleted). Use `list_pantry_items` to find it.',
    );
    // A not-found is an isError with no structuredContent under the declared schema.
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(kh.client().savePantryItems).not.toHaveBeenCalled();
  });

  it("schema hard-reject: inStock field rejected on restockPantryItemInputSchema", () => {
    expect(restockPantryItemInputSchema.safeParse({ uid: "X", inStock: true }).success).toBe(false);
  });

  it("save error returns error message, store not mutated", async ({ kh }) => {
    const item = makePantryItem({ uid: "uid-2" as PantryItemUid, ingredient: "Cheese", inStock: false });
    vi.mocked(kh.client().savePantryItems).mockReturnValue(errAsync(new Error("server timeout")));
    kh.seed({ pantry: [item] });

    const result = await kh.callTool("restock_pantry_item", { uid: "uid-2" });
    const text = getText(result);

    expect(text).toContain("Failed to update pantry item");
    expect(text).toContain("server timeout");
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    // Store retains original out-of-stock state.
    const after = kh.state().store.get("uid-2" as PantryItemUid);
    expect(after?.inStock).toBe(false);
  });

  it("cold-start guard blocks call before pantry synced", async ({ kh }) => {
    // store never seeded → hasSynced === false
    const text = await kh.callToolText("restock_pantry_item", { uid: "uid-2" });

    expect(text.toLowerCase()).toContain("not yet synced");
    expect(kh.client().savePantryItems).not.toHaveBeenCalled();
  });
});
