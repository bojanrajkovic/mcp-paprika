import { describe, expect, it } from "vitest";

import { expiry, groupByAisle } from "./model.js";

describe("expiry", () => {
  const now = new Date(2026, 5, 15, 18, 30);

  it.each([
    ["2026-06-14 00:00:00", { status: "expired", label: "expired 1d ago" }],
    ["2026-06-15 00:00:00", { status: "soon", label: "expires today" }],
    ["2026-06-16 00:00:00", { status: "soon", label: "expires in 1d" }],
    ["2026-06-22 00:00:00", { status: "soon", label: "expires in 7d" }],
    ["2026-06-23 00:00:00", null],
    ["someday", null],
    [null, null],
  ])("returns the label for %s", (date, expected) => {
    expect(expiry(date, now)).toEqual(expected);
  });
});

describe("groupByAisle", () => {
  it("sorts aisles and items by name, and puts items without an aisle last", () => {
    const item = (ingredient: string, aisle: string | null) => ({ ingredient, aisle });
    const groups = groupByAisle([
      item("Batteries", null),
      item("Paprika", "Spices"),
      item("Milk", "Dairy"),
      item("Cumin", "Spices"),
    ]);
    expect(groups.map(({ key, items }) => [key, ...items.map((i) => i.ingredient)])).toEqual([
      ["Dairy", "Milk"],
      ["Spices", "Cumin", "Paprika"],
      ["Other", "Batteries"],
    ]);
  });
});
