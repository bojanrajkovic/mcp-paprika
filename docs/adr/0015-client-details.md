# ADR-0015: Record which client connects

**Status:** Accepted (2026-06-24)

## Context

Clients differ in what they support. Some show widgets or confirmation prompts, and some hide structured data from the model. When a tool works in one client and fails in another, we need to know which client made the call.

A client describes itself once, when it connects. It sends its name, its version, and what it supports.

## Decision

The server records these details when a client connects, in a log line, in a short span, and in a counter. It also adds the client's name, its major version, and the transport to the span of each later tool call.

The counter uses only those three values as labels, because each new label value adds a series to store ([ADR-0011](0011-opentelemetry.md)). The connection's span also has the full version and the features that we recognize. Only the log has everything that the client sent.

The server reads what the client supports from the original message. The SDK removes any field that it doesn't know, including widget support.

## Rejected alternatives

- **One span for the whole session.** A span is sent only when it ends, and a stdio session ends when the process does.
- **The full version as a metric label.** It would create too many series.
- **The SDK's list of what the client supports.** It leaves out widget support.
- **Pass the details to every tool.** The code that records tool calls can already find them, so tools don't need them.

## Consequences

- We can filter tool calls and session lengths by client.
- The details don't say whether a client gives structured data to the model. We have to test each client ([ADR-0013](0013-same-json-twice.md)).
- The details identify the app, not the person.
- A client that changes its name on every connection would create many series. Only people on the allowlist can connect over HTTP, so we accept that.
- A session that the server rebuilds after a restart counts as a new connection ([ADR-0017](0017-session-rebuild.md)).
