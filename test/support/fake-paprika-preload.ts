/**
 * `node --import` preload that replaces `fetch` with a misbehaving Paprika, for e2e tests
 * that spawn the real entry point. `FAKE_PAPRIKA` picks the behavior.
 */
import { appendFileSync } from "node:fs";

const mode = process.env["FAKE_PAPRIKA"];
const loginLog = process.env["FAKE_PAPRIKA_LOGIN_LOG"];

/** Hold the request open, as Paprika does before a 429, until the caller aborts. */
function stall(signal: AbortSignal | null | undefined): Promise<Response> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(new Response(null, { status: 429 })), 60_000);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new DOMException("aborted", "AbortError"));
    });
  });
}

globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : input.toString();
  if (url.includes("/account/login/")) {
    if (loginLog !== undefined) appendFileSync(loginLog, "login\n");
    if (mode === "login-stalls") return stall(init?.signal);
    if (mode === "login-throttled") return Response.json({ error: { code: 0, message: "Too many attempts" } });
    if (mode === "login-rejected") return Response.json({ error: { code: 0, message: "Invalid password" } });
    return Response.json({ result: { token: "token" } });
  }
  return mode === "sync-stalls" ? stall(init?.signal) : Response.json({ result: [] });
};
