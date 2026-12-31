import type { App } from "@modelcontextprotocol/ext-apps";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeExtApp } from "../../../../test/support/widget-ext-app.js";
import { showError, showInfo } from "../shared/show-toast.js";
import { createGroceryStore } from "./store.js";

vi.mock("../shared/show-toast.js", () => ({ showError: vi.fn(), showInfo: vi.fn() }));

const item = (uid: string, purchased = false) => ({ uid, ingredient: uid, quantity: null, aisle: null, purchased });
const list = (...items: ReturnType<typeof item>[]) => ({
  structuredContent: { uid: "list", name: "Groceries", items },
});

function setUp(...items: ReturnType<typeof item>[]) {
  const { app } = fakeExtApp();
  const grocery = createGroceryStore(app as unknown as App);
  grocery.receive(list(...items));
  const rows = () => {
    const state = grocery.store.getState();
    return state.phase === "ready" ? state.items : [];
  };
  return { app, grocery, rows, row: (uid: string) => rows().find((row) => row.uid === uid) };
}

/** Keeps each server call pending until the test resolves it. Returns the resolve functions in call order. */
function holdCalls(app: ReturnType<typeof setUp>["app"]) {
  const answers: ((result: unknown) => void)[] = [];
  app.callServerTool.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
  return answers;
}

beforeEach(() => vi.clearAllMocks());

