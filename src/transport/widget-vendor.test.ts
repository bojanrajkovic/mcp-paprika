import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { it as base, describe, expect } from "vitest";

import { tempDir } from "../../test/support/disk-caches.js";
import { SILENT_LOG } from "../utils/log.js";
import { buildWidgetVendorRouter } from "./widget-vendor.js";

const it = base.extend("dir", tempDir);

const VENDOR = "vendor-deadbeefdeadbeef.js";
const UI = "ui-0123456789abcdef.js";

describe("widget-vendor route", () => {
  it.beforeEach(async ({ dir }) => {
    await writeFile(join(dir, VENDOR), "export const App = class {};", "utf8");
    await writeFile(join(dir, UI), "export const useState = () => {};", "utf8");
    await writeFile(join(dir, `${VENDOR}.gz`), Buffer.from("gz-bytes"));
    await writeFile(join(dir, `${VENDOR}.br`), Buffer.from("br-bytes"));
  });

  it("serves the vendor with immutable cache + CORS, negotiating brotli", async ({ dir }) => {
    const router = await buildWidgetVendorRouter(SILENT_LOG, { dir });
    const res = await router.request(`/widgets/${VENDOR}`, { headers: { "accept-encoding": "gzip, deflate, br" } });

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/javascript");
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(res.headers.get("vary")).toBe("accept-encoding");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("content-encoding")).toBe("br");
    expect(await res.text()).toBe("br-bytes");
  });

  it("serves the UI module", async ({ dir }) => {
    const router = await buildWidgetVendorRouter(SILENT_LOG, { dir });
    const res = await router.request(`/widgets/${UI}`, { headers: { "accept-encoding": "br" } });

    expect(res.status).toBe(200);
    // This file doesn't have a brotli copy, so the route sends it uncompressed.
    expect(res.headers.get("content-encoding")).toBeNull();
    expect(await res.text()).toBe("export const useState = () => {};");
  });

  it("falls back to gzip, then raw, by Accept-Encoding", async ({ dir }) => {
    const router = await buildWidgetVendorRouter(SILENT_LOG, { dir });

    const gz = await router.request(`/widgets/${VENDOR}`, { headers: { "accept-encoding": "gzip, deflate" } });
    expect(gz.headers.get("content-encoding")).toBe("gzip");
    expect(await gz.text()).toBe("gz-bytes");

    const raw = await router.request(`/widgets/${VENDOR}`, { headers: { "accept-encoding": "identity" } });
    expect(raw.headers.get("content-encoding")).toBeNull();
    expect(await raw.text()).toBe("export const App = class {};");
  });

  it("404s a filename that is not the content-hashed vendor", async ({ dir }) => {
    const router = await buildWidgetVendorRouter(SILENT_LOG, { dir });
    expect((await router.request("/widgets/vendor-0000000000000000.js")).status).toBe(404);
    expect((await router.request("/widgets/../secret.js")).status).toBe(404);
  });

  it("404s everything when no vendor file was built (degraded)", async ({ dir }) => {
    const empty = join(dir, "empty");
    await mkdir(empty);

    const router = await buildWidgetVendorRouter(SILENT_LOG, { dir: empty });
    expect((await router.request(`/widgets/${VENDOR}`)).status).toBe(404);
  });
});
