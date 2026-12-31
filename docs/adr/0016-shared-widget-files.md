# ADR-0016: Load shared widget libraries from separate files

**Status:** Accepted (2026-06-27)

## Context

A widget is one HTML page, and every widget needs the same large libraries. When each page contained them, the client downloaded them again each time it showed a widget.

A widget runs in a sandbox that blocks downloads by default. A server can list addresses that the sandbox should allow.

## Decision

The build puts the shared libraries in two files, one with the MCP runtime for widgets and one with React and the UI libraries. Each page has an import map, which tells the browser where to find a library.

- **Over HTTP,** the import map points to our own server, and each page lists that address for the sandbox. The file names contain a hash of the content, so a client can cache them forever.
- **Over stdio,** there's no web server, so the import map contains the files themselves. Widgets then work without a network.

## Rejected alternatives

- **Libraries in every widget.** Clients would download the libraries again for every widget.
- **A public CDN.** If the CDN went down, every widget would break, and it wouldn't improve caching.
- **Network addresses over stdio.** Local widgets would need the internet.
- **A global variable instead of an import map.** It was a smaller change, but widgets couldn't use ordinary imports.

## Consequences

- The first widget needs two extra downloads. Later ones reuse them.
- Clients download less data, but widgets don't appear noticeably faster.
- Anyone can download the two files without logging in, because the sandbox can't send a token. They contain only public library code.
- An update to one library makes clients download its whole file again.
- Widget libraries are development dependencies. If the server imported one, it would crash in production, so a CI job checks for that.
