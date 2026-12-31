import type { App } from "@modelcontextprotocol/ext-apps";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeExtApp } from "../../../../test/support/widget-ext-app.js";
import { showError, showInfo } from "../shared/show-toast.js";
import { createPantryStore } from "./store.js";

vi.mock("../shared/show-toast.js", () => ({ dismissToast: vi.fn(), showError: vi.fn(), showInfo: vi.fn() }));

const item = (uid: string, inStock?: boolean) => ({
  uid,
  ingredient: uid,
  quantity: null,
  aisle: null,
  expirationDate: null,
  inStock,
});

function setUp(...items: ReturnType<typeof item>[]) {
  const { app } = fakeExtApp();
  const pantry = createPantryStore(app as unknown as App);
  pantry.receive({ structuredContent: { items } });
  const row = (uid: string) => {
    const state = pantry.store.getState();
    return state.phase === "ready" ? state.items.find((candidate) => candidate.uid === uid) : undefined;
  };
  return { app, pantry, row };
}

beforeEach(() => vi.clearAllMocks());

describe("createPantryStore", () => {
  it("counts an item without `inStock` as in stock", () => {
    expect(setUp(item("salt")).row("salt")).toMatchObject({ inStock: true });
  });

  it("marks an item out of stock, and restocks it from the toast's Undo button", async () => {
    const { app, pantry, row } = setUp(item("salt", true), item("flour", false));
    await pantry.markOut("salt");
    expect(row("salt")).toMatchObject({ inStock: false, busy: false });

    // A new pantry replaces every row, and Undo still has to find the right one.
    pantry.receive({ structuredContent: { items: [item("salt", false), item("flour", false)] } });
    vi.mocked(showInfo).mock.lastCall?.[1]?.onClick();
    await vi.waitFor(() => expect(row("salt")).toMatchObject({ inStock: true, busy: false, returned: "restocked" }));
    expect(app.callServerTool).toHaveBeenLastCalledWith({ name: "restock_pantry_item", arguments: { uid: "salt" } });
  });

  it("returns the item to its list when a change fails", async () => {
    const { app, pantry, row } = setUp(item("salt", true), item("flour", false));
    app.callServerTool.mockResolvedValue({ isError: true });
    await Promise.all([pantry.markOut("salt"), pantry.restock("flour")]);
    expect(row("salt")).toMatchObject({ inStock: true, returned: "failed" });
    expect(row("flour")).toMatchObject({ inStock: false, returned: null });
    expect(showError).toHaveBeenCalledTimes(2);
  });

  it("shows the “Fully stocked.” toast once, after the last restock", async () => {
    const { pantry } = setUp(item("salt", false), item("flour", false));
    await pantry.restock("salt");
    expect(showInfo).not.toHaveBeenCalled();
    await pantry.restock("flour");
    expect(showInfo).toHaveBeenCalledWith("Fully stocked.");
  });

  it("keeps the out-of-stock items when the user declines the server's confirmation", async () => {
    const { app, pantry, row } = setUp(item("salt", false));
    app.callServerTool
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ structuredContent: { items: [item("salt", false)] } });
    await pantry.clearOutOfStock();
    expect(row("salt")).toBeDefined();
  });

  it("keeps the out-of-stock items and shows an error when it can't read the pantry again", async () => {
    const { app, pantry, row } = setUp(item("salt", false));
    app.callServerTool.mockResolvedValueOnce({}).mockResolvedValueOnce({ isError: true });
    await pantry.clearOutOfStock();
    expect(row("salt")).toBeDefined();
    expect(showError).toHaveBeenCalledOnce();
  });
});
