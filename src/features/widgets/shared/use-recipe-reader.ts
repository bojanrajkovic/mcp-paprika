import type { App } from "@modelcontextprotocol/ext-apps";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";

import type { RecipeDetailData } from "./recipe-detail.js";

import { recipeQuery } from "./queries.js";
import { showError } from "./show-toast.js";
import { viewTransition } from "./view-transition.js";

export interface RecipeReader {
  /** The open recipe, or null when none is open. */
  readonly recipe: RecipeDetailData | null;
  /** The `rowKey` of the row whose recipe is loading. */
  readonly openingKey: string | null;
  readonly open: (rowKey: string, recipeUid: string) => void;
  /** Closes the open recipe with a transition, and ignores a recipe that's still loading. */
  readonly close: () => void;
  /** Closes the open recipe without a transition, and ignores a recipe that's still loading. */
  readonly reset: () => void;
}

/**
 * Opens a recipe from a list row. Shows an error toast when the read fails.
 *
 * During the transition, the root element's `data-recipe-view` attribute is "in" when a recipe
 * opens and "out" when it closes. A widget's CSS can use the attribute to animate opening and
 * closing differently.
 */
export function useRecipeReader(app: App): RecipeReader {
  const client = useQueryClient();
  const [recipe, setRecipe] = useState<RecipeDetailData | null>(null);
  const cancels = useRef(0);
  const { mutate, reset, isPending, variables } = useMutation({
    mutationFn: ({ recipeUid }: { rowKey: string; recipeUid: string }) =>
      client.fetchQuery(recipeQuery(app, recipeUid)),
  });

  function cancelRead(): void {
    cancels.current += 1;
    reset();
  }

  function show(next: RecipeDetailData | null): void {
    const cancelsBefore = cancels.current;
    // The callback runs on a later frame. If the recipe was closed in the meantime, skip the
    // update.
    viewTransition(() => {
      if (cancels.current === cancelsBefore) flushSync(() => setRecipe(next));
    }, ["recipeView", next === null ? "out" : "in"]);
  }

  return {
    recipe,
    openingKey: isPending ? variables.rowKey : null,
    open: (rowKey, recipeUid) => {
      // Callbacks passed to `mutate` don't run after `reset`, so a closed recipe can't reopen.
      mutate(
        { rowKey, recipeUid },
        {
          onSuccess: (loaded) => {
            if (loaded === null) showError("Couldn’t open that recipe — try again.");
            else show(loaded);
          },
        },
      );
    },
    close: () => {
      cancelRead();
      show(null);
    },
    reset: () => {
      cancelRead();
      setRecipe(null);
    },
  };
}
