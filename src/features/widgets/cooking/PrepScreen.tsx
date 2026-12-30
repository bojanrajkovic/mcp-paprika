import { cn } from "cn";
import { Hourglass, Timer } from "lucide-react";

import type { Marks, Recipe } from "./model.js";

import { groupConsecutive } from "../shared/group.js";
import { IngredientChip } from "./IngredientChips.js";
import { formatMinutes, stepsIn } from "./model.js";
import { Checkbox } from "@/components/ui/checkbox";
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";

const HEADING = "text-xs font-medium text-muted-foreground";

/** Shows how long prep takes, the ingredients to gather, and the prep steps. */
export function PrepScreen({ recipe, marks }: { recipe: Recipe; marks: Marks }) {
  const { activeMin, passiveWaitMin } = recipe.prep;
  const steps = stepsIn(recipe, "prep");
  const gather = groupConsecutive(
    recipe.ingredients.map((ingredient, index) => ({ ...ingredient, index })),
    (ingredient) => ingredient.group ?? "",
  );

  return (
    <div className="flex flex-col gap-4 px-4 pt-1 pb-4">
      <div className="flex flex-wrap gap-2">
        <Item variant="muted" size="sm" className="min-w-40 flex-1">
          <ItemMedia variant="icon">
            <Timer aria-hidden />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>~{formatMinutes(activeMin)} hands-on</ItemTitle>
            {recipe.prepTime && <ItemDescription>The recipe says {recipe.prepTime}</ItemDescription>}
          </ItemContent>
        </Item>
        {passiveWaitMin > 0 && (
          <Item variant="muted" size="sm" className="min-w-40 flex-1">
            <ItemMedia variant="icon">
              <Hourglass aria-hidden />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>{formatMinutes(passiveWaitMin)} hands-off</ItemTitle>
              <ItemDescription>Start this part first</ItemDescription>
            </ItemContent>
          </Item>
        )}
      </div>

      {gather.map(({ key, items }) => (
        <section key={items[0]?.index} className="flex flex-col gap-1.5">
          <h2 className={HEADING}>{key || "Gather"}</h2>
          <div className="flex flex-wrap gap-1.5">
            {items.map(({ text, index }) => (
              <IngredientChip
                key={index}
                text={text}
                crossedOut={marks.has(`gathered ${index}`)}
                onToggle={() => marks.toggle(`gathered ${index}`)}
              />
            ))}
          </div>
        </section>
      ))}

      {steps.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h2 className={HEADING}>Prep</h2>
          <ul className="divide-y rounded-lg border">
            {steps.map((step) => {
              const done = marks.has(`prepped ${step.index}`);
              return (
                <li key={step.index}>
                  <label className="flex min-h-11 cursor-pointer gap-3 p-3">
                    <Checkbox
                      checked={done}
                      onCheckedChange={() => marks.toggle(`prepped ${step.index}`)}
                      className="size-5 border-foreground/40 data-checked:border-success data-checked:bg-success data-checked:text-success-foreground dark:data-checked:bg-success"
                    />
                    <span className={cn("min-w-0 flex-1 wrap-anywhere", done && "text-muted-foreground line-through")}>
                      {step.text}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
