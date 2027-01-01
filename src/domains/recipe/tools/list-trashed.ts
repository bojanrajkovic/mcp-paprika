import { z } from "zod";

import type { DomainCtx } from "../../../kernel/registry.js";
import type { RecipeState } from "../module.js";

import { defineTool } from "../../../kernel/tool.js";
import { structuredResult } from "../../../shared/tools.js";
import { RecipeUidSchema } from "../ids.js";
import { recipeColdStartGuard } from "./guards.js";

/**
 * The other recipe list and search tools leave out trashed recipes, so `list_trashed_recipes` is
 * the only way to find the UID that `restore_recipe` and `purge_recipe` need. It doesn't use the
 * recipe-browser widget, because that widget's buttons are for shopping and planning meals.
 */
export const listTrashedRecipesTool = defineTool(
  {
    name: "list_trashed_recipes",
    title: "List the recipes in the trash",
    annotations: { readOnlyHint: true, idempotentHint: true },
    description:
      "List the name and UID of every recipe in the trash, sorted alphabetically by name. Use it to find the UID " +
      "for restore_recipe or purge_recipe. A recipe that was trashed in the Paprika app appears after the next sync.",
    inputSchema: {},
    outputSchema: z.object({ items: z.array(z.object({ uid: RecipeUidSchema, name: z.string() })) }),
  },
  [recipeColdStartGuard],
  (ctx: DomainCtx<RecipeState, never>) => {
    return async () =>
      structuredResult({
        items: ctx.state.recipe.store
          .getAll()
          .filter((recipe) => recipe.inTrash)
          .sort((a, b) => a.name.localeCompare(b.name))
          .map(({ uid, name }) => ({ uid, name })),
      });
  },
);
