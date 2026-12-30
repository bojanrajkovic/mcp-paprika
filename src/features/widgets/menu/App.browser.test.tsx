import { describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";

import { renderWidget } from "../../../../test/support/render-widget.js";
import { MenuApp } from "./App.js";

const BENEDICT = {
  uid: "r1",
  name: "Eggs Benedict",
  rating: 4,
  prepTime: null,
  cookTime: "15 min",
  totalTime: "30 min",
  photoResourceUri: null,
};

const item = (uid: string, name: string, recipe: typeof BENEDICT | null) => ({
  uid,
  name,
  recipe,
  day: 1,
  typeUid: null,
  typeName: "Breakfast",
  recipeUid: recipe?.uid ?? null,
});

const MENU = {
  uid: "m",
  name: "Brunch Weekend",
  days: 2,
  notes: "",
  items: [item("i1", "Eggs Benedict", BENEDICT), item("i2", "Mimosas", null)],
};

/** A menu that's too long to fit on the screen, with its only recipe at the end. */
const LONG_MENU = {
  ...MENU,
  items: [
    ...Array.from({ length: 40 }, (_, i) => item(`d${i}`, `Drink ${i}`, null)),
    item("i1", "Eggs Benedict", BENEDICT),
  ],
};

const RECIPE = {
  uid: "r1",
  name: "Eggs Benedict",
  servings: "2",
  totalTime: "30 min",
  ingredients: "4 eggs\n2 muffins",
  directions: "Poach the eggs.",
  photoResourceUri: "",
};

const openBenedict = () => page.getByRole("button", { name: "Open Eggs Benedict" });

describe("MenuApp", () => {
  it("shows the menu by day, with only recipes as buttons", async () => {
    await renderWidget(MenuApp, { payload: MENU });

    await expect.element(page.getByRole("heading", { name: "Brunch Weekend" })).toBeVisible();
    await expect.element(page.getByText("2 days · 2 dishes")).toBeVisible();
    await expect.element(openBenedict().getByText("15 min")).toBeVisible();
    await expect.element(page.getByRole("img", { name: "Rated 4 of 5" })).toBeVisible();
    await expect.element(page.getByText("Mimosas")).toBeVisible();
    await expect.element(page.getByRole("button", { name: /Mimosas/ })).not.toBeInTheDocument();
  });

  it("opens a recipe and goes back", async () => {
    const { app } = await renderWidget(MenuApp, { payload: MENU });
    app.callServerTool.mockResolvedValue({ structuredContent: RECIPE });

    await openBenedict().click();
    await expect.element(page.getByText("Poach the eggs.")).toBeVisible();
    expect(app.callServerTool).toHaveBeenCalledWith({ name: "read_recipe", arguments: { lookup: { uid: "r1" } } });

    await page.getByRole("button", { name: "Back to menu" }).click();
    await expect.element(openBenedict()).toBeVisible();
  });

  it("restores the menu's scroll position when the user goes back from a recipe", async () => {
    const { app } = await renderWidget(MenuApp, {
      payload: LONG_MENU,
      context: { theme: "light", containerDimensions: { height: 500 } },
    });
    app.callServerTool.mockResolvedValue({ structuredContent: RECIPE });
    await openBenedict().click();
    await expect.element(page.getByText("Poach the eggs.")).toBeVisible();

    await page.getByRole("button", { name: "Back to menu" }).click();
    await expect.element(openBenedict()).toBeInViewport();
  });

  it("starts at the top of a menu that arrives while a recipe is open", async () => {
    const { app, fireToolResult } = await renderWidget(MenuApp, {
      payload: LONG_MENU,
      context: { theme: "light", containerDimensions: { height: 500 } },
    });
    app.callServerTool.mockResolvedValue({ structuredContent: RECIPE });
    await openBenedict().click();
    await expect.element(page.getByText("Poach the eggs.")).toBeVisible();

    fireToolResult({ structuredContent: { ...LONG_MENU, name: "Next Weekend" } });
    await expect.element(page.getByText("Drink 0", { exact: true })).toBeInViewport();
  });

  it("keeps the menu and shows a toast when a recipe can't be read", async () => {
    const { app } = await renderWidget(MenuApp, { payload: MENU });
    app.callServerTool.mockResolvedValue({ isError: true });

    await openBenedict().click();
    await expect.element(page.getByText(/Couldn’t open that recipe/)).toBeVisible();
    await expect.element(openBenedict()).toBeEnabled();
  });

  it("ignores a recipe that arrives after a new menu", async () => {
    const { app, fireToolResult } = await renderWidget(MenuApp, { payload: MENU });
    let finishRead = (_result: unknown): void => {};
    app.callServerTool.mockReturnValue(new Promise((resolve) => (finishRead = resolve)));

    await openBenedict().click();
    fireToolResult({ structuredContent: { ...MENU, name: "Second menu" } });
    await expect.element(page.getByRole("heading", { name: "Second menu" })).toBeVisible();
    finishRead({ structuredContent: RECIPE });

    await new Promise((resolve) => setTimeout(resolve, 50));
    await expect.element(page.getByText("Poach the eggs.")).not.toBeInTheDocument();
  });

  it("shows the server's message when the first result isn't a menu", async () => {
    const { fireToolResult } = await renderWidget(MenuApp);
    fireToolResult({ content: [{ type: "text", text: "No menu matches “brunch”." }] });
    await expect.element(page.getByText("No menu matches “brunch”.")).toBeVisible();
  });

  it("asks the assistant to schedule the menu", async () => {
    const { app } = await renderWidget(MenuApp, { payload: MENU });
    await page.getByRole("button", { name: "Schedule this menu onto the planner" }).click();

    expect(app.sendMessage).toHaveBeenCalledWith({
      role: "user",
      content: [{ type: "text", text: expect.stringContaining("Schedule the “Brunch Weekend” menu") }],
    });
    await expect.element(page.getByText("Asked the assistant to schedule this menu.")).toBeVisible();
  });

  it("shows an error when the host rejects the message", async () => {
    const { app } = await renderWidget(MenuApp, { payload: MENU });
    app.sendMessage.mockResolvedValue({ isError: true });

    await page.getByRole("button", { name: "Schedule this menu onto the planner" }).click();
    await expect.element(page.getByRole("alert")).toBeVisible();
    await expect.element(page.getByText("Asked the assistant to schedule this menu.")).not.toBeInTheDocument();
  });

  it("loads a photo again after a failed read", async () => {
    const photoResourceUri = "ui://recipe/r1/photo";
    const { app } = await renderWidget(MenuApp, { payload: MENU });
    app.callServerTool.mockResolvedValue({ structuredContent: { ...RECIPE, photoResourceUri } });
    app.readServerResource.mockRejectedValueOnce(new Error("offline"));
    app.readServerResource.mockResolvedValue({ contents: [{ uri: photoResourceUri, blob: "QUJD" }] });

    await openBenedict().click();
    await expect.element(page.getByText("Poach the eggs.")).toBeVisible();
    await page.getByRole("button", { name: "Back to menu" }).click();
    await openBenedict().click();
    await expect.element(page.getByRole("img", { name: "Photo of Eggs Benedict" })).toBeInTheDocument();
  });

  it("offers to plan an empty menu instead of scheduling it", async () => {
    await renderWidget(MenuApp, { payload: { ...MENU, items: [] } });
    await expect.element(page.getByText("Nothing on this menu yet")).toBeVisible();
    await expect.element(page.getByRole("button", { name: /Schedule/ })).not.toBeInTheDocument();
  });

  it("follows the host's theme", async () => {
    const { fireHostContextChanged } = await renderWidget(MenuApp, { payload: MENU, context: { theme: "dark" } });
    const background = () => getComputedStyle(page.getByRole("main").element()).backgroundColor;

    await vi.waitFor(() => expect(background()).toBe("oklch(0.22 0.008 72)"));
    fireHostContextChanged({ theme: "light" });
    await vi.waitFor(() => expect(background()).toBe("oklch(0.99 0.004 75)"));
  });
});
