import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";

import { renderWidget, swipe } from "../../../../test/support/render-widget.js";
import { PantryChecklistApp } from "./App.js";

const item = (ingredient: string, inStock: boolean) => ({
  uid: ingredient,
  ingredient,
  quantity: null,
  aisle: "Baking",
  inStock,
  expirationDate: null,
});
const PANTRY = { items: [item("Flour", true), item("Sugar", true), item("Yeast", false)] };
const TOUCH = { theme: "light", deviceCapabilities: { touch: true } };

const drawer = page.getByRole("button", { name: /^Out of stock \d/ });

describe("PantryChecklistApp", () => {
  it("moves an item to the drawer, then moves it back after a click on Undo", async () => {
    await renderWidget(PantryChecklistApp, { payload: PANTRY });
    await page.getByRole("button", { name: "Mark Flour out of stock" }).click();
    await expect.element(page.getByText("1 in stock")).toBeVisible();
    await expect.element(drawer).toHaveTextContent("Out of stock2");

    await page.getByRole("button", { name: "Undo" }).click();
    await expect.element(page.getByText("2 in stock")).toBeVisible();
  });

  it("shows a new toast right after a click on the previous toast's Undo button", async () => {
    await renderWidget(PantryChecklistApp, { payload: { items: [item("Flour", true)] } });
    await page.getByRole("button", { name: "Mark Flour out of stock" }).click();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect.element(page.getByText("Fully stocked.")).toBeVisible();
    await new Promise((resolve) => setTimeout(resolve, 500));
    await expect.element(page.getByText("Fully stocked.")).toBeVisible();
  });

  it("restocks an item from the drawer", async () => {
    await renderWidget(PantryChecklistApp, { payload: PANTRY });
    await drawer.click();
    await page.getByRole("button", { name: "Restock Yeast" }).click();
    await expect.element(page.getByText("3 in stock")).toBeVisible();
    await expect.element(drawer).not.toBeInTheDocument();
  });

  it("opens the drawer when the last item goes out of stock, and keeps it open after a restock", async () => {
    await renderWidget(PantryChecklistApp, { payload: { items: [item("Flour", true), item("Yeast", false)] } });
    await expect.element(drawer).toHaveAttribute("aria-expanded", "false");
    await page.getByRole("button", { name: "Mark Flour out of stock" }).click();
    await expect.element(page.getByText("Everything’s out of stock")).toBeVisible();
    await expect.element(drawer).toHaveAttribute("aria-expanded", "true");

    await page.getByRole("button", { name: "Restock Yeast" }).click();
    await expect.element(page.getByText("1 in stock")).toBeVisible();
    await expect.element(drawer).toHaveAttribute("aria-expanded", "true");
  });

  it("marks an item out of stock after a left swipe, and has a button for screen reader users", async () => {
    await renderWidget(PantryChecklistApp, { payload: PANTRY, context: TOUCH });
    await expect.element(page.getByText("Swipe a row left to mark it out of stock.")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Mark Flour out of stock" })).toBeInTheDocument();

    swipe(page.getByText("Flour", { exact: true }).element().closest("div")!, -100);
    await expect.element(page.getByText("1 in stock")).toBeVisible();
  });

  it("asks the user to confirm before it clears the out-of-stock items", async () => {
    const { app } = await renderWidget(PantryChecklistApp, { payload: PANTRY });
    await drawer.click();
    await page.getByRole("button", { name: "Clear all" }).click();
    await expect.element(page.getByText("Remove 1?")).toBeVisible();
    expect(app.callServerTool).not.toHaveBeenCalled();

    const inStock = PANTRY.items.filter((row) => row.inStock);
    app.callServerTool.mockResolvedValueOnce({}).mockResolvedValueOnce({ structuredContent: { items: inStock } });
    await page.getByRole("button", { name: "Clear", exact: true }).click();
    await expect.element(drawer).not.toBeInTheDocument();
  });

  it("disables the “Clear all” button until the server finishes, even after the drawer closes and opens", async () => {
    const { app } = await renderWidget(PantryChecklistApp, { payload: PANTRY });
    let finish = (_result: unknown): void => {};
    app.callServerTool.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    await drawer.click();
    await page.getByRole("button", { name: "Clear all" }).click();
    await page.getByRole("button", { name: "Clear", exact: true }).click();

    await expect.element(page.getByRole("button", { name: "Clear all" })).toBeDisabled();
    await drawer.click();
    await drawer.click();
    await expect.element(page.getByRole("button", { name: "Clear all" })).toBeDisabled();
    finish({ isError: true });
    await expect.element(page.getByRole("button", { name: "Clear all" })).toBeEnabled();
  });

  it("disables the “Clear all” button until the server saves an item that the user marks out of stock", async () => {
    const { app } = await renderWidget(PantryChecklistApp, { payload: PANTRY });
    let finish = (_result: unknown): void => {};
    app.callServerTool.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    await drawer.click();
    await page.getByRole("button", { name: "Mark Flour out of stock" }).click();

    await expect.element(page.getByRole("button", { name: "Clear all" })).toBeDisabled();
    finish({});
    await expect.element(page.getByRole("button", { name: "Clear all" })).toBeEnabled();
  });
});
