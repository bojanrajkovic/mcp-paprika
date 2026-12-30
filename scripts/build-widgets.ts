/**
 * Compiles each widget under `src/features/widgets/<name>/` into a `dist/widgets/<name>.html` that
 * the widgets kernel module serves as a `ui://widget/<name>` resource (ADR-0019), plus two shared
 * modules that every widget imports:
 *
 * - `vendor-<hash>.js`: the `@modelcontextprotocol/ext-apps` browser runtime (ADR-0025), copied as
 *   published.
 * - `ui-<hash>.js`: React and the UI libraries in `UI_MODULES` (ADR-0028), bundled here.
 *
 * The widget bundles don't include either module. They import both by bare specifier
 * (`EXT_APPS_SPECIFIER` and `UI_SPECIFIER`), and the serving layer fills `WIDGET_VENDOR_SLOT` with
 * an import map. The import map resolves the specifiers to self-hosted URLs over HTTP, or to inline
 * `data:` URLs over stdio.
 *
 * Each shared file's name contains a hash of its content, so clients can cache the file as
 * `immutable`. The build also writes brotli and gzip copies, so the HTTP route never compresses at
 * request time.
 *
 * Each widget's entry file is `main.tsx`. Bundles are minified unless `MCP_WIDGETS_DEBUG=1` is set or
 * the build runs with `--watch`.
 */
import { createHash } from "node:crypto";
import { access, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { brotliCompressSync, gzipSync, constants as zlibConstants } from "node:zlib";

import type { InlineConfig, Plugin } from "vite";
import { build } from "vite";

import {
  EXT_APPS_SPECIFIER,
  UI_SPECIFIER,
  WIDGET_INJECT_SLOT,
  WIDGET_VENDOR_SLOT,
} from "../src/features/widgets/shared/server-caps-key.js";
import { WIDGETS_SRC_DIR, widgetViteConfig } from "./widget-vite.js";

const require = createRequire(import.meta.url);

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "..");
const DEFAULT_OUT_DIR = join(REPO_ROOT, "dist", "widgets");

/**
 * The modules that the build puts in the shared UI file. If a widget imports a module that isn't
 * listed here, the widget still works, but its bundle includes its own copy of the module.
 * Leave out `lucide-react`, because listing it would add every icon in the library to the shared file.
 */
const UI_MODULES = [
  "react",
  "react/jsx-runtime",
  "react/compiler-runtime",
  "react-dom",
  "react-dom/client",
  "@base-ui/react/button",
  "@base-ui/react/checkbox",
  "@base-ui/react/collapsible",
  "@base-ui/react/input",
  "@base-ui/react/merge-props",
  "@base-ui/react/toggle",
  "@base-ui/react/toggle-group",
  "@base-ui/react/use-render",
  "@formkit/auto-animate/react",
  "@tanstack/react-query",
  "class-variance-authority",
  "cn",
  "sonner",
  "zustand",
];

export interface BuildWidgetsOptions {
  /** Directory holding the per-widget source subdirs. Defaults to `src/features/widgets`. */
  readonly srcDir?: string;
  /**
   * Directory the `<name>.html` files and the shared `vendor-<hash>.js` are written to. Defaults to
   * `dist/widgets`.
   */
  readonly outDir?: string;
  /**
   * Minify the widget bundles. Defaults on (`MCP_WIDGETS_DEBUG=1` disables); `watchWidgets`
   * defaults it off.
   */
  readonly minify?: boolean;
}

/** Build every widget once and return the built widget names. */
export async function buildWidgets(options: BuildWidgetsOptions = {}): Promise<readonly string[]> {
  return run(options, false);
}

/** Build every widget, then rebuild on change until the process exits. Doesn't minify by default. */
export async function watchWidgets(options: BuildWidgetsOptions = {}): Promise<void> {
  await run({ ...options, minify: options.minify ?? false }, true);
}

