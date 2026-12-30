# Contributing to mcp-paprika

## Setup

You need [mise](https://mise.jdx.dev), which installs the right version of Node.js.

```sh
mise install
npm install -g corepack   # Node.js 26 doesn't include it
corepack enable           # provides pnpm
pnpm install
pnpm exec playwright install --only-shell chromium   # for the widget tests
```

`pnpm install` also sets up the git hooks.

**In a new git worktree, run `pnpm install --ignore-scripts` first.** Otherwise pnpm tries to set up the git hooks again. The setup fails because all worktrees share the hooks, and then every pnpm command, commit, and push fails too. Don't change `core.hooksPath` to work around the error, because the setting affects your other worktrees.

## Commands

| Command            | What it does                                                               |
| ------------------ | -------------------------------------------------------------------------- |
| `pnpm dev`         | Run the server from source                                                 |
| `pnpm build`       | Compile the server and build the widgets into `dist/`                      |
| `pnpm test`        | Run every test                                                             |
| `pnpm typecheck`   | Check types in the server, the tests, and the widgets                      |
| `pnpm lint:fix`    | Fix lint errors in `src/` and `test/`                                      |
| `pnpm format`      | Format every file                                                          |
| `pnpm dev:widgets` | Rebuild the widgets when a file changes                                    |
| `pnpm dev:preview` | Show the built widgets at `http://127.0.0.1:8899`, without a Paprika login |

Some files are generated. Don't edit them by hand:

| After you…                               | Run                            |
| ---------------------------------------- | ------------------------------ |
| add or remove a `module.ts`              | `pnpm generate:modules`        |
| change how a tool is described or called | `pnpm generate:tool-reference` |
| edit a capture in `docs/wire-captures/`  | `pnpm generate:fixtures`       |

**If you forget `pnpm generate:modules`, the server starts without the new module and gives no warning.**

## Code

The linter, the formatter, and the compiler enforce most of the style. These points are easy to miss:

- **Use the `.js` extension in relative imports,** even though the file is `.ts`.
- **Return errors as neverthrow `Result` values instead of throwing.** Handle them with `.match()` and `.andThen()`, not `.isOk()` or `.isErr()`. When a library throws, catch the error where you call it. [ADR-0014](docs/adr/0014-neverthrow-core-foreign-boundaries.md) lists the places that may throw.
- **Log with `ctx.log`, never `console`.** Under stdio, stray output breaks the connection to the client.
- **Check input with Zod where it enters the server.**
- **In Markdown, keep file patterns out of bold text.** The formatter corrupts a line that has a pattern such as `**/*.ts` in bold.

## Testing

We use vitest. Put each test beside the code that it tests. The test's file name determines which command runs it:

| File name               | What it tests                                                                         | Run only these          |
| ----------------------- | ------------------------------------------------------------------------------------- | ----------------------- |
| `*.test.ts`             | One unit, or one module with its real dependencies                                    | `pnpm test:unit`        |
| `*.test.integration.ts` | Several parts together, such as startup with a sync                                   | `pnpm test:integration` |
| `*.e2e.test.ts`         | The server through a real transport                                                   | `pnpm test:e2e`         |
| `*.browser.test.tsx`    | Widgets in Chromium                                                                   | `pnpm test:browser`     |
| `*.external.test.ts`    | Embeddings from a local [Ollama](https://ollama.com), skipped if Ollama isn't running | `pnpm test:external`    |

Shared helpers and fixtures are in `test/`. Mock HTTP requests with msw.

**The unit test helper `callTool` skips the tool's Zod schema.** To test default values or the rejection of extra arguments, parse the arguments with the schema.

## Commits and pull requests

- **Make each commit one logical change.** Write its message as a [Conventional Commit](https://www.conventionalcommits.org), and wrap the body at 100 characters.
- **Don't skip the git hooks.** They format and lint each commit, and run the typecheck and the tests before a push.
- **Start the PR title with a type, and the subject with a lowercase letter:** `fix(pantry): keep the expiration date`.
- **Write the PR description as a commit message.** We squash each PR, and the description becomes the commit's body. Put test results and screenshots in a comment.
- **Update the docs in the same PR as the change.**
- **Add a dependency with `pnpm add`.** Renovate updates it later.

[`docs/releasing.md`](docs/releasing.md) explains how to publish a version.
