# ADR-0014: Let the model match ingredients to cooking steps

**Status:** Accepted (2026-06-24)

## Context

The cooking view shows one step at a time with the ingredients for that step. Paprika doesn't know which step uses which ingredient. It stores the ingredients and the directions as two separate texts.

Matching words doesn't work well enough. "Add the dry ingredients" doesn't say which ingredients to add, and a recipe may make a spice paste in one step and use it three steps later.

## Decision

The model does the matching. It reads the recipe, splits it into ingredients and steps, and passes them to `cook_recipe`. For each step, it lists the ingredients that the step adds, and says whether the step is preparation or cooking. When a step makes something for later, such as a spice paste, the model names it.

The server checks the input but never fills in a match itself. It checks that the recipe exists, that each step refers to ingredients and earlier results that exist, and that preparation comes before cooking. Each error says how to fix the call. The server then adds the recipe's saved name, servings, times, and photo.

The user sees the matches before cooking and can ask the model to correct them. The server doesn't save the matches.

## Rejected alternatives

- **Match on the server or in the widget.** Neither has a language model, so the user would have to fix too many matches.
- **Show the steps without ingredients.** The model can already show the directions as text.
- **Save the matches.** Paprika has no field for them.

## Consequences

- This is the only widget that can display a mistake that the model made. The server doesn't compare the input with the saved recipe, so a model that didn't read the recipe can invent ingredients.
- The model matches the ingredients again each time someone cooks the recipe, and it can give the earlier results different names.
- The input is much larger than for other tools, so the model is more likely to make a mistake.
