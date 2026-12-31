# ADR-0017: Rebuild HTTP sessions after a restart

**Status:** Accepted (2026-10-25)

## Context

The server keeps HTTP sessions in memory, so a restart loses them. The MCP specification says that a server should respond to an unknown session ID with a 404, and that the client should then connect again.

The claude.ai connector keeps sending the old session ID instead, and the user sees an error until they remove the connector and add it again.

## Decision

The server saves a small record of each session to disk before it responds to the client's first message. After a restart, when a request has a saved session ID, the server rebuilds the session under the same ID. To rebuild it, the server replays the client's first message, which also restores what the client supports.

Only the person who opened a session can use it. The server responds to anyone else with the same 404 as for an unknown ID, so they can't tell that the session exists. It also responds with a 404 when it can't read a record.

A record expires after a week without use. The server keeps up to 500 records.

## Rejected alternatives

- **No sessions.** Confirmation prompts need one, because the server sends them to the client during a call ([ADR-0012](0012-confirmation-prompts.md)).
- **A shared store such as Redis.** We'd run another service for a server that has one instance.
- **Rely on the 404.** The claude.ai connector doesn't connect again after one.
- **Settings for the expiry time and for turning this off.** Changing a setting would need a restart, just as changing the code does, and nobody had asked for these settings.
- **A size limit on what a client says it supports.** A limit could silently drop a new feature, and only people on the allowlist can open sessions.

## Consequences

- Clients keep working through a deployment, as long as the cache directory survives it.
- A confirmation prompt that's open during a restart is lost, and the user has to repeat the request.
- A stolen session ID is useless without its owner's token.
- When all 500 records are in use, a new session works but doesn't survive a restart.
- If a client disconnects without closing its session, the record stays on disk until it expires. Records contain the user's ID and the client's details, but no tokens.
- Running more than one instance would need a shared store, or a way to send each client to the same instance.
