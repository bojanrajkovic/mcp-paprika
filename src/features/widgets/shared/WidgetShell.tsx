import type { ReactNode } from "react";

import type { Host } from "./use-host-connection.js";

import { Toaster } from "@/components/ui/sonner";

const TOAST_OFFSET = { top: "calc(12px + env(safe-area-inset-top))", left: 12, right: 12 };

/**
 * Renders the outer element of a widget, which sets the theme and lays out its children in a
 * column.
 *
 * The minimum height gives the host a usable size to measure when the host starts the iframe small.
 * The maximum height is the host's container height, so a long widget scrolls inside its card.
 * `host-style.ts` sets it, and when the host doesn't send a height, the widget grows with its
 * content.
 *
 * Don't use `dvh` for the maximum height. Inside the iframe, `dvh` is based on the iframe's current
 * height, which collapses while the host measures the content.
 */
export function WidgetShell({ host, children }: { host: Host; children: ReactNode }) {
  return (
    <main
      className={`${host.dark ? "dark scheme-dark" : "scheme-light"} relative flex max-h-[var(--widget-max-h,none)] min-h-40 flex-col bg-background text-base leading-[1.45] text-foreground antialiased`}
    >
      {children}
      <Toaster
        theme={host.dark ? "dark" : "light"}
        position="top-center"
        offset={TOAST_OFFSET}
        mobileOffset={TOAST_OFFSET}
      />
    </main>
  );
}
