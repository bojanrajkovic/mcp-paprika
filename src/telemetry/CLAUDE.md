# Telemetry

This directory starts OpenTelemetry and holds the shared metric definitions and span helpers. The code that does the work records its own spans. [`docs/telemetry.md`](../../docs/telemetry.md) explains how to turn telemetry on, and [ADR-0018](../../docs/adr/0018-opentelemetry-instrumentation.md) explains the design.

## Startup

- **Create every metric instrument through `lazy()` from `scope.ts`.** An instrument created before OpenTelemetry starts never records anything.
- **Keep `bootstrap.ts` as the first import in `src/index.ts`, and keep the `--import` flag in the Dockerfile.** An instrumentation that patches modules works only with the flag. The npm package runs without the flag, so that kind of instrumentation silently does nothing there.
- **Never add an exporter that writes to the console.** Under stdio, its output would break the connection to the client. Pass an empty list for a signal that's turned off, or the SDK chooses exporters from environment variables, and those can select the console exporter.

## Attributes

- **Never record an email address, a user ID from the identity provider, or a token.** The conformance test checks only attribute names, so check the values yourself.
- **Put values with many possibilities, such as entity IDs, on spans and never on metrics.** Each new value on a metric creates another time series.
- **If a new instrumentation records URLs under a different attribute name, add the name to `url-scrub.ts`.** Otherwise it exports their query strings, which can contain login codes.
- **Start our own names with `mcp_paprika.`,** and don't invent names that start with `mcp.` or `gen_ai.`. `semconv.ts` copies the standard names, because the OpenTelemetry package that defines them can change them in a minor version.

## Behavior

- **Recording must never change what the code does.** Wrappers return results and throw errors exactly as they received them.
- **Read a client's capabilities from its raw `initialize` message.** The SDK drops the ones it doesn't know yet ([ADR-0024](../../docs/adr/0024-client-connection-fingerprint.md)).
