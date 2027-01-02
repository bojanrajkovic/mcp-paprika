# Configuration

The server reads its settings from environment variables. You can also put them in a `.env` file in the [config directory](#files-and-directories), one `NAME=value` on each line. If a setting is in both places, the server uses the environment variable.

If a setting is invalid, the server lists what's wrong and exits.

## Core settings

| Variable                   | Default    | Description                                                                                    |
| -------------------------- | ---------- | ---------------------------------------------------------------------------------------------- |
| `PAPRIKA_EMAIL`            | (required) | Your Paprika account's email address                                                           |
| `PAPRIKA_PASSWORD`         | (required) | Your Paprika account's password                                                                |
| `MCP_TRANSPORT`            | `stdio`    | `stdio` for a client on the same computer, or `http` for [remote clients](deployment.md)       |
| `TZ`                       | system     | Your time zone, such as `America/New_York`                                                     |
| `PAPRIKA_PHOTO_FILE_ROOTS` | (none)     | Folders that `upload_recipe_photo` can read images from, as absolute paths separated by commas |

**Set `TZ` when you run the server in a container.** Containers use UTC by default, and the UTC date changes during the evening in the US. Without `TZ`, the server logs an evening meal on the next day.

`PAPRIKA_PHOTO_FILE_ROOTS` works only under stdio. Over HTTP, it would let remote clients read files from the server's disk, so the server exits at startup if you set it.

## Sync

| Variable                          | Default | Description                                                                                               |
| --------------------------------- | ------- | --------------------------------------------------------------------------------------------------------- |
| `PAPRIKA_SYNC_ENABLED`            | `true`  | Whether to keep syncing in the background                                                                 |
| `PAPRIKA_SYNC_INTERVAL`           | `15m`   | Time between syncs, at least `1s`                                                                         |
| `PAPRIKA_SYNC_BOOT_TIMEOUT`       | `10s`   | How long startup waits for the first sync over HTTP                                                       |
| `PAPRIKA_REQUEST_TIMEOUT`         | `12s`   | Time limit for each request to Paprika, at least `1s`. The limit for photo uploads is at least 60 seconds |
| `PAPRIKA_SYNC_RECIPE_CONCURRENCY` | `5`     | How many recipes to download at once                                                                      |
| `PAPRIKA_SYNC_PENDING_WRITE_TTL`  | `60s`   | How long sync keeps your change to an item while Paprika still returns the old version                    |

- **The server starts even if Paprika is slow.** Under stdio, the server connects to the client first and syncs in the background. Over HTTP, it logs in to Paprika first and then waits for the sync, but only for `PAPRIKA_SYNC_BOOT_TIMEOUT`. A slow login can add about a minute. Until the first sync finishes, tools use the data from the last run.
- **Raise the recipe concurrency only for a very large library.** The first sync is faster, but Paprika is more likely to reject requests. Above 20, the server logs a warning.

### Logging in to Paprika

Paprika limits how often you can log in, so the server saves its login token and reuses it after a restart.

- **To test a new password, delete `paprika-token.json` from the cache directory and restart.** Otherwise, the server keeps using the saved token, and you won't see that the password is wrong until the token expires.
- **After a failed login, the server waits before it tries again:**
  - 5 minutes if Paprika is limiting logins
  - 15 minutes if the password was wrong
  - 30 seconds after any other failure
- **If the password is wrong, the server exits at startup.** After any other login failure, the server starts with the data from the last run.

## AI features (optional)

Semantic search finds recipes from a description, such as "something cozy for a rainy day". Photo generation makes pictures of recipes. Both are off by default, and both use the same provider and key. The server lists `discover_recipes` only when semantic search is on, and `generate_recipe_photo` only when photo generation is on.

| Variable            | Default | Description                                               |
| ------------------- | ------- | --------------------------------------------------------- |
| `OPENAI_BASE_URL`   | (none)  | The base URL of an OpenAI-compatible API, including `/v1` |
| `OPENAI_API_KEY`    | (none)  | The provider's API key                                    |
| `EMBEDDING_MODEL`   | (none)  | The embedding model. Setting it turns on semantic search  |
| `IMAGE_GEN_ENABLED` | `false` | `true` turns on photo generation                          |

If you turn on either feature without the URL and the key, the server exits at startup.

[OpenRouter](https://openrouter.ai/) supports both features:

```bash
OPENAI_BASE_URL=https://openrouter.ai/api/v1
OPENAI_API_KEY=sk-or-v1-...
EMBEDDING_MODEL=openai/text-embedding-3-small
IMAGE_GEN_ENABLED=true
```

[Ollama](https://ollama.com/) runs semantic search on your own computer for free, but it can't generate photos. Run `ollama pull nomic-embed-text` first. The key can be any text, but it can't be empty.

```bash
OPENAI_BASE_URL=http://localhost:11434/v1
OPENAI_API_KEY=ollama
EMBEDDING_MODEL=nomic-embed-text
```

- **Providers charge for each photo that they generate.**
- **For photo generation, the provider must support OpenRouter's image format and model names.**
- **If you change `EMBEDDING_MODEL`, the server rebuilds the search index.** To do that, it sends every recipe to the provider again.

## HTTP

These settings apply only when `MCP_TRANSPORT=http`. [Run the server over HTTP](deployment.md) explains how to set it up.

| Variable                  | Default   | Description                                                                                    |
| ------------------------- | --------- | ---------------------------------------------------------------------------------------------- |
| `MCP_HTTP_HOST`           | `0.0.0.0` | Address to listen on                                                                           |
| `MCP_HTTP_PORT`           | `3000`    | Port to listen on                                                                              |
| `MCP_ALLOWED_HOSTS`       | (any)     | `Host` headers to accept, separated by commas                                                  |
| `MCP_ALLOWED_ORIGINS`     | (any)     | `Origin` headers to accept, separated by commas                                                |
| `MCP_HTTP_SHUTDOWN_DRAIN` | `5s`      | How long the server keeps accepting requests after it receives `SIGTERM`                       |
| `MCP_WIDGET_PREVIEW`      | `false`   | Adds a page for developing widgets. It doesn't need a login, so never turn it on in production |

- **Set `MCP_ALLOWED_HOSTS` if no proxy in front of the server checks the `Host` header.** The setting prevents DNS rebinding, an attack in which a hostile website points its own domain at your server. Include the port if clients send one, such as `mcp.example.com:8443`.
- **If you set `MCP_ALLOWED_ORIGINS`, the server rejects command-line clients,** because they don't send an `Origin` header.

## Login

The server sends people to an OpenID Connect provider to log in. Like the settings in the previous section, these apply only over HTTP.

| Variable                         | Default                | Description                                                                       |
| -------------------------------- | ---------------------- | --------------------------------------------------------------------------------- |
| `MCP_PUBLIC_URL`                 | (required)             | The server's public address, starting with `https://`                             |
| `MCP_OIDC_PRESET`                | (none)                 | `google`, `entra`, `okta`, `auth0`, or `keycloak`                                 |
| `MCP_OIDC_DISCOVERY_URL`         | (none)                 | The provider's `/.well-known/openid-configuration` address                        |
| `MCP_OIDC_CLIENT_ID`             | (required)             | The client ID from the provider                                                   |
| `MCP_OIDC_CLIENT_SECRET`         | (required)             | The client secret from the provider                                               |
| `MCP_ALLOWED_EMAILS`             | (none)                 | Email addresses that can use the server, separated by commas                      |
| `MCP_ALLOWED_SUBS`               | (none)                 | The provider's IDs (`sub`) for people who can use the server, separated by commas |
| `MCP_OAUTH_REDIRECT_ALLOWLIST`   | (none)                 | Clients that can skip the [consent page](#consent-page), separated by commas      |
| `MCP_TRUST_PROXY`                | `false`                | Whether to read the client's IP address from a [proxy's header](#behind-a-proxy)  |
| `MCP_CLIENT_IP_HEADER`           | `x-forwarded-for`      | The header that contains the client's IP address                                  |
| `MCP_OIDC_EMAIL_VERIFIED_POLICY` | `strict`               | Whether an email address must be verified                                         |
| `MCP_OIDC_SCOPES`                | `openid,email,profile` | Scopes to request. Your list replaces the default, but the server adds `openid`   |
| `MCP_OIDC_ALLOWED_ALGS`          | `RS256`                | Signing algorithms to accept. The `keycloak` preset also accepts `ES256`          |

**Choosing a provider:** Google needs only the preset. The other presets also need `MCP_OIDC_DISCOVERY_URL`, because the address is different for each organization. For any other provider, set only `MCP_OIDC_DISCOVERY_URL`. The server requests that address at startup and exits if the request fails.

### Who can log in

Set `MCP_ALLOWED_EMAILS`, `MCP_ALLOWED_SUBS`, or both. A person can log in if they're on either list. Write each email address exactly as the provider sends it, because uppercase and lowercase letters must match.

`MCP_OIDC_EMAIL_VERIFIED_POLICY` applies to the email list:

- `strict` accepts an address only if the provider says that it's verified.
- `if-present` also accepts an address if the provider doesn't include a verification status. This is the default for `auth0`.
- `skip` accepts an address whether or not it's verified.

**To remove a person, take them off both lists and restart the server.** Their client then loses access. If you replace a person's ID with their email address, they have to log in again. A stricter `MCP_OIDC_EMAIL_VERIFIED_POLICY` applies only to new logins.

### Consent page

Any client can register with the server, including a hostile one. Someone could send you a login link that gives their client access to your recipes. To prevent this, the server shows a page with the address that will receive access. The page appears before the login.

To skip the page for clients that you trust, list their addresses in `MCP_OAUTH_REDIRECT_ALLOWLIST`. For Claude, use `https://claude.ai,https://claude.com`. Each address must match exactly, including the port, and must use `https://` unless it's on your own computer.

### Behind a proxy

The server lets each IP address register 10 clients an hour. Behind a proxy, every client seems to have the proxy's address, so they all share that limit. Set `MCP_TRUST_PROXY=true` to use the address that the proxy reports.

**Leave it `false` without a proxy.** Otherwise, clients could send a false address and avoid the limit.

The server reads the last address in the header, because a client can fake the earlier ones. If there are several proxies, use a header that only the outermost one sets:

| Outermost proxy                | `MCP_CLIENT_IP_HEADER` |
| ------------------------------ | ---------------------- |
| nginx, Caddy, Tailscale Funnel | leave unset            |
| Cloudflare                     | `cf-connecting-ip`     |
| Fly.io                         | `fly-client-ip`        |

## Logging

| Variable        | Default | Description                                           |
| --------------- | ------- | ----------------------------------------------------- |
| `MCP_LOG_LEVEL` | `info`  | `trace`, `debug`, `info`, `warn`, `error`, or `fatal` |
| `MCP_LOG_FILE`  | (none)  | Where to write the log file under stdio               |

Over HTTP, the server writes JSON logs to stdout. Under stdio, the server uses stdout for messages to the client, so it writes formatted text to stderr in a terminal, and JSON to a file otherwise.

For traces and metrics, see [Telemetry](telemetry.md).

## Files and directories

| Directory | Linux                        | macOS                               | Windows                            |
| --------- | ---------------------------- | ----------------------------------- | ---------------------------------- |
| Config    | `~/.config/mcp-paprika`      | `~/Library/Preferences/mcp-paprika` | `%APPDATA%\mcp-paprika\Config`     |
| Cache     | `~/.cache/mcp-paprika`       | `~/Library/Caches/mcp-paprika`      | `%LOCALAPPDATA%\mcp-paprika\Cache` |
| Logs      | `~/.local/state/mcp-paprika` | `~/Library/Logs/mcp-paprika`        | `%LOCALAPPDATA%\mcp-paprika\Log`   |

On every system, `XDG_CONFIG_HOME`, `XDG_CACHE_HOME`, and `XDG_STATE_HOME` replace the part of the path before `mcp-paprika`.

The cache directory contains the server's copy of your Paprika library, the search index, and the login token for Paprika. Over HTTP, it also contains the clients' logins, so everyone has to connect again if you delete it.

## Durations

Write a duration as numbers with units, such as `15m`, `1h30m`, or `500ms`. The units are `ms`, `s`, `m`, and `h`. There's no unit for days, so write `168h` for a week. The longest duration is `596h`.

Every number except `0` needs a unit.
