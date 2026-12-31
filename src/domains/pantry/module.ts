import { join } from "node:path";

import type { ResultAsync } from "neverthrow";

import type { PantryApi } from "./api.js";
import type { PantryItem } from "./types.js";

import { DiskCache } from "../../cache/disk-cache.js";
import { hydrateStore } from "../../cache/hydrate.js";
import { commitEntities, deletedFlagOp } from "../../entity/commit.js";
import { defineModule, register } from "../../kernel/registry.js";
import { notifySyncBestEffort } from "../../paprika/client.js";
import { resolvePendingWriteTtl } from "../../utils/config.js";
import { unwrapAtBoot } from "../../utils/errors.js";
import { pantryItemToRow } from "./pantry-helpers.js";
import { PantryStore } from "./store.js";
import { pantrySync } from "./sync.js";
import { addPantryItemsTool } from "./tools/batch-add.js";
import { clearOutOfStockPantryItemsTool } from "./tools/clear.js";
import { deletePantryItemTool } from "./tools/delete.js";
import { getPantryItemTool } from "./tools/get.js";
import { listPantryItemsTool } from "./tools/list.js";
import { pantryStockTools } from "./tools/stock.js";
import { updatePantryItemTool } from "./tools/update.js";
import { pantryDiskDescriptor } from "./types.js";

declare module "../../kernel/registry.js" {
  interface DomainRegistry {
    pantry: PantryApi;
  }
}

/** The pantry module's state — a single store + cache pair (single-entity Data domain). */
export interface PantryState {
  readonly store: PantryStore;
  readonly cache: DiskCache<PantryItem>;
}

/**
 * Pantry's write chokepoints (`ctx.writes`), invoked by its own update / stock /
 * delete / batch-add tools.
 */
export interface PantryWrites {
  /**
   * Persist a saved pantry item to cache + store, then nudge cloud sync. Branches
   * on `saved.deleted` (upsert vs remove). Used by the update/stock/delete tools.
   */
  commitPantryItem(saved: Readonly<PantryItem>): ResultAsync<void, never>;
  /**
   * Saves several pantry items with one cache flush and one `notifySync`. The batch-add
   * tool calls it directly, and grocery's move tool calls it through `createItems`.
   */
  commitPantryItemsBatch(items: ReadonlyArray<Readonly<PantryItem>>): ResultAsync<void, never>;
}

register(
  defineModule("pantry", ["aisle"])
    .state<PantryState>(async (infra) => {
      const store = new PantryStore({ pendingWriteTtlMs: resolvePendingWriteTtl(infra.config) });
      // Disk is flat: the cache's subdir is the original `<cacheDir>/pantry`
      // (the cache is un-namespaced, so there is no migration).
      const cache = new DiskCache<PantryItem>({
        ...pantryDiskDescriptor,
        subdir: join(infra.cacheDir, pantryDiskDescriptor.subdir),
        log: infra.log,
      });
      unwrapAtBoot(await cache.init(), "pantry cache init");
      // Warm the store from cache so tools work on a warm restart before the first sync.
      unwrapAtBoot(await hydrateStore(cache, store), "pantry cache hydrate");
      return { store, cache };
    })
    .build((state, infra, deps) => {
      // ---- Pantry write chokepoints ----
      // Assembled here (not in `.state`) because they close over `infra.client`,
      // keeping PantryState pure. The commit chokepoints are internal —
      // pantry's own tools reach them via `ctx.writes` — while `createItems` is the
      // sibling-facing contract write grocery's move consumes via `ctx.deps.pantry`.
      //
      // The functions below run the shared save steps in src/entity/commit.ts on pantry's
      // store and cache.
      const pantryFx = { log: infra.log, finish: () => notifySyncBestEffort(infra.client, infra.log) };
      const commitPantryItem: PantryWrites["commitPantryItem"] = (saved) =>
        commitEntities(state, [deletedFlagOp(saved)], pantryFx);
      const commitPantryItemsBatch: PantryWrites["commitPantryItemsBatch"] = (items) =>
        commitEntities(state, items.map(deletedFlagOp), pantryFx);

      const createItems: PantryApi["createItems"] = (items) =>
        infra.client.savePantryItems(items).andThen((saved) => commitPantryItemsBatch(saved).map(() => saved));

      return {
        api: {
          hasSynced: () => state.store.hasSynced,
          createItems,
          countItemsInAisle: (uid) => state.store.getAll().filter((i) => i.aisleUid === uid).length,
          // Resolve the aisle display name through pantry's own aisle dep so the
          // catalog dependency stays private — grocery's move calls this instead of
          // importing pantryItemToRow and passing ctx.deps.aisle itself.
          toRows: (items) => items.map((i) => pantryItemToRow(i, deps.aisle)),
        },
        writes: { commitPantryItem, commitPantryItemsBatch },
        tools: [
          listPantryItemsTool,
          getPantryItemTool,
          addPantryItemsTool,
          updatePantryItemTool,
          ...pantryStockTools,
          deletePantryItemTool,
          clearOutOfStockPantryItemsTool,
        ],
        syncs: [pantrySync(state)],
        flush: () => state.cache.flush(),
      };
    }),
);
