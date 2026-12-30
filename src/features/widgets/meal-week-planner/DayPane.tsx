import { cn } from "cn";
import { CalendarDays, ChevronRight, Plus } from "lucide-react";
import { type TouchEvent, useState } from "react";

import type { Meal } from "./model.js";

import { StatusScreen } from "../shared/StatusScreen.js";
import { createSwipeRecognizer } from "../shared/swipe-gesture.js";
import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemTitle } from "@/components/ui/item";
import { Spinner } from "@/components/ui/spinner";

interface Slot {
  readonly key: string;
  readonly label: string;
  readonly meals: readonly Meal[];
}

interface DayPaneProps {
  readonly date: string;
  readonly title: string;
  readonly slots: readonly Slot[];
  /** Which side a new day slides in from: -1 for the left, 1 for the right, 0 for no animation. */
  readonly direction: -1 | 0 | 1;
  readonly busy: boolean;
  /** The UID of the meal whose recipe is loading. */
  readonly openingUid: string | null;
  readonly onOpen: (meal: Meal) => void;
  readonly onPlan: (mealType: string) => void;
  readonly onSwipe: (direction: -1 | 1) => void;
}

/**
 * Shows one day's meals, with a section for each meal type. A sideways swipe goes to the next or
 * previous day.
 */
export function DayPane({ date, title, slots, direction, busy, openingUid, onOpen, onPlan, onSwipe }: DayPaneProps) {
  const { dragX, handlers } = useDaySwipe(onSwipe);
  const count = slots.reduce((total, slot) => total + slot.meals.length, 0);

  return (
    <div
      aria-busy={busy}
      className="min-h-0 flex-1 touch-pan-y touch-pinch-zoom scrollbar-none overflow-x-hidden overflow-y-auto px-4 pt-4 pb-[calc(16px+env(safe-area-inset-bottom))]"
      {...handlers}
    >
      <div
        key={date}
        className={cn(
          "flex flex-col gap-3.5",
          direction !== 0 && "animate-in fade-in-0 duration-200 ease-out",
          direction === -1 && "slide-in-from-left-3.5",
          direction === 1 && "slide-in-from-right-3.5",
          // While the user drags the pane, a transition would make it lag behind the finger.
          dragX === null && "transition-[opacity,transform] duration-200",
          busy && "opacity-55",
        )}
        style={{ transform: dragX === null ? undefined : `translateX(${dragX}px)` }}
      >
        <div className="flex items-baseline justify-between gap-2.5">
          <h2 className="min-w-0 truncate font-semibold">{title}</h2>
          <span className="flex-none text-xs text-muted-foreground">
            {count === 0 ? "Nothing planned" : `${count} ${count === 1 ? "meal" : "meals"} planned`}
          </span>
        </div>

        {slots.length === 0 && <NoMealTypes />}
        {slots.map((slot) => (
          <section key={slot.key} aria-label={slot.label} className="flex flex-col gap-1.5">
            <h3 className="text-xs font-medium text-muted-foreground">{slot.label}</h3>
            {slot.meals.map((meal) => (
              <MealItem key={meal.uid} meal={meal} loading={openingUid === meal.uid} onOpen={onOpen} />
            ))}
            {slot.meals.length === 0 && (
              <Button
                variant="outline"
                size="lg"
                className="justify-start border-dashed px-3 font-normal text-muted-foreground"
                onClick={() => onPlan(slot.label)}
              >
                <Plus data-icon="inline-start" />
                Plan {slot.label.toLowerCase()}
              </Button>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

function MealItem({ meal, loading, onOpen }: { meal: Meal; loading: boolean; onOpen: (meal: Meal) => void }) {
  if (meal.recipeUid === null) {
    return (
      <Item variant="outline" size="xs">
        <ItemContent>
          <ItemTitle className="line-clamp-none wrap-anywhere">{meal.name}</ItemTitle>
        </ItemContent>
      </Item>
    );
  }

  return (
    <Item
      variant="outline"
      size="xs"
      className="flex-nowrap text-left enabled:hover:bg-muted enabled:active:bg-muted pointer-coarse:min-h-11"
      render={<button type="button" disabled={loading} aria-busy={loading} onClick={() => onOpen(meal)} />}
    >
      <ItemContent>
        <ItemTitle>{meal.name}</ItemTitle>
      </ItemContent>
      <ItemActions>
        {loading ? <Spinner /> : <ChevronRight aria-hidden className="size-4 text-muted-foreground" />}
      </ItemActions>
    </Item>
  );
}

/** Replaces the meals when the server's list of meal types is empty. */
export function NoMealTypes() {
  return (
    <StatusScreen
      icon={CalendarDays}
      title="No meal types yet"
      description="Plan a meal with your assistant and the slots appear here."
    />
  );
}

/**
 * Lets the user drag the pane sideways with one finger. Calls `onSwipe` if the drag is long or fast
 * enough when the user lifts the finger. `dragX` is the pane's offset in pixels, or null when the
 * user isn't dragging it.
 */
function useDaySwipe(onSwipe: (direction: -1 | 1) => void) {
  const [dragX, setDragX] = useState<number | null>(null);
  const [gesture] = useState(() =>
    createSwipeRecognizer({
      axis: "auto",
      direction: "both",
      resist: (dx) => dx * 0.55,
      armPx: 56,
      flick: { px: 0, velocityPxMs: 0.35 },
    }),
  );

  function cancel(): void {
    gesture.cancel();
    setDragX(null);
  }

  return {
    dragX,
    handlers: {
      onTouchStart: ({ touches, timeStamp }: TouchEvent) => {
        const touch = touches[0];
        // A second finger means that the user is zooming.
        if (touch === undefined || touches.length > 1) cancel();
        else gesture.start(touch.clientX, touch.clientY, timeStamp);
      },
      onTouchMove: ({ touches, timeStamp }: TouchEvent) => {
        const touch = touches[0];
        if (touch === undefined) return;
        // If the second finger touches the page outside the pane, the pane's `onTouchStart` doesn't
        // run, so check for a second finger here too.
        if (touches.length > 1) {
          cancel();
          return;
        }
        gesture.move(touch.clientX, touch.clientY, timeStamp);
        if (gesture.engaged) setDragX(gesture.dx);
      },
      onTouchEnd: ({ timeStamp }: TouchEvent) => {
        const { committed, dx } = gesture.release(timeStamp);
        setDragX(null);
        if (committed) onSwipe(dx < 0 ? 1 : -1);
      },
      onTouchCancel: cancel,
    },
  };
}
