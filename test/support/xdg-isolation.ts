import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { FixtureOptions } from "./disk-caches.js";

const VARIABLES = ["XDG_CACHE_HOME", "XDG_CONFIG_HOME"] as const;

/**
 * Creates an empty folder and sets `XDG_CACHE_HOME` and `XDG_CONFIG_HOME` to its path, so a test can't
 * change your real cache or configuration. After the test, this Vitest fixture restores both variables
 * and deletes the folder.
 *
 * By default, Vitest runs a fixture only for the tests that use it. Set `auto` to run `xdgDir` for
 * every test:
 *
 * ```ts
 * const it = base.extend("dir", { auto: true }, xdgDir);
 * ```
 */
export async function xdgDir({}: object, { onCleanup }: FixtureOptions): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "mcp-paprika-test-"));
  const saved = VARIABLES.map((name) => [name, process.env[name]] as const);
  onCleanup(async () => {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(dir, { recursive: true, force: true });
  });

  for (const name of VARIABLES) process.env[name] = dir;
  return dir;
}
