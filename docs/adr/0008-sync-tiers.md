# ADR-0008: Limit what a failed sync step can stop

**Status:** Accepted (2026-06-04)

## Context

Each sync cycle downloads several kinds of data from Paprika, one after another, and any download can fail. Stopping the whole cycle after a failure is safe but wasteful. If a request for the list of aisles fails, recipes should still sync.

No step needs data from another step, because names such as an aisle's are looked up when a tool runs.

## Decision

Sync steps belong to three tiers, which run in this order:

1. **Reference:** aisles, categories, and meal types.
2. **Core:** recipes, the pantry, and groceries.
3. **Additive:** meals, menus, and photos.

A failure in the reference or additive tier is logged, and the cycle continues. A failure in the core tier stops the cycle, and the server tries again in the next one.

Recipes sync first in the core tier, so a pantry or grocery failure can't keep the recipe tools waiting for their first sync.

## Rejected alternatives

- **Aisles and categories in the core tier.** One failed request for aisles would stop recipes from syncing.
- **Meal types in the core tier.** Only meals and menus use them, and a failed download of meals or menus doesn't stop the cycle either.
- **Aisles, categories, and meal types in the additive tier.** They'd be handled the same way, but the tier would then mix two unrelated kinds of data.

## Consequences

- When a reference step fails, tools use the last list that the server downloaded.
- After a cycle, some data can be newer than the rest. That's normal.
- Don't rely on the tier order to make one step's data available to another step.
- A new kind of lookup list belongs in the reference tier.
