import { errAsync, okAsync } from "neverthrow";
import { pino } from "pino";
import { describe, expect, it } from "vitest";

import type { CommitCache } from "./commit.js";

import { SILENT_LOG } from "../utils/log.js";
import { commitEntities, commitSlices, deleteOp, sliceOps, upsertOp } from "./commit.js";
import { EntityStore } from "./store.js";

// These tests cover the save steps that every domain shares. Each domain's save functions
// only call `commitEntities` or `commitSlices`, and the tool tests cover them.

interface Item {
  readonly uid: string;
  readonly name: string;
}

type TestError = { readonly message: string };

class TestStore extends EntityStore<Item, string> {}

/** A fake cache that records protocol-ordered calls into a shared log and fails on demand. */
function makeCache(
  log: string[],
  tag: string,
  failures: { put?: boolean; remove?: boolean; flush?: boolean } = {},
): CommitCache<Item, TestError> {
  return {
    put: (item) => {
      log.push(`${tag}.put(${item.uid})`);
      return failures.put ? errAsync({ message: `${tag} put failed` }) : okAsync(undefined);
    },
    remove: (key) => {
      log.push(`${tag}.remove(${key})`);
      return failures.remove ? errAsync({ message: `${tag} remove failed` }) : okAsync(undefined);
    },
    flush: () => {
      log.push(`${tag}.flush`);
      return failures.flush ? errAsync({ message: `${tag} flush failed` }) : okAsync(undefined);
    },
  };
}

/** A store whose pending marks also land in the shared call log, for ordering assertions. */
function makeStore(log: string[], tag: string): TestStore {
  const store = new TestStore();
  const base = {
    up: store.markPendingUpsert.bind(store),
    del: store.markPendingDelete.bind(store),
  };
  store.markPendingUpsert = (uid, at?) => {
    log.push(`${tag}.markUpsert(${uid})`);
    base.up(uid, at);
  };
  store.markPendingDelete = (uid, at?) => {
    log.push(`${tag}.markDelete(${uid})`);
    base.del(uid, at);
  };
  return store;
}

const item = (uid: string): Item => ({ uid, name: `item ${uid}` });

function makeEffects(log: string[]) {
  return {
    log: SILENT_LOG,
    onCommitted: () => {
      log.push("onCommitted");
    },
    finish: () => {
      log.push("finish");
      return okAsync<void, never>(undefined);
    },
  };
}

describe("commitEntities: op kinds drive mark / cache / store correctly", () => {
  it("upsert: marks upsert-intent, puts, sets, then effects in order", async () => {
    const log: string[] = [];
    const store = makeStore(log, "s");
    const cache = makeCache(log, "c");

    const result = await commitEntities({ store, cache }, [upsertOp(item("A"))], makeEffects(log));

    result._unsafeUnwrap();
    expect(log).toEqual(["s.markUpsert(A)", "c.put(A)", "c.flush", "onCommitted", "finish"]);
    expect(store.get("A")).toEqual(item("A"));
    expect(store.isPendingUpsert("A")).toBe(true);
  });

  it("upsert with markDelete (soft-delete): delete-intent mark, but the row is still put + set", async () => {
    const log: string[] = [];
    const store = makeStore(log, "s");
    const cache = makeCache(log, "c");

    const result = await commitEntities(
      { store, cache },
      [upsertOp(item("A"), { markDelete: true })],
      makeEffects(log),
    );

    result._unsafeUnwrap();
    expect(log).toEqual(["s.markDelete(A)", "c.put(A)", "c.flush", "onCommitted", "finish"]);
    expect(store.get("A")).toEqual(item("A"));
    expect(store.isPendingDelete("A")).toBe(true);
  });

  it("delete: delete-intent mark, cache remove, store delete", async () => {
    const log: string[] = [];
    const store = makeStore(log, "s");
    store.set(item("A"));
    const cache = makeCache(log, "c");

    const result = await commitEntities({ store, cache }, [deleteOp("A")], makeEffects(log));

    result._unsafeUnwrap();
    expect(log).toEqual(["s.markDelete(A)", "c.remove(A)", "c.flush", "onCommitted", "finish"]);
    expect(store.get("A")).toBeUndefined();
    expect(store.isPendingDelete("A")).toBe(true);
  });

  it("mixed batch: every mark lands before any cache op, one flush, one finish", async () => {
    const log: string[] = [];
    const store = makeStore(log, "s");
    store.set(item("B"));
    const cache = makeCache(log, "c");

    const result = await commitEntities(
      { store, cache },
      [upsertOp(item("A")), deleteOp("B"), upsertOp(item("C"))],
      makeEffects(log),
    );

    result._unsafeUnwrap();
    const firstCacheCall = log.findIndex((l) => l.startsWith("c."));
    const lastMark = log.map((l) => l.startsWith("s.mark")).lastIndexOf(true);
    // Vacuity guard: with no marks logged, lastMark would be -1 and the
    // ordering assertion below would pass without testing anything.
    expect(lastMark).toBe(2);
    expect(lastMark).toBeLessThan(firstCacheCall);
    expect(log.filter((l) => l === "c.flush")).toHaveLength(1);
    expect(log.filter((l) => l === "finish")).toHaveLength(1);
    expect(store.get("A")).toEqual(item("A"));
    expect(store.get("B")).toBeUndefined();
    expect(store.get("C")).toEqual(item("C"));
  });

  it("empty ops short-circuit: no marks, no flush, no effects", async () => {
    const log: string[] = [];
    const store = makeStore(log, "s");
    const cache = makeCache(log, "c");

    const result = await commitEntities({ store, cache }, [], makeEffects(log));

    result._unsafeUnwrap();
    expect(log).toEqual([]);
  });
});

