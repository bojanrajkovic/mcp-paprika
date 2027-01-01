import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { renderWidget, swipe } from "../../../../test/support/render-widget.js";
import { SERVER_CAPS_KEY } from "../shared/server-caps-key.js";
import { GroceryChecklistApp } from "./App.js";

const item = (ingredient: string, aisle: string | null, purchased = false) => ({
  uid: ingredient,
  ingredient,
  quantity: "2",
  aisle,
  purchased,
});
const LIST = {
  uid: "list",
  name: "Weekend Brunch",
  items: [item("Eggs", "Dairy"), item("Milk", "Dairy"), item("Lemons", "Produce"), item("Butter", "Dairy")],
};
const BOUGHT = { ...LIST, items: LIST.items.map((row) => ({ ...row, purchased: true })) };
const TOUCH = { theme: "light", deviceCapabilities: { touch: true } };

const row = (name: string) => page.getByRole("checkbox", { name: new RegExp(`^${name}`) });
const rowNames = () =>
  page
    .getByRole("listitem")
    .elements()
    .map((element) => /Eggs|Milk|Lemons|Butter/.exec(element.textContent ?? "")?.[0]);

const confetti = () =>
  document
    .getAnimations()
    .filter((animation) => animation instanceof CSSAnimation && animation.animationName === "confetti");

afterEach(() => vi.unstubAllGlobals());

