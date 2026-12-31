# Paprika Client

This directory holds the HTTP client for Paprika's cloud sync API, and `syncReplaceAllEntity`, which most domains use to sync. Each domain defines its own schemas and ID types. [`docs/wire-format.md`](../../docs/wire-format.md) describes Paprika's requests and responses.

## Sharp edges

- **Every recipe write computes a new content hash, except a permanent delete.** For a permanent delete, we send the hash that Paprika already has, because Paprika rejects a made-up hash.
- **`listMeals` checks each meal separately, and logs and skips the ones it can't read.** Paprika's apps leave out fields that look required, and one bad meal would otherwise stop every meal from syncing.
- **`PaprikaClient` has its own retry and circuit-breaker code instead of the shared helper in `src/utils/resilience.ts`.** It also retries network errors, and logs in again after a 401.
- **After each saved change, we send Paprika one notification so that other devices sync sooner.** If the notification fails, the change is still saved.

See the [entity guide](../entity/CLAUDE.md) for how sync treats items that we just changed, and the [kernel guide](../kernel/CLAUDE.md) for what happens when a sync fails.
