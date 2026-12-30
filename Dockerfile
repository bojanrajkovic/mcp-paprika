# syntax=docker/dockerfile:1.29@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183

# ─── Stage 1: builder ────────────────────────────────────────────────────────
# Full Debian-based Node image so corepack/pnpm and TypeScript compilation
# have all the tools they need.
FROM node:26.15.1-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS builder

WORKDIR /app

# Corepack runs the pnpm version pinned in package.json. Node 25 and later
# ship without corepack, so install it before enabling it.
RUN npm install -g corepack@0.37.0 && corepack enable

# Install dependencies first for a clean Docker layer cache. The pnpm store
# cache mount survives across builds and dramatically speeds up `pnpm install`.
COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts

# Now bring in the source and compile. `pnpm build` is `tsc && build:widgets`,
# so the widget build scripts (and the widget sources under src/) must be in the
# builder context; the runtime stage still copies only the built dist/.
COPY tsconfig.json ./
COPY scripts/build-widgets.ts scripts/widget-vite.ts ./scripts/
COPY src ./src

# Prerelease tags bypass release-please, so package.json can lag the release.
# Stamp the tag's version here: the runtime stage copies this package.json, and
# telemetry reads service.version from it. Local builds keep the checked-in version.
ARG VERSION=""
RUN if [ -n "$VERSION" ]; then pnpm pkg set version="$VERSION"; fi

RUN pnpm build

# Pre-create the runtime data directory tree here, in a stage that can chown.
# We copy this tree into the runtime stage with `--chown=nonroot:nonroot` so
# the first writes by `env-paths` (DiskCache, vector index) don't fail when a
# bind-mounted volume is root-owned by default.
RUN mkdir -p /opt/data/config /opt/data/cache


# ─── Stage 2: prod-deps prune ────────────────────────────────────────────────
# A separate install with --prod produces a node_modules tree without dev
# dependencies (TypeScript, vitest, oxlint, etc.) — keeps the runtime image
# small.
FROM node:26.15.1-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS prod-deps

WORKDIR /app
RUN npm install -g corepack@0.37.0 && corepack enable

RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    --mount=type=bind,source=package.json,target=package.json \
    --mount=type=bind,source=pnpm-lock.yaml,target=pnpm-lock.yaml \
    pnpm install --frozen-lockfile --prod --ignore-scripts


# ─── Stage 3: runtime ────────────────────────────────────────────────────────
# Distroless `nodejs26-debian13:nonroot` ships a built-in `ENTRYPOINT
# ["/nodejs/bin/node"]` and runs as user 65532 (nonroot). We only need to
# supply CMD args.
FROM gcr.io/distroless/nodejs26-debian13:nonroot@sha256:1999add58ac3e8267655ac284abb7a518edd4bc39c2d41fa77beb50844421661

WORKDIR /app

COPY --link --from=prod-deps /app/node_modules ./node_modules
COPY --link --from=builder /app/dist ./dist
COPY --link --from=builder /app/package.json ./package.json
COPY --link scripts/healthcheck.mjs ./scripts/healthcheck.mjs

# `/data` is the documented mount point. Pre-create the XDG sub-dirs with
# nonroot ownership so the disk cache and vector index can write on the
# first run even when `/data` is bind-mounted from a fresh host directory.
# Without this, Docker volumes are root-owned and `:nonroot` cannot write.
COPY --from=builder --chown=nonroot:nonroot /opt/data /data

# env-paths uses XDG_*_HOME when set; distroless has no $HOME so the env
# vars are the only thing keeping cache/config writes inside /data.
ENV NODE_ENV=production \
    MCP_TRANSPORT=http \
    MCP_HTTP_PORT=3000 \
    MCP_HTTP_HOST=0.0.0.0 \
    XDG_CONFIG_HOME=/data/config \
    XDG_CACHE_HOME=/data/cache

VOLUME ["/data"]
EXPOSE 3000

USER nonroot

# HEALTHCHECK exec form does NOT inherit the container ENTRYPOINT (only the
# top-level CMD does), and distroless has no shell — so spell out the node
# binary explicitly. The script file is also not chmod +x, but that doesn't
# matter when we invoke it via the interpreter.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD ["/nodejs/bin/node", "/app/scripts/healthcheck.mjs"]

# --import preloads the telemetry bootstrap before the entry graph resolves,
# which lets the OTel ESM loader hook (registered in the bootstrap when an
# OTLP endpoint is configured) transform application modules. The stdio/npm
# path can't carry node flags and falls back to a first-import of the same
# module — see src/telemetry/bootstrap.ts and ADR-0018.
CMD ["--import", "/app/dist/telemetry/bootstrap.js", "/app/dist/index.js"]
