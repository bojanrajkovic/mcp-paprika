import type { SyncContribution } from "../../kernel/sync.js";
import type { MealTypeState } from "./module.js";

import { syncReplaceAllEntity } from "../../paprika/sync.js";
import { mealTypesEqual } from "./types.js";

/**
 * Replaces the local meal types with Paprika's list, but skips any meal type that we just changed.
 *
 * This sync is in the `reference` tier because the meal and menu code looks up meal type names.
 * That tier runs before the core syncs. If this sync fails, the core syncs still run, and lookups
 * use the meal types that are already in memory.
 */
export function mealTypeSync(state: MealTypeState): SyncContribution<MealTypeState, never> {
  return {
    tier: "reference",
    reconcile: (ctx) =>
      syncReplaceAllEntity({
        fetch: () => ctx.infra.client.listMealTypes(),
        cache: ctx.state.cache,
        store: ctx.state.store,
        equals: mealTypesEqual,
        label: "meal types",
        log: ctx.infra.log,
      }).map(() => undefined),
    sweep: () => state.store.sweepPending(),
  };
}
