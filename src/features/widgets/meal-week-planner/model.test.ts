import { afterEach, describe, expect, it, vi } from "vitest";

import { addDays, canTurnWeek, mealBands, mondayOf, parseWeek, toLocalDate, weekDays, weekLabel } from "./model.js";

const meal = (uid: string, date: string, typeUid: string | null) => ({
  uid,
  name: uid,
  recipeUid: null,
  date,
  typeUid,
});
const payload = (overrides: Record<string, unknown>) => ({
  weekStart: "2026-06-08",
  meals: [],
  mealTypes: [{ uid: "breakfast", name: "Breakfast" }],
  ...overrides,
});
const parse = (overrides: Record<string, unknown> = {}) => {
  const week = parseWeek(payload(overrides));
  if (week === null) return expect.unreachable("parseWeek returned null for a valid payload");
  return week;
};

describe("toLocalDate", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["America/New_York", "2026-06-11T00:30:00Z", "2026-06-10"],
    ["Asia/Tokyo", "2026-06-10T20:00:00Z", "2026-06-11"],
  ])("returns the date in %s, not the UTC date", (zone, time, date) => {
    vi.stubEnv("TZ", zone);
    expect(toLocalDate(new Date(time))).toBe(date);
  });
});

describe("mondayOf", () => {
  it.each([
    ["2026-06-08", "2026-06-08"],
    ["2026-06-10", "2026-06-08"],
    ["2026-06-14", "2026-06-08"],
    ["2027-01-01", "2026-12-28"],
  ])("returns the Monday of the week that includes %s", (date, monday) => {
    expect(mondayOf(date)).toBe(monday);
  });
});

describe("canTurnWeek", () => {
  it.each([
    [0, [true, true]],
    [3, [true, true]],
    [4, [true, false]],
    [-4, [false, true]],
    [10, [true, false]],
    [-10, [false, true]],
  ])("from %i weeks away, returns %j for the previous and next week", (weeksAway, expected) => {
    const weekStart = addDays("2026-06-08", weeksAway * 7);
    expect([canTurnWeek(weekStart, -1, "2026-06-14"), canTurnWeek(weekStart, 1, "2026-06-14")]).toEqual(expected);
  });
});

describe("weekLabel", () => {
  it("shows both months when the week crosses into a new year", () => {
    expect(weekLabel("2026-12-28")).toBe("Dec 28 – Jan 3");
  });
});

describe("weekDays", () => {
  it("marks today and the days with meals", () => {
    const days = weekDays(parse({ meals: [meal("oats", "2026-06-09", "breakfast")] }), "2026-06-10");

    expect(days.map((day) => day.dayOfMonth)).toEqual([8, 9, 10, 11, 12, 13, 14]);
    expect(days.filter((day) => day.isPlanned).map((day) => day.weekday)).toEqual(["Tue"]);
    expect(days.filter((day) => day.isToday).map((day) => day.longDate)).toEqual(["Wednesday, June 10"]);
  });
});

describe("mealBands", () => {
  it("puts each meal in the cell for its type and day", () => {
    const [breakfast, ...others] = mealBands(parse({ meals: [meal("oats", "2026-06-09", "breakfast")] }));

    expect(breakfast?.cells.map((cell) => cell.map(({ uid }) => uid))).toEqual([[], ["oats"], [], [], [], [], []]);
    expect(others).toEqual([]);
  });

  it("puts meals without a known type in a last band that isn't plannable", () => {
    const bands = mealBands(
      parse({ meals: [meal("snack", "2026-06-08", null), meal("brunch", "2026-06-08", "deleted")] }),
    );

    expect(bands.map(({ label, plannable }) => ({ label, plannable }))).toEqual([
      { label: "Breakfast", plannable: true },
      { label: "Meal", plannable: false },
    ]);
    expect(bands[1]?.cells[0]?.map(({ uid }) => uid)).toEqual(["snack", "brunch"]);
  });
});

describe("parseWeek", () => {
  it.each([
    ["the week starts on a Wednesday", { weekStart: "2026-06-10" }],
    ["the month doesn't exist", { weekStart: "2026-13-07" }],
    ["the day doesn't exist", { weekStart: "2026-02-30" }],
    ["the start isn't a date", { weekStart: "Monday" }],
    ["the meals aren't an array", { meals: null }],
    ["the meal types are missing", { mealTypes: undefined }],
  ])("returns null when %s", (_reason, overrides) => {
    expect(parseWeek(payload(overrides))).toBeNull();
  });

  it("returns null for a missing payload", () => {
    expect(parseWeek(undefined)).toBeNull();
  });
});
