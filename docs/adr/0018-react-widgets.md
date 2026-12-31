# ADR-0018: Build widgets with React and shadcn

**Status:** Accepted (2026-12-29)

## Context

The widgets were written in Svelte, which has its own compiler, type checker, and formatter. We needed those tools in addition to the ones for the rest of the code, and we couldn't update TypeScript until Svelte's type checker supported the new version.

More people and coding agents know React. It works with the TypeScript compiler, linter, and formatter that we already use. The shadcn project also provides accessible controls that we'd otherwise write ourselves.

React is a larger download than Svelte, but widgets can share one cached copy ([ADR-0016](0016-shared-widget-files.md)).

## Decision

Widgets are React components with Tailwind styles and shadcn controls. We don't edit the files that the shadcn command generates. Our colors and sizes are in a separate theme file.

The React Compiler prevents unnecessary rendering, so we don't write code for that ourselves. Widget tests run in Chromium, because swipes, focus, and layout don't behave realistically in a simulated browser.

React and the UI libraries are in one shared file, and the MCP runtime is in another. Widgets import all of them under one name. Over stdio, the page contains one copy of the file for each import name, so a second name would add a second copy.

## Rejected alternatives

- **React inside each widget.** Clients would download it again for every widget.
- **One file with React and all the widgets.** A change to one widget would make clients download all of them again.
- **React in the same file as the MCP runtime.** The development preview replaces the MCP runtime with a fake, but it needs the real React.
- **Preact.** It's smaller, but the UI libraries are made for React, and a compatibility layer could block updates as Svelte did.
- **The Motion animation library.** It's about 70 KB. The auto-animate library also animates list rows, and it's about 5 KB.

## Consequences

- One set of tools checks the whole repository.
- The first widget that a client opens downloads more than it did with Svelte. Later ones download less.
- Running the tests needs Chromium, which developers install through Playwright.
