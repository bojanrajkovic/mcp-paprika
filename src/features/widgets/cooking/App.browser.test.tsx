import { describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";

import { renderWidget } from "../../../../test/support/render-widget.js";
import { CookingApp } from "./App.js";

const step = (text: string, phase: "prep" | "cook", rest: Record<string, unknown> = {}) => ({
  text,
  group: null,
  ingredientRefs: [],
  produces: null,
  usesIntermediate: [],
  phase,
  ...rest,
});
const BENEDICT = {
  recipe_uid: "benedict",
  name: "Eggs Benedict",
  servings: "2",
  totalTime: "30 min",
  prepTime: "15 min",
  photoResourceUri: null,
  ingredients: [
    { text: "2 egg yolks", group: "Sauce" },
    { text: "4 eggs", group: "To assemble" },
  ],
  prep: { activeMin: 12, passiveWaitMin: 90 },
  steps: [
    step("Separate the yolks.", "prep", { group: "Sauce", produces: "yolks" }),
    step("Whisk the sauce.", "cook", {
      group: "Sauce",
      ingredientRefs: [0],
      usesIntermediate: ["yolks"],
      produces: "lemon sauce",
    }),
    step("Poach the eggs.", "cook", { group: "To assemble", ingredientRefs: [1], usesIntermediate: ["lemon sauce"] }),
  ],
};
const TOAST = { ...BENEDICT, recipe_uid: "toast", name: "Toast", steps: [step("Butter the toast.", "prep")] };

const button = (name: string) => page.getByRole("button", { name, exact: true });
const tab = (name: string) => page.getByRole("tab", { name });

/** Renders the widget, and mocks a server with two meal types. */
async function renderCooking(payload: unknown = BENEDICT, { logFails = false } = {}) {
  const widget = await renderWidget(CookingApp);
  widget.app.callServerTool.mockImplementation(async ({ name }) =>
    name === "list_meal_types"
      ? { structuredContent: { items: [{ name: "Dinner" }, { name: "Brunch" }] } }
      : { isError: logFails, content: [] },
  );
  widget.fireToolResult({ structuredContent: payload });
  await expect.element(page.getByRole("heading", { level: 1 })).toBeVisible();
  return widget;
}

/** Goes from the Review tab to the first cook step. */
async function startCooking(): Promise<void> {
  await button("Start cooking").click();
  await expect.element(page.getByText("Prep · gather & measure")).toBeVisible();
  await button("Start cooking").click();
  await expect.element(page.getByText("Step 1 of 2")).toBeVisible();
}

/** Clicks twice before React can render. */
async function doubleClick(name: string): Promise<void> {
  await expect.element(button(name)).toBeVisible();
  const element = button(name).element() as HTMLElement;
  element.click();
  element.click();
}

async function finishCooking(): Promise<void> {
  await startCooking();
  await button("Next").click();
  await button("Finish").click();
  await expect.element(page.getByText("Nicely done.")).toBeVisible();
}

describe("CookingApp", () => {
  it("shows the server's message when the first result isn't a recipe", async () => {
    const widget = await renderWidget(CookingApp);
    widget.fireToolResult({ isError: true, content: [{ type: "text", text: "Still syncing." }] });

    await expect.element(page.getByText("Couldn’t open the cooking view")).toBeVisible();
    await expect.element(page.getByText("Still syncing.")).toBeVisible();
  });

  it("keeps the recipe on screen when a later result isn't a recipe, and starts over for a new recipe", async () => {
    const widget = await renderCooking();
    await startCooking();

    widget.fireToolResult({ structuredContent: { uid: "meal" } });
    await expect.element(page.getByText("Step 1 of 2")).toBeVisible();

    widget.fireToolResult({ structuredContent: TOAST });
    await expect.element(page.getByRole("heading", { name: "Toast" })).toBeVisible();
    await expect.element(tab("Review")).toHaveAttribute("aria-selected", "true");
  });

  it("shows the prep times, the ingredients to gather, and the prep steps on the prep screen", async () => {
    await renderCooking();
    await tab("Cook").click();

    await expect.element(page.getByText("~12 min hands-on")).toBeVisible();
    await expect.element(page.getByText("The recipe says 15 min")).toBeVisible();
    await expect.element(page.getByText("1 hr 30 min hands-off")).toBeVisible();
    await button("4 eggs").click();
    await expect.element(button("4 eggs")).toHaveAttribute("aria-pressed", "true");
    const prepStep = page.getByRole("checkbox", { name: "Separate the yolks." });
    await prepStep.click();
    await expect.element(prepStep).toBeChecked();
  });

  it("goes through the steps in order, and back to the prep screen", async () => {
    await renderCooking();
    await startCooking();
    await expect.element(page.getByText("Whisk the sauce.")).toBeVisible();

    await button("Next").click();
    await expect.element(page.getByText("Poach the eggs.")).toBeVisible();
    await expect.element(button("Finish")).toBeVisible();

    await button("Previous").click();
    await button("Prep").click();
    await expect.element(page.getByText("Prep · gather & measure")).toBeVisible();
  });

  it("stops at the done screen when the user double-taps Finish", async () => {
    await renderCooking();
    await startCooking();
    await button("Next").click();
    await doubleClick("Finish");

    await expect.element(page.getByText("Nicely done.")).toBeVisible();
    await button("Back to steps").click();
    await expect.element(page.getByText("Step 2 of 2")).toBeVisible();
  });

  it("shows the first step when the user double-taps Start cooking on the prep screen", async () => {
    await renderCooking();
    await tab("Cook").click();
    await expect.element(page.getByText("Prep · gather & measure")).toBeVisible();
    await doubleClick("Start cooking");

    await expect.element(page.getByText("Step 1 of 2")).toBeVisible();
  });

  it("keeps the current step and its crossed-out ingredients while the user looks at the Review tab", async () => {
    await renderCooking();
    await startCooking();
    await button("2 egg yolks").click();

    await tab("Review").click();
    await expect.element(page.getByText("Poach the eggs.")).toBeVisible();
    // The Review tab shows ingredients as labels that the user can't cross out.
    await expect.element(page.getByText("2 egg yolks")).toBeVisible();
    await expect.element(button("2 egg yolks")).not.toBeInTheDocument();

    await tab("Cook").click();
    await expect.element(page.getByText("Step 1 of 2")).toBeVisible();
    await expect.element(button("2 egg yolks")).toHaveAttribute("aria-pressed", "true");
  });

  it("goes to the step that made an item when the user taps the item", async () => {
    await renderCooking();
    await startCooking();
    await button("Next").click();

    await button("lemon sauce").click();
    await expect.element(page.getByText("Step 1 of 2")).toBeVisible();

    await button("yolks").click();
    await expect.element(page.getByText("Prep · gather & measure")).toBeVisible();
  });

  it("goes from the prep screen to the done screen when nothing needs cooking", async () => {
    await renderCooking(TOAST);
    await tab("Cook").click();
    await button("Start cooking").click();
    await expect.element(page.getByText("You made Toast.")).toBeVisible();

    await button("Back to steps").click();
    await expect.element(page.getByText("Prep · gather & measure")).toBeVisible();
  });

  it("logs the meal with the meal type that the user selects", async () => {
    const { app } = await renderCooking();
    await finishCooking();
    await page.getByRole("combobox", { name: "Meal type" }).selectOptions("Brunch");
    await button("Log as today’s").click();

    await expect.element(page.getByText("Logged to your cooking history.")).toBeVisible();
    expect(app.callServerTool).toHaveBeenCalledWith({
      name: "log_cooked_meal",
      arguments: { recipe_uid: "benedict", type: { name: "Brunch" } },
    });
  });

  it("logs the meal once when the user double-taps the button", async () => {
    const { app } = await renderCooking();
    await finishCooking();
    await doubleClick("Log as today’s");

    await expect.element(page.getByText("Logged to your cooking history.")).toBeVisible();
    expect(app.callServerTool.mock.calls.filter(([call]) => call.name === "log_cooked_meal")).toHaveLength(1);
  });

  it("shows an error and lets the user try again when logging fails", async () => {
    await renderCooking(BENEDICT, { logFails: true });
    await finishCooking();
    await button("Log as today’s").click();

    await expect.element(page.getByText("Couldn’t log the meal. Try again.")).toBeVisible();
    await expect.element(button("Log as today’s")).toBeEnabled();
  });

  it("asks the assistant to log the meal for another day", async () => {
    const { app } = await renderCooking();
    await finishCooking();
    await button("Log for a different day…").click();

    await expect.element(page.getByText("Asked the assistant to log it for another day.")).toBeVisible();
    expect(JSON.stringify(app.sendMessage.mock.calls)).toContain("I cooked Eggs Benedict, but not today");
  });

  it("sends the user's correction to the assistant", async () => {
    const { app } = await renderCooking();
    await button("Correct the steps…").click();
    await expect.element(button("Send")).toBeDisabled();
    await page.getByRole("textbox").fill("  the yolks go with the eggs ");
    await button("Send").click();

    await vi.waitFor(() =>
      expect(JSON.stringify(app.sendMessage.mock.calls)).toContain(
        "Show the cooking view for Eggs Benedict again with this correction, but don’t change the saved recipe: the yolks go with the eggs",
      ),
    );
    await expect.element(page.getByRole("textbox")).not.toBeInTheDocument();
  });

  it("keeps the user's correction when the host can't send it", async () => {
    const { app } = await renderCooking();
    app.sendMessage.mockResolvedValue({ isError: true });
    await button("Correct the steps…").click();
    await expect.element(page.getByRole("textbox")).toHaveFocus();
    await page.getByRole("textbox").fill("swap the first two steps");
    await button("Send").click();

    await expect.element(page.getByText(/^Couldn’t send your request/)).toBeVisible();
    await expect.element(page.getByRole("textbox")).toHaveValue("swap the first two steps");
  });
});
