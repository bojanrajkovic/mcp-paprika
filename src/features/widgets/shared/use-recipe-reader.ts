import type { App } from "@modelcontextprotocol/ext-apps";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import type { RecipeDetailData } from "./recipe-detail.js";

import { recipeQuery } from "./queries.js";
import { showError } from "./show-toast.js";

interface RecipeReader {
  /** The open recipe, or null when none is open. */
  readonly recipe: RecipeDetailData | null;
  /** The `rowKey` of the row whose recipe is loading. */
  readonly openingKey: string | null;
  readonly open: (rowKey: string, recipeUid: string) => void;
  /** Closes the open recipe, and ignores the result of a recipe that's still loading. */
  readonly close: () => void;
}

/** Opens a recipe from a list row. Shows an error toast when the read fails. */
export function useRecipeReader(app: App): RecipeReader {
  const client = useQueryClient();
  const [recipe, setRecipe] = useState<RecipeDetailData | null>(null);
  const read = useMutation({
    mutationFn: ({ recipeUid }: { rowKey: string; recipeUid: string }) =>
      client.fetchQuery(recipeQuery(app, recipeUid)),
  });

  return {
    recipe,
    openingKey: read.isPending ? read.variables.rowKey : null,
    open: (rowKey, recipeUid) => {
      // Callbacks passed to `mutate` don't run after `reset`, so a closed recipe can't reopen.
      read.mutate(
        { rowKey, recipeUid },
        {
          onSuccess: (loaded) => {
            if (loaded === null) showError("Couldn’t open that recipe — try again.");
            else setRecipe(loaded);
          },
        },
      );
    },
    close: () => {
      read.reset();
      setRecipe(null);
    },
  };
}
