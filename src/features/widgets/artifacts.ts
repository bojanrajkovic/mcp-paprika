import { readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { Logger } from "pino";

import { EXT_APPS_SPECIFIER, UI_SPECIFIER } from "./shared/server-caps-key.js";

/**
 * The directory holding the built `<name>.html` widgets, resolved from
 * `import.meta.url` so ONE computation works from both runtime layouts:
 *
 * - the built tree — `dist/features/widgets/artifacts.js`
 * - a tsx dev run  — `src/features/widgets/artifacts.ts`
 *
 * Both sit exactly three levels below the repo root, so `../../..` is the root in
 * either case, and the built widgets always live at `<root>/dist/widgets`. From
 * the built tree that is the natural sibling; from a dev run it points at the
 * repo's `dist/widgets`, which may be stale or absent (handled by degrading, see
 * {@link loadWidgetArtifacts}).
 */
export function widgetsDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return join(resolve(here, "../../.."), "dist", "widgets");
}

/**
 * Load every built widget's HTML into an in-memory `name → html` map, read ONCE
 * at module construction so resource reads are pure memory lookups (never disk).
 *
 * A missing or empty directory DEGRADES — a warning plus an empty map — rather
 * than throwing: the kernel constructs every module regardless of transport, so a
 * hard failure here would brick the stdio transport and any dev server that has
 * not run `pnpm build:widgets`. The hard "widgets must exist" assertion lives in
 * CI (a `--prod` boot that serves a widget), not at every boot. A host that asks
 * for a widget that was not built gets a clean not-found from the resource.
 */
export async function loadWidgetArtifacts(dir: string, log: Logger): Promise<ReadonlyMap<string, string>> {
  let htmlFiles: readonly string[];
  try {
    htmlFiles = (await readdir(dir)).filter((name) => name.endsWith(".html"));
  } catch {
    log.warn(
      { dir },
      "widget artifact directory not found; widget resources will serve nothing (run pnpm build:widgets)",
    );
    return new Map();
  }
  if (htmlFiles.length === 0) {
    log.warn({ dir }, "no built widgets found; widget resources will serve nothing (run pnpm build:widgets)");
    return new Map();
  }
  const entries = await Promise.all(
    htmlFiles.map(async (file) => [file.replace(/\.html$/, ""), await readFile(join(dir, file), "utf8")] as const),
  );
  log.info({ count: entries.length }, "loaded widget artifacts");
  return new Map(entries);
}

/** The modules that every widget shares, by the specifier that widgets import them from. */
const SHARED_MODULES = [
  { specifier: EXT_APPS_SPECIFIER, pattern: /^vendor-[0-9a-f]+\.js$/ },
  { specifier: UI_SPECIFIER, pattern: /^ui-[0-9a-f]+\.js$/ },
];

/** Finds the content-hashed file of each shared module. Returns null if any is missing. */
async function findSharedFiles(dir: string): Promise<ReadonlyMap<string, string> | null> {
  const files = await readdir(dir).catch(() => [] as string[]);
  const found = new Map<string, string>();
  for (const { specifier, pattern } of SHARED_MODULES) {
    const file = files.find((f) => pattern.test(f));
    if (file === undefined) return null;
    found.set(specifier, file);
  }
  return found;
}

/** A URL for each shared module, by specifier. */
export type SharedImports = Readonly<Record<string, string>>;

export function importMapScript(imports: SharedImports): string {
  return `<script type="importmap">${JSON.stringify({ imports })}</script>`;
}

/** Reads the shared modules into `data:` URLs, or returns null if any is missing. */
export async function loadInlineImports(dir: string): Promise<SharedImports | null> {
  const files = await findSharedFiles(dir);
  if (files === null) return null;
  const entries = await Promise.all(
    [...files].map(async ([specifier, file]) => {
      const bytes = await readFile(join(dir, file));
      return [specifier, `data:text/javascript;base64,${bytes.toString("base64")}`] as const;
    }),
  );
  return Object.fromEntries(entries);
}

/**
 * The import map and CSP value that a served widget needs to load the shared modules (ADR-0025,
 * ADR-0028).
 */
export interface VendorImportMap {
  /** The full `<script type="importmap">…</script>` for the vendor slot. */
  readonly importMap: string;
  /** `_meta.ui.csp` for the served content item. Present only over HTTP. */
  readonly csp: { readonly resourceDomains: readonly string[] } | undefined;
}

/**
 * Builds the import map that a `resources/read` injects:
 *
 * - **HTTP** (`publicUrl` set): each specifier resolves to `{publicUrl}/widgets/<file>`, which
 *   {@link buildWidgetVendorRouter} serves. `_meta.ui.csp.resourceDomains` allows the origin of
 *   `publicUrl`.
 * - **stdio** (no `publicUrl`): each specifier resolves to an inline `data:` URL, because stdio has
 *   no HTTP server.
 *
 * Returns null and logs a warning when a shared file is missing.
 */
export async function loadVendorImportMap(
  dir: string,
  publicUrl: string | undefined,
  log: Logger,
): Promise<VendorImportMap | null> {
  const files = await findSharedFiles(dir);
  if (files === null) {
    log.warn({ dir }, "shared widget modules not found; widgets will not load (run pnpm build:widgets)");
    return null;
  }
  if (publicUrl !== undefined) {
    // The file URLs include `publicUrl`'s path, because the server can run behind a path prefix.
    // The CSP source is only the origin.
    const imports = Object.fromEntries([...files].map(([spec, file]) => [spec, `${publicUrl}/widgets/${file}`]));
    return { importMap: importMapScript(imports), csp: { resourceDomains: [new URL(publicUrl).origin] } };
  }
  const imports = await loadInlineImports(dir);
  return imports && { importMap: importMapScript(imports), csp: undefined };
}

/** A shared module's bytes, with the brotli and gzip copies from the build. */
export interface VendorBytes {
  readonly raw: Uint8Array<ArrayBuffer>;
  readonly gzip: Uint8Array<ArrayBuffer> | null;
  readonly brotli: Uint8Array<ArrayBuffer> | null;
}

/** Copy a Node `Buffer` into a plain-`ArrayBuffer`-backed `Uint8Array` (what Hono's `c.body` accepts). */
function toBytes(buf: Buffer): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(buf.byteLength);
  out.set(buf);
  return out;
}

/**
 * Loads the shared modules for {@link buildWidgetVendorRouter}, keyed by filename. Returns an empty
 * map when a module is missing. If only a compressed copy is missing, the route can't serve that
 * encoding.
 */
export async function loadVendorBytes(dir: string): Promise<ReadonlyMap<string, VendorBytes>> {
  const files = (await findSharedFiles(dir))?.values() ?? [];
  const entries = await Promise.all(
    [...files].map(async (filename) => {
      const [raw, gzip, brotli] = await Promise.all([
        readFile(join(dir, filename)),
        readFile(join(dir, `${filename}.gz`)).catch(() => null),
        readFile(join(dir, `${filename}.br`)).catch(() => null),
      ]);
      return [filename, { raw: toBytes(raw), gzip: gzip && toBytes(gzip), brotli: brotli && toBytes(brotli) }] as const;
    }),
  );
  return new Map(entries);
}
