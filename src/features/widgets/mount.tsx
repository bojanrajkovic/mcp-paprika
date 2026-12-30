import { App } from "@modelcontextprotocol/ext-apps";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ComponentType } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { perfMark, perfMeasure } from "./shared/perf.js";
import { createQueryClient } from "./shared/queries.js";
import "./theme.css";

/**
 * Renders a widget's root component into the page. Each widget's `main.tsx` calls this once.
 *
 * The `boot` mark comes first, so its offset covers parsing the HTML and loading the scripts.
 */
export function mountWidget(info: { name: string; version: string }, Widget: ComponentType<{ app: App }>): void {
  perfMark("boot");
  const app = new App(info, {});
  const target = document.getElementById("app");
  if (target === null) return;

  const root = createRoot(target);
  // `flushSync` finishes the render before the `mounted` mark. Without it, `boot-to-mounted` would
  // measure only the time to schedule the render.
  flushSync(() =>
    root.render(
      <QueryClientProvider client={createQueryClient()}>
        <Widget app={app} />
      </QueryClientProvider>,
    ),
  );
  perfMark("mounted");
  perfMeasure("boot-to-mounted", "boot", "mounted");
}
