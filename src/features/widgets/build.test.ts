import { execFileSync } from "node:child_process";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildWidgets } from "../../../scripts/build-widgets.js";
import { useTempDir } from "../../../test/support/disk-caches.js";

/**
 * Builds the real widgets into a temp directory. The tests check each widget's `<name>.html`, the
 * shared `vendor-<hash>.js` (ADR-0025) and `ui-<hash>.js` (ADR-0028), and the compressed copies.
 */
describe("buildWidgets", () => {
  const tmp = useTempDir("mcp-paprika-widgets-");

  let built: readonly string[];

  // All the tests share one build. It takes a few seconds, or longer on a busy machine.
  beforeAll(async () => {
    await tmp.setup();
    built = await buildWidgets({ outDir: tmp.dir() });
  }, 60_000);
  afterAll(async () => {
    await tmp.teardown();
  });

  it("compiles each widget to <name>.html plus the shared modules", async () => {
    // The demo widget is discovered and built.
    expect(built).toContain("demo");

    const files = (await readdir(tmp.dir())).sort();
    // Exactly one HTML per widget (Svelte CSS is injected; esbuild's raw JS is wrapped into HTML).
    expect(files.filter((f) => f.endsWith(".html"))).toEqual(built.map((name) => `${name}.html`).sort());
    for (const prefix of ["vendor", "ui"]) {
      const shared = files.filter((f) => new RegExp(`^${prefix}-[0-9a-f]+\\.js$`).test(f));
      expect(shared).toHaveLength(1);
      expect(files).toContain(`${shared[0]}.br`);
      expect(files).toContain(`${shared[0]}.gz`);
    }

    const html = await readFile(join(tmp.dir(), "demo.html"), "utf8");

    // The ext-apps runtime is EXTERNALIZED: the widget keeps a bare import for the import map to
    // resolve, and the runtime is NOT inlined (no `globalThis.ExtApps` seam, no copied bundle).
    expect(html).toContain("@modelcontextprotocol/ext-apps");
    expect(html).not.toContain("globalThis.ExtApps");
    // The vendor slot the serving layer fills with the import map sits before the widget module.
    expect(html).toContain("<!-- __widget-vendor__ -->");
    // Without the inlined ~329 KB runtime, a widget's own HTML is small.
    expect(html.length).toBeLessThan(150_000);
    // The Svelte component compiled into the bundle — its static heading survives minification.
    expect(html).toContain("mcp-paprika widget demo");
  });

  it.each(["cooking", "grocery-checklist", "meal-week-planner", "menu", "pantry-checklist", "recipe-browser"])(
    "%s imports React from the shared UI module and imports only names that the module exports",
    async (name) => {
      const html = await readFile(join(tmp.dir(), `${name}.html`), "utf8");
      const imported = [...html.matchAll(/import\{([^}]*)\}from"widget-ui"/g)]
        .flatMap((match) => (match[1] ?? "").split(","))
        .map((binding) => (binding.split(" as ")[0] ?? "").trim());
      expect(imported).toContain("createRoot");

      const uiFile = (await readdir(tmp.dir())).find((f) => /^ui-[0-9a-f]+\.js$/.test(f)) ?? "";
      const ui = (await import(/* @vite-ignore */ join(tmp.dir(), uiFile))) as Record<string, unknown>;
      // If a widget imports a name that the UI module doesn't export, the whole widget fails to load.
      expect(imported.filter((name) => !(name in ui))).toEqual([]);
    },
  );

  // Every widget must compile to an inline ESM script that parses under module semantics and keeps the
  // externalized ext-apps import (never the inlined runtime). The grocery-checklist's larger compiled
  // output is the more likely place a regression sneaks in, so the guard runs per widget — add a name
  // here when a widget ships.
  it.each(["cooking", "demo", "grocery-checklist", "pantry-checklist", "meal-week-planner", "menu", "recipe-browser"])(
    "%s compiles to an inline ESM module that externalizes the ext-apps runtime",
    async (name) => {
      const html = await readFile(join(tmp.dir(), `${name}.html`), "utf8");

      // Externalized, not inlined: the bare import is present and the runtime is not copied in.
      expect(html).toContain("@modelcontextprotocol/ext-apps");
      expect(html).not.toContain("globalThis.ExtApps");

      // The widget runs in one inline `<script type="module">`; `node --check` with module semantics
      // is the exact check that the ESM bundle (with its bare external import) parses — `--check` does
      // syntax only, not resolution, so the unresolved bare specifier is fine.
      const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1] ?? "";
      expect(script.length).toBeGreaterThan(0);
      expect(script).toContain('from"@modelcontextprotocol/ext-apps"');
      const scriptPath = join(tmp.dir(), `${name}.inline.mjs`);
      await writeFile(scriptPath, script, "utf8");

      let parseError: string | null = null;
      try {
        execFileSync(process.execPath, ["--check", scriptPath], { stdio: "pipe" });
      } catch (err) {
        const stderr = (err as { stderr?: Buffer }).stderr?.toString() ?? "";
        parseError = `${err instanceof Error ? err.message : String(err)}\n${stderr}`;
      }
      expect(parseError).toBeNull();
    },
  );
});
