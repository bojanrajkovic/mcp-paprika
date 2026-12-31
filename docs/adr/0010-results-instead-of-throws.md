# ADR-0010: Return errors instead of throwing them

**Status:** Accepted (2026-06-05)

## Context

When a tool throws, the MCP SDK sends the model only the error's message. The model does better with an error that says what to do next.

TypeScript doesn't show which functions throw. We already returned most errors as neverthrow `Result` values, but only reviewers checked this, and some code had started to throw again.

## Decision

Our code returns a `Result` for any failure that we can predict. When a library throws, the function that calls it catches the error and returns a `Result`.

Five kinds of throw are allowed, because something else expects them:

1. A resource read reports "not found" by throwing, because MCP has no other way to report it.
2. The SDK turns certain OAuth errors into responses, so login code throws those.
3. The retry library uses the error that a function throws to decide whether to retry.
4. A branch that can't happen throws, so that the compiler reports a missing case.
5. The server stops at startup when it can't run.

Tracing code may catch one of these to end its span, and then throw the same error again.

A test finds every `throw` in the source and fails if it isn't one of the five.

## Rejected alternatives

- **Throw everywhere and catch at the edges.** Each caller would need a `try` block, and the types wouldn't show what can fail.
- **Leave it to code review.** Reviewers had already missed several throws.
- **Allow throws in some folders.** One file can hold both our own logic and a call to a library that throws.

## Consequences

- A function's type shows whether it can fail, and the model gets a useful message.
- The image library's helper functions still throw, so each caller has to catch the error.
- Treat a sixth kind of throw as a design question. Don't add one only to make the test pass.
- The test lists the allowed places by file and function, so update it when you move one of them.
