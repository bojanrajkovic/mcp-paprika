import type { ResultAsync as ResultAsyncType } from "neverthrow";
import { okAsync, ResultAsync } from "neverthrow";
import type { Logger } from "pino";

import type { EntityStore } from "./store.js";

/**
 * Saves a change to our own copy, after Paprika has accepted it:
 *
 *   mark each item as pending
 *     → write to the disk cache, then flush each cache once
 *     → update memory
 *     → onCommitted (index events), then finish (tell Paprika's apps to sync)
 *
 * The marks come first because a sync can read a list from Paprika that doesn't have
 * the change yet. Sync leaves a marked item alone until Paprika's list includes the
 * change or the mark expires.
 *
 * If a disk write fails, {@link commitSlices} logs the error and runs the remaining
 * steps. Paprika already has the change. If we discarded it here, the next edit would
 * start from the old copy in memory and undo the change in Paprika.
 *
 * `DiskCache` keeps an unwritten item in its buffer, and the next flush writes it. If a
 * file can't be deleted, a later sync tries again. Recipe sync checks only the recipes in
 * memory, so it tries again only after a restart loads the leftover file. The first sync
 * after a restart also downloads any change that isn't on disk.
 *
 * {@link CommitCache} describes the cache by its methods, and the caller passes the
 * `finish` step, so this file doesn't import `src/cache` or `src/paprika`.
 */

/** The log message for a failed disk write. */
export const DISK_WRITE_FAILED =
  "disk cache write failed; the change is in memory, and a later save or sync will update the disk";

/** The cache methods that a save uses. `DiskCache` and the test fakes both have them. */
export interface CommitCache<T, E> {
  put(item: T): ResultAsyncType<void, E>;
  remove(key: string): ResultAsyncType<void, E>;
  flush(): ResultAsyncType<void, E>;
}

/** A store+cache pair, the shape every domain's `*State` slice already has. */
export interface CommitTarget<T extends { uid: UID }, UID extends string, E> {
  readonly store: EntityStore<T, UID>;
  readonly cache: CommitCache<T, E>;
}

/**
 * One entity operation within a commit. Two kinds, because payloads follow the
 * row's fate: an upsert writes the row (`cache.put` + `store.set`), a delete
 * removes it (`cache.remove` + `store.delete`). `markDelete` modulates only
 * the pending mark: recipe's trash is an upsert (the row survives, `inTrash`
 * flipped) whose sync-facing intent is a delete, so the UID must be shielded
 * as one. The invalid fourth combination — remove the row but mark
 * upsert-intent — is unrepresentable.
 */
export type CommitOp<T, UID extends string> =
  | { readonly kind: "upsert"; readonly item: T; readonly markDelete: boolean }
  | { readonly kind: "delete"; readonly uid: UID };

/** An upsert op; `markDelete` for the soft-delete shape (row kept, delete-intent mark). */
export const upsertOp = <T>(
  item: T,
  opts?: { readonly markDelete?: boolean },
): { readonly kind: "upsert"; readonly item: T; readonly markDelete: boolean } => ({
  kind: "upsert",
  item,
  markDelete: opts?.markDelete ?? false,
});

/** A hard-delete op (row removed from cache and store). */
export const deleteOp = <UID extends string>(uid: UID): { readonly kind: "delete"; readonly uid: UID } => ({
  kind: "delete",
  uid,
});

/**
 * The standard classifier for entities carrying Paprika's `deleted` flag:
 * deleted → hard delete, else upsert. NOT universal — recipe's trash is a
 * soft-delete (`upsertOp(saved, { markDelete: saved.inTrash })`: the row
 * survives with delete-intent marked), so reach for that shape, not this one,
 * when the entity must outlive its delete flag.
 */
export const deletedFlagOp = <T extends { readonly uid: UID; readonly deleted: boolean }, UID extends string>(
  item: T,
): CommitOp<T, UID> => (item.deleted ? deleteOp(item.uid) : upsertOp(item));

/** The per-commit side effects, supplied by the owning domain. */
export interface CommitEffects {
  /** The logger for failed disk writes. */
  readonly log: Logger;
  /** Runs after the memory updates and before `finish`. Domains use it to emit index events. */
  readonly onCommitted?: () => void;
  /** The tail nudge, exactly once per commit: `() => notifySyncBestEffort(client, log)`. */
  readonly finish: () => ResultAsyncType<void, never>;
}

/**
 * One slice's contribution to a commit, generics erased behind lazy thunks so
 * heterogeneous slices (recipe + photo in one joint commit) can share a
 * protocol run. Methods are invoked by {@link commitSlices} in protocol order;
 * `cacheOps()` STARTS the cache I/O, so it is never called before `mark()`.
 */
export interface SliceCommit<E> {
  readonly uids: ReadonlyArray<string>;
  mark(): void;
  cacheOps(): ReadonlyArray<ResultAsyncType<void, E>>;
  flush(): ResultAsyncType<void, E>;
  apply(): void;
}

/** Bind a slice and its ops into a {@link SliceCommit} bundle for {@link commitSlices}. */
export function sliceOps<T extends { uid: UID }, UID extends string, E>(
  target: CommitTarget<T, UID, E>,
  ops: ReadonlyArray<CommitOp<T, UID>>,
): SliceCommit<E> {
  const uidOf = (op: CommitOp<T, UID>): UID => (op.kind === "delete" ? op.uid : op.item.uid);
  return {
    uids: ops.map(uidOf),
    mark: () => {
      for (const op of ops) {
        if (op.kind === "upsert" && !op.markDelete) target.store.markPendingUpsert(op.item.uid);
        else target.store.markPendingDelete(uidOf(op));
      }
    },
    cacheOps: () => ops.map((op) => (op.kind === "delete" ? target.cache.remove(op.uid) : target.cache.put(op.item))),
    flush: () => target.cache.flush(),
    apply: () => {
      for (const op of ops) {
        if (op.kind === "delete") target.store.delete(op.uid);
        else target.store.set(op.item);
      }
    },
  };
}

/**
 * Saves one or more slices together. Each step finishes for every slice before the next
 * step starts, and `onCommitted` and `finish` run once.
 */
export function commitSlices<E>(
  slices: ReadonlyArray<SliceCommit<E>>,
  effects: CommitEffects,
): ResultAsyncType<void, never> {
  const uids = slices.flatMap((s) => s.uids);
  if (uids.length === 0) return okAsync(undefined);

  for (const s of slices) s.mark();

  // One failed write doesn't stop the others, because the rest of the change still needs saving.
  const logFailures = (errors: ReadonlyArray<E>): ResultAsyncType<void[], never> => {
    for (const err of errors) effects.log.error({ err, uids }, DISK_WRITE_FAILED);
    return okAsync([]);
  };

  return ResultAsync.combineWithAllErrors(slices.flatMap((s) => [...s.cacheOps()]))
    .orElse(logFailures)
    .andThen(() => ResultAsync.combineWithAllErrors(slices.map((s) => s.flush())))
    .orElse(logFailures)
    .andThen(() => {
      for (const s of slices) s.apply();
      effects.onCommitted?.();
      return effects.finish();
    });
}

/** The common case: commit ops against a single store+cache slice. */
export function commitEntities<T extends { uid: UID }, UID extends string, E>(
  target: CommitTarget<T, UID, E>,
  ops: ReadonlyArray<CommitOp<T, UID>>,
  effects: CommitEffects,
): ResultAsyncType<void, never> {
  return commitSlices([sliceOps(target, ops)], effects);
}