async function run(options: BuildWidgetsOptions, watch: boolean): Promise<readonly string[]> {
  // Vite and the React plugin emit development output unless NODE_ENV is "production".
  process.env["NODE_ENV"] = "production";
  const srcDir = options.srcDir ?? WIDGETS_SRC_DIR;
  const outDir = options.outDir ?? DEFAULT_OUT_DIR;
  const minify = options.minify ?? process.env["MCP_WIDGETS_DEBUG"] !== "1";
  const names = await discoverWidgets(srcDir);
  await mkdir(outDir, { recursive: true });
  await Promise.all([
    readFile(require.resolve(`${EXT_APPS_SPECIFIER}/app-with-deps`)).then((js) => emitShared(outDir, "vendor", js)),
    bundleUiModules(minify).then((js) => emitShared(outDir, "ui", Buffer.from(js))),
    // Each widget needs its own build, because Vite moves code that two entries share into a third file.
    ...names.map((name) => build(widgetConfig({ srcDir, outDir, minify, name, watch }))),
  ]);
  return names;
}

interface WidgetBuild {
  readonly srcDir: string;
  readonly outDir: string;
  readonly minify: boolean;
  readonly name: string;
  readonly watch: boolean;
}

function widgetConfig({ srcDir, outDir, minify, name, watch }: WidgetBuild): InlineConfig {
  const { plugins = [], resolve: resolveOptions = {} } = widgetViteConfig();
  return {
    configFile: false,
    root: REPO_ROOT,
    publicDir: false,
    logLevel: "error",
    plugins: [...plugins, wrapAsHtml(name)],
    resolve: resolveOptions,
    build: {
      outDir,
      emptyOutDir: false,
      minify,
      target: "es2022",
      modulePreload: false,
      watch: watch ? {} : null,
      rolldownOptions: {
        input: join(srcDir, name, "main.tsx"),
        external: [EXT_APPS_SPECIFIER, ...UI_MODULES],
        // All the UI modules share one specifier, because the stdio import map would repeat the
        // file's `data:` URL for each extra specifier.
        // One HTML file has room for only one script, so a dynamic import can't get its own chunk.
        output: { format: "es", codeSplitting: false, paths: (id) => (UI_MODULES.includes(id) ? UI_SPECIFIER : id) },
      },
    },
  };
}

/** Replaces a widget's script and stylesheet with one `<name>.html` that contains both. */
function wrapAsHtml(name: string): Plugin {
  return {
    name: "wrap-widget-html",
    enforce: "post",
    generateBundle: {
      // Vite finishes the script in its own `generateBundle`, so this has to run after it.
      order: "post",
      handler(_options, bundle) {
        let js = "";
        let css = "";
        for (const [file, output] of Object.entries(bundle)) {
          if (output.type === "chunk") js += output.code;
          else if (file.endsWith(".css")) css += output.source.toString();
          delete bundle[file];
        }
        this.emitFile({ type: "asset", fileName: `${name}.html`, source: renderShell(name, js, css) });
      },
    },
  };
}

/** Bundles `UI_MODULES` into one ES module that re-exports all of their named exports. */
async function bundleUiModules(minify: boolean): Promise<string> {
  const id = "virtual:widget-ui";
  const result = await build({
    configFile: false,
    root: REPO_ROOT,
    publicDir: false,
    logLevel: "error",
    plugins: [
      {
        name: "widget-ui-entry",
        resolveId: (source) => (source === id ? join(REPO_ROOT, "widget-ui.js") : null),
        load: (path) => (path === join(REPO_ROOT, "widget-ui.js") ? uiEntrySource() : null),
      },
    ],
    build: {
      write: false,
      minify,
      target: "es2022",
      modulePreload: false,
      rolldownOptions: { input: id, preserveEntrySignatures: "strict", output: { format: "es" } },
    },
  });
  const outputs = [result].flat().flatMap((r) => ("output" in r ? r.output : []));
  const chunk = outputs.find((o) => o.type === "chunk");
  if (chunk === undefined) throw new Error("the shared UI bundle produced no JavaScript");
  return chunk.code;
}

