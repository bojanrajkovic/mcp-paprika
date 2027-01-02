import { it as base, describe, expect } from "vitest";

import { tempDir } from "../../../test/support/disk-caches.js";
import { builtToolNames, FEATURES_ON } from "../../../test/support/kernel-harness.js";

const it = base.extend("dir", tempDir);

describe("photo-gen module", () => {
  it("has the generate_recipe_photo tool only when photo generation is configured", async ({ dir }) => {
    expect(await builtToolNames("photo-gen", { cacheDir: dir })).toEqual([]);
    expect(await builtToolNames("photo-gen", { cacheDir: dir, config: FEATURES_ON })).toEqual([
      "generate_recipe_photo",
    ]);
  });
});
