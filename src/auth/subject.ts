/**
 * Who a request is, and whether that's who owns a session.
 *
 * Under OAuth, `bearerAuth` verifies the access token and stashes its `AuthInfo`; the
 * identity this server issued lives in `extra` (`AuthInfoExtra`). Compare subjects only
 * through `subjectMatches`, so that changing how subjects are represented means editing
 * one function.
 */

import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";

import { AuthInfoExtraSchema } from "./types.js";

// Only `sub` is read, so an unrelated field that fails to parse (an odd `email`) can't
// blank the subject and make two tokens look alike.
const SubjectSchema = AuthInfoExtraSchema.pick({ sub: true });

/**
 * Returns the OAuth `sub` that `bearerAuth` verified for this request, or `undefined`
 * when no token was verified. `bearerAuth` rejects a verified token that has no `sub`,
 * so under OAuth a request always has a subject.
 */
export function requestSubject(authInfo: AuthInfo | undefined): string | undefined {
  const extra = SubjectSchema.safeParse(authInfo?.extra);
  return extra.success ? extra.data.sub : undefined;
}

/**
 * Returns whether the request's subject may use a session owned by `owner`. The
 * comparison includes `undefined`, so a request without a subject matches only a
 * session without a subject.
 */
export function subjectMatches(request: string | undefined, owner: string | undefined): boolean {
  return request === owner;
}
