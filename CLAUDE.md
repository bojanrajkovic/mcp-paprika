# mcp-paprika

An MCP server for the Paprika recipe manager. It runs over **stdio** for local clients (the default, without a login) or over **HTTP** for remote clients (with an OAuth login). `MCP_TRANSPORT` chooses which.

[`CONTRIBUTING.md`](CONTRIBUTING.md) covers setup, commands, code style, tests, and pull requests. **In a new git worktree, run `pnpm install --ignore-scripts` before anything else.**

## Where things are

Most of these directories have their own `CLAUDE.md`. Read it before you change code there.

| Directory        | What it holds                                                                          |
| ---------------- | -------------------------------------------------------------------------------------- |
| `src/transport/` | The stdio and HTTP entry points, HTTP sessions, and the widget preview                 |
| `src/kernel/`    | The code that builds the modules, registers their tools, and runs their sync functions |
| `src/domains/`   | One directory per group of Paprika entities, such as recipes, groceries, and meals     |
| `src/features/`  | Semantic search, photo generation, and the widgets                                     |
| `src/paprika/`   | The HTTP client for Paprika's sync API                                                 |
| `src/entity/`    | The base class for in-memory stores, and the functions that save local changes         |
| `src/cache/`     | The disk cache                                                                         |
| `src/server/`    | Services that both transports share, and the background sync loop                      |
| `src/auth/`      | OAuth, used only by the HTTP transport                                                 |
| `src/shared/`    | Helpers for tools                                                                      |
| `src/telemetry/` | OpenTelemetry setup and shared metrics                                                 |
| `src/utils/`     | Configuration, logging, dates, and retries                                             |
| `test/`          | Test helpers, fixtures, and checks that scan the whole source tree                     |

| Topic                                     | Document                                                                                                         |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| How the server works                      | [`docs/architecture.md`](docs/architecture.md)                                                                   |
| Why it works that way                     | [`docs/adr/`](docs/adr/)                                                                                         |
| Paprika's undocumented API                | [`docs/wire-format.md`](docs/wire-format.md)                                                                     |
| Settings                                  | [`docs/configuration.md`](docs/configuration.md)                                                                 |
| HTTP and OAuth setup                      | [`docs/http-transport.md`](docs/http-transport.md), [`docs/oauth-configuration.md`](docs/oauth-configuration.md) |
| Traces and metrics                        | [`docs/telemetry.md`](docs/telemetry.md)                                                                         |
| The tools                                 | [`docs/tools/`](docs/tools/)                                                                                     |
| How the widgets look, and who they're for | [`DESIGN.md`](DESIGN.md), [`PRODUCT.md`](PRODUCT.md)                                                             |
| Releasing                                 | [`docs/releasing.md`](docs/releasing.md)                                                                         |

## Requirements

- **Never write to stdout or use `console`.** Under stdio, the server sends its MCP messages over stdout, so stray output breaks the connection. Use `ctx.log`. Only `src/index.ts`, `src/transport/stdio.ts`, and `src/telemetry/bootstrap.ts` may write to stderr directly, because they can run without a logger.
- **Return a neverthrow `Result` instead of throwing.** A test enforces this, and [ADR-0014](docs/adr/0014-neverthrow-core-foreign-boundaries.md) lists the exceptions.
- **Don't bypass the git hooks.**

## Making a change

1. **Start from the current `main`,** and rebase again before you push.
2. **Ask when the scope or a preference is unclear.** Say which assumptions you make.
3. **Check claims against the code before you build on them.** Look up how a library behaves instead of guessing.
4. **Agree on what counts as done and what's out of scope before you design.**
5. **Compare two or three approaches, and try to break the one that you pick.** Think about concurrent calls, hostile input, and a sync that fails halfway. Prefer the smallest change that fits the existing code.
6. **Write an ADR when a decision had real alternatives.**
7. **Run `/code-review` before you open the PR.** Use `high` for changes to the kernel, sync, or auth, and a lower level for the rest. Don't go above `high`, because the higher levels mostly report unlikely edge cases.

## Tools are for an AI agent

An agent calls the tools on behalf of someone who isn't a developer. Design each tool so that the agent is unlikely to get it wrong:

- Leave out a field if the agent has no real choice about it.
- Make each error say what to do next.
- Follow this server's own patterns, even when general MCP advice differs. An agent learns from the other tools on the same server.

[ADR-0008](docs/adr/0008-tool-surface-command-language.md) covers names and wording.

## Docs

- When a change alters behavior that a doc describes, update the doc in the same PR.
- Document reasons, operator settings, failure behavior, and mistakes that are easy to make. Leave out history, counts, lists of tools or fields, and anything a reader can learn from the code.
- State each fact in one doc, and link to that doc from the others.
- When someone makes a mistake that nothing warned them about, explain it in a comment beside the code. If the mistake involves several files, explain it in the `CLAUDE.md` of the directory that contains them.
- Put an `AGENTS.md` symlink beside each `CLAUDE.md`, because some agents look for `AGENTS.md` instead.
