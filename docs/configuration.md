# Configuration

mcp-paprika resolves each setting from the first of these that defines it:

1. **The process environment** (highest priority)
2. **A `.env` file** in the config directory (see [`.env` file](#env-file))
3. **The built-in default**

Releases before 2.0 also read a `config.json` from the config directory. That file is
no longer read: if it exists, the server stops at boot and names the file, so a stale
setting can't be silently ignored. Move each setting to its environment variable
(listed below) in `.env`, then delete `config.json`.

The HTTP transport and its OAuth layer have their own config references:
[http-transport.md](http-transport.md) for binding, host/origin allowlists, and
graceful shutdown; [oauth-configuration.md](oauth-configuration.md) for OIDC
providers, the user allowlist, and the consent gate. This page covers everything
common to both transports.

## Environment variables

### Core

| Variable                          | Required | Default   | Description                                                           |
| --------------------------------- | -------- | --------- | --------------------------------------------------------------------- |
| `PAPRIKA_EMAIL`                   | Yes      | —         | Paprika account email                                                 |
| `PAPRIKA_PASSWORD`                | Yes      | —         | Paprika account password                                              |
| `PAPRIKA_REQUEST_TIMEOUT`         | No       | `"12s"`   | Per-attempt timeout for each Paprika request, login included          |
| `PAPRIKA_SYNC_INTERVAL`           | No       | `"15m"`   | Background sync polling interval                                      |
| `PAPRIKA_SYNC_ENABLED`            | No       | `true`    | Enable background sync                                                |
| `PAPRIKA_SYNC_PENDING_WRITE_TTL`  | No       | `"60s"`   | How long a local write is shielded from sync reconciliation           |
| `PAPRIKA_SYNC_RECIPE_CONCURRENCY` | No       | `5`       | Concurrent recipe fetches during sync (see note below)                |
| `PAPRIKA_SYNC_BOOT_TIMEOUT`       | No       | `"10s"`   | HTTP only: how long startup waits for the first sync (see below)      |
| `PAPRIKA_PHOTO_FILE_ROOTS`        | No       | —         | stdio only: directories `upload_recipe_photo` may read files from     |
| `TZ`                              | No       | system    | Your time zone, such as `America/New_York` (see below)                |
| `MCP_TRANSPORT`                   | No       | `"stdio"` | Transport mode: `"stdio"` (CLI clients) or `"http"` (Streamable HTTP) |

Some tools default to today's date, such as the ones that log a meal and open the meal
planner. The server uses `TZ` to determine that date. Containers run in UTC by default,
so set `TZ` when you run the server in one. Otherwise, the server uses tomorrow's date
during the evening in the US.

When `MCP_TRANSPORT=http`, see [http-transport.md](http-transport.md) and
[oauth-configuration.md](oauth-configuration.md) for the `MCP_HTTP_*`, `MCP_OIDC_*`,
`MCP_ALLOWED_*`, and `MCP_OAUTH_*` variables.

### Logging

| Variable               | Required | Default  | Description                                                                      |
| ---------------------- | -------- | -------- | -------------------------------------------------------------------------------- |
| `MCP_LOG_LEVEL`        | No       | `"info"` | Log level: `trace`, `debug`, `info`, `warn`, `error`, `fatal`                    |
| `MCP_LOG_NOTIFY_LEVEL` | No       | `"warn"` | Minimum level forwarded to connected MCP clients                                 |
| `MCP_LOG_PRETTY`       | No       | `"auto"` | Pretty-print: `true`, `false`, or `"auto"` (pretty for stdio TTY, JSON for HTTP) |
| `MCP_LOG_FILE`         | No       | —        | Override default log file path (stdio non-TTY only)                              |

### AI features (optional)

Semantic search (`discover_recipes`) and recipe photo generation (`generate_recipe_photo`)
share one set of OpenAI-compatible credentials.

| Variable            | Required | Default | Description                                             |
| ------------------- | -------- | ------- | ------------------------------------------------------- |
| `OPENAI_BASE_URL`   | No       | —       | Base URL of any OpenAI-compatible provider, up to `/v1` |
| `OPENAI_API_KEY`    | No       | —       | That provider's API key                                 |
| `EMBEDDING_MODEL`   | No       | —       | Embedding model; setting it turns on semantic search    |
| `IMAGE_GEN_ENABLED` | No       | `false` | Set `true` to turn on photo generation                  |

- **Semantic search** turns on when `EMBEDDING_MODEL` is set. Without it,
  `discover_recipes` returns a "not configured" error, and the server logs
  `semantic search disabled` on startup. [embedding-providers.md](embedding-providers.md)
  covers provider choices (Ollama, OpenAI, OpenRouter) with worked examples.
- **Photo generation** turns on when `IMAGE_GEN_ENABLED` is `true`. It's off by default
  because providers bill for each image. While photo generation is off,
  `generate_recipe_photo` returns a "not configured" error. The provider must accept
  OpenRouter's model IDs and return images from chat completions in OpenRouter's format.
  You choose the **model in each `generate_recipe_photo` call**, not in config.

Both features need `OPENAI_BASE_URL` and `OPENAI_API_KEY`. The server stops at boot if a
feature is on and either variable is missing. The URL must start with `http://` or
`https://`.

Releases before 2.0 used `IMAGE_GEN_API_KEY`, `IMAGE_GEN_BASE_URL`, and
`IMAGE_GEN_REUSE_EMBEDDINGS_CREDS` for photo generation. If any of them is set, the
server stops at boot with an error that explains what to use instead.

### Duration format

`PAPRIKA_SYNC_INTERVAL`, `PAPRIKA_SYNC_PENDING_WRITE_TTL`, and `MCP_HTTP_SHUTDOWN_DRAIN`
take a duration in Go's format: one or more number-and-unit pairs, with no spaces.

- Units: `ns`, `us` (or `µs`/`μs`), `ms`, `s`, `m`, and `h`. There's no day unit, as in Go; write `168h` for a week
- Examples: `15m`, `1h30m`, `500ms`, `1.5h`, `.5h`, `168h`
- `0` means zero (off, for the pending-write TTL and the shutdown drain)
- At most `596h`, because Node's timers can't wait longer
- The sync interval must be at least `1s`

Any other bare number (`900`, `900000`) is rejected at boot, because it doesn't say
whether it means seconds, minutes, or milliseconds. So are ISO 8601 (`PT15M`) and
phrases like `15 minutes`.

### Sync enabled format

`PAPRIKA_SYNC_ENABLED` accepts `"true"`, `"false"`, `"1"`, or `"0"`.

### Recipe fetch concurrency

The first sync after a cold start fetches each recipe individually (`listRecipes`, then
one `getRecipe` per recipe), throttled by a concurrency bulkhead.
`PAPRIKA_SYNC_RECIPE_CONCURRENCY` (default `5`) sets that limit. For most libraries the
default is plenty; a few hundred recipes reconcile in a second or two. If you have a
very large library and want a faster cold start, raise it, but **reliability is the
tradeoff**: high concurrency against a single origin makes rate-limiting (HTTP 429) and
circuit-breaker trips more likely. Values above `20` are allowed but log a startup
warning. The retry and circuit-breaker stack still protects you; tune conservatively.

If Paprika rate-limits a cold start partway through, the recipes that arrived are kept,
and sync retries the rest after a short delay rather than waiting `PAPRIKA_SYNC_INTERVAL`.

### Startup and slow Paprika responses

Paprika occasionally holds a request open for a minute or more before answering (often
with HTTP 429).

Under stdio this doesn't delay startup: the server connects and lists its tools straight
from the on-disk cache, then logs in and syncs in the background. Until that first sync
finishes, tools answer from the cache, or "not yet synced" if there is none. Rejected
credentials still end the process.

- `PAPRIKA_REQUEST_TIMEOUT` (default `12s`) aborts any single request attempt, login
  included, that takes longer. The abort is retried like any other network error. Photo
  uploads get at least 60s.
- `PAPRIKA_SYNC_BOOT_TIMEOUT` (default `10s`) applies to HTTP only, which logs in and syncs
  before it listens. It caps how long startup waits for the first sync; past it, the server
  starts on cached data and the sync finishes in the background. `0s` never waits.

### Logging in to Paprika

Paprika throttles its login endpoint, so the server logs in as rarely as it can:

- The bearer token is cached in `paprika-token.json` in the cache directory (mode `0600`,
  keyed by a hash of the account email) and reused across restarts. An expired token is
  replaced on the first HTTP 401. Your password is never written.
- While there is a cached token, a wrong password isn't caught at startup. It shows up when
  the token expires and the next login is refused. To check a new password right away, delete
  the file and restart.
- After a failed login, requests fail fast with the same error for a while instead of trying
  again: 5 minutes when Paprika is throttling logins, 15 minutes for rejected credentials,
  30 seconds for anything else, such as a timeout or an outage.
- Rejected credentials stop the server at startup. After any other login failure it starts on
  cached data and logs in later.
- If throttling makes the first sync fail, the server retries it as soon as the 5 minutes are
  up. With `PAPRIKA_SYNC_ENABLED=false` it also keeps retrying a failed first sync, for any
  reason, until one succeeds, and then stops syncing.

### Photo uploads from local files

`upload_recipe_photo` can read an image straight from disk with `source: { path }`, for
stdio deployments where the server shares a filesystem with the agent (for example, a
sandboxed agent container that receives chat attachments). It is off unless
`PAPRIKA_PHOTO_FILE_ROOTS` lists the allowed directories, comma-separated like the other
list settings. The file's real path, after symlinks, must sit under one of them, and the
10 MB image cap applies. The setting is stdio-only: with `MCP_TRANSPORT=http` the server
refuses to start, because a remote caller must never be able to read the server's disk.

## Logging

The server uses structured [pino](https://getpino.io/) logging. In stdio mode, logs go
to stderr (TTY) or a file (non-TTY) to keep stdout clean for the MCP wire format. In
HTTP mode, logs go to stdout as raw JSON.

Every JSON record carries `level` as a lowercase name (`info`, `warn`, ...),
`service: "mcp-paprika"`, and the `component` that logged it. Records logged inside a
span also carry `trace_id` and `span_id`. The HTTP access-log record (`http request`)
carries `http_method`, `path`, `http_status`, and `duration_ms`.

`MCP_LOG_PRETTY=auto` (the default) uses pino-pretty for all stdio output, both TTY (to
stderr) and non-TTY (to the log file). HTTP transport always emits raw JSON to stdout
regardless of this setting. `MCP_LOG_FILE` overrides the default file path used in
stdio non-TTY mode; the default is `<log-dir>/mcp-paprika.log`.

Records at or above `MCP_LOG_NOTIFY_LEVEL` (default `warn`) are forwarded to connected
MCP clients as logging messages.

## Telemetry (OpenTelemetry)

Traces and metrics are **off by default** and activate when `OTEL_EXPORTER_OTLP_ENDPOINT`
(or a signal-specific `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` / `…_METRICS_ENDPOINT`) is
set. Configuration uses the [standard OTel environment variables](https://opentelemetry.io/docs/languages/sdk-configuration/)
read by the SDK itself — nothing telemetry-related lives in the `MCP_*` or
`PAPRIKA_*` namespaces. These variables may sit in the same `.env` file as the rest of the
configuration. `OTEL_LOG_LEVEL` diagnostics go to stderr (never stdout — the stdio MCP
wire). The full operator guide, including a local Grafana/collector stand-up, is
[docs/telemetry.md](telemetry.md).

## `.env` file

Place a `.env` file in the config directory (see [Config directory location](#config-directory-location)) to keep settings out of your shell or your MCP client's config. One `NAME=value` per line. A stdio (local CLI) setup:

```bash
PAPRIKA_EMAIL=you@example.com
PAPRIKA_PASSWORD=your-password
PAPRIKA_SYNC_INTERVAL=15m

# Optional: AI features. Both use the same provider.
OPENAI_BASE_URL=https://openrouter.ai/api/v1
OPENAI_API_KEY=sk-or-...
# Semantic search (discover_recipes):
EMBEDDING_MODEL=openai/text-embedding-3-small
# Uncomment to turn on photo generation (generate_recipe_photo). Providers bill for each image.
# IMAGE_GEN_ENABLED=true
```

The same variables work for HTTP; [quick-start-http.md](quick-start-http.md) shows the
full HTTP + OAuth set.

## Config directory location

[env-paths](https://github.com/sindresorhus/env-paths) determines the config directory
from the app name `mcp-paprika`:

| Platform | Path                                                              |
| -------- | ----------------------------------------------------------------- |
| Linux    | `$XDG_CONFIG_HOME/mcp-paprika` (default: `~/.config/mcp-paprika`) |
| macOS    | `~/Library/Preferences/mcp-paprika`                               |
| Windows  | `%APPDATA%\mcp-paprika`                                           |

## Cache directory

The disk cache (synced recipes and the vector index) lives in a separate cache
directory:

| Platform | Path                                                            |
| -------- | --------------------------------------------------------------- |
| Linux    | `$XDG_CACHE_HOME/mcp-paprika` (default: `~/.cache/mcp-paprika`) |
| macOS    | `~/Library/Caches/mcp-paprika`                                  |
| Windows  | `%LOCALAPPDATA%\mcp-paprika\Cache`                              |

## Error messages

If configuration is invalid, the server exits with a message like:

```
Configuration validation failed:
  - paprika.email: String must contain at least 1 character(s) (set via PAPRIKA_EMAIL)
  - paprika.password: String must contain at least 1 character(s) (set via PAPRIKA_PASSWORD)
```

The parenthetical hints tell you which env var to set.
