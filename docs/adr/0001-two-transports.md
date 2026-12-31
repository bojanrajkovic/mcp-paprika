# ADR-0001: Support stdio and HTTP with the same tools

**Status:** Accepted (2026-06-01)

## Context

MCP clients reach a server in two ways. A desktop client starts the server as a child process and talks to it over stdin and stdout. Phone and web clients can reach it only over the network.

The tools and the sync with Paprika are the same in both cases. The number of clients, the login, and the startup order differ.

## Decision

The server supports both transports and picks one at startup. stdio is the default.

- **stdio** serves one client and needs no login, because the operating system already controls who can talk to a child process.
- **HTTP** serves many clients. Each has its own session, and all of them must log in ([ADR-0002](0002-oauth-server-with-oidc-login.md)).

Both transports register the same tools and share one set of stores in the process. A tool doesn't know which transport it runs under or how many clients are connected.

The startup order differs. Under stdio, the server connects to the client before it uses the network, because a client gives up on a server that starts slowly. Under HTTP, the server logs in to Paprika first and waits a few seconds for the first sync.

## Rejected alternatives

- **Only stdio.** Phone and web clients couldn't connect, and they're the main way people use the server.
- **Only HTTP.** Local users would have to set up a network service and a login.

## Consequences

- We write each tool once.
- Code that runs once per process can't store a reference to the MCP SDK's server object. Under HTTP, each session has its own, and none exists until a client connects.
- Under stdio, the server sends its MCP messages over stdout, so any other output breaks the connection.
- Login code runs only under HTTP, so tests over stdio don't cover it.
- HTTP startup fails if the login setup is wrong, because a public server needs a working login.
