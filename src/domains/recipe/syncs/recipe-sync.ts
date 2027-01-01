import { errAsync, okAsync, ResultAsync } from "neverthrow";

import type { SyncContribution } from "../../../kernel/sync.js";
import type { DiffResult, RecipeSyncResult, SyncError } from "../../../paprika/sync-types.js";
import type { RecipeUid } from "../ids.js";
import type { RecipeState } from "../module.js";
import type { Recipe, RecipeEntry } from "../types.js";

import { PartialSyncError } from "../../../paprika/sync-types.js";

/**
 * Compare Paprika's list with the recipes in memory, and return the UIDs that were added,
 * changed, or removed. Each list entry includes a hash of the recipe's content, so sync
 * downloads only the recipes that are new or have a different hash.
 *
 * `cachedUids` contains the UID of every recipe in the disk cache. If a recipe's file
 * couldn't be deleted, its UID is still there after the recipe is removed from memory.
 */
export function diffRecipes(
  entries: ReadonlyArray<RecipeEntry>,
  local: ReadonlyArray<Recipe>,
  cachedUids: ReadonlyArray<RecipeUid>,
): DiffResult {
  const localHashes = new Map(local.map((r) => [r.uid, r.hash]));
  const listed = new Set(entries.map((e) => e.uid));
  return {
    added: entries.filter((e) => !localHashes.has(e.uid)).map((e) => e.uid),
    changed: entries.filter((e) => localHashes.has(e.uid) && localHashes.get(e.uid) !== e.hash).map((e) => e.uid),
    removed: [...new Set([...localHashes.keys(), ...cachedUids])].filter((uid) => !listed.has(uid)),
  };
}

/**
 * Recipe sync — the bespoke DIFF-AND-FETCH reconcile. NOT `syncReplaceAllEntity`:
 * recipes are the only entity with real content hashes, so sync
 * fetches only the recipes that {@link diffRecipes} reports as added or changed. Pending-write filtering (#57) and
 * observation-clearing-by-hash (#92) protect in-flight writes from being rolled
 * back by a concurrent sync cycle. Each fetched recipe lands on its own, so a
 * rate-limited cold start keeps (and flushes) what it got and errs with a
 * `PartialSyncError` the loop retries sooner (#483).
 *
 * `core` tier — runs first and in dependency order; `markSynced()` mid-cycle keeps
 * recipe tools available even if a later core reconcile fails. Returns a
 * `RecipeSyncResult` (counted in the sync change metrics) AND emits `recipe-changed`/
 * `recipe-removed` on the kernel re-index seam for discover (the two are independent —
 * see the emit comment).
 */
