import { okAsync } from "neverthrow";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { AisleApi } from "./api.js";
import type { AisleState, AisleWrites } from "./module.js";

import { makeAisle } from "../../../test/domains/aisle/__fixtures__/aisles.js";
import { useKernelHarness } from "../../../test/support/kernel-harness.js";
import { aisleSync } from "./sync.js";

const kh = useKernelHarness<AisleState, AisleWrites>("aisle");
beforeEach(kh.setup);
afterEach(kh.teardown);

it("keeps a deleted aisle out of the store and cache while Paprika's list still has it", async () => {
  const kept = makeAisle();
  const deleted = makeAisle();
  const state = kh.state();
  state.store.load([kept, deleted]);
  vi.mocked(kh.client().listAisles).mockReturnValue(okAsync([kept, deleted]));
  (await (kh.apiOf("aisle") as AisleApi).deleteAisle(deleted.uid))._unsafeUnwrap();

  (await aisleSync(state).reconcile({ state, deps: {}, infra: kh.infra() }))._unsafeUnwrap();

  expect(state.store.getAll()).toEqual([kept]);
  expect((await state.cache.getAll())._unsafeUnwrap()).toEqual([kept]);
});

it("keeps a renamed aisle's new name until Paprika returns it, then clears the pending mark", async () => {
  const old = makeAisle({ name: "Produce" });
  const renamed = { ...old, name: "Vegetables" };
  const state = kh.state();
  state.store.load([old]);
  vi.mocked(kh.client().listAisles).mockReturnValue(okAsync([old]));
  (await kh.writes().commitAisles([renamed]))._unsafeUnwrap();

  for (let i = 0; i < 2; i++) {
    (await aisleSync(state).reconcile({ state, deps: {}, infra: kh.infra() }))._unsafeUnwrap();
  }

  expect(state.store.getAll()).toEqual([renamed]);
  expect(state.store.isPendingUpsert(old.uid)).toBe(true);

  vi.mocked(kh.client().listAisles).mockReturnValue(okAsync([renamed]));
  (await aisleSync(state).reconcile({ state, deps: {}, infra: kh.infra() }))._unsafeUnwrap();

  expect(state.store.isPendingUpsert(old.uid)).toBe(false);
});
