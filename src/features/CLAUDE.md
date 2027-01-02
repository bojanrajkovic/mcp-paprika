# Features

Each directory here is a kernel module for a feature that uses the domains' data. `discover/` adds semantic search, `photo-gen/` generates recipe photos, and `widgets/` serves the interactive views and has [its own guide](widgets/CLAUDE.md). [`docs/architecture.md`](../../docs/architecture.md) describes how search and photos work, and [ADR-0003](../../docs/adr/0003-own-vector-index.md) explains why we wrote our own search index.

## Sharp edges

- **Leave a feature's tool out of the module's `tools` when the feature isn't configured.** Otherwise, the agent can choose a tool that always fails.
- **After you change a recipe or a category, emit an event on `infra.indexEvents`.** Sync misses both changes. It skips a recipe that we just wrote, and renaming a category leaves every recipe unchanged.
- **Don't wait for an event's handlers.** They run in the background and log their own errors, and `VectorStore` does one write at a time.
- **If embeddings fail at startup, the server still starts,** and tries to update the index again on each sync.
- **If the index is damaged at startup, the server copies it to `vectors.bak` and builds a new one.**