describe("commitEntities: a failed disk write doesn't discard the change", () => {
  it("keeps the change in memory and its pending marks when the flush fails", async () => {
    const log: string[] = [];
    const store = makeStore(log, "s");
    store.set(item("B"));
    const cache = makeCache(log, "c", { flush: true });

    await commitEntities({ store, cache }, [upsertOp(item("A")), deleteOp("B")], makeEffects(log));

    expect(store.get("A")).toEqual(item("A"));
    expect(store.get("B")).toBeUndefined();
    expect(store.isPendingUpsert("A")).toBe(true);
    expect(store.isPendingDelete("B")).toBe(true);
    expect(log.slice(-2)).toEqual(["onCommitted", "finish"]);
  });

  it("removes the item from memory when deleting its file fails", async () => {
    const log: string[] = [];
    const store = makeStore(log, "s");
    store.set(item("A"));
    const cache = makeCache(log, "c", { remove: true });

    await commitEntities({ store, cache }, [deleteOp("A")], makeEffects(log));

    expect(store.get("A")).toBeUndefined();
    expect(store.isPendingDelete("A")).toBe(true);
    expect(log.slice(-2)).toEqual(["onCommitted", "finish"]);
  });

  it("logs the failure with the UIDs of the items", async () => {
    const errors: unknown[] = [];
    const store = makeStore([], "s");
    const cache = makeCache([], "c", { flush: true });
    const logger = pino({ base: null }, { write: (line: string) => errors.push(JSON.parse(line)) });

    await commitEntities({ store, cache }, [upsertOp(item("A"))], { ...makeEffects([]), log: logger });

    expect(errors).toMatchObject([{ level: 50, uids: ["A"], err: { message: "c flush failed" } }]);
  });
});

describe("commitSlices: the joint multi-slice commit (the photo-upload shape)", () => {
  it("two slices: all marks first, both caches' ops, both flushed, one finish", async () => {
    const log: string[] = [];
    const recipeStore = makeStore(log, "recipe");
    const photoStore = makeStore(log, "photo");
    const recipeCache = makeCache(log, "rc");
    const photoCache = makeCache(log, "pc");

    const result = await commitSlices(
      [
        sliceOps({ store: recipeStore, cache: recipeCache }, [upsertOp(item("R"))]),
        sliceOps({ store: photoStore, cache: photoCache }, [upsertOp(item("P"))]),
      ],
      makeEffects(log),
    );

    result._unsafeUnwrap();
    expect(log).toEqual([
      "recipe.markUpsert(R)",
      "photo.markUpsert(P)",
      "rc.put(R)",
      "pc.put(P)",
      "rc.flush",
      "pc.flush",
      "onCommitted",
      "finish",
    ]);
    expect(recipeStore.get("R")).toEqual(item("R"));
    expect(photoStore.get("P")).toEqual(item("P"));
  });

  it("keeps both slices' changes in memory when the first flush fails", async () => {
    const log: string[] = [];
    const recipeStore = makeStore(log, "recipe");
    const photoStore = makeStore(log, "photo");
    const recipeCache = makeCache(log, "rc", { flush: true });
    const photoCache = makeCache(log, "pc");

    await commitSlices(
      [
        sliceOps({ store: recipeStore, cache: recipeCache }, [upsertOp(item("R"))]),
        sliceOps({ store: photoStore, cache: photoCache }, [upsertOp(item("P"))]),
      ],
      makeEffects(log),
    );

    expect(recipeStore.get("R")).toEqual(item("R"));
    expect(photoStore.get("P")).toEqual(item("P"));
    expect(log.slice(-2)).toEqual(["onCommitted", "finish"]);
  });
});
