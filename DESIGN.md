---
name: mcp-paprika
description: How the widgets and the login consent page look.
colors:
  brand: "oklch(0.543 0.174 30)"
  brand-ink: "oklch(0.99 0.012 40)"
  accent: "oklch(0.5 0.174 30)"
  accent-ink: "oklch(0.99 0.012 40)"
  fresh-green: "oklch(0.58 0.13 150)"
  fresh-green-ink: "oklch(0.99 0.02 150)"
  warn-amber: "oklch(0.66 0.12 75)"
  warn-amber-bg: "oklch(0.95 0.05 82)"
  alert-red: "oklch(0.56 0.215 29)"
  alert-red-ink: "oklch(0.99 0.02 29)"
  paper: "oklch(0.99 0.004 75)"
  card: "oklch(0.995 0.004 75)"
  ink: "oklch(0.27 0.012 72)"
  muted: "oklch(0.52 0.012 72)"
  faint: "oklch(0.64 0.01 72)"
  line: "oklch(0.91 0.007 72)"
  hover: "oklch(0.96 0.006 72)"
typography:
  title:
    fontFamily: "var(--widget-font, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif)"
    fontSize: "17px"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  body:
    fontFamily: "var(--widget-font, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif)"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "var(--widget-font, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif)"
    fontSize: "12px"
    fontWeight: 650
    lineHeight: 1.3
    letterSpacing: "0.04em"
  mono:
    fontFamily: "ui-monospace, 'SF Mono', Menlo, monospace"
    fontSize: "1.3rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.01em"
rounded:
  sm: "6px"
  md: "10px"
  lg: "14px"
  pill: "999px"
spacing:
  xs: "6px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "22px"
---

# Design System: mcp-paprika

## Overview

**Creative North Star: "The Capable Kitchen"**

mcp-paprika has two visual interfaces. Chat clients show its widgets inside a conversation, and people see its consent page when they connect a client over HTTP. People use a widget in the middle of something else, such as shopping or cooking. They see the consent page only when they connect. Both should help them finish and move on.

The look is warm and editorial, like NYT Cooking, with generous space, bold titles, and few colors. [`PRODUCT.md`](PRODUCT.md) describes the audience and the styles to avoid.

**Key Characteristics:**

- Warm neutrals that look like paper, not gray
- One identity color, and other colors only where they mean something
- The host's own typeface
- Flat surfaces with thin lines
- Large touch targets and familiar gestures

## Colors

The front matter has the light values. `src/features/widgets/theme.css` has the light and dark values for the widgets, and `src/auth/consent-page.ts` has the values for the consent page, which is always light. When you change a color, update this file and `.impeccable/design.json` too.

`theme.css` uses shadcn's names. Two of those names, `accent` and `muted`, mean something else in this document:

| This document          | `theme.css`                               |
| ---------------------- | ----------------------------------------- |
| `accent`               | `primary`                                 |
| `hover`                | `accent`, `muted`, `secondary`, `popover` |
| `muted`                | `muted-foreground`                        |
| `paper`, `ink`, `line` | `background`, `foreground`, `border`      |
| `alert-red`            | `destructive`                             |
| `fresh-green`          | `success`                                 |
| `warn-amber`           | `warning`                                 |

### Primary

- **Paprika (brand)** (`oklch(0.543 0.174 30)`): the P tile, the dot on the consent page, and the Allow button. Don't use it for text.
- **Paprika (accent)** (`oklch(0.5 0.174 30)`): text, filled buttons, focus rings, and rating dots in the widgets. It's darker than the brand color so that small text has enough contrast, even on a `hover` background. Don't lighten it to match the brand color.

### Secondary

- **Fresh Green** (`oklch(0.58 0.13 150)`): a checked grocery item, a fully planned week, or a pantry item that was just restocked.
- **Warn Amber** (`oklch(0.66 0.12 75)`): a pantry item that expires soon.
- **Alert Red** (`oklch(0.56 0.215 29)`): an expired item, an error, or a button that removes something.

### Neutral

- **Warm Paper** (`oklch(0.99 0.004 75)`): the background. The consent page's card is slightly lighter.
- **Warm Ink** (`oklch(0.27 0.012 72)`): the main text.
- **Muted** (`oklch(0.52 0.012 72)`): secondary text, such as quantities and descriptions.
- **Faint** (`oklch(0.64 0.01 72)`): the least important text, such as the number of items in an aisle.
- **Hairline** (`oklch(0.91 0.007 72)`): lines and borders, always 1px wide.
- **Hover Wash** (`oklch(0.96 0.006 72)`): the background of hovered controls, segmented controls, and toasts.

### Named Rules

**The One Identity Color Rule.** Paprika is the only identity color. Every other color shows a state or is a warm neutral.

**The Two-Reds Rule.** Paprika means identity, and alert red means danger. Alert red is brighter, so people can tell the two apart when both are on the screen.

**The Green-Means-Done Rule.** Show a finished item in green, never in red.

## Typography

Widgets use the host's typeface: a serif in Claude, and the host's sans-serif elsewhere. Toasts and the small labels in the menu widget are exceptions and use the system's sans-serif. The consent page opens in a browser instead of a chat client, so it uses Georgia.

### Hierarchy

In widget code, use one of these five sizes:

| Style          | Size | Class       | Use                                                           |
| -------------- | ---- | ----------- | ------------------------------------------------------------- |
| Document title | 19px | `text-xl`   | The recipe's or menu's name, and the steps on a Cook screen   |
| Title          | 17px | `text-lg`   | The widget's name, and headings in the cooking widget         |
| Body           | 15px | `text-base` | Item names and descriptions                                   |
| Meta           | 13px | `text-sm`   | Quantities and other details, with `tabular-nums` for numbers |
| Label          | 12px | `text-xs`   | Headings above a group                                        |

