import type { App } from "@modelcontextprotocol/ext-apps";
import { createStore } from "zustand";

import type { ReceivedResult } from "../shared/host-bridge.js";
import type { GroceryItemRow, GroceryListReadStructured } from "../shared/server-types.js";

import { callTool, errorText } from "../shared/host-bridge.js";
import { showError, showInfo } from "../shared/show-toast.js";

export interface GroceryRow extends GroceryItemRow {
  /** True while a server call for this row is running. */
  readonly busy: boolean;
  /** True for `FLASH_MS` after a server call for this row fails. */
  readonly failed: boolean;
}

export interface GroceryList {
  readonly phase: "ready";
  readonly uid: string;
  readonly name: string;
  readonly items: readonly GroceryRow[];
  /**
   * True when the user removed the last items in this widget. False when the list was already empty
   * when it loaded.
   */
  readonly justCleared: boolean;
  /**
   * Increases with each list from the server. Components use it as a React `key`, so a new list
   * resets their state.
   */
  readonly resultId: number;
  /** True once the "that's the list" toast has shown, so it shows only once. */
  readonly celebrated: boolean;
  /** True while the server clears the purchased items or moves them to the pantry. */
  readonly removing: boolean;
}

export type GroceryState =
  | { readonly phase: "loading" }
  | { readonly phase: "error"; readonly message: string | null }
  | GroceryList;

const DOUBLE_TAP_MS = 300;
/** How long `--animate-flash` in `theme.css` runs. */
const FLASH_MS = 1100;

const toRow = (item: GroceryItemRow): GroceryRow => ({ ...item, busy: false, failed: false });

/** Returns the list from a `read_grocery_list` result, or null when the result isn't a list. */
function parseList(data: Record<string, unknown> | undefined): Pick<GroceryList, "uid" | "name" | "items"> | null {
  if (typeof data?.["uid"] !== "string" || data["uid"] === "" || !Array.isArray(data["items"])) return null;
  // The shape matches, so trust the remaining fields.
  const { uid, name, items } = data as unknown as GroceryListReadStructured;
  return { uid, name, items: items.map(toRow) };
}

export type GroceryStore = ReturnType<typeof createGroceryStore>;

/**
 * Creates the store for one grocery list, with the functions that make its server calls. A change
 * shows immediately. If the server call fails, the store undoes the change to that row.
 *
 * Several calls can run at once, and the assistant can send a new list during a call. So after each
 * call, the code finds the row again by its UID.
 */
