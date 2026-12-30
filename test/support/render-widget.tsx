import type { App } from "@modelcontextprotocol/ext-apps";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ComponentType } from "react";
import { toast } from "sonner";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { createQueryClient } from "../../src/features/widgets/shared/queries.js";
import { fakeExtApp, type FakeExtApp } from "./widget-ext-app.js";
import "../../src/features/widgets/theme.css";

/**
 * Renders a widget's root component against the fake host, with the providers that `mount.tsx` adds.
 * Pass `payload` to deliver it as the first tool result.
 */
export async function renderWidget(
  Widget: ComponentType<{ app: App }>,
  { payload, context }: { payload?: unknown; context?: unknown } = {},
): Promise<FakeExtApp> {
  await page.viewport(420, 760);
  // Sonner stores its toasts outside React, so a toast from the previous test would show again.
  toast.dismiss();
  const host = fakeExtApp(context);
  await render(
    <QueryClientProvider client={createQueryClient()}>
      <Widget app={host.app as unknown as App} />
    </QueryClientProvider>,
  );
  if (payload !== undefined) host.fireToolResult({ structuredContent: payload });
  return host;
}

/** Drags an element sideways by `dx` pixels with a finger, then lifts the finger. */
export function swipe(element: Element, dx: number): void {
  const { left, top, width, height } = element.getBoundingClientRect();
  const x = left + width / 2;
  const fire = (type: string, offset: number) =>
    element.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        isPrimary: true,
        pointerType: "touch",
        clientX: x + offset,
        clientY: top + height / 2,
      }),
    );
  fire("pointerdown", 0);
  fire("pointermove", dx / 2);
  fire("pointermove", dx);
  fire("pointerup", dx);
}
