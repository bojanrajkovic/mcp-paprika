# ADR-0028: Build the widgets with React, and share its runtime as a second cached module

**Status:** Accepted (2026-12-29)

## Context

The widgets were Svelte 5 components. Svelte has its own compiler, type checker, and formatter, so the repository needed `svelte-check`, Prettier, and an esbuild plugin beside the TypeScript, oxfmt, and oxlint that cover the rest of the code. We couldn't adopt a new TypeScript version until `svelte-check` supported it. Contributors and coding agents are more likely to know React. It type-checks with plain `tsc`, and shadcn provides accessible React controls that we'd otherwise write by hand.

React costs more to download. A whole Svelte widget was 25 to 49 KB gzipped, and React with Base UI, Sonner, and TanStack Query is about 104 KB before any widget code. The ext-apps runtime had the same problem, and [ADR-0025](0025-externalize-widget-vendor-runtime.md) solved it with one cached file that every widget imports.

## Decision

**Widgets are React components styled with Tailwind and shadcn, and React ships as a second shared module.**

- The build emits `ui-<hash>.js`, which bundles React and the UI libraries that every widget uses. Like the ext-apps `vendor-<hash>.js`, it's a cached download over HTTP and an inline `data:` URL over stdio.
- Widgets import all of those libraries from one specifier, `widget-ui`. The build rewrites imports of `react`, `sonner`, and the other libraries to that specifier. We use one specifier because the stdio import map contains the whole module as a `data:` URL, and an entry for each library would repeat it.
- Vite builds each widget with the plugins that our other React projects use. The React Compiler memoizes components, so widget code doesn't call `useMemo` or `useCallback`.
- shadcn's components live in `src/features/widgets/components/ui/` exactly as its CLI writes them. The paprika colors, type scale, and touch sizes live in `theme.css`.
- TanStack Query fetches and caches data that a widget only reads, such as recipes and photos.
- Component tests run in Chromium through Vitest's browser mode, because swipes, focus, and layout don't behave realistically in a simulated DOM.

All of these packages are devDependencies. Production doesn't install them, because the server only reads the built files as bytes.

## Rejected alternatives

### Bundle React into each widget

Rejected: every render would download React again, just as every render downloaded the ext-apps runtime before ADR-0025.

### Put every widget and React in one file

Rejected: a change to any widget would make clients download all of them again.

### Add React to the ext-apps file

Rejected: the dev preview replaces the ext-apps module with a fake host. With separate files, the preview can replace ext-apps and still run the real React.

### Use Preact

Rejected: Preact would cut most of React's download, but Base UI and the React Compiler target React. Running them through Preact's compatibility layer could block upgrades, as `svelte-check` did.

### Animate lists with Motion

Rejected: Motion adds about 70 KB gzipped to the shared module, and auto-animate adds about 5 KB. Our widgets only need rows to move when their order changes, and auto-animate does that at least as fast.

## Consequences

**Positive**

- One type checker, formatter, and linter cover the whole repository.
- A widget's own code is smaller than before. The menu is 18 KB gzipped, down from 42 KB.
- Widgets have component tests.

**Negative**

- A client with a cold cache downloads more for its first widget than it did before. Later widgets, and later sessions with the same release, download less.
- An update to any shared library changes the hash, so clients download the whole UI module again.
- `pnpm test` needs Chromium, which developers install through Playwright.
