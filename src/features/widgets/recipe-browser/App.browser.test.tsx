import { describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { renderWidget } from "../../../../test/support/render-widget.js";
import { RecipeBrowserApp } from "./App.js";

const recipe = (name: string, category: string, rating: number) => ({
  uid: name,
  name,
  rating,
  categories: [category],
  prepTime: "10 min",
  cookTime: "20 min",
  totalTime: "30 min",
  servings: "4",
  photoResourceUri: null,
});

const TACOS = recipe("Tacos", "Dinner", 5);
const LIBRARY = {
  context: { source: "list", query: null },
  items: [TACOS, recipe("Bread", "Baking", 3), recipe("Chili", "Dinner", 4)],
};

const DETAIL = {
  uid: "Tacos",
  name: "Tacos",
  servings: "4",
  totalTime: "30 min",
  ingredients: "8 tortillas",
  directions: "Warm the tortillas.",
  photoResourceUri: "",
};

const row = (name: string) => page.getByRole("button", { name: new RegExp(`^${name}`) });
const rowNames = () =>
  page
    .getByRole("listitem")
    .elements()
    .map((item) => item.textContent?.match(/^(Tacos|Bread|Chili)/)?.[0]);

describe("RecipeBrowserApp", () => {
  it("sorts the library by name, and by rating after a click on the sort button", async () => {
    await renderWidget(RecipeBrowserApp, { payload: LIBRARY });

    await expect.element(page.getByText("3 recipes")).toBeVisible();
    expect(rowNames()).toEqual(["Bread", "Chili", "Tacos"]);

    await page.getByRole("button", { name: /Sort by rating/ }).click();
    expect(rowNames()).toEqual(["Tacos", "Chili", "Bread"]);
  });

  it("shows a rating only for rated recipes", async () => {
    const items = [TACOS, recipe("Bread", "Baking", 0)];
    await renderWidget(RecipeBrowserApp, { payload: { ...LIBRARY, items } });

    await expect.element(row("Bread")).toBeVisible();
    expect(page.getByRole("img", { name: /^Rated/ }).elements()).toHaveLength(1);
  });

  it("shows search results in the server's order and hides the sort button", async () => {
    await renderWidget(RecipeBrowserApp, {
      payload: { ...LIBRARY, context: { source: "search", query: "taco" } },
    });

    await expect.element(page.getByRole("heading", { name: "Results for “taco”" })).toBeVisible();
    expect(rowNames()).toEqual(["Tacos", "Bread", "Chili"]);
    await expect.element(page.getByRole("button", { name: /Sort by/ })).not.toBeInTheDocument();
  });

  it("filters by category and search text, and clears both", async () => {
    await renderWidget(RecipeBrowserApp, { payload: LIBRARY });

    await page.getByRole("button", { name: "Dinner", exact: true }).click();
    await page.getByRole("button", { name: "Dinner", exact: true }).click();
    await expect.element(page.getByText("2 recipes")).toBeVisible();

    await userEvent.type(page.getByLabelText("Search recipes"), "bread");
    await expect.element(page.getByText("Nothing in “Dinner” matches “bread”.")).toBeVisible();

    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect.element(page.getByText("3 recipes")).toBeVisible();
    await expect.element(page.getByLabelText("Search recipes")).toHaveValue("");
  });

  it("opens one row at a time", async () => {
    await renderWidget(RecipeBrowserApp, { payload: LIBRARY });

    await row("Tacos").click();
    await expect.element(page.getByText("Prep 10 min · Cook 20 min · 4 servings")).toBeVisible();
    await row("Bread").click();
    await expect.element(row("Bread")).toHaveAttribute("aria-expanded", "true");
    await expect.element(row("Tacos")).toHaveAttribute("aria-expanded", "false");
    await vi.waitFor(() => expect(page.getByRole("button", { name: "Read recipe" }).elements()).toHaveLength(1));
  });

  it("reads a recipe, then returns to the same scroll position", async () => {
    const items = Array.from({ length: 40 }, (_, i) => recipe(`Soup ${String(i).padStart(2, "0")}`, "Soup", 3));
    const { app } = await renderWidget(RecipeBrowserApp, {
      payload: { ...LIBRARY, items: [...items, TACOS] },
      context: { theme: "light", containerDimensions: { height: 500 } },
    });
    app.callServerTool.mockResolvedValue({ structuredContent: DETAIL });

    await row("Tacos").click();
    await page.getByRole("button", { name: "Read recipe" }).click();
    await expect.element(page.getByText("Warm the tortillas.")).toBeVisible();

    await page.getByRole("button", { name: "Back to recipes" }).click();
    await expect.element(row("Tacos")).toBeInViewport();
  });

  it("ignores a recipe that arrives after its row closes", async () => {
    const { app } = await renderWidget(RecipeBrowserApp, { payload: LIBRARY });
    let finishRead = (_result: unknown): void => {};
    app.callServerTool.mockReturnValue(new Promise((resolve) => (finishRead = resolve)));

    await row("Tacos").click();
    await page.getByRole("button", { name: "Read recipe" }).click();
    await row("Tacos").click();
    finishRead({ structuredContent: DETAIL });

    await new Promise((resolve) => setTimeout(resolve, 100));
    await expect.element(page.getByText("Warm the tortillas.")).not.toBeInTheDocument();
  });

  it("clears the filters and closes the recipe when a new result arrives", async () => {
    const { app, fireToolResult } = await renderWidget(RecipeBrowserApp, { payload: LIBRARY });
    app.callServerTool.mockResolvedValue({ structuredContent: DETAIL });

    await userEvent.type(page.getByLabelText("Search recipes"), "tacos");
    await row("Tacos").click();
    await page.getByRole("button", { name: "Read recipe" }).click();
    await expect.element(page.getByText("Warm the tortillas.")).toBeVisible();

    fireToolResult({ structuredContent: LIBRARY });
    await expect.element(page.getByText("3 recipes")).toBeVisible();
    await expect.element(page.getByLabelText("Search recipes")).toHaveValue("");
  });

  it("asks the assistant to add a recipe to the grocery list", async () => {
    const { app } = await renderWidget(RecipeBrowserApp, { payload: LIBRARY });

    await row("Tacos").click();
    await page.getByRole("button", { name: "Add to grocery" }).click();
    expect(app.sendMessage).toHaveBeenCalledWith({
      role: "user",
      content: [{ type: "text", text: "Add the ingredients from Tacos to my grocery list." }],
    });
  });

  it.each([
    ["list", null, "No recipes yet"],
    ["search", "eel", "Nothing matched"],
    ["search", null, "No results"],
    ["discover", "cozy", "Nothing to suggest"],
  ])("shows a message for an empty %s result when the query is %s", async (source, query, title) => {
    await renderWidget(RecipeBrowserApp, { payload: { context: { source, query }, items: [] } });
    await expect.element(page.getByText(title)).toBeVisible();
  });
});
