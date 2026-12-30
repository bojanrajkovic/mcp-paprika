import { rm, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { VendorImportMap } from "./artifacts.js";

import { useTempDir } from "../../../test/support/disk-caches.js";
import { SILENT_LOG } from "../../utils/log.js";
import { loadVendorBytes, loadVendorImportMap, loadWidgetArtifacts, widgetsDir } from "./artifacts.js";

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
  const tmp = useTempDir("mcp-paprika-widget-artifacts-");

  beforeEach(async () => {
    await tmp.setup();
  });
  afterEach(async () => {
    await tmp.teardown();
  });

  it("loads each .html file into a name → html map", async () => {
    await writeFile(join(tmp.dir(), "demo.html"), "<html>demo</html>", "utf8");
    await writeFile(join(tmp.dir(), "grocery.html"), "<html>grocery</html>", "utf8");
    // A non-.html file is ignored.
    await writeFile(join(tmp.dir(), "notes.txt"), "ignore me", "utf8");

    const map = await loadWidgetArtifacts(tmp.dir(), SILENT_LOG);
    expect([...map.keys()].sort()).toEqual(["demo", "grocery"]);
    expect(map.get("demo")).toBe("<html>demo</html>");
  });

  it("degrades to an empty map when the directory is missing (no throw)", async () => {
    const map = await loadWidgetArtifacts(join(tmp.dir(), "does-not-exist"), SILENT_LOG);
    expect(map.size).toBe(0);
  });

  it("degrades to an empty map when the directory holds no widgets", async () => {
    const map = await loadWidgetArtifacts(tmp.dir(), SILENT_LOG);
    expect(map.size).toBe(0);
  });
});

describe("loadVendorImportMap", () => {
  const tmp = useTempDir("mcp-paprika-vendor-importmap-");
  const VENDOR = "vendor-deadbeefdeadbeef.js";
  const VENDOR_JS = "export const App = class {};";
  const UI = "ui-0123456789abcdef.js";
  const UI_JS = "export const useState = () => {};";

  beforeEach(async () => {
    await tmp.setup();
    await writeFile(join(tmp.dir(), VENDOR), VENDOR_JS, "utf8");
    await writeFile(join(tmp.dir(), UI), UI_JS, "utf8");
  });
  afterEach(async () => {
    await tmp.teardown();
  });

  it("HTTP: keeps the full publicUrl path in the vendor URL and uses the bare origin for CSP", async () => {
    const vendor = await loadVendorImportMap(tmp.dir(), "https://host.example/paprika", SILENT_LOG);
    expect(vendor).not.toBeNull();
    // The URL carries the path prefix (resolves through a path-prefixing proxy, like the OAuth routes)…
    expect(importsOf(vendor!)).toEqual({
      "@modelcontextprotocol/ext-apps": `https://host.example/paprika/widgets/${VENDOR}`,
      "widget-ui": `https://host.example/paprika/widgets/${UI}`,
    });
    // …but the CSP source is a bare origin (a CSP source-expression is scheme+host+port, no path).
    expect(vendor!.csp).toEqual({ resourceDomains: ["https://host.example"] });
  });

  it("stdio: inlines the vendor as a base64 data: URL module and emits no CSP", async () => {
    const vendor = await loadVendorImportMap(tmp.dir(), undefined, SILENT_LOG);
    expect(vendor).not.toBeNull();
    expect(vendor!.csp).toBeUndefined();
    const decoded = Object.fromEntries(
      Object.entries(importsOf(vendor!)).map(([specifier, url]) => [specifier, decodeDataUrl(url)]),
    );
    expect(decoded).toEqual({ "@modelcontextprotocol/ext-apps": VENDOR_JS, "widget-ui": UI_JS });
  });

  it("returns null when one of the shared files is missing", async () => {
    await rm(join(tmp.dir(), UI));
    expect(await loadVendorImportMap(tmp.dir(), "https://host.example", SILENT_LOG)).toBeNull();
    expect((await loadVendorBytes(tmp.dir())).size).toBe(0);
  });

  it("degrades to null when no vendor file was built", async () => {
    const empty = useTempDir("mcp-paprika-vendor-empty-");
    await empty.setup();
    try {
      expect(await loadVendorImportMap(empty.dir(), "https://host.example", SILENT_LOG)).toBeNull();
      expect((await loadVendorBytes(empty.dir())).size).toBe(0);
    } finally {
      await empty.teardown();
    }
  });
});
