import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";

import { renderWidget } from "../../../../test/support/render-widget.js";
import { MealWeekPlannerApp } from "./App.js";

// The tests set the date to Wednesday, June 10, so the current week starts on Monday, June 8.
const NOW = new Date("2026-06-10T12:00:00Z");
const LAST_MONDAY = "2026-06-01";
const THIS_MONDAY = "2026-06-08";
const NEXT_MONDAY = "2026-06-15";

const MEAL_TYPES = [
  { uid: "breakfast", name: "Breakfast" },
  { uid: "dinner", name: "Dinner" },
];
const meal = (name: string, date: string, recipeUid: string | null = null, typeUid: string | null = "dinner") => ({
  uid: `${name} ${date}`,
  name,
  recipeUid,
  date,
  typeUid,
  typeName: null,
  scale: null,
});
const week = (weekStart: string, ...meals: ReturnType<typeof meal>[]) => ({ weekStart, meals, mealTypes: MEAL_TYPES });

const TACOS = {
  uid: "tacos",
  name: "Tacos",
  servings: "4",
  totalTime: "30 min",
  ingredients: "8 tortillas",
  directions: "Warm the tortillas.",
  photoResourceUri: "",
};

type Weeks = Record<string, unknown>;

/** Renders the planner with `payload`, and mocks a server that returns the given weeks. */
async function renderPlanner(weeks: Weeks, payload: unknown = weeks[THIS_MONDAY]) {
  const widget = await renderWidget(MealWeekPlannerApp);
  const reads: string[] = [];
  widget.app.callServerTool.mockImplementation(async ({ name, arguments: args }) => {
    if (name === "read_recipe") return { structuredContent: TACOS };
    reads.push(args.startDate);
    const structuredContent = weeks[args.startDate];
    return structuredContent === undefined ? { isError: true, content: [] } : { structuredContent };
  });
  widget.fireToolResult({ structuredContent: payload });
  await expect.element(page.getByRole("heading", { name: "Meal plan" })).toBeVisible();
  return { ...widget, reads };
}

const ALL_WEEKS: Weeks = {
  [LAST_MONDAY]: week(LAST_MONDAY, meal("Soup", "2026-06-07")),
  [THIS_MONDAY]: week(THIS_MONDAY, meal("Curry", "2026-06-08"), meal("Tacos", "2026-06-10", "tacos")),
  [NEXT_MONDAY]: week(NEXT_MONDAY, meal("Pizza", "2026-06-15"), meal("Risotto", "2026-06-17")),
};

const day = (name: string) => page.getByRole("button", { name, exact: true });
/**
 * The selected day's dinner in the phone layout. Search for text inside it, because the hidden wide
 * layout contains the same meals.
 */
const dinner = page.getByRole("region", { name: "Dinner" });
const nextWeek = page.getByRole("button", { name: "Next week" });
const previousWeek = page.getByRole("button", { name: "Previous week" });

/** Waits until the planner has requested the weeks before and after the current week. */
const waitForPrefetch = (reads: readonly string[]) =>
  vi.waitFor(() => expect(reads).toEqual(expect.arrayContaining([LAST_MONDAY, NEXT_MONDAY])));

