/**
 * Helpers for tests that read and write files.
 *
 * Each `make*` function builds one disk cache the way production does. The test calls `init()` itself,
 * so it can check how a cache behaves before `init()` or after a restart.
 */

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Logger } from "pino";

import type { DiskCacheDescriptor } from "../../src/cache/disk-cache.js";

import { OAuthClientDiskCache } from "../../src/auth/disk.js";
import { DiskCache } from "../../src/cache/disk-cache.js";

/** The part of Vitest's fixture options that our fixtures use. */
export interface FixtureOptions {
  readonly onCleanup: (cleanup: () => Promise<void>) => void;
}

/**
 * Creates an empty folder for a test, and deletes the folder afterward. Pass this function to `extend`
 * as a Vitest fixture:
 *
 * ```ts
 * const it = base.extend("dir", tempDir);
 *
 * it("saves a recipe", async ({ dir }) => {
 *   const cache = makeCache(dir, recipeDiskDescriptor);
 * });
 * ```
 */
export async function tempDir({}: object, { onCleanup }: FixtureOptions): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "mcp-paprika-test-"));
  onCleanup(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

const logOpt = (log?: Logger): { log?: Logger } => (log !== undefined ? { log } : {});

/** Build one plain entity subcache under `cacheDir` from its descriptor (un-inited). */
export const makeCache = <T>(cacheDir: string, descriptor: DiskCacheDescriptor<T>, log?: Logger): DiskCache<T> =>
  new DiskCache<T>({ ...descriptor, subdir: join(cacheDir, descriptor.subdir), ...logOpt(log) });

/** Build the OAuth-client subcache under `<cacheDir>/oauthClients` (un-inited). */
export const makeOAuthClientCache = (cacheDir: string, log?: Logger): OAuthClientDiskCache =>
  new OAuthClientDiskCache({ subdir: join(cacheDir, "oauthClients"), ...logOpt(log) });
