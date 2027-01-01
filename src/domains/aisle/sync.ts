import type { SyncContribution } from "../../kernel/sync.js";
import type { AisleState } from "./module.js";

import { syncReplaceAllEntity } from "../../paprika/sync.js";
import { aislesEqual } from "./types.js";

/**
 * Replaces the local aisles with Paprika's list, but skips any aisle that we just changed.
 *
 * This sync is in the `reference` tier because the pantry and grocery code looks up aisle names.
 * That tier runs before the core syncs. If this sync fails, the core syncs still run, and lookups
 * use the aisles that are already in memory.
 */
export function aisleSync(state: AisleState): SyncContribution<AisleState, never> {
  return {
    tier: "reference",
    reconcile: (ctx) =>
      syncReplaceAllEntity({
        fetch: () => ctx.infra.client.listAisles(),
        cache: ctx.state.cache,
        store: ctx.state.store,
        equals: aislesEqual,
        label: "aisles",
        log: ctx.infra.log,
      }).map(() => undefined),
    sweep: () => state.store.sweepPending(),
  };
}