describe("GroceryChecklistApp", () => {
  it("groups an aisle's items together, in the server's order", async () => {
    await renderWidget(GroceryChecklistApp, { payload: LIST });
    await expect.element(page.getByRole("heading", { name: "Weekend Brunch" })).toBeVisible();
    expect(rowNames()).toEqual(["Eggs", "Milk", "Butter", "Lemons"]);
  });

  it("marks an item as purchased after a tap anywhere on its row, and moves the item to the bottom of its aisle", async () => {
    const { app } = await renderWidget(GroceryChecklistApp, { payload: LIST, context: TOUCH });
    await page.getByText(/^Eggs/).click();

    await expect.element(row("Eggs")).toBeChecked();
    await expect.element(page.getByRole("img", { name: "1 of 4 done" })).toBeVisible();
    expect(rowNames()).toEqual(["Milk", "Butter", "Eggs", "Lemons"]);
    expect(app.callServerTool).toHaveBeenCalledExactlyOnceWith({
      name: "mark_grocery_item_purchased",
      arguments: { uid: "Eggs" },
    });
  });

  it("marks an item as purchased with the space bar", async () => {
    await renderWidget(GroceryChecklistApp, { payload: LIST });
    (row("Milk").element() as HTMLElement).focus();
    await userEvent.keyboard(" ");
    await expect.element(row("Milk")).toBeChecked();
    await expect.element(row("Milk")).toHaveFocus();
  });

  it("marks an item as purchased after a long swipe, and ignores a short swipe", async () => {
    await renderWidget(GroceryChecklistApp, { payload: LIST, context: TOUCH });
    const label = (name: string) =>
      page
        .getByText(new RegExp(`^${name}`))
        .element()
        .closest("label")!;
    await expect.element(page.getByText("Purchased", { exact: true }).first()).toBeInTheDocument();

    swipe(label("Milk"), 30);
    swipe(label("Eggs"), 100);
    await expect.element(row("Eggs")).toBeChecked();
    await expect.element(row("Milk")).not.toBeChecked();
  });

  it("asks the user to confirm before it clears the purchased items, then shows the empty list screen", async () => {
    const { app } = await renderWidget(GroceryChecklistApp, { payload: BOUGHT });
    await page.getByRole("button", { name: "Clear 4" }).click();
    await expect.element(page.getByText("Clear 4 purchased?")).toBeVisible();
    expect(app.callServerTool).not.toHaveBeenCalled();

    app.callServerTool.mockResolvedValue({ structuredContent: { ...LIST, items: [] } });
    await page.getByRole("button", { name: "Clear" }).click();
    await expect.element(page.getByText("List’s clear")).toBeVisible();
  });

  it("shows confetti after the server saves the last item", async () => {
    const { app } = await renderWidget(GroceryChecklistApp, {
      payload: { ...LIST, items: [item("Eggs", "Dairy", true), item("Milk", "Dairy")] },
    });
    let finish = (_result: unknown): void => {};
    app.callServerTool.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    await page.getByText(/^Milk/).click();
    await expect.element(page.getByRole("img", { name: "2 of 2 done" })).toBeVisible();
    await expect.element(page.getByRole("status")).toBeEmptyDOMElement();

    finish({});
    await expect.element(page.getByRole("status")).toHaveTextContent("You’ve got everything.");
    await expect.poll(confetti).not.toHaveLength(0);
  });

  it("shows confetti only after the ring fills", async () => {
    await renderWidget(GroceryChecklistApp, { payload: { ...LIST, items: [item("Milk", "Dairy")] } });
    const ring = page.getByRole("img", { name: "0 of 1 done" }).element().querySelector("circle:last-child")!;
    // At its normal speed, the ring could fill before the test checks that there's no confetti.
    (ring as SVGElement).style.transitionDuration = "1000s";
    await page.getByText(/^Milk/).click();
    await expect.element(page.getByRole("status")).toHaveTextContent("You’ve got everything.");
    expect(confetti()).toHaveLength(0);

    for (const animation of ring.getAnimations()) animation.finish();
    await expect.poll(confetti).not.toHaveLength(0);
  });

  it("doesn't show confetti when the host sends a list with every item purchased", async () => {
    const { fireToolResult } = await renderWidget(GroceryChecklistApp, { payload: LIST });
    fireToolResult({ structuredContent: { ...BOUGHT, uid: "other" } });
    await expect.element(page.getByRole("status")).toHaveTextContent("You’ve got everything.");
    expect(confetti()).toHaveLength(0);
  });

  it("hides the confirmation when the host sends a new list", async () => {
    const { fireToolResult } = await renderWidget(GroceryChecklistApp, { payload: BOUGHT });
    await page.getByRole("button", { name: "Clear 4" }).click();
    fireToolResult({ structuredContent: { ...BOUGHT, uid: "other" } });
    await expect.element(page.getByRole("button", { name: "Clear 4" })).toBeVisible();
  });

  it("skips its own confirmation when the server asks the user to confirm", async () => {
    vi.stubGlobal(SERVER_CAPS_KEY, { supportsElicitation: true });
    const { app } = await renderWidget(GroceryChecklistApp, { payload: BOUGHT });
    await page.getByRole("button", { name: "Move 4 to pantry" }).click();
    await vi.waitFor(() =>
      expect(app.callServerTool).toHaveBeenCalledWith(
        expect.objectContaining({ name: "move_grocery_items_to_pantry" }),
      ),
    );
  });

  it("disables both buttons until the server finishes moving the items", async () => {
    const { app } = await renderWidget(GroceryChecklistApp, { payload: BOUGHT });
    let finish = (_result: unknown): void => {};
    app.callServerTool.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    await page.getByRole("button", { name: "Move 4 to pantry" }).click();
    await page.getByRole("button", { name: "Move", exact: true }).click();

    await expect.element(page.getByRole("button", { name: "Move 4 to pantry" })).toBeDisabled();
    await expect.element(page.getByRole("button", { name: "Clear 4" })).toBeDisabled();
    finish({ isError: true });
    await expect.element(page.getByRole("button", { name: "Move 4 to pantry" })).toBeEnabled();
  });

  it("disables the “Move” button until the server saves an item that the user checks off after the confirmation opens", async () => {
    const { app } = await renderWidget(GroceryChecklistApp, {
      payload: { ...LIST, items: [item("Eggs", "Dairy", true), item("Milk", "Dairy")] },
    });
    let finish = (_result: unknown): void => {};
    app.callServerTool.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    await page.getByRole("button", { name: "Move 1 to pantry" }).click();
    await page.getByText(/^Milk/).click();

    await expect.element(page.getByText("Move 2 to pantry?")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Move", exact: true })).toBeDisabled();
    finish({});
    await page.getByRole("button", { name: "Move", exact: true }).click();
    expect(app.callServerTool).toHaveBeenCalledWith({
      name: "move_grocery_items_to_pantry",
      arguments: { uids: ["Eggs", "Milk"] },
    });
  });

  it("shows the server's message when the list can't load", async () => {
    const { fireToolResult } = await renderWidget(GroceryChecklistApp);
    fireToolResult({ isError: true, content: [{ type: "text", text: "No list named “Brunch”." }] });
    await expect.element(page.getByText("No list named “Brunch”.")).toBeVisible();
  });
});
