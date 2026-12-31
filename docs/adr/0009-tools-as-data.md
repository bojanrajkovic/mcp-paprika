# ADR-0009: Describe tools as data and check readiness in one place

**Status:** Accepted (2026-06-04)

## Context

We generate the tool reference from the code. The generator used to start the whole server and read a private field of the MCP SDK, so an SDK update could break it without a type error.

Most tools also share a first step. They check that the data has synced, and they log the call. When each tool did this itself, the log lines differed, and the author of a new tool could forget the check.

## Decision

A tool has two parts, a description and a handler. The description is plain data, with the name, the text for the model, and the input and output schemas. The generator reads it without starting the server, and the server registers the tool from the same object.

A tool also lists its readiness checks, such as "recipes have synced". For every call, the kernel writes the log line, runs the checks in order, and then runs the handler. If a check fails, its message goes to the model as an error and the handler doesn't run.

A resource also has a description and a handler, and the kernel traces every read.

## Rejected alternatives

- **Keep reading the SDK's private field.** An SDK update could break the generator silently, and the generated reference left out titles and hints.
- **Start the server with a fake SDK to collect the descriptions.** It still starts a whole server to read text that never changes.
- **A central list of tools.** It's one more place to update, and modules already list their own.
- **A shared function that each handler calls first.** The author of a new tool could forget to call it.
- **Checks inside the description.** The generator reads the description, so it should contain only data.

## Consequences

- A new tool can't skip the log line or the trace, so don't add them by hand.
- A check is synchronous, and the kernel doesn't pass it the tool's input. A question for the user belongs in the handler ([ADR-0012](0012-confirmation-prompts.md)).
- The log line has only the tool's name. The input is logged at debug level, with long text and credentials removed.
- A tool that no module lists would appear in the reference but not in the server. A test checks for this, because the compiler can't.
- Another test fails when the reference is out of date. Run `pnpm generate:tool-reference` to update it.
