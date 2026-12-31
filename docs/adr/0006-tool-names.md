# ADR-0006: Name tools the way people ask for things

**Status:** Accepted (2026-06-03)

## Context

The model chooses a tool mostly by its name. It acts for someone who isn't a developer and who says things like "we're out of milk".

Two goals conflict. Regular names help the model guess how a new tool works. Names that match what people say help it choose the right tool the first time.

## Decision

Tool names are a verb and an entity, such as `list_recipes`. The standard verbs are `create`, `add`, `list`, `read`, `update`, and `delete`. `read` gets one item, and `update` changes free-form fields such as a name or notes.

We give an action its own verb when people would ask for it by name. At least one of these is true:

- It involves more than one kind of entity, such as `add_recipe_to_grocery_list`.
- It changes a state that would be easy to miss as a field on an `update` tool, such as `mark_pantry_item_out_of_stock`.
- It matches something that people often say, such as `favorite_recipe`.

When a state has its own verb, the `update` tool rejects it. There's one way to do each thing.

Recipes are the only items that Paprika can restore, so removing one has three verbs: `trash`, `restore`, and `purge`.

## Rejected alternatives

- **Only the standard verbs.** Buying an item would be a true-or-false field on an `update` tool, and the model often misses such a field.
- **A verb for every change.** Rare tools would crowd the list and make the common ones harder to choose.

## Consequences

- Deciding whether an action needs its own verb takes judgment. Consider whether people would ask for it by name.
- Renaming a tool breaks saved prompts, so it needs a major release.
- If a tool can stop halfway, or if a second call repeats the change, the tool's description must say so.
- Some names are exceptions. `rename_grocery_list` changes only a name, so its standard name would be `update_grocery_list`. Aisles and meal types have no `create` tool, because the server creates one when an item or a meal uses a new name.
