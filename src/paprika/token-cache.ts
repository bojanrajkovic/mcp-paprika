import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { ResultAsync } from "neverthrow";
import type { Logger } from "pino";
import { z } from "zod";

import { cacheError, enoentOk, writeFileAtomic } from "../cache/disk-cache.js";

/**
 * Where {@link PaprikaClient} keeps its bearer token between processes. Best-effort by
 * type: neither method can err, because a lost token only costs one extra login.
 */
export interface TokenCache {
  load(): ResultAsync<string | null, never>;
  save(token: string): ResultAsync<void, never>;
}

const TOKEN_FILE = "paprika-token.json";

const TokenFileSchema = z.object({ account: z.string(), token: z.string().min(1) });

/**
 * A {@link TokenCache} in `<cacheDir>/paprika-token.json` (mode 0600, replaced
 * atomically). Paprika throttles its login endpoint, so logging in on every start turns
 * a restart loop into a lockout. The file is keyed by a hash of the account email, so
 * switching accounts never reuses the previous account's token. The password is never
 * written.
 */
export function diskTokenCache(cacheDir: string, email: string, log: Logger): TokenCache {
  const path = join(cacheDir, TOKEN_FILE);
  const account = createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
  return {
    load: () =>
      ResultAsync.fromPromise(readFile(path, "utf8"), cacheError(`read ${path}`))
        .map((raw): string | null => raw)
        .orElse(enoentOk<string | null>(null))
        .andThen((raw) =>
          ResultAsync.fromPromise(
            (async () => (raw === null ? null : TokenFileSchema.parse(JSON.parse(raw))))(),
            cacheError(`parse ${path}`),
          ),
        )
        .map((file) => (file !== null && file.account === account ? file.token : null))
        .orElse((err) => {
          log.warn({ err }, "ignoring unreadable paprika token cache");
          return ResultAsync.fromSafePromise(Promise.resolve(null));
        }),
    save: (token) =>
      ResultAsync.fromPromise(mkdir(dirname(path), { recursive: true }), cacheError(`mkdir ${dirname(path)}`))
        .andThen(() => writeFileAtomic(path, JSON.stringify({ account, token })))
        .orElse((err) => {
          log.warn({ err }, "could not cache the paprika token; the next start will log in again");
          return ResultAsync.fromSafePromise(Promise.resolve(undefined));
        }),
  };
}
