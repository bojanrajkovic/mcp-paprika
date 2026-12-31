# Architecture

mcp-paprika keeps a local copy of a Paprika library and lets an AI agent read and change it. This page covers how the parts fit together. The `CLAUDE.md` file in each source directory covers the mistakes to avoid there, and the [ADRs](adr/) record why we chose this design.

```mermaid
flowchart LR
  C["MCP client"] -->|"stdio or HTTP"| T["tools"]
  T -->|read| M["in-memory stores"]
  T -->|write| P["Paprika's sync API"]
  P -->|"accepted writes"| M
  P -->|"background sync"| M
  M <--> D["disk cache"]
```

## One server, two transports

The server runs over stdio or over HTTP. Both use the same modules, so both offer the same tools.

|                    | stdio                                                                              | HTTP                                                                |
| ------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| **Who connects**   | One local client                                                                   | Many remote clients                                                 |
| **Authentication** | None, because the client already runs as the user                                  | OAuth, with an allowlist of people                                  |
| **Startup**        | Connects to the client first, because clients time out when a server starts slowly | Logs in to Paprika first and waits a few seconds for the first sync |

The [kernel](../src/kernel/CLAUDE.md) builds the server from modules, one for each group of Paprika entities and one for each larger feature. A module can use only its own data and the functions that other modules expose to it. Using anything else is a TypeScript error ([ADR-0007](adr/0007-module-kernel.md)).

### HTTP sessions

A session belongs to the person who opened it. The server also saves a small record of each session, so that clients can keep working after a restart. If a request includes the ID of a session that isn't running, the server rebuilds the session from its record and keeps the same ID ([ADR-0017](adr/0017-session-rebuild.md)). The server responds with a 404 when:

- the session has no saved record
- the session belongs to someone else
- nobody has used the session for a week

## Caching and sync

Tools read from in-memory stores, so a read never waits for Paprika. All HTTP sessions share the same stores. At startup, the server fills them from the disk cache and then syncs with Paprika.

- **Recipes sync by hash.** Paprika lists each recipe's ID and content hash, and the server downloads only the recipes whose hash changed. If Paprika's rate limit stops a sync, the server keeps the recipes that it already has and tries again soon.
- **Everything else is replaced as a whole list.** Paprika leaves deleted items out of these lists, so the server deletes its copy of any item that's missing.
- **A failed sync doesn't stop the server.** Tools keep using the data that they have, and the next sync tries again. [ADR-0008](adr/0008-sync-tiers.md) explains which failures end a sync early.

A write goes to Paprika first. After Paprika accepts it, the server updates its own copy. For a short time, Paprika's lists can still show the old version, so the server marks the item as pending, and sync doesn't overwrite it. The [entity guide](../src/entity/CLAUDE.md) describes when the server clears that mark.

## Identifiers

Paprika's IDs (UIDs) come in several formats, so the server treats each one as text and checks only that it isn't empty. Each entity has its own ID type in TypeScript, so passing a meal's ID where a recipe's ID belongs is a compile error ([ADR-0005](adr/0005-typed-uids.md)).

When an item doesn't refer to another entity, most fields are `null`. The exception is an item without an aisle, which has an empty string, the constant `NO_AISLE_UID`. Some references, such as a photo's recipe, are never empty, because Paprika always sends them.

## Tool results

A tool that returns data sends the same JSON twice, once as text and once as `structuredContent`, which is the typed field that widgets read. Some clients show the model only the text, and the server can't tell which ones ([ADR-0013](adr/0013-same-json-twice.md)). The photo tools return a caption as their text instead, sometimes with the image.

An empty result is a success. For bad input, the tool returns an error that says what to do next.

If Paprika accepts a change but our disk write fails, the tool still reports success. The server logs the error, keeps the change in memory, and updates the disk at a later save or sync. If the server restarts before that, its first sync downloads the change from Paprika.

Before a delete that's hard to undo, a tool asks the person to confirm. When a search matches a few items, the tool asks which one they meant. Not every client can show these questions. In a client that can't, the delete goes ahead and the search returns the list of matches ([ADR-0012](adr/0012-confirmation-prompts.md)).

## Search and photos

Both features are optional and need an AI provider ([configuration](configuration.md#ai-features-optional)).

- **Semantic search** turns each recipe into a vector and finds the recipes closest in meaning to a question. The vector doesn't include directions or nutrition, so the server doesn't call the provider again when only those change.
- **Photo generation** creates a recipe photo with an image model.

The server downloads every image with one function, which rejects private network addresses because a model or a user may have supplied the URL.

## Widgets

Some results open as an interactive view, such as a grocery list that the user can tick off. The tool's definition includes the URI of a `ui://widget/…` page, and the client loads that page into a sandboxed iframe. Clients without widget support show the text result instead.

```mermaid
sequenceDiagram
  participant H as Client
  participant S as Server
  participant W as Widget (iframe)
  H->>S: call tool
  S-->>H: result + widget URI
  H->>S: read ui://widget/name
  S-->>H: HTML
  H->>W: load the page and pass the result
  W->>H: user ticks an item
  H->>S: call tool
  S-->>W: updated row, through the client
```

- **Widgets share their libraries.** React and the MCP runtime are in two separate files. Over HTTP, a client downloads each file once and reuses it for every widget. Over stdio, each widget contains its own copy ([ADR-0016](adr/0016-shared-widget-files.md)).
- **Photos come through the server.** An uploaded photo has no public URL, and the iframe can't load outside images. Widgets read `ui://recipe/{uid}/photo` instead.
- **The model writes the cooking view.** Paprika doesn't record which step uses which ingredient, so the model works that out and passes it to `cook_recipe`. The server checks only that each step refers to ingredients and earlier steps that exist ([ADR-0014](adr/0014-cooking-view.md)).

[`DESIGN.md`](../DESIGN.md) describes how the widgets look.