/** Drags the day's meals sideways by `dx` pixels with a finger, then lifts the finger. */
function swipeDay(dx: number, fingers = 1): void {
  const target = page.getByRole("heading", { name: /^(Today|\w+day, )/ }).element();
  const fire = (type: string, x: number, count: number) =>
    target.dispatchEvent(
      new TouchEvent(type, {
        bubbles: true,
        touches: Array.from(
          { length: count },
          (_, identifier) => new Touch({ identifier, target, clientX: x, clientY: 300 }),
        ),
      }),
    );
  fire("touchstart", 200, 1);
  fire("touchmove", 200 + dx / 2, fingers);
  fire("touchmove", 200 + dx, fingers);
  fire("touchend", 200 + dx, 0);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("MealWeekPlannerApp", () => {
  it("opens on today, and shows another day's meals when the user clicks that day", async () => {
    await renderPlanner(ALL_WEEKS);

    await expect.element(page.getByRole("heading", { name: "Today" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Tacos" })).toBeVisible();
    await expect.element(day("Wednesday, June 10")).toHaveAttribute("aria-current", "date");

    await day("Monday, June 8").click();
    await expect.element(dinner.getByText("Curry")).toBeVisible();
    await expect.element(page.getByText("1 meal planned")).toBeVisible();
  });

  it("updates today's date when the user comes back after midnight", async () => {
    await renderPlanner(ALL_WEEKS);
    await expect.element(day("Wednesday, June 10")).toHaveAttribute("aria-current", "date");

    vi.setSystemTime(NOW.getTime() + 86_400_000);
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.element(day("Thursday, June 11")).toHaveAttribute("aria-current", "date");
  });

  it("reads the whole week when the first result has only some of the week's days", async () => {
    const { reads } = await renderPlanner(ALL_WEEKS, week(THIS_MONDAY, meal("Tacos", "2026-06-10", "tacos")));

    await expect.element(page.getByText("2 of 7 planned")).toBeVisible();
    expect(reads[0]).toBe(THIS_MONDAY);
  });

  it("shows an error when it can't read the whole week", async () => {
    await renderPlanner({}, week(THIS_MONDAY, meal("Tacos", "2026-06-10", "tacos")));

    await expect.element(page.getByText(/Couldn’t load the whole week/)).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Tacos" })).toBeVisible();
  });

  it("goes to a loaded week immediately and selects the same weekday", async () => {
    const { reads } = await renderPlanner(ALL_WEEKS);
    await waitForPrefetch(reads);

    await nextWeek.click();
    await expect.element(page.getByText("Jun 15 – Jun 21")).toBeVisible();
    await expect.element(page.getByRole("heading", { name: "Wednesday, June 17" })).toBeVisible();
    await expect.element(dinner.getByText("Risotto")).toBeVisible();
  });

  it("reads a week again when the user returns to it later", async () => {
    const weeks = { ...ALL_WEEKS };
    const { reads } = await renderPlanner(weeks);
    await waitForPrefetch(reads);

    weeks[NEXT_MONDAY] = week(NEXT_MONDAY, meal("Ramen", "2026-06-17"));
    vi.setSystemTime(NOW.getTime() + 60_000);
    await nextWeek.click();
    await expect.element(dinner.getByText("Ramen")).toBeVisible();

    delete weeks[THIS_MONDAY];
    await previousWeek.click();
    await expect.element(page.getByText(/Couldn’t refresh this week/)).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Tacos" })).toBeVisible();
  });

  it("stays on the current week when the next week doesn't load", async () => {
    await renderPlanner({ [THIS_MONDAY]: ALL_WEEKS[THIS_MONDAY] });
    await expect.element(page.getByText("2 of 7 planned")).toBeVisible();

    await nextWeek.click();
    await expect.element(page.getByText("Couldn’t load that week — try again.")).toBeVisible();
    await expect.element(page.getByText("Jun 8 – Jun 14")).toBeVisible();
  });

  it("disables the next arrow four weeks after the current week", async () => {
    const weeks = Object.fromEntries(
      ["2026-06-08", "2026-06-15", "2026-06-22", "2026-06-29", "2026-07-06"].map((date) => [date, week(date)]),
    );
    await renderPlanner(weeks);

    for (const label of ["Jun 15 – Jun 21", "Jun 22 – Jun 28", "Jun 29 – Jul 5", "Jul 6 – Jul 12"]) {
      await nextWeek.click();
      await expect.element(page.getByText(label)).toBeVisible();
    }
    await expect.element(nextWeek).toBeDisabled();
    await expect.element(previousWeek).toBeEnabled();
  });

  it("goes to the previous day after a swipe, and from Sunday to the next week's Monday", async () => {
    const { reads } = await renderPlanner(ALL_WEEKS);
    await waitForPrefetch(reads);

    swipeDay(200);
    await expect.element(page.getByRole("heading", { name: "Tuesday, June 9" })).toBeVisible();

    await day("Sunday, June 14").click();
    swipeDay(-200);
    await expect.element(page.getByRole("heading", { name: "Monday, June 15" })).toBeVisible();
    await expect.element(dinner.getByText("Pizza")).toBeVisible();
  });

  it("stays on the day when a second finger touches outside the pane", async () => {
    await renderPlanner(ALL_WEEKS);

    swipeDay(200, 2);
    await new Promise((resolve) => setTimeout(resolve, 50));
    await expect.element(page.getByRole("heading", { name: "Today" })).toBeVisible();
  });

  it("selects the same weekday in the next week when the user picks another day during the load", async () => {
    const { app } = await renderPlanner({ [THIS_MONDAY]: ALL_WEEKS[THIS_MONDAY] });
    await expect.element(page.getByText("2 of 7 planned")).toBeVisible();
    let finishRead = (_result: unknown): void => {};
    app.callServerTool.mockReturnValue(new Promise((resolve) => (finishRead = resolve)));

    await day("Sunday, June 14").click();
    swipeDay(-200);
    await expect.element(nextWeek).toBeDisabled();
    await day("Friday, June 12").click();
    finishRead({ structuredContent: ALL_WEEKS[NEXT_MONDAY] });

    await expect.element(page.getByRole("heading", { name: "Friday, June 19" })).toBeVisible();
  });

  it("opens a meal's recipe and returns to the same day", async () => {
    await renderPlanner(ALL_WEEKS);

    await page.getByRole("button", { name: "Tacos" }).click();
    await expect.element(page.getByText("Warm the tortillas.")).toBeVisible();
    await page.getByRole("button", { name: "Back to the week" }).click();
    await expect.element(page.getByRole("heading", { name: "Today" })).toBeVisible();
  });

  it("ignores a recipe that finishes loading after the user selects another day", async () => {
    const { app, reads } = await renderPlanner(ALL_WEEKS);
    await waitForPrefetch(reads);
    let finishRead = (_result: unknown): void => {};
    app.callServerTool.mockReturnValue(new Promise((resolve) => (finishRead = resolve)));

    await page.getByRole("button", { name: "Tacos" }).click();
    await day("Friday, June 12").click();
    finishRead({ structuredContent: TACOS });

    await new Promise((resolve) => setTimeout(resolve, 100));
    await expect.element(page.getByText("Warm the tortillas.")).not.toBeInTheDocument();
  });

  it("asks the assistant once to plan a meal, even after a double click", async () => {
    const { app } = await renderPlanner(ALL_WEEKS);

    await page.getByRole("button", { name: "Plan breakfast" }).dblClick();
    expect(app.sendMessage).toHaveBeenCalledExactlyOnceWith({
      role: "user",
      content: [{ type: "text", text: "Help me plan breakfast for today." }],
    });
  });

  it("goes to the new result's week when the host sends another result", async () => {
    const { fireToolResult, reads } = await renderPlanner(ALL_WEEKS);
    await waitForPrefetch(reads);
    await nextWeek.click();
    await expect.element(dinner.getByText("Risotto")).toBeVisible();

    fireToolResult({ structuredContent: ALL_WEEKS[THIS_MONDAY] });
    await expect.element(page.getByText("Jun 8 – Jun 14")).toBeVisible();
  });

  it("shows the whole week as a table on a wide screen", async () => {
    const { app } = await renderPlanner(ALL_WEEKS);
    await page.viewport(900, 700);

    await expect.element(page.getByRole("columnheader", { name: "Mon 8" })).toBeVisible();
    await expect.element(page.getByRole("cell", { name: "Curry" })).toBeVisible();

    await page.getByRole("button", { name: "Plan dinner for Friday, June 12" }).click();
    expect(app.sendMessage).toHaveBeenCalledWith({
      role: "user",
      content: [{ type: "text", text: "Help me plan dinner for Friday, June 12." }],
    });

    await page.getByRole("button", { name: "Tacos — Dinner, Wednesday, June 10" }).click();
    await expect.element(page.getByText("Warm the tortillas.")).toBeVisible();
  });

  it("shows a message when there are no meal types", async () => {
    await renderPlanner({}, { weekStart: NEXT_MONDAY, meals: [], mealTypes: [] });
    await expect.element(page.getByText("No meal types yet").first()).toBeVisible();
  });

  it("shows the server's error when the first read fails", async () => {
    const { fireToolResult } = await renderWidget(MealWeekPlannerApp);
    fireToolResult({ isError: true, content: [{ type: "text", text: "Paprika is offline." }] });

    await expect.element(page.getByText("Couldn’t load your meal plan")).toBeVisible();
    await expect.element(page.getByText("Paprika is offline.")).toBeVisible();
  });
});