export function createGroceryStore(app: App) {
  const store = createStore<GroceryState>()(() => ({ phase: "loading" }));
  const lastTaps = new Map<string, number>();
  let results = 0;

  const setList = (update: (list: GroceryList) => GroceryList): void =>
    store.setState((state) => (state.phase === "ready" ? update(state) : state), true);
  const setItems = (update: (items: readonly GroceryRow[]) => readonly GroceryRow[]): void =>
    setList((list) => ({ ...list, items: update(list.items) }));
  const patch = (uid: string, change: Partial<GroceryRow>): void =>
    setItems((items) => items.map((item) => (item.uid === uid ? { ...item, ...change } : item)));

  function show(list: Pick<GroceryList, "uid" | "name" | "items">, justCleared: boolean): void {
    results += 1;
    const current = store.getState();
    // The assistant can send a list while the server removes items.
    const removing = current.phase === "ready" && current.removing;
    store.setState({ phase: "ready", ...list, resultId: results, justCleared, celebrated: false, removing }, true);
  }

  function flash(uid: string): void {
    patch(uid, { failed: true });
    setTimeout(() => patch(uid, { failed: false }), FLASH_MS);
  }

  /** Shows a list that the host sent. */
  function receive(result: ReceivedResult): void {
    const list = parseList(result.structuredContent);
    if (list !== null) show(list, false);
    // If a later result isn't a list, the current list stays on screen.
    else if (store.getState().phase !== "ready") {
      store.setState({ phase: "error", message: errorText(result) }, true);
    }
  }

  /** Marks an item as purchased, or puts a purchased item back on the list. */
  async function toggle(uid: string): Promise<void> {
    const state = store.getState();
    const item = state.phase === "ready" ? state.items.find((row) => row.uid === uid) : undefined;
    if (state.phase !== "ready" || item === undefined || item.busy) return;
    // The server is already removing this item, so it's too late to put it back.
    if (item.purchased && state.removing) return;

    // A double tap would otherwise mark the item and then put it back.
    const now = performance.now();
    const lastTap = lastTaps.get(uid);
    if (lastTap !== undefined && now - lastTap < DOUBLE_TAP_MS) return;
    lastTaps.set(uid, now);

    await (item.purchased ? putBack(state, item) : markPurchased(uid));
  }

  async function markPurchased(uid: string): Promise<void> {
    patch(uid, { purchased: true, busy: true });
    const { isError } = await callTool(app, "mark_grocery_item_purchased", { uid });
    patch(uid, { purchased: !isError, busy: false });

    if (isError) {
      flash(uid);
      showError("Couldn’t mark that item as purchased. Try again.");
      return;
    }
    const list = store.getState();
    // A call that's still running can fail, so wait for all of them.
    if (list.phase === "ready" && !list.celebrated && list.items.every((row) => row.purchased && !row.busy)) {
      setList((current) => ({ ...current, celebrated: true }));
      showInfo("You’ve got everything. Clear the items or move them to your pantry.");
    }
  }

  /**
   * The server can't unmark a purchased item. So this adds a new copy of the item, then deletes the
   * purchased one.
   */
  async function putBack(list: GroceryList, item: GroceryRow): Promise<void> {
    const name = item.ingredient.toLowerCase();
    if (list.items.some((row) => !row.purchased && row.ingredient.toLowerCase() === name)) {
      showInfo(`“${item.ingredient}” is already on your list.`);
      return;
    }

    patch(item.uid, { busy: true });
    const add = await callTool(app, "add_grocery_items", {
      listUid: list.uid,
      // An empty string tells the server that the item has no aisle. If `aisle` is undefined, the
      // server picks one.
      items: [{ ingredient: item.ingredient, quantity: item.quantity ?? undefined, aisle: item.aisle ?? "" }],
    });
    if (add.isError) {
      patch(item.uid, { busy: false });
      flash(item.uid);
      showError("Couldn’t add that item back to the list. Try again.");
      return;
    }

    const remove = await callTool(app, "delete_grocery_item", { uid: item.uid });
    const added = add.structuredContent?.["items"];
    // If the host leaves the new row out of the result, the row shows up in the next list.
    const copies = Array.isArray(added) ? (added as readonly GroceryItemRow[]).slice(0, 1).map(toRow) : [];
    const current = store.getState();
    // The assistant can open another list during these calls.
    if (current.phase !== "ready" || current.uid !== list.uid) return;

    // A list that arrived during these calls can already contain the copy.
    const missing = copies.filter((copy) => !current.items.some((row) => row.uid === copy.uid));
    if (!current.items.some((row) => row.uid === item.uid)) {
      // The user may have already cleared the purchased item.
      setItems((items) => [...items, ...missing]);
      return;
    }
    setItems((items) =>
      items.flatMap((row) => {
        if (row.uid !== item.uid) return [row];
        return remove.isError ? [{ ...row, busy: false }, ...missing] : missing;
      }),
    );
    if (remove.isError) showInfo("The item is back on your list, but the purchased copy is still there.");
  }

  /**
   * Runs a tool that removes the purchased items, then reads the list again. The tool result is the
   * same whether the user confirms or declines, so only the new list shows which items are gone.
   */
  async function removePurchased(tool: string, args: (list: GroceryList) => Record<string, unknown>, error: string) {
    const list = store.getState();
    if (list.phase !== "ready" || list.removing) return;

    setList((current) => ({ ...current, removing: true }));
    await sendRemoval(list, tool, args(list), error);
    setList((current) => ({ ...current, removing: false }));
  }

  async function sendRemoval(list: GroceryList, tool: string, args: Record<string, unknown>, error: string) {
    const { isError } = await callTool(app, tool, args);
    if (isError) {
      showError(error);
      return;
    }
    const read = await callTool(app, "read_grocery_list", { lookup: { uid: list.uid } });
    const current = store.getState();
    // The assistant can open another list during these calls.
    if (current.phase !== "ready" || current.uid !== list.uid) return;

    const fresh = parseList(read.structuredContent);
    if (fresh === null) showError("Couldn’t refresh the list, so it may be out of date.");
    else show(fresh, fresh.items.length === 0);
  }

  const clearPurchased = () =>
    removePurchased(
      "clear_purchased_grocery_items",
      (list) => ({ listUid: list.uid }),
      "Couldn’t clear the purchased items. Try again.",
    );

  const movePurchasedToPantry = () =>
    removePurchased(
      "move_grocery_items_to_pantry",
      // The user can be putting a busy row back on the list.
      (list) => ({ uids: list.items.filter((row) => row.purchased && !row.busy).map((row) => row.uid) }),
      "Couldn’t move the purchased items to your pantry. Try again.",
    );

  return { store, receive, toggle, clearPurchased, movePurchasedToPantry };
}
