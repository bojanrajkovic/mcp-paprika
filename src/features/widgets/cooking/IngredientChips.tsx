import { ArrowUp, X } from "lucide-react";

import type { Ingredient, Step } from "./model.js";

import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";

interface IngredientChipProps {
  readonly text: string;
  readonly crossedOut: boolean;
  readonly onToggle: () => void;
  /**
   * Shows an X on the chip. Review sets this, because crossing out an ingredient there marks it as
   * wrong.
   */
  readonly removable?: boolean;
}

export function IngredientChip({ text, crossedOut, onToggle, removable = false }: IngredientChipProps) {
  return (
    <Toggle
      variant="outline"
      pressed={crossedOut}
      onPressedChange={onToggle}
      className="h-auto min-h-8 py-1 text-left font-normal whitespace-normal aria-pressed:text-muted-foreground aria-pressed:line-through"
    >
      {text}
      {removable && <X aria-hidden data-icon="inline-end" className="size-3.5 text-muted-foreground" />}
    </Toggle>
  );
}

interface StepChipsProps {
  readonly step: Step;
  readonly ingredients: readonly Ingredient[];
  readonly removable?: boolean;
  readonly isCrossedOut: (ingredient: number) => boolean;
  readonly onToggle: (ingredient: number) => void;
  /** Goes to the step that makes `name`. */
  readonly onJump: (name: string) => void;
}

/** Shows the items from earlier steps that a step uses, followed by its ingredients. */
export function StepChips({ step, ingredients, removable = false, isCrossedOut, onToggle, onJump }: StepChipsProps) {
  if (step.usesIntermediate.length === 0 && step.ingredientRefs.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1.5">
      {step.usesIntermediate.map((name) => (
        <Button
          key={name}
          variant="outline"
          className="h-auto min-h-8 shrink border-dashed py-1 text-left whitespace-normal text-primary"
          title="Go to the step that makes this"
          onClick={() => onJump(name)}
        >
          <ArrowUp aria-hidden data-icon="inline-start" />
          {name}
        </Button>
      ))}
      {step.ingredientRefs.map((ref) => (
        <IngredientChip
          key={ref}
          text={ingredients[ref]?.text ?? ""}
          removable={removable}
          crossedOut={isCrossedOut(ref)}
          onToggle={() => onToggle(ref)}
        />
      ))}
    </div>
  );
}
