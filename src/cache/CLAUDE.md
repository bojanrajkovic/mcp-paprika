# Disk Cache

`DiskCache` stores one JSON file per entity, so that the server doesn't have to fetch everything from Paprika again after a restart. A cache with extra behavior is in the directory of the code that uses it, such as `src/domains/recipe/disk.ts` and `src/auth/disk.ts`. Nothing in `src/cache/` imports from `src/auth/` or `src/domains/`.

## Sharp edges

- **A damaged entity file stops the server from starting.** If only `recipes/index.json` is damaged, the server starts, and the next sync fetches every recipe again.
- **If `recipes/index.json` is lost, our cache can still contain recipes that were deleted in Paprika.** Sync uses the index to find deleted recipes, so it misses any that aren't in the index.
- **If a write fails, the item stays in the cache's buffer,** and the next `flush` writes it. If a delete fails, a later sync tries the delete again.
- **Validate any key that a client supplies before you pass it to a cache.** Keys become file names, and the cache doesn't check them.
- **Don't call `put`, `remove`, or `flush` from a method that already holds the cache's lock.** The call would wait forever. Use `_putInner` and `_removeInner` instead.
- **Each cache has its own lock,** so if you read two caches, one can be newer than the other.
- **`get()` and `getAll()` read the disk, but `has()`, `size`, and `tryPut()` use a list of keys in memory.** If another process adds a file, only the first two see it.
