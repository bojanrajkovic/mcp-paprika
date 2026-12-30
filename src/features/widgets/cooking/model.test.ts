import { describe, expect, it } from "vitest";

import {
  doneScreen,
  formatMinutes,
  parseMealTypes,
  parseRecipe,
  producerOf,
  screenOf,
  selectedMealType,
} from "./model.js";

const step = (text: string, phase: "prep" | "cook", produces: string | null = null) => ({
  text,
  group: null,
  ingredientRefs: [0],
  produces,
  usesIntermediate: [],
  phase,
});
const PAYLOAD = {
  recipe_uid: "curry",
  name: "Curry",
  servings: "4",
  totalTime: "1 hr",
  prepTime: null,
  photoResourceUri: null,
  ingredients: [{ text: "1 onion", group: null }],
  prep: { activeMin: 12.4, passiveWaitMin: 0 },
  steps: [step("Grind the paste.", "prep", "paste"), step("Fry the paste.", "cook"), step("Simmer.", "cook", "sauce")],
};

function recipe() {
  const parsed = parseRecipe(PAYLOAD);
  if (parsed === null) throw new Error("The payload didn't parse");
  return parsed;
}

describe("parseRecipe", () => {
  it.each([
    ["a missing payload", undefined],
    ["a missing recipe UID", { ...PAYLOAD, recipe_uid: undefined }],
    ["an empty list of steps", { ...PAYLOAD, steps: [] }],
    ["ingredients that aren't a list", { ...PAYLOAD, ingredients: "1 onion" }],
  ])("returns null for %s", (_case, payload) => {
    expect(parseRecipe(payload)).toBeNull();
  });

  it("rounds the prep times, and replaces invalid ones with 0", () => {
    expect(parseRecipe({ ...PAYLOAD, prep: { activeMin: 12.4, passiveWaitMin: -5 } })?.prep).toEqual({
      activeMin: 12,
      passiveWaitMin: 0,
    });
    expect(parseRecipe({ ...PAYLOAD, prep: undefined })?.prep).toEqual({ activeMin: 0, passiveWaitMin: 0 });
  });

  it("replaces a step's missing lists with empty ones", () => {
    const parsed = parseRecipe({
      ...PAYLOAD,
      steps: [{ text: "Simmer.", group: null, produces: null, phase: "cook" }],
    });

    expect(parsed?.steps[0]).toMatchObject({ index: 0, ingredientRefs: [], usesIntermediate: [] });
  });

  it("removes duplicate ingredients from a step", () => {
    const parsed = parseRecipe({ ...PAYLOAD, steps: [{ ...step("Add half.", "cook"), ingredientRefs: [0, 0] }] });

    expect(parsed?.steps[0]?.ingredientRefs).toEqual([0]);
  });
});

describe("screenOf", () => {
  it("returns the prep screen for a prep-phase step, and the step's own screen for a cook-phase step", () => {
    const parsed = recipe();
    const screens = parsed.steps.map((each) => screenOf(parsed, each));

    expect(screens).toEqual([0, 1, 2]);
    expect(doneScreen(parsed)).toBe(3);
  });
});

describe("producerOf", () => {
  it("finds the step that produces the named item", () => {
    expect(producerOf(recipe(), "sauce")?.index).toBe(2);
    expect(producerOf(recipe(), "stock")).toBeUndefined();
  });
});

describe("formatMinutes", () => {
  it.each([
    [0, "0 min"],
    [59, "59 min"],
    [60, "1 hr"],
    [61, "1 hr 1 min"],
    [120, "2 hr"],
  ])("formats %i minutes as %s", (minutes, text) => {
    expect(formatMinutes(minutes)).toBe(text);
  });
});

describe("parseMealTypes", () => {
  it("keeps only the names, and returns null when there aren't any", () => {
    expect(parseMealTypes({ items: [{ name: "Dinner" }, null, { name: "" }, { name: "Brunch" }] })).toEqual([
      "Dinner",
      "Brunch",
    ]);
    expect(parseMealTypes({ items: [] })).toBeNull();
    expect(parseMealTypes(undefined)).toBeNull();
  });
});

describe("selectedMealType", () => {
  it("keeps the user's choice while the list still has it", () => {
    expect(selectedMealType(["Brunch", "Dinner"], "Brunch")).toBe("Brunch");
    expect(selectedMealType(["Lunch", "Dinner"], "Brunch")).toBe("Dinner");
  });

  it("selects the first name when the list doesn't include Dinner", () => {
    expect(selectedMealType(["Breakfast", "Supper"], null)).toBe("Breakfast");
  });
});
