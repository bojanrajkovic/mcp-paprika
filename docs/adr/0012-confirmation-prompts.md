# ADR-0012: Ask before a costly action, but go ahead if we can't ask

**Status:** Accepted (2026-06-19)

## Context

In the middle of a tool call, an MCP server can ask the client to show the user a question. This is called elicitation. Not every client supports it. Many clients also ask the user to approve each tool call, but users can turn that off.

Some mistakes are expensive, such as clearing a whole grocery list. Others are easy to undo, and a question before each of those would teach people to dismiss it.

## Decision

The server asks for confirmation when at least one of these is true:

- The action is permanent, and the item is hard to create again.
- It affects many items.
- Only a UID identifies the item, as with a recipe photo, so the user can't tell which one the model chose.

It doesn't ask before an action that can be undone, an ordinary edit, or the removal of one item that's easy to add again.

The action goes ahead if the client can't show the question, if the request fails, or if nobody answers within a minute. If the user declines, the tool returns a normal result that says so. An error would make the model try again.

The server also asks when a name matches a few items. If it can't ask, or if the user declines, the tool returns an error that lists the matches.

## Rejected alternatives

- **Refuse when we can't ask.** Delete tools wouldn't work at all in clients without elicitation.
- **A `confirm: true` argument.** The model would fill it in, not the user.
- **Confirm every delete.** People would stop reading the question.
- **Ask in the readiness checks.** They run before the tool finds the item, so the question couldn't include the item's name.

## Consequences

- In a client without elicitation, the client's own approval prompt is the only check before a delete. If the user turned it off, the delete runs immediately.
- The author of a new delete tool decides whether it asks. No test checks this.
- Over HTTP, the server sends the question on a separate connection that the client opens. If the client hasn't opened that connection, it never receives the question.
- Elicitation needs a session, so the HTTP transport can't be stateless ([ADR-0017](0017-session-rebuild.md)).
