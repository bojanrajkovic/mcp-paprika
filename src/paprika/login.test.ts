import { chmod, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { delay, http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useTempDir } from "../../test/support/disk-caches.js";
import { useMswServer } from "../../test/support/msw.js";
import { SILENT_LOG } from "../utils/log.js";
import { PaprikaClient } from "./client.js";
import { PaprikaAuthError, PaprikaLoginThrottledError } from "./errors.js";
import { diskTokenCache } from "./token-cache.js";

const AUTH_URL = "https://paprikaapp.com/api/v1/account/login/";
const API_BASE = "https://paprikaapp.com/api/v2/sync";
const EMAIL = "user@example.com";

const msw = useMswServer();
const tmp = useTempDir("mcp-paprika-login-");
beforeEach(async () => {
  await tmp.setup();
});
afterEach(async () => {
  vi.useRealTimers();
  await tmp.teardown();
});

function makeClient(): PaprikaClient {
  return new PaprikaClient(EMAIL, "password", undefined, {
    loginOnDemand: true,
    tokenCache: diskTokenCache(tmp.dir(), EMAIL, SILENT_LOG),
  });
}

/** Count logins, answering each with `respond`; the sync API accepts only `validToken()`. */
function mockPaprika(respond: (login: number) => Response, validToken: () => string): { logins: () => number } {
  let logins = 0;
  msw.use(
    http.post(AUTH_URL, async () => {
      logins++;
      await delay(5);
      return respond(logins);
    }),
    http.get(`${API_BASE}/recipes/`, ({ request }) =>
      request.headers.get("authorization") === `Bearer ${validToken()}`
        ? HttpResponse.json({ result: [] })
        : new HttpResponse(null, { status: 401 }),
    ),
  );
  return { logins: () => logins };
}

const issue = (n: number): Response => HttpResponse.json({ result: { token: `token-${n.toString()}` } });
const throttled = (): Response => HttpResponse.json({ error: { code: 0, message: "Too many attempts" } });

describe("login on demand", () => {
  it("shares one login between concurrent first requests", async () => {
    const paprika = mockPaprika(issue, () => "token-1");
    const client = makeClient();
    const results = await Promise.all([client.listRecipes(), client.listRecipes(), client.listRecipes()]);
    for (const r of results) expect(r._unsafeUnwrap()).toEqual([]);
    expect(paprika.logins()).toBe(1);
  });

  it("shares one re-login between concurrent 401s", async () => {
    let valid = "token-1";
    const paprika = mockPaprika(issue, () => valid);
    const client = makeClient();
    (await client.listRecipes())._unsafeUnwrap();
    valid = "token-2";
    const results = await Promise.all([client.listRecipes(), client.listRecipes(), client.listRecipes()]);
    for (const r of results) expect(r._unsafeUnwrap()).toEqual([]);
    expect(paprika.logins()).toBe(2);
  });
});

describe("throttled login (HTTP 200 with an error body)", () => {
  it("fails fast without another login until the cooldown passes, then recovers", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const paprika = mockPaprika(
      (n) => (n === 1 ? throttled() : issue(n)),
      () => "token-2",
    );
    const client = makeClient();

    expect((await client.listRecipes())._unsafeUnwrapErr()).toBeInstanceOf(PaprikaLoginThrottledError);
    expect((await client.listRecipes())._unsafeUnwrapErr().message).toContain("Too many attempts");
    expect(paprika.logins()).toBe(1);

    vi.setSystemTime(Date.now() + 5 * 60_000 + 1);
    expect((await client.listRecipes())._unsafeUnwrap()).toEqual([]);
    expect(paprika.logins()).toBe(2);
  });

  it("reports any other error body as an auth failure, not a throttle", async () => {
    mockPaprika(
      () => HttpResponse.json({ error: { code: 0, message: "Invalid email or password" } }),
      () => "",
    );
    const error = (await makeClient().ensureAuthenticated())._unsafeUnwrapErr();
    expect(error).toBeInstanceOf(PaprikaAuthError);
    expect(error).not.toBeInstanceOf(PaprikaLoginThrottledError);
    expect(error.message).toContain("Invalid email or password");
  });
});

describe("token cache", () => {
  it("logs in once across 20 restarts", async () => {
    const paprika = mockPaprika(issue, () => "token-1");
    for (let i = 0; i < 20; i++) (await makeClient().listRecipes())._unsafeUnwrap();
    expect(paprika.logins()).toBe(1);
  });

  it("replaces an expired cached token on the first 401", async () => {
    let valid = "token-1";
    const paprika = mockPaprika(issue, () => valid);
    (await makeClient().listRecipes())._unsafeUnwrap();
    valid = "token-2";
    (await makeClient().listRecipes())._unsafeUnwrap();
    (await makeClient().listRecipes())._unsafeUnwrap();
    expect(paprika.logins()).toBe(2);
  });

  it("writes a private file holding neither the email nor the password", async () => {
    mockPaprika(issue, () => "token-1");
    (await makeClient().ensureAuthenticated())._unsafeUnwrap();
    const path = join(tmp.dir(), "paprika-token.json");
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    const raw = await readFile(path, "utf8");
    expect(raw).not.toContain(EMAIL);
    expect(raw).not.toContain("password");
  });

  it("ignores another account's token and a corrupt file", async () => {
    const path = join(tmp.dir(), "paprika-token.json");
    (await diskTokenCache(tmp.dir(), "other@example.com", SILENT_LOG).save("other"))._unsafeUnwrap();
    expect((await diskTokenCache(tmp.dir(), EMAIL, SILENT_LOG).load())._unsafeUnwrap()).toBeNull();
    await chmod(path, 0o600);
    await writeFile(path, "{not json");
    expect((await diskTokenCache(tmp.dir(), EMAIL, SILENT_LOG).load())._unsafeUnwrap()).toBeNull();
  });
});
