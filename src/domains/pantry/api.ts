import type { ResultAsync } from "neverthrow";

import type { HasSynced } from "../../kernel/registry.js";
import type { PaprikaClientError } from "../../paprika/errors.js";
import type { AisleUid } from "../aisle/ids.js";
import type { PantryItemRow } from "./pantry-helpers.js";
import type { PantryItem } from "./types.js";

/**
 * Pantry's public contract — the surface grocery consumes via `ctx.deps.pantry`.
 * Scoped to exactly the live cross-domain call sites, nothing speculative:
 *   - `hasSynced` (inherited from {@link HasSynced}) — grocery gates the move and
 *     `delete_aisle` on pantry being warm;
 *   - `createItems` — the write that `move_grocery_items_to_pantry` needs;
 *   - `countItemsInAisle` — the reference count `delete_aisle`'s guard blocks on;
 *   - `toRows` — projects pantry items into their list-row payloads, resolving the
 *     aisle display name through pantry's own aisle dep, so grocery's move builds its
 *     structured response without reaching pantry's internal row helper.
 */
export interface PantryApi extends HasSynced {
  /**
   * Persist a batch of pantry items: POST to Paprika, then commit to the local
   * cache + store (the full `markPending → cache → flush → store → notifySync`
   * sequence). Called by grocery's `move_grocery_items_to_pantry`.
   *
   * Returns the server-saved items. An error means that Paprika created nothing, so
   * grocery can stop without deleting its items.
   */
  createItems(items: ReadonlyArray<PantryItem>): ResultAsync<ReadonlyArray<PantryItem>, PaprikaClientError>;
  /** How many pantry items reference an aisle — `delete_aisle`'s guard blocks while > 0. */
  countItemsInAisle(uid: AisleUid): number;
  /**
   * Project pantry items into their list-row payloads, resolving each item's aisle
   * display name through the live aisle catalog (pantry's own declared dep). Grocery's
   * `move_grocery_items_to_pantry` uses it to build the structured response for the
   * items it just created, so the aisle dependency stays private to pantry.
   */
  toRows(items: ReadonlyArray<PantryItem>): ReadonlyArray<PantryItemRow>;
}
