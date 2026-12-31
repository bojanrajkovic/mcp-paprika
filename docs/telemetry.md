# Telemetry

mcp-paprika can send traces and metrics to an OpenTelemetry collector. Telemetry is off by default. [ADR-0018](adr/0018-opentelemetry-instrumentation.md) explains the design.

## Turn it on

Set your collector's address in the environment, or in the same `.env` file as the other [settings](configuration.md):

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
```

The server always exports with the OpenTelemetry protocol (OTLP) over HTTP, so use your collector's HTTP port, usually 4318. The server ignores `OTEL_EXPORTER_OTLP_PROTOCOL`.

Most other [standard OpenTelemetry variables](https://opentelemetry.io/docs/languages/sdk-configuration/) work too. These are the useful ones:

| To do this                        | Set this                                                                                      |
| --------------------------------- | --------------------------------------------------------------------------------------------- |
| Send only traces                  | `OTEL_METRICS_EXPORTER=none`                                                                  |
| Send only metrics                 | `OTEL_TRACES_EXPORTER=none`                                                                   |
| Use a separate collector for each | `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` and `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT`                |
| Change the service name           | `OTEL_SERVICE_NAME` (the default is `mcp-paprika`)                                            |
| Turn everything off               | `OTEL_SDK_DISABLED=true`                                                                      |
| Debug the export itself           | `OTEL_LOG_LEVEL=debug` and `MCP_LOG_LEVEL=debug`, because the server's log level also applies |

Check three things in a deployment:

- **Set `OTEL_PROPAGATORS=none` under HTTP.** MCP clients send a trace ID, but they send their own spans somewhere else. Without this setting, each trace refers to a parent span that your collector never receives. The Kubernetes manifest already sets it.
- **Your metrics backend must accept native histograms,** which OpenTelemetry calls exponential histograms.
- **Give the server time to stop.** At the end of a shutdown, it spends up to 5 seconds sending its last data. In Kubernetes, set `terminationGracePeriodSeconds` to at least 15 seconds more than `MCP_HTTP_SHUTDOWN_DRAIN`.

If telemetry fails to start, the server logs a warning and runs without it.

In Kubernetes, uncomment the endpoint in [`k8s/30-deployment.yaml`](../k8s/30-deployment.yaml). The manifest already adds the pod and node names to the data.

## What it records

- **Traces** cover incoming requests, tool calls, resource reads, sync cycles, and every outgoing HTTP call. The server skips the request span for health checks and for the long-lived `GET /mcp` stream.
- **Metrics** cover the duration of MCP requests, sync results, cache errors, logins, retries, and the cost of generated photos. The OpenTelemetry libraries add metrics for HTTP and Node.js.
- **Logs** aren't exported. A log line written inside a span includes the span's `trace_id` and `span_id`, so you can find the trace from the log.

The metrics and attributes that we define start with `mcp_paprika.`. To list them, run `rg '"mcp_paprika\.' src`. The other names follow the OpenTelemetry conventions.

Telemetry never includes email addresses, login subjects, or tokens, and the server removes query strings from URLs. Spans do include recipe IDs, session IDs, and client IP addresses.

A few results can be misleading:

- **`client.address` is your proxy's address** unless you set [`MCP_TRUST_PROXY=true`](oauth-configuration.md#trust-proxy).
- **`mcp_paprika.client.connections` counts every connection since the server started.** For the sessions that are open now, use `mcp_paprika.sessions.active`. The server records that metric only under HTTP.
- **For `initialize`, `tools/list`, and similar requests, the server records a duration but doesn't create a span.** Methods that the server doesn't know appear as `_OTHER`.
- **Some requests have no recorded duration.** Examples are a call to an unknown tool, a request with an invalid session, and a cancelled `tools/list`.
- **Only the container records connection spans** (`tcp.connect` and `tls.connect`). The npm package can't load the instrumentation for them early enough.
- **Under stdio, a session lasts as long as the process,** so its duration is recorded once, at shutdown.
- **Under stdio, the `tool invoked` and `tool completed` log lines have no trace ID,** because they're written outside the tool's span.

## Which clients connect

For each connection, the server records one span, writes one log line, and increments one counter. These identify the client app and the features that it supports, but not the person. The log line has the full list of features.

Clients don't report whether they show `structuredContent` to the model. You can find out only by testing each client ([ADR-0024](adr/0024-client-connection-fingerprint.md)).

## Try it locally

This container receives the data and shows it in Grafana at <http://localhost:3001>:

```bash
docker run --rm -p 3001:3000 -p 4318:4318 grafana/otel-lgtm
```

In another terminal, start the server:

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 OTEL_METRIC_EXPORT_INTERVAL=5000 pnpm dev
```
