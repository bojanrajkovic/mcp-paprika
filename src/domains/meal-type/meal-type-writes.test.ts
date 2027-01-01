import { errAsync, okAsync } from "neverthrow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Infra } from "../../kernel/registry.js";
import type { MealTypeApi } from "./api.js";
import type { MealTypeUid } from "./ids.js";
import type { MealTypeState, MealTypeWrites } from "./module.js";
import type { MealType } from "./types.js";

import { makeMealType } from "../../../test/domains/meal-type/__fixtures__/meal-types.js";
import { useTempDir } from "../../../test/support/disk-caches.js";
import { makeKernelInfra } from "../../../test/support/kernel-harness.js";
import { registeredModules } from "../../kernel/registry.js";
// Side-effect: populate the module registry so the meal-type module is resolvable.
import "../../kernel/modules.generated.js";
import { mealTypeSync } from "./sync.js";

/**
 * Drives the meal-type write path against the real module: `ensureMealType`
 * (auto-create mirroring aisle's ensureAisle) and the pending-write-aware reconcile.
 * Builds the real module (real DiskCache + MealTypeStore) on a temp cache dir with a
 * mock client, mirroring recipe-sync.test.ts.
 */
const builtins = (): MealType[] => [
  makeMealType({ uid: "breakfast-uid" as MealTypeUid, name: "Breakfast", originalType: 0, orderFlag: 0 }),
  makeMealType({ uid: "dinner-uid" as MealTypeUid, name: "Dinner", originalType: 2, orderFlag: 3 }),
];

