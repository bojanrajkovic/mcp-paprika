# ADR-0002: Issue our own tokens and let an identity provider handle login

**Status:** Accepted (2026-06-01)

## Context

Over HTTP, anyone on the network can reach the server, so it has to know who is calling. MCP clients expect an OAuth server where they can register themselves. The operator, who runs this server, already has an account with an identity provider such as Google, and doesn't want to manage passwords.

Open registration makes a confused deputy attack possible. An attacker registers a client and sends an allowed user a login link. If the user is already logged in to the provider, the attacker's client receives a token for that user's account.

## Decision

The server has two roles. To MCP clients, it's an OAuth server that registers them and issues their tokens. To one OpenID Connect provider, it's a client: it sends the user there to log in, and then checks the user against an allowlist.

The server never sends the provider's tokens to a client. It issues its own, which are random strings, and saves only their hashes.

To stop the attack, the operator lists the addresses that clients may redirect to. If a client uses any other address, the server shows the user a consent page before the login. The page shows where the login would send the user. If the user denies the request, the server shows its own page instead of redirecting to an address that it doesn't trust.

The server keeps logins in progress in memory, up to a limit. At the limit, it rejects new logins.

## Rejected alternatives

- **Pass the provider's tokens to clients.** The provider would control how long they last, and clients would see them.
- **Signed tokens (JWTs).** They need key management, and revoking one takes extra work. Looking up a random string is cheap at this size.
- **Closed registration.** MCP clients register themselves, so they couldn't connect.
- **Trust the first address that a client uses.** The attacker could be first.
- **Drop the oldest login when the limit is reached.** An attacker could cancel other people's logins.

## Consequences

- Revoking a token takes effect immediately.
- If the provider is down, nobody can log in, but connected clients keep working. The server can't start without the provider.
- With an empty address list, every login shows the consent page.
- Addresses must match exactly, including the port. If a local client uses a new port each time, its user always sees the consent page.
- After a denial, we deliberately show our own page, although the OAuth standard says to redirect.
- The server checks the allowlist at login and each time a client uses a token. If the operator removes a user, that user loses access when the server restarts. If the operator adds the user back before the token expires, the token works again.
- Someone who floods the server with logins can block new ones for a few minutes.
