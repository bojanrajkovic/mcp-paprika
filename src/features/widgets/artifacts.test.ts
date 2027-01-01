import { mkdir, rm, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

import { it as base, describe, expect } from "vitest";

import type { VendorImportMap } from "./artifacts.js";

import { tempDir } from "../../../test/support/disk-caches.js";
import { SILENT_LOG } from "../../utils/log.js";
import { loadVendorBytes, loadVendorImportMap, loadWidgetArtifacts, widgetsDir } from "./artifacts.js";

const it = base.extend("dir", tempDir);

const importsOf = (vendor: VendorImportMap): Record<string, string> => {
  const json = vendor.importMap.match(/^<script type="importmap">(.*)<\/script>$/)?.[1] ?? "{}";
  return (JSON.parse(json) as { imports: Record<string, string> }).imports;
};

const decodeDataUrl = (url: string): string =>
  Buffer.from(url.replace("data:text/javascript;base64,", ""), "base64").toString("utf8");

describe("widgetsDir", () => {
  it("resolves to an absolute dist/widgets path", () => {
    const dir = widgetsDir();
    expect(isAbsolute(dir)).toBe(true);
    expect(dir.endsWith(join("dist", "widgets"))).toBe(true);
  });
});

describe("loadWidgetArtifacts", () => {
  it("loads each .html file into a name → html map", async ({ dir }) => {
    await writeFile(join(dir, "demo.html"), "<html>demo</html>", "utf8");
    await writeFile(join(dir, "grocery.html"), "<html>grocery</html>", "utf8");
    // A non-.html file is ignored.
    await writeFile(join(dir, "notes.txt"), "ignore me", "utf8");

    const map = await loadWidgetArtifacts(dir, SILENT_LOG);
    expect([...map.keys()].sort()).toEqual(["demo", "grocery"]);
    expect(map.get("demo")).toBe("<html>demo</html>");
  });

  it("degrades to an empty map when the directory is missing (no throw)", async ({ dir }) => {
    const map = await loadWidgetArtifacts(join(dir, "does-not-exist"), SILENT_LOG);
    expect(map.size).toBe(0);
  });

  it("degrades to an empty map when the directory holds no widgets", async ({ dir }) => {
    const map = await loadWidgetArtifacts(dir, SILENT_LOG);
    expect(map.size).toBe(0);
  });
});

describe("loadVendorImportMap", () => {
  const VENDOR = "vendor-deadbeefdeadbeef.js";
  const VENDOR_JS = "export const App = class {};";
  const UI = "ui-0123456789abcdef.js";
  const UI_JS = "export const useState = () => {};";

  it.beforeEach(async ({ dir }) => {
    await writeFile(join(dir, VENDOR), VENDOR_JS, "utf8");
    await writeFile(join(dir, UI), UI_JS, "utf8");
  });

  it("HTTP: keeps the full publicUrl path in the vendor URL and uses the bare origin for CSP", async ({ dir }) => {
    const vendor = await loadVendorImportMap(dir, "https://host.example/paprika", SILENT_LOG);
    expect(vendor).not.toBeNull();
    // The URL carries the path prefix (resolves through a path-prefixing proxy, like the OAuth routes)…
    expect(importsOf(vendor!)).toEqual({
      "@modelcontextprotocol/ext-apps": `https://host.example/paprika/widgets/${VENDOR}`,
      "widget-ui": `https://host.example/paprika/widgets/${UI}`,
    });
    // …but the CSP source is a bare origin (a CSP source-expression is scheme+host+port, no path).
    expect(vendor!.csp).toEqual({ resourceDomains: ["https://host.example"] });
  });

  it("stdio: inlines the vendor as a base64 data: URL module and emits no CSP", async ({ dir }) => {
    const vendor = await loadVendorImportMap(dir, undefined, SILENT_LOG);
    expect(vendor).not.toBeNull();
    expect(vendor!.csp).toBeUndefined();
    const decoded = Object.fromEntries(
      Object.entries(importsOf(vendor!)).map(([specifier, url]) => [specifier, decodeDataUrl(url)]),
    );
    expect(decoded).toEqual({ "@modelcontextprotocol/ext-apps": VENDOR_JS, "widget-ui": UI_JS });
  });

  it("returns null when one of the shared files is missing", async ({ dir }) => {
    await rm(join(dir, UI));
    expect(await loadVendorImportMap(dir, "https://host.example", SILENT_LOG)).toBeNull();
    expect((await loadVendorBytes(dir)).size).toBe(0);
  });

  it("degrades to null when no vendor file was built", async ({ dir }) => {
    const empty = join(dir, "empty");
    await mkdir(empty);

    expect(await loadVendorImportMap(empty, "https://host.example", SILENT_LOG)).toBeNull();
    expect((await loadVendorBytes(empty)).size).toBe(0);
  });
});
