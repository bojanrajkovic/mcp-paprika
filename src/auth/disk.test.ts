import { randomUUID } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import { it as base, describe, expect } from "vitest";

import { makeOAuthClient, makeOAuthToken } from "../../test/auth/__fixtures__/oauth.js";
import { makeCache, makeOAuthClientCache, tempDir } from "../../test/support/disk-caches.js";
import { buildAuthCaches, oauthTokensDiskDescriptor } from "./disk.js";

const it = base.extend("dir", tempDir);

describe("OAuthClientDiskCache", () => {
  it("put + flush round-trips across instances", async ({ dir }) => {
    const cache = makeOAuthClientCache(dir);
    await cache.init();
    const clientId = randomUUID();
    const client = makeOAuthClient({ clientId });
    await cache.put(client);
    expect((await cache.get(clientId))._unsafeUnwrap()).toEqual(client);
    await cache.flush();

    const cache2 = makeOAuthClientCache(dir);
    await cache2.init();
    expect((await cache2.get(clientId))._unsafeUnwrap()).toEqual(client);
  });

  it("on-disk JSON contains the registrationAccessTokenHash and no plaintext fields", async ({ dir }) => {
    const cache = makeOAuthClientCache(dir);
    await cache.init();
    const clientId = randomUUID();
    await cache.put(makeOAuthClient({ clientId, registrationAccessTokenHash: "a".repeat(64) }));
    await cache.flush();

    const raw = await readFile(join(dir, "oauthClients", `${clientId}.json`), "utf-8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    expect(parsed["registrationAccessTokenHash"]).toMatch(/^[0-9a-f]{64}$/);
    expect(parsed).not.toHaveProperty("client_secret");
    expect(parsed).not.toHaveProperty("clientSecret");
    expect(parsed).not.toHaveProperty("registrationAccessToken");
  });

  describe("tryPut cap", () => {
    it("accepts the put while under the cap", async ({ dir }) => {
      const cache = makeOAuthClientCache(dir);
      await cache.init();
      const result = (await cache.tryPut(makeOAuthClient(), 5))._unsafeUnwrap();
      expect(result.ok).toBe(true);
    });

    it("rejects new clients once the cap is reached but allows re-puts", async ({ dir }) => {
      const cache = makeOAuthClientCache(dir);
      await cache.init();

      const first = makeOAuthClient();
      const second = makeOAuthClient();
      await cache.tryPut(first, 1);
      const rejected = (await cache.tryPut(second, 1))._unsafeUnwrap();
      expect(rejected).toEqual({ ok: false, currentCount: 1 });

      // Re-puts of an existing clientId skip the count check.
      const updated = (await cache.tryPut({ ...first, clientName: "Updated" }, 1))._unsafeUnwrap();
      expect(updated.ok).toBe(true);
    });
  });
});

describe("oauthTokens cache (descriptor through the generic DiskCache)", () => {
  it("put + flush + get round-trips; filename equals tokenHash", async ({ dir }) => {
    const cache = makeCache(dir, oauthTokensDiskDescriptor);
    await cache.init();
    const token = makeOAuthToken();
    await cache.put(token);
    await cache.flush();

    expect((await cache.get(token.tokenHash))._unsafeUnwrap()).toEqual(token);
    const entries = await readdir(join(dir, "oauthTokens"));
    expect(entries).toContain(`${token.tokenHash}.json`);
  });

  it("remove deletes the file and is idempotent", async ({ dir }) => {
    const cache = makeCache(dir, oauthTokensDiskDescriptor);
    await cache.init();
    const token = makeOAuthToken();
    await cache.put(token);
    await cache.flush();

    await cache.remove(token.tokenHash);
    expect((await cache.getAll())._unsafeUnwrap()).toHaveLength(0);
    expect((await cache.remove("never-existed"))._unsafeUnwrap()).toBeUndefined();
  });
});

describe("buildAuthCaches", () => {
  it("creates the oauthClients + oauthTokens subdirs and flushes both", async ({ dir }) => {
    const cache = (await buildAuthCaches(dir))._unsafeUnwrap();
    expect((await stat(join(dir, "oauthClients"))).isDirectory()).toBe(true);
    expect((await stat(join(dir, "oauthTokens"))).isDirectory()).toBe(true);

    await cache.oauthClients.put(makeOAuthClient());
    await cache.oauthTokens.put(makeOAuthToken());
    expect((await cache.flush())._unsafeUnwrap()).toBeUndefined();
  });
});