describe("meal-type ensureMealType + pending-write reconcile", () => {
  const tmp = useTempDir("paprika-mealtype-");
  let infra: Infra;
  let state: MealTypeState;
  let api: MealTypeApi;
  let writes: MealTypeWrites;
  const listMealTypes = vi.fn();
  const saveMealType = vi.fn();
  const notifySync = vi.fn();

  beforeEach(async () => {
    await tmp.setup();
    listMealTypes.mockReset().mockReturnValue(okAsync([]));
    saveMealType.mockReset().mockImplementation((mt: MealType) => okAsync(mt));
    notifySync.mockReset().mockReturnValue(okAsync(undefined));
    infra = makeKernelInfra({ cacheDir: tmp.dir(), client: { listMealTypes, saveMealType, notifySync } });
    const mod = registeredModules().find((m) => m.id === "meal-type");
    if (mod === undefined) throw new Error("meal-type module not registered");
    const built = await mod.build(infra, {});
    state = built.state as MealTypeState;
    api = built.api as MealTypeApi;
    writes = built.writes as MealTypeWrites;
  });

  afterEach(async () => {
    await tmp.teardown();
  });

  it("creates a custom type on a name miss (order_flag = max+1, originalType null), marks it pending", async () => {
    state.store.load(builtins()); // marks the store synced

    const created = (await api.ensureMealType("Brunch"))._unsafeUnwrap();

    expect(created.name).toBe("Brunch");
    expect(created.originalType).toBeNull();
    expect(created.color).toBe("#000000");
    expect(created.orderFlag).toBe(4); // max(0, 3) + 1
    expect(saveMealType).toHaveBeenCalledOnce();
    expect(notifySync).toHaveBeenCalledOnce();
    // Committed to the store and shielded as pending-upsert until a sync confirms it.
    expect(state.store.resolveByName("Brunch")?.uid).toBe(created.uid);
    expect(state.store.isPendingUpsert(created.uid)).toBe(true);
  });

  it("returns the existing type on a case-insensitive name hit, without a POST", async () => {
    state.store.load(builtins());

    const got = (await api.ensureMealType("dinner"))._unsafeUnwrap();

    expect(got.uid).toBe("dinner-uid");
    expect(saveMealType).not.toHaveBeenCalled();
  });

  it("errs before the catalog has synced (cannot distinguish missing from not-loaded)", async () => {
    expect((await api.ensureMealType("Brunch"))._unsafeUnwrapErr()).toMatch(/not yet synced/);
    expect(saveMealType).not.toHaveBeenCalled();
  });

  it("rejects an empty/whitespace name", async () => {
    state.store.load(builtins());
    expect((await api.ensureMealType("   "))._unsafeUnwrapErr()).toMatch(/cannot be empty/);
    expect(saveMealType).not.toHaveBeenCalled();
  });

  it("keeps the new type when the disk write fails, so a retry can't create a duplicate", async () => {
    state.store.load(builtins());
    vi.spyOn(state.cache, "flush").mockReturnValue(
      errAsync({ context: "flush", message: "disk full", cause: undefined }),
    );

    const created = (await api.ensureMealType("Brunch"))._unsafeUnwrap();

    expect(created.name).toBe("Brunch");
    expect(saveMealType).toHaveBeenCalledOnce();
    expect(state.store.resolveByName("Brunch")?.uid).toBe(created.uid);
    expect(state.store.isPendingUpsert(created.uid)).toBe(true);
  });

  it("reconcile keeps a pending-upsert type absent from a stale list, then observation-clears", async () => {
    state.store.load(builtins());
    const created = (await api.ensureMealType("Brunch"))._unsafeUnwrap();
    expect(state.store.isPendingUpsert(created.uid)).toBe(true);

    // A sync whose canonical list predates the create (Brunch absent) must NOT drop it.
    listMealTypes.mockReturnValue(okAsync(builtins()));
    await mealTypeSync(state).reconcile({ state, deps: {}, infra });
    expect(state.store.resolveByName("Brunch")?.uid).toBe(created.uid); // merged back from cache
    expect(state.store.isPendingUpsert(created.uid)).toBe(true); // not yet observed → still shielded

    // Once the canonical list includes it, the pending mark clears on observation.
    listMealTypes.mockReturnValue(okAsync([...builtins(), created]));
    await mealTypeSync(state).reconcile({ state, deps: {}, infra });
    expect(state.store.resolveByName("Brunch")?.uid).toBe(created.uid);
    expect(state.store.isPendingUpsert(created.uid)).toBe(false); // cleared
  });

  it("keeps a deleted type out of the store and cache while Paprika's list still has it", async () => {
    const [kept, deleted] = builtins() as [MealType, MealType];
    state.store.load([kept, deleted]);
    listMealTypes.mockReturnValue(okAsync([kept, deleted]));
    (await api.deleteMealType(deleted.uid))._unsafeUnwrap();

    (await mealTypeSync(state).reconcile({ state, deps: {}, infra }))._unsafeUnwrap();

    expect(state.store.getAll()).toEqual([kept]);
    expect((await state.cache.getAll())._unsafeUnwrap()).toEqual([kept]);
  });

  it("keeps a renamed type's new name when Paprika returns the old name twice", async () => {
    const [old] = builtins() as [MealType];
    const renamed = { ...old, name: "Brunch" };
    state.store.load([old]);
    listMealTypes.mockReturnValue(okAsync([old]));
    (await writes.commitMealTypes([renamed]))._unsafeUnwrap();

    for (let i = 0; i < 2; i++) {
      (await mealTypeSync(state).reconcile({ state, deps: {}, infra }))._unsafeUnwrap();
    }

    expect(state.store.getAll()).toEqual([renamed]);
  });

  describe("resolveOrCreate (contract method)", () => {
    it("returns the resolved type on a name hit, without a POST", async () => {
      state.store.load(builtins());
      const result = await api.resolveOrCreate({ name: "Dinner" });
      expect(result).toEqual({ ok: true, resolved: expect.objectContaining({ uid: "dinner-uid" }) });
      expect(saveMealType).not.toHaveBeenCalled();
    });

    it("auto-creates a custom type for an unknown name (delegating to ensureMealType)", async () => {
      state.store.load(builtins());
      const result = await api.resolveOrCreate({ name: "Brunch" });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.resolved.name).toBe("Brunch");
        expect(result.resolved.originalType).toBeNull();
      }
      expect(saveMealType).toHaveBeenCalledOnce();
      expect(state.store.resolveByName("Brunch")?.uid).toBe(result.ok ? result.resolved.uid : "");
    });

    it("returns a ready-to-surface message for an unknown uid (no create)", async () => {
      state.store.load(builtins());
      const result = await api.resolveOrCreate({ uid: "missing-uid" as MealTypeUid });
      expect(result).toEqual({ ok: false, message: expect.stringContaining("missing-uid") });
      expect(saveMealType).not.toHaveBeenCalled();
    });

    it("returns a ready-to-surface message for an unknown builtin index (no create)", async () => {
      state.store.load(builtins());
      const result = await api.resolveOrCreate({ builtin: 3 });
      expect(result).toEqual({ ok: false, message: expect.stringContaining("index 3") });
      expect(saveMealType).not.toHaveBeenCalled();
    });
  });
});
