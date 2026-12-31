# OAuth Authorization

Only the HTTP transport uses this directory. The server has two roles. It's the authorization server for MCP clients, which register with it and receive tokens from it. It's also a client of the identity provider that the operator chooses. The server signs people in through that provider and then checks each person against an allowlist. [ADR-0002](../../docs/adr/0002-oauth-server-with-oidc-login.md) explains the design.

## Security requirements

- **Keep the two roles separate.** Never send the identity provider's tokens to an MCP client, and never tell the provider which MCP client is signing in.
- **Store and log only token hashes.** Log `tokenHash` or `clientId`. Don't count on log redaction to catch a raw token.
- **Match redirect origins exactly, including the port on loopback addresses.** If `MCP_OAUTH_REDIRECT_ALLOWLIST` is empty, every login shows the consent page.
- **Show the consent page before the identity provider's login.** The page then can't reveal who the user is.
- **When consent is denied or expires, show our own page, and never redirect to the client.** The OAuth specification says to redirect with an error. We don't, because we show the consent page only when we don't recognize the redirect address.
- **When the stores of pending logins are full, reject new logins instead of dropping old ones.** Anyone can start a login without signing in, so dropping old entries would let a flood of requests cancel real people's logins.
- **When the allowlist rejects someone, send the browser a generic message.** The message is part of the redirect URL, which the client receives and the browser saves in its history. Write the email address only to the log.
- **Return the same error for an unknown refresh token and for one that belongs to another client.** Otherwise a caller could find out that a token exists.
- **Compare session owners only with `subjectMatches`.**

## Sharp edges

- **Methods that the MCP SDK calls may throw only its OAuth error types.** Any other error becomes a generic 500. `unwrapOAuth` converts a `Result` into the right error.
- **Token refresh and token revocation share a lock in `TokenStore`, which is separate from the cache's lock.** The cache releases its lock between the read and the write. Without the `TokenStore` lock, two requests could use the same refresh token.
- **The server doesn't start if it can't reach the identity provider.** When a deployment fails to start, check its outbound network access first.
- **`src/auth/` may import `src/cache/`, but not the reverse.** `config.ts` can't import from `src/auth/` either, so `buildAuthContext` normalizes the redirect origins.
