import type { App } from "@modelcontextprotocol/ext-apps";
import { createStore } from "zustand";

import type { ReceivedResult } from "../shared/host-bridge.js";
import type { PantryItemRow, PantryListStructured } from "../shared/server-types.js";

import { callTool, errorText } from "../shared/host-bridge.js";
import { dismissToast, showError, showInfo } from "../shared/show-toast.js";
import { type Expiry, expiry } from "./model.js";

export interface PantryRow extends PantryItemRow {
  readonly expiry: Expiry | null;
  /** True while a server call for this row is running. */
  readonly busy: boolean;
  /**
   * The reason that the row just moved back to the in-stock list. `PantryRowItem` uses it to pick
   * the flash color.
   */
  readonly returned: "failed" | "restocked" | null;
}

interface Pantry {
  readonly phase: "ready";
  readonly items: readonly PantryRow[];
  /**
   * Increases with each pantry from the server. Components use it as a React `key`, so a new pantry
   * resets their state.
   */
  readonly resultId: number;
  /** True once the "fully stocked" toast has shown, so it shows only once. */
  readonly celebrated: boolean;
  /** True while the server clears the out-of-stock items. */
  readonly clearing: boolean;
}

export type PantryState =
  | { readonly phase: "loading" }
  | { readonly phase: "error"; readonly message: string | null }
  | Pantry;

/** How long `--animate-flash` in `theme.css` runs. */
const FLASH_MS = 1100;

/** Returns the items from a `list_pantry_items` result, or null when the result isn't a pantry. */
function parseItems(data: Record<string, unknown> | undefined): readonly PantryRow[] | null {
  if (!Array.isArray(data?.["items"])) return null;
  const now = new Date();
  // The shape matches, so trust the remaining fields. An item without `inStock` counts as in stock.
  return (data as unknown as PantryListStructured).items.map((item) => ({
    ...item,
    inStock: item.inStock !== false,
    expiry: expiry(item.expirationDate, now),
    busy: false,
    returned: null,
  }));
}

export type PantryStore = ReturnType<typeof createPantryStore>;

/**
 * Creates the pantry's store, with the functions that make its server calls. A change shows
 * immediately. If the server call fails, the store undoes the change to that row.
 *
 * Several calls can run at once, and the assistant can send a new pantry during a call. So after
 * each call, the code finds the row again by its UID.
 */
export function createPantryStore(app: App) {
  const store = createStore<PantryState>()(() => ({ phase: "loading" }));
  let results = 0;

  const setItems = (update: (items: readonly PantryRow[]) => readonly PantryRow[]): void =>
    store.setState((state) => (state.phase === "ready" ? { ...state, items: update(state.items) } : state), true);
  const patch = (uid: string, change: Partial<PantryRow>): void =>
    setItems((items) => items.map((item) => (item.uid === uid ? { ...item, ...change } : item)));

  const setClearing = (clearing: boolean): void =>
    store.setState((state) => (state.phase === "ready" ? { ...state, clearing } : state), true);

  function show(items: readonly PantryRow[]): void {
    results += 1;
    const current = store.getState();
    // The assistant can send a pantry while the server clears items.
    const clearing = current.phase === "ready" && current.clearing;
    store.setState({ phase: "ready", items, resultId: results, celebrated: false, clearing }, true);
  }

  function flash(uid: string, returned: NonNullable<PantryRow["returned"]>): void {
    patch(uid, { returned });
    setTimeout(() => patch(uid, { returned: null }), FLASH_MS);
  }

  /** Returns the row with this UID, or undefined when it's gone or a server call for it is running. */
  function idleRow(uid: string): PantryRow | undefined {
    const state = store.getState();
    return state.phase === "ready" ? state.items.find((item) => item.uid === uid && !item.busy) : undefined;
  }

  /** Shows a pantry that the host sent. */
  function receive(result: ReceivedResult): void {
    const items = parseItems(result.structuredContent);
    if (items !== null) show(items);
    // If a later result isn't a pantry, the current one stays on screen.
    else if (store.getState().phase !== "ready") {
      store.setState({ phase: "error", message: errorText(result) }, true);
    }
  }

  async function markOut(uid: string): Promise<void> {
    const item = idleRow(uid);
    if (item === undefined) return;

    patch(uid, { inStock: false, busy: true });
    const { isError } = await callTool(app, "mark_pantry_item_out_of_stock", { uid });
    patch(uid, { inStock: isError, busy: false });

    if (isError) {
      flash(uid, "failed");
      showError("Couldn’t mark that item as out of stock. Try again.");
      return;
    }
    showInfo(`Marked “${item.ingredient}” as out of stock.`, { label: "Undo", onClick: () => void restock(uid) });
  }

  async function restock(uid: string): Promise<void> {
    if (idleRow(uid) === undefined) return;

    dismissToast();
    patch(uid, { inStock: true, busy: true });
    const { isError } = await callTool(app, "restock_pantry_item", { uid });
    patch(uid, { inStock: !isError, busy: false });

    if (isError) {
      showError("Couldn’t restock that item. Try again.");
      return;
    }
    flash(uid, "restocked");
    const pantry = store.getState();
    // A call that's still running can fail, so wait for all of them.
    if (pantry.phase === "ready" && !pantry.celebrated && pantry.items.every((row) => row.inStock && !row.busy)) {
      store.setState({ ...pantry, celebrated: true }, true);
      showInfo("Fully stocked.");
    }
  }

  /**
   * Removes the out-of-stock items, then reads the pantry again. The tool result is the same
   * whether the user confirms or declines, so only the new read shows which items are gone.
   */
  async function clearOutOfStock(): Promise<void> {
    const pantry = store.getState();
    if (pantry.phase !== "ready" || pantry.clearing) return;

    setClearing(true);
    await sendClear();
    setClearing(false);
  }

  async function sendClear(): Promise<void> {
    dismissToast();
    const { isError } = await callTool(app, "clear_out_of_stock_pantry_items", {});
    if (isError) {
      showError("Couldn’t clear the out-of-stock items. Try again.");
      return;
    }
    const read = await callTool(app, "list_pantry_items", {});
    const fresh = parseItems(read.structuredContent);
    if (fresh === null) showError("Couldn’t refresh the pantry, so it may be out of date.");
    else show(fresh);
  }

  return { store, receive, markOut, restock, clearOutOfStock };
}
