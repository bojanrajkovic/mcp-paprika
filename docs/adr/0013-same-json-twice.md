# ADR-0013: Send each result as text and as structured data

**Status:** Accepted (2026-06-24)

## Context

An MCP result has a text part and an optional structured part. Widgets read the structured part. We tested several clients to see which part reaches the model. Claude Code and ChatGPT pass on the structured part, but Claude Desktop passes on only the text. A client doesn't tell the server which part it passes on.

Our text used to be Markdown for people, with the UIDs only in the structured part. In Claude Desktop, the model could read a recipe but not open it for cooking, because it never saw the UID.

## Decision

A tool that returns data sends the same JSON in both parts.

A tool returns data when its result includes an item that a later call could use, because the tool read it, created it, or changed it. A tool whose result has no such item, such as a permanent delete, returns a sentence.

There are three exceptions:

- The photo tools return a caption as their text, and the caption includes the ID that a later call needs.
- Errors are plain text that says what to do next.
- If only some of a change worked, the text says what failed, and the structured part has the data. For example, a move can add the pantry items but fail to delete the grocery items. We don't return an error here, because an error would make the model repeat the whole change.

## Rejected alternatives

- **Markdown for people, and UIDs only in the structured part.** The model can't use the result in some clients.
- **Markdown that includes the UIDs.** We'd maintain two versions of the same data, and ours had already started to differ.
- **Only text.** Widgets need the structured part.
- **Choose per client.** The server can't tell from the connection which part a client passes on.

## Consequences

- The model gets every UID in every client.
- Each result is sent twice, which can use more of the model's context.
- A client that shows a tool's raw text shows JSON.
- If the user should know something that isn't in the data, such as which items were skipped, it needs its own field.
- When a tool declares an output schema, the SDK rejects a successful result without structured data. "Not found" must therefore be an error.