export function recipesSync(state: RecipeState): SyncContribution<RecipeState, never> {
  return {
    tier: "core",
    reconcile: (ctx) => {
      const { client, log } = ctx.infra;
      const { store, cache } = ctx.state.recipe;
      const isPending = (uid: RecipeUid): boolean => store.isPendingUpsert(uid) || store.isPendingDelete(uid);

      // 1. Recipe sync path
      log.debug("fetching recipe list");
      return client
        .listRecipes()
        .andThen((entries) => {
          log.debug({ count: entries.length }, "fetched recipe list");
          const diff = diffRecipes(entries, store.getAll(), cache.keys() as ReadonlyArray<RecipeUid>);
          log.debug(
            { added: diff.added.length, changed: diff.changed.length, removed: diff.removed.length },
            "recipe diff computed",
          );

          // Filter the diff through pending-writes (issue #57). A pending-upsert
          // means we just wrote this UID and the canonical list reflects pre-write
          // state; skip add/change/remove for it so sync doesn't roll back or
          // delete our local copy. A pending-delete means we just trashed this UID
          // and the canonical list may still have it; skip add/change so sync
          // doesn't resurrect our just-deleted recipe. We leave diff.removed
          // alone for pending-deletes: if the server actually no longer lists
          // the UID, honoring the removal is correct.
          const filteredRemoved = diff.removed.filter((uid) => !store.isPendingUpsert(uid));
          const filteredAdded = diff.added.filter((uid) => !isPending(uid));
          const filteredChanged = diff.changed.filter((uid) => !isPending(uid));
          return okAsync({ entries, filteredAdded, filteredChanged, filteredRemoved });
        })
        .andThen((acc) => {
          const uidsToFetch = [...acc.filteredAdded, ...acc.filteredChanged];
          if (uidsToFetch.length === 0) {
            return okAsync({ ...acc, fetchedRecipes: [] as Array<Recipe> });
          }
          log.debug({ count: uidsToFetch.length }, "fetching recipes");
          // Save each recipe as soon as its fetch finishes, so that the rest are still
          // saved when one fetch is rate-limited (#483).
          const landings = client.fetchRecipes(uidsToFetch).map((fetch) =>
            fetch.andThen((recipe): ResultAsync<Recipe | null, SyncError> => {
              // The user can change a recipe while it downloads, so check again here.
              if (isPending(recipe.uid)) return okAsync(null);
              return cache.put(recipe).map(() => {
                store.set(recipe);
                return recipe;
              });
            }),
          );
          return ResultAsync.fromSafePromise(Promise.all(landings)).andThen((settled) => {
            const fetchedRecipes: Array<Recipe> = [];
            const failures: Array<SyncError> = [];
            for (const landing of settled) {
              landing.match(
                (recipe) => {
                  if (recipe !== null) fetchedRecipes.push(recipe);
                },
                (error) => {
                  failures.push(error);
                },
              );
            }
            log.debug({ count: fetchedRecipes.length }, "fetched recipes");

            const [firstFailure] = failures;
            if (firstFailure === undefined) return okAsync({ ...acc, fetchedRecipes });
            if (fetchedRecipes.length === 0) return errAsync(firstFailure);

            // Partial progress: index what landed and flush it now, because the kernel
            // skips its own flush for an aborted cycle. The next cycle's diff then asks
            // only for what's still missing — even after a restart.
            log.warn({ landed: fetchedRecipes.length, failed: failures.length }, "recipe fetch partially failed");
            ctx.infra.indexEvents.emit({ type: "recipe-changed", recipes: fetchedRecipes });
            return cache
              .flush()
              .andThen(() =>
                errAsync(
                  new PartialSyncError({ landed: fetchedRecipes.length, failed: failures.length, cause: firstFailure }),
                ),
              );
          });
        })
        .andThen((acc) => {
          // Remove the recipes that were deleted in Paprika. If a file can't be deleted, the
          // recipe's UID is still in the cache, so the next sync tries to delete the file
          // again. That later attempt doesn't count as another removed recipe.
          const removedUids: Array<RecipeUid> = [];
          return ResultAsync.combine(
            // The user can change a recipe while others download, so check again here.
            acc.filteredRemoved
              .filter((uid) => !store.isPendingUpsert(uid))
              .map((uid) =>
                cache
                  .remove(uid)
                  .orElse((err) => {
                    log.error({ err, uid }, "couldn't delete a recipe's file; the next sync will try again");
                    return okAsync(undefined);
                  })
                  .map(() => {
                    if (store.get(uid) !== undefined) removedUids.push(uid);
                    store.delete(uid);
                  }),
              ),
          ).map(() => ({ ...acc, removedUids }));
        })
        .map(({ entries, filteredAdded, removedUids, fetchedRecipes }): RecipeSyncResult => {
          // Observation-based clearing for recipe pending-upserts: clear only when
          // the canonical entry's hash matches our local cache. UID presence alone
          // is insufficient for updates — the UID is already in entries with the
          // PRE-write hash while propagation is in flight, and clearing on UID
          // presence would drop protection on the first sync cycle and let the
          // next cycle re-fetch and overwrite our edit (codex P1, PR #92).
          for (const entry of entries) {
            if (!store.isPendingUpsert(entry.uid)) continue;
            const local = store.get(entry.uid);
            if (local !== undefined && local.hash === entry.hash) {
              store.clearPending(entry.uid);
            }
          }

          // Recipe sync is complete; mark the store as synced now so recipe tools
          // remain available even if a later core sync, such as pantry, fails.
          store.markSynced();

          // Partition fetched recipes: added vs updated.
          const addedSet = new Set(filteredAdded);
          const addedRecipes = fetchedRecipes.filter((r) => addedSet.has(r.uid));
          const updatedRecipes = fetchedRecipes.filter((r) => !addedSet.has(r.uid));

          // Drive the discover re-index seam. `recipe-changed` fires
          // EVERY cycle — even with no changes — because discover's handler runs its
          // startup-reconcile retry off this signal, so a recovered embeddings backend
          // self-heals without a recipe edit or restart (#177); the handler skips the
          // empty case. A tool-written recipe is pending here, so it's filtered out of this
          // diff and re-embedded via its own commit emit instead — no double-index.
          ctx.infra.indexEvents.emit({ type: "recipe-changed", recipes: [...addedRecipes, ...updatedRecipes] });
          if (removedUids.length > 0) {
            ctx.infra.indexEvents.emit({ type: "recipe-removed", uids: removedUids });
          }

          return {
            changeType: "recipes",
            changes: { added: addedRecipes, updated: updatedRecipes, removedUids },
          };
        });
    },
    sweep: () => state.recipe.store.sweepPending(),
  };
}
