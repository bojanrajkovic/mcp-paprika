import { ResultAsync } from "neverthrow";

import type { SyncContribution } from "../../../kernel/sync.js";
import type { GroceryState } from "../module.js";

import { pruneOrphanCache } from "../../../paprika/sync.js";

/**
 * Grocery-ingredient sync — the bespoke replace-all reconcile. NOT
 * `syncReplaceAllEntity`: the ingredient catalog is a plain name-keyed store with no
 * pending-writes, so it does a direct `listGroceryIngredients`,
 * a no-aisle-row filter, manual
 * orphan-cache cleanup, then `store.load` + re-`put`. Reaches the domain's own
 * ingredient store and cache via `ctx.state.ingredients.*`.
 *
 * The no-aisle drop preserves the documented failure semantics: Paprika returns
 * `aisle_uid: null` for an ingredient never filed into an aisle (the schema coerces
 * null → ""). Such a row carries no aisle memory — resolving it yields the same
 * Miscellaneous default as no catalog entry at all — so the sync drops the
 * row and logs the number of dropped rows at debug.
 *
 * `core` tier — an `err` here aborts the cycle. Returns `void`: ingredient changes
 * aren't counted in the sync change metrics. NO `sweep` — the plain store
 * tracks no pending writes, so there is nothing to sweep; and so (unlike the
 * list/item sync factories) this one takes no `state` — its own store/cache are
 * reached through the `BootCtx` the kernel passes to `reconcile`.
 */
export function groceryIngredientsSync(): SyncContribution<GroceryState, "aisle" | "pantry"> {
  return {
    tier: "core",
    reconcile: (ctx) => {
      const { store, cache } = ctx.state.ingredients;
      const { client, log } = ctx.infra;

      // 6. Ingredient catalog sync (replace-all, no pending-writes)
      log.debug("fetching grocery ingredients");
      return client.listGroceryIngredients().andThen((groceryIngredients) => {
        log.debug({ count: groceryIngredients.length }, "fetched grocery ingredients");

        // Intentionally NOT filtered by `deleted`: grocery ingredients hard-delete, so
        // `listGroceryIngredients()` never returns a `deleted:true` row (only recipes soft-delete) —
        // the only drop below is the no-aisle one. See docs/architecture.md (Caching and sync).
        // Drop entries with no aisle (see the comment on this function). The count is logged
        // at debug because the same rows come back every cycle.
        const filteredIngredients = groceryIngredients.filter((i) => i.aisleUid !== "");
        const droppedNoAisle = groceryIngredients.length - filteredIngredients.length;
        if (droppedNoAisle > 0) {
          log.debug({ count: droppedNoAisle }, "dropped grocery ingredients with no aisle");
        }

        return cache.getAll().andThen((cachedIngredients) => {
          const cachedIngredientUids = new Set(cachedIngredients.map((i) => i.uid));
          const filteredIngredientUids = new Set(filteredIngredients.map((i) => i.uid));
          return pruneOrphanCache(
            cache,
            cachedIngredientUids,
            filteredIngredientUids,
            log,
            "grocery ingredients",
          ).andThen(() => {
            store.load(filteredIngredients);
            return ResultAsync.combine(filteredIngredients.map((i) => cache.put(i))).map(() => undefined);
          });
        });
      });
    },
  };
}
