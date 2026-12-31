import { cn } from "cn";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { memo } from "react";

import type { Host } from "../shared/use-host-connection.js";
import type { RecipeReader } from "../shared/use-recipe-reader.js";
import type { Recipe } from "./model.js";

import { askAssistant } from "../shared/ask-assistant.js";
import { RatingDots } from "../shared/RatingDots.js";
import { relevantTime } from "../shared/recipe-time.js";
import { RecipeThumb } from "../shared/RecipeThumb.js";
import { servingsText } from "../shared/servings.js";
import { primaryCategory } from "./model.js";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";

/**
 * The `view-transition-name` of the open row's title and of the recipe's heading. Only one rendered
 * element at a time can have this name, so the closed rows don't set it.
 */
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
    // The browser skips drawing cards that are scrolled out of view, and assumes that they're 74px tall.
    <Collapsible
      open={open}
      onOpenChange={(next) => onOpenChange(next ? recipe.uid : null)}
      render={
        <li className="overflow-hidden rounded-lg border transition-colors [contain-intrinsic-size:auto_74px] [content-visibility:auto] has-data-panel-open:border-primary/40" />
      }
    >
      <CollapsibleTrigger className="group isolate flex min-h-18 w-full items-center gap-3 pr-3 text-left transition-colors hover:bg-muted focus-visible:-outline-offset-2 active:bg-muted">
        {photos && (
          <RecipeThumb
            host={host}
            photoResourceUri={recipe.photoResourceUri}
            name={recipe.name}
            // Below the button's focus ring, which would otherwise be hidden behind the photo.
            className="-z-10 size-18 rounded-none"
          />
        )}
        <span className={cn("min-w-0 flex-1", !photos && "pl-3")}>
          <span
            className="line-clamp-2 leading-tight font-medium"
            style={{ viewTransitionName: open ? TITLE_TRANSITION : undefined }}
          >
            {recipe.name}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            {category && <span className="truncate">{category}</span>}
            {category && time && <span aria-hidden>·</span>}
            {time && <span className="max-w-3/4 flex-none truncate">{time}</span>}
            <RatingDots rating={recipe.rating} />
          </span>
        </span>
        <ChevronDown
          aria-hidden
          className="size-4 flex-none text-faint transition-transform group-data-panel-open:rotate-180"
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-150 data-ending-style:h-0 data-starting-style:h-0">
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
    servingsText(recipe.servings),
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-2.5 border-t p-3">
      {details.length > 0 && <p className="text-sm text-muted-foreground">{details.join(" · ")}</p>}
      <div className="grid grid-cols-2 gap-2">
        <Button className="col-span-2" disabled={loading} onClick={() => onRead(recipe.uid, recipe.uid)}>
          {loading && <Spinner data-icon="inline-start" />}
          Read recipe
        </Button>
        {/* These two buttons ask the assistant, because the widget can't split ingredients into items or choose a date and meal type. */}
        <Button
          variant="outline"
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
