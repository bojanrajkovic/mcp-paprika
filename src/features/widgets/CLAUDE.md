# Widgets

The widgets are React apps that a chat client shows in a sandboxed iframe. This module serves them as `ui://widget/{name}`. A tool shows its result in a widget by setting `ui.resourceUri`.

- [Architecture](../../../docs/architecture.md): how a widget gets its data
- [ADR-0019](../../../docs/adr/0019-mcp-app-widget-surface.md), [ADR-0025](../../../docs/adr/0025-externalize-widget-vendor-runtime.md), and [ADR-0028](../../../docs/adr/0028-react-widgets-and-shared-ui-module.md): the design decisions
- [`DESIGN.md`](../../../DESIGN.md): colors, type, and components

Run `pnpm build:widgets` before you start the server. Without the built files, it logs a warning and serves no widgets. `pnpm dev:widgets` rebuilds the widgets on every change and skips minification.

## Files

- **If you add a `.ts` file with a new name to a widget folder, list it in three configs.** Exclude it from `tsconfig.json` and `tsconfig.test.json`, and include it in `tsconfig.widgets.json`. Don't exclude the whole widgets folder, or the typecheck skips the server files in it.
- **Don't edit `components/ui/`, which the shadcn command writes.** Change `theme.css` or pass a `className`.
- **When a second widget imports a library, add the library to `UI_MODULES` in `scripts/build-widgets.ts`.** Otherwise each widget contains its own copy.
- **Server code must not import React, Vite, or ext-apps.** They're development dependencies, so the production server would crash.
- **Import the server's types only through `shared/server-types.ts`,** which explains which files it may use.

## React

- **Don't write `useMemo` or `useCallback`.** The React Compiler adds the memoization. It skips a component that breaks React's rules, and the `react/*` lint rules report the mistake.
- **In a long list, wrap the row in `memo` and pass every row the same callbacks.** Otherwise React calls every row's function on each render.
- **After a server call, find the row again by its UID, and change only that row.** Another call or a new list may have replaced it.
- **Set state inside the `viewTransition` callback, and check there that the change is still wanted.** The callback runs on a later frame.
- **To keep a list's scroll position while a recipe is open, hide the list instead of removing it.** Remove its animation classes first, because the animations play again when it reappears.

## Data

- **Check a payload's identifying fields and the arrays that you loop over, and trust the rest.** A malicious host already controls the iframe, so validating every field wouldn't protect the widget.
- **Check dates before you render them.** The date functions throw on an invalid date, and the widget goes blank.
- **Don't cache the meal planner's first result as a whole week.** Some days can be missing, because the assistant can ask for part of a week.
- **Ask before you remove several items, unless `serverConfirms()` returns true.** When it returns true, the server asks the user. Read the list again after the call, because the tool's result is the same whether the user agreed or not.

## Layout and input

- **Never use `vh` or `dvh` for the widget's maximum height.** Inside the iframe, both units depend on the iframe's current height, so the widget never grows. `host-style.ts` uses the height that the host sends.
- **Give each custom control an `active:` style, because touch screens don't show `hover:`.** In plain CSS, put `:hover` inside `@media (hover: hover)`.
- **Set `touch-action: pan-y pinch-zoom` on anything that the user can swipe.** `pan-y` alone turns off zooming. Keep a button for people who can't swipe.
- **Leave focus rings and reduced motion to `theme.css`.** If you set a duration in JavaScript, wrap it in `motion()`. Give a full-width row a negative outline offset so that the focus ring isn't cut off.
- **Define theme colors in `theme.css`, and update `DESIGN.md` and `.impeccable/design.json` with them.** Don't lighten `--primary` to match `--brand`, because small text would be too hard to read.

## Browser tests

- **Find elements by role in the meal planner's tests.** It renders the phone and wide layouts together and hides one, so a search by text finds two matches.
