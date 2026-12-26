import { fromAny } from "@total-typescript/shoehorn";
import { delay, http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PaprikaConfig } from "../utils/config.js";

import { useTempDir } from "../../test/support/disk-caches.js";
import { useMswServer } from "../../test/support/msw.js";
import { SILENT_LOGGING_CONFIG } from "../../test/support/tool-test-utils.js";
import { buildInfraBase } from "./build.js";

const AUTH_URL = "https://paprikaapp.com/api/v1/account/login/";

const msw = useMswServer();
const tmp = useTempDir("mcp-paprika-build-");
beforeEach(async () => {
  await tmp.setup();
  vi.stubEnv("XDG_CACHE_HOME", tmp.dir());
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await tmp.teardown();
});

function boot(requestTimeout = 12_000): ReturnType<typeof buildInfraBase> {
  const config: PaprikaConfig = fromAny({
    transport: "http",
    paprika: { email: "user@example.com", password: "secret", requestTimeout },
    sync: { recipeFetchConcurrency: 5 },
    logging: SILENT_LOGGING_CONFIG,
  });
  return buildInfraBase(config, { loggingMessage: () => Promise.resolve() });
}

describe("buildInfraBase login", () => {
  it.each([
    ["HTTP 401", () => new HttpResponse(null, { status: 401 })],
    ["a body blaming the password", () => HttpResponse.json({ error: { code: 0, message: "Invalid password" } })],
  ])("aborts boot on rejected credentials: %s", async (_name, respond) => {
    msw.use(http.post(AUTH_URL, respond));
    await expect(boot()).rejects.toThrow("boot: paprika authentication");
  });

  it.each([
    ["HTTP 429", () => new HttpResponse(null, { status: 429 })],
    ["a throttle body", () => HttpResponse.json({ error: { code: 0, message: "Too many attempts" } })],
    ["HTTP 504", () => new HttpResponse(null, { status: 504 })],
    ["an answer that isn't JSON", () => HttpResponse.text("<html>maintenance</html>")],
  ])("starts anyway on %s", async (_name, respond) => {
    msw.use(http.post(AUTH_URL, respond));
    await expect(boot()).resolves.toHaveProperty("client");
  });

  it("starts anyway when every login attempt times out", async () => {
    let logins = 0;
    msw.use(
      http.post(AUTH_URL, async () => {
        logins++;
        await delay(5_000);
        return HttpResponse.json({ result: { token: "late" } });
      }),
    );
    await expect(boot(20)).resolves.toHaveProperty("client");
    expect(logins).toBe(4);
  }, 20_000);
});