describe("createGroceryStore", () => {
  it("undoes only the row whose call fails", async () => {
    const { app, grocery, row } = setUp(item("eggs"), item("milk"));
    const answers = holdCalls(app);
    const calls = [grocery.toggle("eggs"), grocery.toggle("milk")];
    expect(row("eggs")).toMatchObject({ purchased: true, busy: true });

    answers[0]?.({ isError: true });
    answers[1]?.({});
    await Promise.all(calls);

    expect(row("eggs")).toMatchObject({ purchased: false, busy: false, failed: true });
    expect(row("milk")).toMatchObject({ purchased: true, busy: false, failed: false });
    expect(showError).toHaveBeenCalledOnce();
  });

  it("undoes a failed change in a list that the host sent during the call", async () => {
    const { app, grocery, row } = setUp(item("eggs"));
    const answers = holdCalls(app);
    const call = grocery.toggle("eggs");
    grocery.receive(list(item("eggs", true), item("milk")));
    answers[0]?.({ isError: true });
    await call;

    expect(row("eggs")).toMatchObject({ purchased: false, failed: true });
    expect(row("milk")).toBeDefined();
  });

  it("shows the completion toast once, after every call succeeds", async () => {
    const { app, grocery } = setUp(item("eggs"), item("milk"));
    const answers = holdCalls(app);
    const calls = [grocery.toggle("eggs"), grocery.toggle("milk")];
    answers[0]?.({});
    await calls[0];
    expect(showInfo).not.toHaveBeenCalled();

    answers[1]?.({});
    await calls[1];
    expect(showInfo).toHaveBeenCalledOnce();
  });

  it("ignores the second tap of a double tap", async () => {
    const { app, grocery, row } = setUp(item("eggs"), item("milk"));
    await grocery.toggle("eggs");
    await grocery.toggle("eggs");
    expect(app.callServerTool).toHaveBeenCalledOnce();
    expect(row("eggs")).toMatchObject({ purchased: true });
  });

  it("puts an item back by adding a copy in its place and deleting the purchased one", async () => {
    const { app, grocery, rows } = setUp(item("eggs", true), item("milk"));
    app.callServerTool.mockResolvedValueOnce({
      structuredContent: { items: [{ ...item("new"), ingredient: "eggs" }] },
    });
    await grocery.toggle("eggs");

    expect(app.callServerTool.mock.calls).toEqual([
      [
        {
          name: "add_grocery_items",
          arguments: { listUid: "list", items: [{ ingredient: "eggs", quantity: undefined, aisle: "" }] },
        },
      ],
      [{ name: "delete_grocery_item", arguments: { uid: "eggs" } }],
    ]);
    expect(rows().map((row) => [row.uid, row.purchased])).toEqual([
      ["new", false],
      ["milk", false],
    ]);
  });

  it("doesn't add the copy twice when a new list already contains it", async () => {
    const { app, grocery, rows } = setUp(item("eggs", true));
    const answers = holdCalls(app);
    const call = grocery.toggle("eggs");
    answers[0]?.({ structuredContent: { items: [item("new")] } });
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    grocery.receive(list(item("eggs", true), item("new")));
    answers[1]?.({});
    await call;
    expect(rows().map((row) => row.uid)).toEqual(["new"]);
  });

  it("adds the copy when the user clears the purchased item before the tool calls finish", async () => {
    const { app, grocery, rows } = setUp(item("eggs", true));
    const answers = holdCalls(app);
    const call = grocery.toggle("eggs");
    grocery.receive(list(item("milk")));
    answers[0]?.({ structuredContent: { items: [item("new")] } });
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]?.({ isError: true });
    await call;

    expect(rows().map((row) => row.uid)).toEqual(["milk", "new"]);
    // The purchased item is already gone, so the failed delete doesn't matter.
    expect(showInfo).not.toHaveBeenCalled();
  });

  it("doesn't add the copy to another list that the assistant opens before the tool calls finish", async () => {
    const { app, grocery, rows } = setUp(item("eggs", true));
    const answers = holdCalls(app);
    const call = grocery.toggle("eggs");
    grocery.receive({ structuredContent: { uid: "other", name: "Other", items: [item("milk")] } });
    answers[0]?.({ structuredContent: { items: [item("new")] } });
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]?.({});
    await call;

    expect(rows().map((row) => row.uid)).toEqual(["milk"]);
  });

  it("moves the items once when the assistant sends the list again during the move", async () => {
    const { app, grocery } = setUp(item("eggs", true));
    const answers = holdCalls(app);
    const call = grocery.movePurchasedToPantry();
    grocery.receive(list(item("eggs", true)));
    expect(grocery.store.getState()).toMatchObject({ removing: true });
    await grocery.movePurchasedToPantry();
    await grocery.toggle("eggs");
    expect(app.callServerTool).toHaveBeenCalledOnce();

    answers[0]?.({ isError: true });
    await call;
    expect(grocery.store.getState()).toMatchObject({ removing: false });
  });

  it("doesn't move an item that the user is putting back", async () => {
    const { app, grocery } = setUp(item("eggs", true), item("milk", true));
    holdCalls(app);
    void grocery.toggle("eggs");
    void grocery.movePurchasedToPantry();
    expect(app.callServerTool).toHaveBeenLastCalledWith({
      name: "move_grocery_items_to_pantry",
      arguments: { uids: ["milk"] },
    });
  });

  it("stays on the new list when the assistant opens it during a clear", async () => {
    const { app, grocery, rows } = setUp(item("eggs", true));
    const answers = holdCalls(app);
    const call = grocery.clearPurchased();
    answers[0]?.({});
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    grocery.receive({ structuredContent: { uid: "other", name: "Other", items: [item("milk", true)] } });
    answers[1]?.({ isError: true });
    await call;
    expect(rows().map((row) => row.uid)).toEqual(["milk"]);
  });

  it("keeps the purchased item when the server can't delete it", async () => {
    const { app, grocery, rows } = setUp(item("eggs", true));
    app.callServerTool
      .mockResolvedValueOnce({ structuredContent: { items: [item("new")] } })
      .mockResolvedValueOnce({ isError: true });
    await grocery.toggle("eggs");
    expect(rows().map((row) => row.uid)).toEqual(["eggs", "new"]);
  });

  it("doesn't add an item back when the list already has an unpurchased copy", async () => {
    const { app, grocery } = setUp(item("eggs", true), { ...item("other"), ingredient: "Eggs" });
    await grocery.toggle("eggs");
    expect(app.callServerTool).not.toHaveBeenCalled();
    expect(showInfo).toHaveBeenCalledWith("“eggs” is already on your list.");
  });

  it("keeps the purchased items when the user declines the server's confirmation", async () => {
    const { app, grocery, rows } = setUp(item("eggs", true));
    app.callServerTool.mockResolvedValueOnce({}).mockResolvedValueOnce(list(item("eggs", true)));
    await grocery.clearPurchased();
    expect(rows()).toHaveLength(1);
  });

  it("keeps the purchased items and shows an error when it can't read the list again", async () => {
    const { app, grocery, rows } = setUp(item("eggs", true), item("milk"));
    app.callServerTool.mockResolvedValueOnce({}).mockResolvedValueOnce({ isError: true });
    await grocery.movePurchasedToPantry();
    expect(app.callServerTool).toHaveBeenNthCalledWith(1, {
      name: "move_grocery_items_to_pantry",
      arguments: { uids: ["eggs"] },
    });
    expect(rows().map((row) => row.uid)).toEqual(["eggs", "milk"]);
    expect(showError).toHaveBeenCalledOnce();
  });
});
