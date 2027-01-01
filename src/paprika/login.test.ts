import { chmod, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { delay, http, HttpResponse } from "msw";
import { afterEach, it as base, describe, expect, vi } from "vitest";

import { tempDir } from "../../test/support/disk-caches.js";
import { useMswServer } from "../../test/support/msw.js";
import { SILENT_LOG } from "../utils/log.js";
import { PaprikaClient } from "./client.js";
import { PaprikaAuthError, PaprikaCredentialsRejectedError, PaprikaLoginThrottledError } from "./errors.js";
import { diskTokenCache } from "./token-cache.js";

const it = base.extend("dir", tempDir);

const AUTH_URL = "https://paprikaapp.com/api/v1/account/login/";
const API_BASE = "https://paprikaapp.com/api/v2/sync";
const EMAIL = "user@example.com";

const msw = useMswServer();
afterEach(() => {
  vi.useRealTimers();
});

function makeClient(dir: string): PaprikaClient {
  return new PaprikaClient(EMAIL, "password", undefined, {
    loginOnDemand: true,
    tokenCache: diskTokenCache(dir, EMAIL, SILENT_LOG),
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
  it("shares one login between concurrent first requests", async ({ dir }) => {
    const paprika = mockPaprika(issue, () => "token-1");
    const client = makeClient(dir);
    const results = await Promise.all([client.listRecipes(), client.listRecipes(), client.listRecipes()]);
    for (const r of results) expect(r._unsafeUnwrap()).toEqual([]);
    expect(paprika.logins()).toBe(1);
  });

  it("shares one re-login between concurrent 401s", async ({ dir }) => {
    let valid = "token-1";
    const paprika = mockPaprika(issue, () => valid);
    const client = makeClient(dir);
    (await client.listRecipes())._unsafeUnwrap();
    valid = "token-2";
    const results = await Promise.all([client.listRecipes(), client.listRecipes(), client.listRecipes()]);
    for (const r of results) expect(r._unsafeUnwrap()).toEqual([]);
    expect(paprika.logins()).toBe(2);
  });
});

describe("a token refused right after login", () => {
  it("doesn't log in again for every request", async ({ dir }) => {
    const paprika = mockPaprika(issue, () => "never-valid");
    const client = makeClient(dir);
    for (let i = 0; i < 5; i++) {
      expect((await client.listRecipes())._unsafeUnwrapErr()).toBeInstanceOf(PaprikaAuthError);
    }
    expect(paprika.logins()).toBe(2);
  });
});

describe("throttled login (HTTP 200 with an error body)", () => {
  it("fails fast without another login until the cooldown passes, then recovers", async ({ dir }) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const paprika = mockPaprika(
      (n) => (n === 1 ? throttled() : issue(n)),
      () => "token-2",
    );
    const client = makeClient(dir);

    expect((await client.listRecipes())._unsafeUnwrapErr()).toBeInstanceOf(PaprikaLoginThrottledError);
    expect((await client.listRecipes())._unsafeUnwrapErr().message).toContain("Too many attempts");
    expect(paprika.logins()).toBe(1);

    vi.setSystemTime(Date.now() + 5 * 60_000 + 1);
    expect((await client.listRecipes())._unsafeUnwrap()).toEqual([]);
    expect(paprika.logins()).toBe(2);
  });

  it("treats HTTP 429 as a throttle on the first attempt, without retrying", async ({ dir }) => {
    const paprika = mockPaprika(
      () => new HttpResponse(null, { status: 429 }),
      () => "",
    );
    expect((await makeClient(dir).ensureAuthenticated())._unsafeUnwrapErr()).toBeInstanceOf(PaprikaLoginThrottledError);
    expect(paprika.logins()).toBe(1);
  });
});

describe("loginThrottledForMs()", () => {
  it("counts down only while a login is throttled", async ({ dir }) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    mockPaprika(
      (n) => (n === 1 ? throttled() : issue(n)),
      () => "token-2",
    );
    const client = makeClient(dir);
    expect(client.loginThrottledForMs()).toBe(0);

    await client.ensureAuthenticated();
    expect(client.loginThrottledForMs()).toBe(5 * 60_000);

    vi.setSystemTime(Date.now() + 5 * 60_000);
    expect(client.loginThrottledForMs()).toBe(0);
    (await client.listRecipes())._unsafeUnwrap();
    expect(client.loginThrottledForMs()).toBe(0);
  });

  it("stays 0 for other login failures", async ({ dir }) => {
    mockPaprika(
      () => new HttpResponse(null, { status: 504 }),
      () => "",
    );
    const client = makeClient(dir);
    await client.ensureAuthenticated();
    expect(client.loginThrottledForMs()).toBe(0);
  });
});

