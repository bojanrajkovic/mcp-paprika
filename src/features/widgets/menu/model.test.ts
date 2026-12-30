import { describe, expect, it } from "vitest";

import { daySpan, menuSections, parseMenu } from "./model.js";

const row = (uid: string, day: number | null) => ({
  uid,
  day,
  name: uid,
  typeUid: null,
  typeName: null,
  recipeUid: null,
  recipe: null,
});

const menu = (days: number, items: ReturnType<typeof row>[]) => {
  const parsed = parseMenu({ uid: "menu", name: "Menu", days, notes: "", items });
  if (parsed === null) throw new Error("expected a menu");
  return parsed;
};

const outline = (m: ReturnType<typeof menu>) =>
  menuSections(m).map(({ from, to, items }) => [from, to, items.map((item) => item.uid)]);

describe("parseMenu", () => {
  it("rejects results that aren't menus", () => {
    expect(parseMenu(undefined)).toBeNull();
    expect(parseMenu({ uid: "r", name: "Recipe", ingredients: "", directions: "" })).toBeNull();
  });

  it("puts items with a missing or invalid day on day 1", () => {
    const { items } = menu(2, [row("none", null), row("zero", 0), row("nan", Number.NaN), row("fraction", 2.7)]);
    expect(items.map((item) => item.day)).toEqual([1, 1, 1, 2]);
  });

  it("treats an invalid length as 0 days", () => {
    expect(menu(Number.NaN, []).days).toBe(0);
    expect(menu(-3, []).days).toBe(0);
  });
});

describe("menuSections", () => {
  it("merges consecutive empty days", () => {
    expect(outline(menu(7, [row("a", 2), row("b", 6)]))).toEqual([
      [1, 1, []],
      [2, 2, ["a"]],
      [3, 5, []],
      [6, 6, ["b"]],
      [7, 7, []],
    ]);
  });

  it("shows items placed past the menu's last day", () => {
    const shrunk = menu(1, [row("a", 1), row("late", 3)]);
    expect(daySpan(shrunk)).toBe(3);
    expect(outline(shrunk)).toEqual([
      [1, 1, ["a"]],
      [2, 2, []],
      [3, 3, ["late"]],
    ]);
  });
});
