import { ArrowUpRight, ChevronDown } from "lucide-react";
import { memo } from "react";

import type { Host } from "../shared/use-host-connection.js";
import type { RecipeReader } from "../shared/use-recipe-reader.js";
import type { Recipe } from "./model.js";

import { askAssistant } from "../shared/ask-assistant.js";
import { RatingDots } from "../shared/RatingDots.js";
import { relevantTime } from "../shared/recipe-time.js";
import { RecipeThumb } from "../shared/RecipeThumb.js";
import { primaryCategory } from "./model.js";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";

/** The `view-transition-name` of the open row's title and of the recipe's heading. */
export const TITLE_TRANSITION = "recipe-title";

interface RecipeRowProps {
  readonly host: Host;
  readonly recipe: Recipe;
  readonly photos: boolean;
  readonly open: boolean;
  /** The row calls this with its recipe's UID when it opens, and with null when it closes. */
  readonly onOpenChange: (uid: string | null) => void;
  readonly loading: boolean;
  readonly onRead: RecipeReader["open"];
}

/**
 * Shows one recipe in the list. Every row shares the same callbacks, so only the changed rows
 * render again.
 */
export const RecipeRow = memo(function RecipeRow({
  host,
  recipe,
  photos,
  open,
  onOpenChange,
  loading,
  onRead,
}: RecipeRowProps) {
  const category = primaryCategory(recipe);
  const time = relevantTime(recipe);

  return (
    // The browser skips drawing rows that are scrolled out of view, and assumes that they're 65px tall.
    <Collapsible
      open={open}
      onOpenChange={(next) => onOpenChange(next ? recipe.uid : null)}
      render={<li className="border-b [contain-intrinsic-size:auto_65px] [content-visibility:auto] last:border-b-0" />}
    >
      <CollapsibleTrigger className="group flex w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-muted focus-visible:-outline-offset-2 active:bg-muted data-panel-open:bg-muted">
        <span className="min-w-0 flex-1">
          <span
            className="block truncate font-medium"
            style={{ viewTransitionName: open ? TITLE_TRANSITION : undefined }}
          >
            {recipe.name}
          </span>
          <span className="flex items-center gap-1.5">
            {category && <span className="truncate text-xs font-medium text-muted-foreground">{category}</span>}
            {time && <span className="flex-none text-xs text-muted-foreground">{time}</span>}
            <RatingDots rating={recipe.rating} />
          </span>
        </span>
        {photos && <RecipeThumb host={host} photoResourceUri={recipe.photoResourceUri} name={recipe.name} />}
        <ChevronDown
          aria-hidden
          className="size-4 flex-none text-faint transition-transform group-data-panel-open:rotate-180"
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="h-(--collapsible-panel-height) overflow-hidden bg-muted transition-[height] duration-150 data-ending-style:h-0 data-starting-style:h-0">
        <RecipeActions host={host} recipe={recipe} loading={loading} onRead={onRead} />
      </CollapsibleContent>
    </Collapsible>
  );
});

function RecipeActions({
  host,
  recipe,
  loading,
  onRead,
}: Pick<RecipeRowProps, "host" | "recipe" | "loading" | "onRead">) {
  const details = [
    recipe.prepTime && `Prep ${recipe.prepTime}`,
    recipe.cookTime && `Cook ${recipe.cookTime}`,
    recipe.servings && `Serves ${recipe.servings}`,
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-2.5 px-4 pt-1 pb-3.5">
      {details.length > 0 && <p className="text-sm text-muted-foreground">{details.join(" · ")}</p>}
      <div className="flex flex-wrap gap-1.5 *:flex-1">
        <Button size="sm" disabled={loading} onClick={() => onRead(recipe.uid, recipe.uid)}>
          {loading && <Spinner data-icon="inline-start" />}
          Read recipe
        </Button>
        {/* These two buttons ask the assistant, because the widget can't split ingredients into items or choose a date and meal type. */}
        <Button
          variant="outline"
          size="sm"
          className="border-foreground/22 dark:border-foreground/22"
          onClick={() =>
            void askAssistant(
              host.app,
              `Add the ingredients from ${recipe.name} to my grocery list.`,
              "Asked the assistant to add this to your grocery list.",
            )
          }
        >
          Add to grocery
          <ArrowUpRight data-icon="inline-end" />
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="border-foreground/22 dark:border-foreground/22"
          onClick={() =>
            void askAssistant(
              host.app,
              `Help me plan a meal with ${recipe.name}.`,
              "Asked the assistant to help plan this.",
            )
          }
        >
          Plan meal
          <ArrowUpRight data-icon="inline-end" />
        </Button>
      </div>
    </div>
  );
}
