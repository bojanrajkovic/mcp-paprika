import { okAsync } from "neverthrow";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { AisleApi } from "./api.js";
import type { AisleState } from "./module.js";

import { makeAisle } from "../../../test/domains/aisle/__fixtures__/aisles.js";
import { useKernelHarness } from "../../../test/support/kernel-harness.js";
import { aisleSync } from "./sync.js";

const kh = useKernelHarness<AisleState>("aisle");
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
