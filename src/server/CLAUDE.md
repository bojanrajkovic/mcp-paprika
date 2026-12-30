# Server Composition

This directory builds the services that every transport shares: configuration, logger, Paprika client, and notifier. It also creates the MCP server object, runs the background sync loop, and defines the events that update the search index.

## Sharp edges

- **Don't store an MCP server object in process-wide state.** Under HTTP, each session has its own.
- **If Paprika rejects the credentials, the server doesn't start.** After any other login failure, the server logs a warning, and the background loop tries again.
- **The sync loop chooses each wait from the result of the last sync:**
  - At startup, and after a sync that saved only some of the recipes, it waits up to 60 seconds. If Paprika is limiting logins, it waits until the limit ends.
  - After a sync succeeds, or after three tries in a row without progress, it waits the normal interval.
- **With background sync turned off, the loop still runs until one sync succeeds.** Otherwise a failed first sync would leave the tools unusable until a restart.
- **`MCP_LOG_LEVEL=warn` hides the startup lines,** including the one that says the server is ready.
