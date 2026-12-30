import { useRef } from "react";
import { flushSync } from "react-dom";

import type { Marks, Recipe } from "./model.js";

import { groupConsecutive } from "../shared/group.js";
import { reduced } from "../shared/motion.js";
import { StepChips } from "./IngredientChips.js";
import { producerOf } from "./model.js";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

interface ReviewProps {
  readonly recipe: Recipe;
  readonly marks: Marks;
  /** The text of the user's correction, or null when the form is closed. */
  readonly note: string | null;
  readonly onNoteChange: (note: string | null) => void;
  readonly onSend: () => void;
}

const stepId = (index: number): string => `step-${index}`;

/** Lists every step with its ingredients, so that the user can check them before cooking. */
export function Review({ recipe, marks, note, onNoteChange, onSend }: ReviewProps) {
  const noteRef = useRef<HTMLTextAreaElement>(null);

  // Focus the text box here instead of with `autoFocus`, which would run again each time the user
  // comes back to this tab.
  function openNote(): void {
    flushSync(() => onNoteChange(""));
    noteRef.current?.focus();
  }

  function scrollToProducer(name: string): void {
    const producer = producerOf(recipe, name);
    if (producer === undefined) return;
    document
      .getElementById(stepId(producer.index))
      ?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
  }

  return (
    <div className="flex flex-col gap-4 p-4">
      {groupConsecutive(recipe.steps, (step) => step.group ?? "").map(({ key, items }) => (
        <section key={items[0]?.index} className="flex flex-col gap-1.5">
          {key !== "" && <h2 className="text-xs font-medium text-muted-foreground">{key}</h2>}
          <ol className="divide-y rounded-lg border">
            {items.map((step) => (
              <li key={step.index} id={stepId(step.index)} className="flex gap-3 p-3">
                <span className="min-w-4 flex-none text-sm leading-[1.675] font-medium text-muted-foreground tabular-nums">
                  {step.index + 1}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <p className="wrap-anywhere">{step.text}</p>
                  <StepChips
                    step={step}
                    ingredients={recipe.ingredients}
                    removable
                    isCrossedOut={(ref) => marks.has(`wrong ${step.index} ${ref}`)}
                    onToggle={(ref) => marks.toggle(`wrong ${step.index} ${ref}`)}
                    onJump={scrollToProducer}
                  />
                </div>
              </li>
            ))}
          </ol>
        </section>
      ))}

      {note === null ? (
        <Button variant="outline" className="self-start" onClick={openNote}>
          Re-anchor differently…
        </Button>
      ) : (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            onSend();
          }}
        >
          <Textarea
            ref={noteRef}
            aria-label="What to change"
            placeholder="e.g. the marinade belongs with the pork, not the paste"
            value={note}
            onChange={(event) => onNoteChange(event.target.value)}
          />
          <div className="flex gap-2">
            <Button type="submit" disabled={note.trim() === ""}>
              Send
            </Button>
            <Button variant="outline" onClick={() => onNoteChange(null)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
