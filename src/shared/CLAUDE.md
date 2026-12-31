# Shared Tool Helpers

These helpers are for code that several domains use. A helper that only one domain uses belongs in that domain. The doc comments explain each function.

## Sharp edges

- **Fetch images from the internet only through `fetchImageBytes`.** It rejects private network addresses and redirects, and limits the download size. A plain `fetch` would let someone make the server read from its own network.
- **Read local image files only through `readLocalImage`.** It reads only from the folders in `PAPRIKA_PHOTO_FILE_ROOTS`. That setting works only under stdio and is empty by default.
- **Return structured data with `structuredResult`, which also puts the JSON in the text.** Some clients show the model only the text.
- **In a tool that has an output schema, return `errorResult` when something goes wrong.** Otherwise the SDK replaces your message with a schema error. A precondition returns a plain `toolResult`, because the kernel marks it as an error.
- **If the client can't show a confirmation prompt, the action goes ahead** ([ADR-0012](../../docs/adr/0012-confirmation-prompts.md)). If it can, the action goes ahead only when the user accepts. Otherwise, the tool returns a normal result that says why nothing changed.
- **In a tool that has an output schema, call `confirmGate` instead of `confirmOrCancel`.** When the action stops, `confirmOrCancel` returns only text, but the schema requires structured data.
- **Don't import `@modelcontextprotocol/ext-apps` here.** It's a development dependency, so the production server would crash. `mcp-app.ts` copies the two constants that we need.
- **Use `integer()` for whole numbers in a tool's schema, and pass its limits as arguments.** A plain `.int()` publishes huge limits that waste tokens.
