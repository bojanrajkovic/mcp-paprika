import { ResultAsync } from "neverthrow";

import type { SyncContribution } from "../../kernel/sync.js";
import type { MealTypeState } from "./module.js";

import { pruneOrphanCache } from "../../paprika/sync.js";

/**
 * Meal-type sync — replace-all WITH pending-write filtering (mirrors aisle-sync, NOT
 * the `syncReplaceAllEntity` helper): it filters out pending rows, merges cached
 * pending-upserts back, removes orphans from the cache, then observation-clears
 * confirmed pending-upserts (a pending-upsert UID present in the canonical list means
 * the server confirmed the auto-create — clear now rather than at TTL). `ensureMealType`
 * is the write path that marks pending, so the `sweep` is live.
 *
 * `reference` tier — meal-types are a lookup catalog meal and menu resolve names
 * against at read time, alongside aisle and category. Runs best-effort ahead of core,
 * so a transient meal-type fetch failure degrades to the last-good catalog (consumers
 * gate on `hasSynced`, which latches) rather than aborting the primary data sync.
 * `core` was rejected: meal-type's consumers (meal, menu) are themselves best-effort,
 * so promotion would buy no ordering and only widen the abort blast-radius.
 */
export function mealTypeSync(state: MealTypeState): SyncContribution<MealTypeState, never> {
  return {
    tier: "reference",
    reconcile: (ctx) => {
      const { store, cache } = ctx.state;
      return ctx.infra.client.listMealTypes().andThen((mealTypes) =>
        cache.getAll().andThen((cachedMealTypes) => {
          // Intentionally NOT filtered by `deleted`: meal types hard-delete, so `listMealTypes()`
          // never returns a `deleted:true` row (only recipes soft-delete, via `inTrash`) — a
          // deleted-row filter would guard a state that cannot occur. See docs/architecture.md (Caching and sync).
          // Paprika's list can predate a change that we just made, so leave every pending type out of
          // it. Otherwise, sync would restore a type that we deleted. Then add back the cached copy of
          // each type that we created or edited.
          const incomingMealTypesFiltered = mealTypes.filter(
            (mt) => !store.isPendingUpsert(mt.uid) && !store.isPendingDelete(mt.uid),
          );
          const pendingUpsertedMealTypes = cachedMealTypes.filter((mt) => store.isPendingUpsert(mt.uid));
          const effectiveMealTypes = [...incomingMealTypesFiltered, ...pendingUpsertedMealTypes];

          const cachedMealTypeUids = new Set(cachedMealTypes.map((mt) => mt.uid));
          const effectiveMealTypeUids = new Set(effectiveMealTypes.map((mt) => mt.uid));
          return pruneOrphanCache(
            cache,
            cachedMealTypeUids,
            effectiveMealTypeUids,
            ctx.infra.log,
            "meal types",
          ).andThen(() => {
            store.load(effectiveMealTypes);
            return ResultAsync.combine(effectiveMealTypes.map((mt) => cache.put(mt))).map(() => {
              // Observation-clear: a pending-upsert UID present in the canonical list means the
              // create propagated, so clear now rather than waiting for the TTL sweep.
              for (const mealType of mealTypes) {
                if (store.isPendingUpsert(mealType.uid)) {
                  store.clearPending(mealType.uid);
                }
              }
            });
          });
        }),
      );
    },
    sweep: () => state.store.sweepPending(),
  };
}
