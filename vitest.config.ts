import { playwright } from "@vitest/browser-playwright";
import { configDefaults, defineConfig } from "vitest/config";

import { widgetViteConfig } from "./scripts/widget-vite.js";

// The suite is split into five projects by file name, so that a run shows which kind of test failed.
// A plain `pnpm test` runs all five projects, and `--project <name>` runs one. Vitest silently skips a
// test file that doesn't match any project, such as an e2e or external test under `test/`, or a
// `*.test.tsx` file without `.browser`. The `unit` project owns both pure-unit and the
// harness-driven module-integration tests (both `*.test.ts`), plus property tests; it must exclude
// the e2e/external files, which also end in `.test.ts`. Integration (`*.test.integration.ts`) is
// naturally excluded — it does not end in `.test.ts`. The `browser` project renders widgets in
// Chromium (`*.browser.test.tsx`), because a simulated DOM doesn't lay out the page or handle focus and
// swipes as a real browser does.
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          setupFiles: ["test/support/no-keepalive.ts"],
          include: ["src/**/*.test.ts", "test/**/*.test.ts"],
          exclude: [...configDefaults.exclude, "**/*.e2e.test.ts", "**/*.external.test.ts"],
        },
      },
      {
        test: {
          name: "integration",
          include: ["src/**/*.test.integration.ts", "test/**/*.test.integration.ts"],
        },
      },
      {
        test: {
          name: "e2e",
          setupFiles: ["test/support/no-keepalive.ts"],
          include: ["src/**/*.e2e.test.ts"],
        },
      },
      {
        test: {
          name: "external",
          include: ["src/**/*.external.test.ts"],
        },
      },
      {
        ...widgetViteConfig(),
        // Vite uses these entries to find every dependency before the first test. If it finds one
        // later, it reloads the page, and the running tests fail.
        optimizeDeps: { entries: ["src/**/*.browser.test.tsx", "src/features/widgets/*/main.tsx"] },
        test: {
          name: "browser",
          include: ["src/**/*.browser.test.tsx"],
          // A failing `expect.element` retries for most of the test timeout, so the 15 s default
          // makes every failure slow.
          testTimeout: 5000,
          browser: {
            enabled: true,
            headless: true,
            screenshotFailures: false,
            // The planner and pantry do date math, so the tests use a time zone far from UTC to
            // catch time zone mistakes.
            provider: playwright({ contextOptions: { timezoneId: "Asia/Tokyo", locale: "en-US" } }),
            instances: [{ browser: "chromium" }],
          },
        },
      },
    ],
  },
});
