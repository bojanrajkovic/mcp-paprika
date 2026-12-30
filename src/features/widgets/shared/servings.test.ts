import { describe, expect, it } from "vitest";

import { servingsText } from "./servings.js";

describe("servingsText", () => {
  it.each([
    ["4", "4 servings"],
    ["1", "1 serving"],
    ["4-6", "4-6 servings"],
    ["4 to 6", "4 to 6 servings"],
    ["1½", "1½ servings"],
    ["4 servings", "4 servings"],
    ["Makes 12 rolls", "Makes 12 rolls"],
    [" ", null],
    [null, null],
  ])("turns %j into %j", (servings, expected) => {
    expect(servingsText(servings)).toBe(expected);
  });
});
