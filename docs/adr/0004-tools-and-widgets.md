# ADR-0004: Offer tools and widgets, but no attachable resources

**Status:** Accepted (2026-10-24)

## Context

MCP gives a server three ways to show data:

- **Tools,** which the model calls.
- **Resources,** which the user attaches to the conversation.
- **Widgets,** which are interactive pages inside the chat. Only some clients support them.

People often use this server on a phone, in a store or at the stove. Tapping a checkbox there is easier than typing "mark milk as purchased".

We also assume that a user may have no Paprika app. If a tool can't do something, that user can't do it at all.

## Decision

The server provides tools for the model and widgets for people. It doesn't offer resources for a user to attach.

We add a widget to a tool only when tapping or a visual layout works clearly better than text, as it does for a grocery list or a week of meals. A yes-or-no question or a short choice uses a prompt instead ([ADR-0012](0012-confirmation-prompts.md)). A widget shows the same data that the model receives, and a client without widget support shows the text.

Tools cover everything that a person might want to do with Paprika. We leave out a field when the model has no useful choice to make about it.

## Rejected alternatives

- **Attachable resources for recipes, lists, and menus.** The read tools already give the model the same data, and a widget shows it better. Many clients can't attach resources, and a list of hundreds of recipes is hard to pick from.
- **Prompts without widgets.** A prompt can't scroll, search, or update.
- **Tools only.** People would have to type every small change.

## Consequences

- For each new entity, decide first which tools it needs ([ADR-0006](0006-tool-names.md)), and then whether a widget is worth the work.
- Each widget has to work in light and dark themes, on a phone, and inside a sandbox.
- A user can't add a recipe to a conversation by attaching it, even if the client supports that.
- An open widget doesn't update when the data changes on another device.
- Widget pages and recipe photos are still MCP resources, because clients load them by address. The server lists the widget pages, so a client might show them in its menu of attachable resources.
