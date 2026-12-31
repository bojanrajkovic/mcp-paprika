# ADR-0011: Use OpenTelemetry through its global API, off by default

**Status:** Accepted (2026-06-06)

## Context

Logs alone didn't show why a sync was slow or how often a request was retried. OpenTelemetry records both, but three things make it harder to use here:

- Under stdio, the server sends its MCP messages over stdout, and some OpenTelemetry tools print there too.
- Its usual setup needs a Node.js flag, and a command installed from npm can't set one.
- The standard names for MCP and AI telemetry are still drafts, and the package that contains them can change in any minor release.

## Decision

Telemetry is off until the operator sets an endpoint to send it to. While it's off, the server doesn't load the OpenTelemetry SDK.

Code records spans and metrics through OpenTelemetry's global API, which does nothing while telemetry is off. If telemetry fails to start, the server prints a warning to stderr and continues without it.

One startup file loads in two ways. The container loads it with the Node.js flag, and the npm command imports it before anything else.

We keep our own copy of the draft names. Names that we invented start with `mcp_paprika.`.

## Rejected alternatives

- **Pass a telemetry object to every function that needs one.** Low-level code would need an extra parameter, and tests can already replace the global one.
- **Only the Node.js flag.** Telemetry wouldn't work for anyone who installs from npm.
- **Import the draft names from their package.** An ordinary update could rename our metrics.
- **No flag in the container.** Some instrumentation has to change a module as it loads, and that works only with the flag.

## Consequences

- Instrumentation that changes modules, such as the one for network connections, works only in the container. The npm command doesn't warn about this.
- When the draft names become final, we'll have to rename ours, and operators will have to update their dashboards.
- Metric labels never contain IDs, addresses, people, or free text, because each new value creates another series to store.
- The metrics backend must support exponential histograms.
- The SDK handles some requests itself, such as listing the tools. For those, we record only a duration.
