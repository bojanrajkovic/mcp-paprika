import { Hono } from "hono";
import type { Logger } from "pino";

import { loadVendorBytes, widgetsDir } from "../features/widgets/artifacts.js";

/**
 * Serves the content-hashed modules that every widget shares, which are the ext-apps runtime
 * (ADR-0025) and React with the UI libraries (ADR-0028). Under the HTTP transport, a widget's
 * import map points to `GET /widgets/<file>`, and the client caches each file across widgets and
 * sessions.
 *
 * The route is mounted before the `/mcp` bearer check, because the iframe doesn't send a token.
 * That's safe because the files contain only public library code, and the route returns 404 for any
 * filename that isn't an exact match, so it can't expose other files from `dist/`.
 *
 * The build compresses the files, and this function reads them once at startup. If a file is
 * missing, the route returns 404 for every request.
 */
export async function buildWidgetVendorRouter(log: Logger, opts: { readonly dir?: string } = {}): Promise<Hono> {
  const dir = opts.dir ?? widgetsDir();
  const files = await loadVendorBytes(dir);
  const app = new Hono();

  if (files.size === 0) {
    log.warn({ dir }, "shared widget modules not found; /widgets will return 404 (run pnpm build:widgets)");
    return app;
  }

  // The hash in the name changes with the content, so a cached copy never goes stale.
  const headers = (encoding?: string): Record<string, string> => ({
    "content-type": "text/javascript; charset=utf-8",
    "cache-control": "public, max-age=31536000, immutable",
    vary: "accept-encoding",
    // The iframe loads these as cross-origin modules, which need CORS.
    "access-control-allow-origin": "*",
    ...(encoding !== undefined && { "content-encoding": encoding }),
  });

  app.get("/widgets/:file", (c) => {
    const file = files.get(c.req.param("file"));
    if (file === undefined) return c.notFound();
    const accept = c.req.header("accept-encoding") ?? "";
    // shortcut: ignores q-values, revisit if a client sends `q=0` to refuse an encoding.
    if (file.brotli !== null && /\bbr\b/.test(accept)) return c.body(file.brotli, 200, headers("br"));
    if (file.gzip !== null && /\bgzip\b/.test(accept)) return c.body(file.gzip, 200, headers("gzip"));
    return c.body(file.raw, 200, headers());
  });

  return app;
}