describe("login failure classification", () => {
  const body = (message: string, code = 200): Response =>
    HttpResponse.json({ error: { code: 0, message } }, { status: code });
  const status = (code: number): Response => new HttpResponse(null, { status: code });
  const MINUTE = 60_000;

  it.for([
    ["HTTP 401", () => status(401), PaprikaCredentialsRejectedError, 15 * MINUTE],
    ["HTTP 403", () => status(403), PaprikaCredentialsRejectedError, 15 * MINUTE],
    ["a body blaming the password", () => body("Invalid password"), PaprikaCredentialsRejectedError, 15 * MINUTE],
    ["HTTP 429", () => status(429), PaprikaLoginThrottledError, 5 * MINUTE],
    ["a throttle body", () => body("Too many attempts"), PaprikaLoginThrottledError, 5 * MINUTE],
    [
      "a throttle body naming the password",
      () => body("Too many password attempts"),
      PaprikaLoginThrottledError,
      5 * MINUTE,
    ],
    ["a 403 with a throttle body", () => body("Too many attempts", 403), PaprikaLoginThrottledError, 5 * MINUTE],
    ["a 400 blaming the password", () => body("Invalid password", 400), PaprikaCredentialsRejectedError, 15 * MINUTE],
    ["HTTP 400", () => status(400), PaprikaAuthError, MINUTE / 2],
    ["HTTP 504", () => status(504), PaprikaAuthError, MINUTE / 2],
    ["an unrecognized body", () => body("Something went wrong, please try again"), PaprikaAuthError, MINUTE / 2],
  ] as const)("%s", async ([_name, respond, errorClass, cooldownMs], { dir }) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const paprika = mockPaprika(respond, () => "");
    const client = makeClient(dir);
    const failedAt = Date.now();

    // Exact class: the subclasses are what callers act on, so a plain failure must not be one.
    expect((await client.ensureAuthenticated())._unsafeUnwrapErr().constructor).toBe(errorClass);

    vi.setSystemTime(failedAt + cooldownMs - 1);
    await client.ensureAuthenticated();
    expect(paprika.logins()).toBe(1);

    vi.setSystemTime(failedAt + cooldownMs);
    await client.ensureAuthenticated();
    expect(paprika.logins()).toBe(2);
  });
});

describe("token cache", () => {
  it("logs in once across 20 restarts", async ({ dir }) => {
    const paprika = mockPaprika(issue, () => "token-1");
    for (let i = 0; i < 20; i++) (await makeClient(dir).listRecipes())._unsafeUnwrap();
    expect(paprika.logins()).toBe(1);
  });

  it("replaces an expired cached token on the first 401", async ({ dir }) => {
    let valid = "token-1";
    const paprika = mockPaprika(issue, () => valid);
    (await makeClient(dir).listRecipes())._unsafeUnwrap();
    valid = "token-2";
    (await makeClient(dir).listRecipes())._unsafeUnwrap();
    (await makeClient(dir).listRecipes())._unsafeUnwrap();
    expect(paprika.logins()).toBe(2);
  });

  it("writes a private file holding neither the email nor the password", async ({ dir }) => {
    mockPaprika(issue, () => "token-1");
    (await makeClient(dir).ensureAuthenticated())._unsafeUnwrap();
    const path = join(dir, "paprika-token.json");
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    const raw = await readFile(path, "utf8");
    expect(raw).not.toContain(EMAIL);
    expect(raw).not.toContain("password");
  });

  it("ignores another account's token and a corrupt file", async ({ dir }) => {
    const path = join(dir, "paprika-token.json");
    (await diskTokenCache(dir, "other@example.com", SILENT_LOG).save("other"))._unsafeUnwrap();
    expect((await diskTokenCache(dir, EMAIL, SILENT_LOG).load())._unsafeUnwrap()).toBeNull();
    await chmod(path, 0o600);
    await writeFile(path, "{not json");
    expect((await diskTokenCache(dir, EMAIL, SILENT_LOG).load())._unsafeUnwrap()).toBeNull();
  });
});
