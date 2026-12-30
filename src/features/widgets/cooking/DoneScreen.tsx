import { Check } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ButtonGroup, ButtonGroupSeparator } from "@/components/ui/button-group";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";

interface DoneScreenProps {
  readonly name: string;
  readonly photo: string | null;
  readonly log: "idle" | "saving" | "saved";
  readonly mealTypes: readonly string[];
  readonly mealType: string;
  readonly onMealTypeChange: (mealType: string) => void;
  readonly onLogToday: () => void;
  readonly onLogOtherDay: () => void;
  readonly onBackToSteps: () => void;
  readonly onReview: () => void;
}

/**
 * The classes that fade an element in as it moves up. Each element on the done screen adds a longer
 * delay, so they appear from top to bottom.
 */
const RISE = "animate-in fill-mode-both duration-300 fade-in-0 slide-in-from-bottom-2";

/** Tells the user that they finished, and offers to log the meal. */
export function DoneScreen(props: DoneScreenProps) {
  if (props.log === "saved") {
    return (
      <div className="flex flex-col items-center gap-4 px-4 pt-10 pb-[calc(40px+env(safe-area-inset-bottom))] text-center">
        <CheckMark className="size-14" />
        <p role="status" className={`${RISE} text-lg font-semibold delay-100`}>
          Logged to your cooking history.
        </p>
        <Button variant="outline" className={`${RISE} delay-200`} onClick={props.onReview}>
          Review the recipe again
        </Button>
      </div>
    );
  }

  const saving = props.log === "saving";
  return (
    <div className="flex flex-col items-center gap-5 px-4 pt-6 pb-[calc(24px+env(safe-area-inset-bottom))] text-center">
      {props.photo === null ? (
        <CheckMark className="size-14" />
      ) : (
        <div className="relative w-full max-w-sm animate-in duration-300 fade-in-0 zoom-in-95">
          <img src={props.photo} alt={props.name} className="aspect-video w-full rounded-lg object-cover" />
          <CheckMark className="absolute -right-2 -bottom-2 size-11 ring-4 ring-background" />
        </div>
      )}
      <div className={`${RISE} delay-100`}>
        <h2 className="text-lg font-semibold">Nicely done.</h2>
        <p className="text-muted-foreground">You made {props.name}.</p>
      </div>
      <div className={`${RISE} flex w-full max-w-64 flex-col gap-2 delay-200`}>
        {/* A split button: the left side logs the meal, and the right side is the meal type menu. The
            group has the fill, so that the color is continuous behind both sides. On touch screens,
            the button's text matches the menu's 16px, which `theme.css` sets. */}
        <ButtonGroup aria-label="Log this meal" className="w-full rounded-lg bg-primary text-primary-foreground">
          <Button
            size="lg"
            className="flex-1 bg-transparent hover:bg-primary-foreground/10 pointer-coarse:text-[16px]"
            disabled={saving}
            onClick={props.onLogToday}
          >
            {saving && <Spinner data-icon="inline-start" />}
            Log as today’s
          </Button>
          <ButtonGroupSeparator className="bg-primary-foreground/30" />
          <NativeSelect
            aria-label="Meal type"
            disabled={saving}
            value={props.mealType}
            onChange={(event) => props.onMealTypeChange(event.target.value)}
            className="min-w-0 *:[select]:h-9 *:[select]:rounded-l-none *:[select]:border-transparent *:[select]:bg-transparent *:[select]:font-medium *:[select]:hover:bg-primary-foreground/10 dark:*:[select]:bg-transparent dark:*:[select]:hover:bg-primary-foreground/10 *:[svg]:text-primary-foreground"
          >
            {props.mealTypes.map((name) => (
              <NativeSelectOption key={name} value={name}>
                {name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </ButtonGroup>
        <Button variant="outline" size="lg" onClick={props.onLogOtherDay}>
          Log for a different day…
        </Button>
        <Button variant="ghost" size="lg" onClick={props.onBackToSteps}>
          Back to steps
        </Button>
      </div>
    </div>
  );
}

/** Shows a green check mark and animates its stroke. */
function CheckMark({ className }: { className: string }) {
  return (
    <span
      aria-hidden
      className={`${className} grid animate-in place-content-center rounded-full bg-success text-success-foreground duration-300 zoom-in-75 fade-in-0`}
    >
      <Check className="draw-check size-7" />
    </span>
  );
}