/**
 * Returns the source of the shared UI module's entry file, which re-exports each name explicitly.
 * `export *` silently skips the exports of a CommonJS module such as React.
 */
function uiEntrySource(): string {
  const owners = new Map<string, { readonly specifier: string; readonly value: unknown }>();
  for (const specifier of UI_MODULES) {
    const exports = require(specifier) as Record<string, unknown>;
    for (const [name, value] of Object.entries(exports)) {
      if (name === "default" || name === "__esModule") continue;
      const owner = owners.get(name);
      if (owner === undefined) owners.set(name, { specifier, value });
      else if (owner.value !== value) {
        throw new Error(`${owner.specifier} and ${specifier} export different values named "${name}"`);
      }
    }
  }
  return [...owners].map(([name, o]) => `export { ${name} } from ${JSON.stringify(o.specifier)};`).join("\n");
}

/** Lists the subdirectories of `srcDir` that contain a `main.tsx`. */
async function discoverWidgets(srcDir: string): Promise<readonly string[]> {
  const dirs = (await readdir(srcDir, { withFileTypes: true })).filter((d) => d.isDirectory());
  const names = await Promise.all(
    dirs.map((dir) =>
      access(join(srcDir, dir.name, "main.tsx")).then(
        () => dir.name,
        () => null,
      ),
    ),
  );
  return names.filter((name) => name !== null).sort();
}

/**
 * Writes a shared module as `<prefix>-<hash>.js`, with brotli and gzip copies. Before it writes, it
 * deletes the files from earlier builds, because the serving layer expects one file per prefix.
 */
async function emitShared(outDir: string, prefix: "vendor" | "ui", content: Buffer): Promise<void> {
  const hash = createHash("sha256").update(content).digest("hex").slice(0, 16);
  const base = `${prefix}-${hash}.js`;
  const stale = new RegExp(`^${prefix}-[0-9a-f]+\\.js(\\.gz|\\.br)?$`);
  for (const file of await readdir(outDir)) {
    if (stale.test(file) && !file.startsWith(base)) await rm(join(outDir, file));
  }
  await Promise.all([
    writeFile(join(outDir, base), content),
    writeFile(join(outDir, `${base}.gz`), gzipSync(content, { level: 9 })),
    writeFile(
      join(outDir, `${base}.br`),
      brotliCompressSync(content, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 } }),
    ),
  ]);
}

/**
 * Neutralize any literal `</script` in JS being inlined into an HTML `<script>`
 * block: an embedded `</script>` (e.g. inside a string literal in a bundled
 * library) would otherwise terminate the inline script early and break the widget.
 * JavaScript reads `<\/script` as the same string, but the HTML parser doesn't treat
 * it as an end tag. Bundlers that inline scripts into HTML use the same escape.
 */
function inlineScriptSafe(js: string): string {
  return js.replace(/<\/script/gi, "<\\/script");
}

function renderShell(name: string, widgetBundle: string, css: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>${name} widget</title>
    <style>${css}</style>
  </head>
  <body>
    ${WIDGET_INJECT_SLOT}
    <div id="app"></div>
    ${WIDGET_VENDOR_SLOT}
    <script type="module">
${inlineScriptSafe(widgetBundle)}
    </script>
  </body>
</html>
`;
}

/** Run the build when invoked directly (`tsx scripts/build-widgets.ts [--watch]`), not when imported. */
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const fail = (err: unknown): void => {
    process.stderr.write(`build-widgets failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
    process.exitCode = 1;
  };
  if (process.argv.includes("--watch")) {
    watchWidgets().then(() => process.stdout.write("build-widgets: watching for changes…\n"), fail);
  } else {
    buildWidgets().then(
      (names) =>
        process.stdout.write(`build-widgets: built ${names.length.toString()} widget(s): ${names.join(", ")}\n`),
      fail,
    );
  }
}
