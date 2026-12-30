import { ArrowUp } from "lucide-react";

import type { Ingredient, Marks, Step } from "./model.js";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";

interface IngredientChipProps {
  readonly text: string;
  readonly crossedOut: boolean;
  readonly onToggle: () => void;
}

export function IngredientChip({ text, crossedOut, onToggle }: IngredientChipProps) {
  return (
    <Toggle
      variant="outline"
      pressed={crossedOut}
      onPressedChange={onToggle}
      className="h-auto min-h-8 py-1 text-left font-normal wrap-anywhere whitespace-normal aria-pressed:text-muted-foreground aria-pressed:line-through"
    >
      {text}
    </Toggle>
  );
}

interface StepChipsProps {
  readonly step: Step;
  readonly ingredients: readonly Ingredient[];
  /**
   * The ingredients that the user has crossed out. If `marks` is omitted, every ingredient is a
   * plain label.
   */
  readonly marks?: Marks;
  /** Goes to the step that makes `name`. */
  readonly onJump: (name: string) => void;
}

/** Shows the items from earlier steps that a step uses, followed by its ingredients. */
export function StepChips({ step, ingredients, marks, onJump }: StepChipsProps) {
  if (step.usesIntermediate.length === 0 && step.ingredientRefs.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1.5">
      {step.usesIntermediate.map((name) => (
        <Button
          key={name}
          variant="outline"
          className="h-auto min-h-8 shrink border-dashed py-1 text-left wrap-anywhere whitespace-normal text-primary"
          title="Go to the step that makes this"
          onClick={() => onJump(name)}
        >
          <ArrowUp aria-hidden data-icon="inline-start" />
          {name}
        </Button>
      ))}
      {step.ingredientRefs.map((ref) => {
        const text = ingredients[ref]?.text ?? "";
        if (marks === undefined) {
          return (
            <Badge
              key={ref}
              variant="secondary"
              className="h-auto min-h-8 shrink rounded-lg px-2.5 py-1 text-sm font-normal wrap-anywhere whitespace-normal"
            >
              {text}
            </Badge>
          );
        }

        const key = `used ${step.index} ${ref}`;
        return <IngredientChip key={ref} text={text} crossedOut={marks.has(key)} onToggle={() => marks.toggle(key)} />;
      })}
    </div>
  );
}