shadcn's small buttons are 12.8px. Inputs are 16px on touch devices, because iOS zooms in on anything smaller.

Headings for aisles and for the sections of a recipe are uppercase. The labels in the planner and the cooking widget aren't.

### Named Rules

**The Match-the-Shell Rule.** Never load a web font. The host's typeface makes a widget look like part of the conversation, and it doesn't need a download.

**The Mono-Anchor Rule.** Use monospace only on the consent page, for the address that will receive access. A hostile client can choose its own name, but it can't fake that address.

## Elevation & Depth

Separate things with thin lines and the `hover` background, not with shadows.

### Shadow Vocabulary

- **Floating toast** (`box-shadow: 0 4px 12px rgb(0 0 0 / 0.1)`): the toast, which covers part of the widget.
- **Lifted card** (`box-shadow: 0 1px 2px oklch(0.5 0.02 70 / 0.05), 0 8px 24px oklch(0.5 0.02 70 / 0.06)`): the card on the consent page.

### Named Rules

**The Flat-By-Default Rule.** Use a shadow only for something that floats above the page. Besides the toast and the consent card, only two elements have one, and it's small: the selected button in a segmented control, and a row while the user swipes it.

## Components

The controls in `src/features/widgets/components/ui/` come from shadcn. The components in `src/features/widgets/shared/` are ours. Icons come from Lucide. Don't use emoji.

### Buttons

Choose a variant by what the button does:

| The button                                                | Variant                        |
| --------------------------------------------------------- | ------------------------------ |
| Does the screen's main action                             | `default`                      |
| Removes something                                         | `destructive`                  |
| Is always visible on every row, such as Restock           | `outline` with `primary` text  |
| Fills an empty slot, such as an unplanned meal on a phone | `outline` with a dashed border |
| Is in a place where a border adds clutter                 | `ghost`                        |
| Does anything else                                        | `outline`                      |

The grocery list's Clear button uses `outline` until the widget asks the user to confirm. A red button would draw attention away from the Move button beside it.

On touch devices, buttons are at least 44px tall and wide. The planner's day and plan buttons can be narrower, because seven have to fit side by side.

Focus rings are red on destructive buttons and `primary` on everything else.

### Lists

- **Grocery and pantry rows** fill the width and don't have boxes. Draw a line above each aisle's heading, but don't draw lines between items.
- **A checked grocery item** has a green box, and the row fades. A spinner replaces the tick while the change saves.
- **An expiry badge** is a round pill. It's amber for an item that expires soon and red for an expired item.
- **Provide a button for every swipe action,** because some people can't swipe. Show one to people who use a mouse, and give screen readers one on touch devices.

### Recipe browser

Recipes are bordered cards, because each one has a photo and opens in place. The photo touches the card's left edge. The categories are a segmented control that scrolls sideways. There's one column on a phone, and two from 640px.

### Meal planner

- **On a phone,** the seven days are a segmented control. A dot marks a day that has a meal. The selected day's meals are below, as bordered items with a label for each meal type.
- **From 640px,** the week is a table with a column for each day and a row for each meal type. Today's column has a light `primary` tint.
- **If a meal opens a recipe,** it has a chevron on a phone and a border in the table.

### Grocery list

A ring beside the title fills as the user checks off items. After the ring fills and the server saves the last item, a check mark appears in the ring, and a single burst of confetti flies out. The confetti dots are `brand`, `success`, and `warning`. Don't show a toast when the user finishes the list, because it can cover the buttons that move or clear the items.

### Cooking

- **Review** shows the whole recipe. Its ingredients are filled labels that the user can't tap.
- **Cook** shows one screen at a time: the preparation, each step, and a done screen. Except on the done screen, the progress bar stays at the top and the buttons stay at the bottom.
- **An ingredient on a Cook screen** is an outlined button. Tapping it crosses out the text. Something made in an earlier step has a dashed border and an up arrow, and tapping it goes to that step.
- **The done screen** has a split button that logs the meal. The user chooses the meal type on the right side of the button.

### Brand tile

A paprika tile with a bold P is beside the title in the recipe browser, the planner, the pantry, and the grocery list. The menu and cooking widgets show the menu's or recipe's name instead.

### Photo placeholder

If a recipe has no photo, show a colored tile with a white cooking pot. The tile's color comes from the recipe's name, so it's always the same for that recipe. The hue is between 38 (amber) and 130 (green). A hue below 38 would look like the brand red, and a hue above 130 would look like the green that means done.

### Rating dots

Five small `accent` dots show a rating. Show them only on rated recipes, and give the group a label such as "Rated 4 of 5" for screen readers.

### Status and toasts

- **`StatusScreen`** shows an empty or error state: an icon, a title, and what to do next. `LoadingScreen` shows a spinner and a label. Screen readers announce both.
- **Toasts** appear at the top, one at a time. An error toast has a red tint, and screen readers announce it immediately.

### Consent page

- The address that will receive access is the largest text on the page.
- Deny and Allow are the same size, because the page shouldn't push people toward Allow.
- The page doesn't use warning banners or urgent wording. It says plainly what will happen.

## Do's and Don'ts

### Do:

- **Do** keep a warm tint in every neutral.
- **Do** use gestures that people already know, such as swiping a row.
- **Do** check that text has WCAG AA contrast in the light and dark themes.

### Don't:

- **Don't** use color as decoration. The confetti on a finished grocery list is the only exception.
- **Don't** add shadows to lists or cards in a widget.
- **Don't** make lists look like an admin console, with heavy borders and gray text on gray.
- **Don't** make the consent page look alarming.
