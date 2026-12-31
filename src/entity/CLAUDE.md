# Entity Stores

`EntityStore` is the base class of almost every entity's in-memory store. It also tracks pending writes, which stop a sync from undoing a change that we just made. `commit.ts` saves a local change to disk and memory.

## Pending writes

Paprika's list can show the old version of an item for a while after we change it. Each local write therefore marks its item as pending, and sync leaves pending items alone.

- **Sync clears the mark on a saved item when Paprika returns matching content.** For aisles and meal types, sync clears it as soon as the item appears in the list.
- **The mark on a deleted item stays until it expires,** because Paprika never confirms a delete.
- **Sync ignores the mark on a deleted aisle or meal type.** If Paprika's list still has the item, that sync puts the item back in our store, and a later sync removes it.
- **Every mark expires after `PAPRIKA_SYNC_PENDING_WRITE_TTL`,** which is 60 seconds by default. Only a sync that saved its changes removes expired marks, so marks last longer while syncs are failing.
- **Marks are off when that setting is 0 or background sync is disabled.** Without background sync, expired marks would never be removed.
- **If the local save fails after Paprika accepted the write, the mark is cleared** so that the next sync can correct our copy. A recipe's mark is cleared too, but the next sync can skip that recipe. Our copy can then stay out of date until the recipe changes in Paprika or the server restarts.

## Sharp edges

- **Save local changes through `commit.ts`,** which marks the item, saves it to disk, updates memory, and notifies Paprika in the right order. The recipe reconcile functions skip it on purpose, because they store what Paprika already has.
- **Loading an empty list still marks the store as synced.** An empty pantry is a valid result.
