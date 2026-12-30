import { cn } from "cn";
import { Plus } from "lucide-react";

import type { Band, Day, Meal } from "./model.js";

import { NoMealTypes } from "./DayPane.js";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

interface WeekBoardProps {
  readonly weekStart: string;
  readonly days: readonly Day[];
  readonly bands: readonly Band[];
  /** Which side a new week slides in from: -1 for the left, 1 for the right, 0 for no animation. */
  readonly direction: -1 | 0 | 1;
  readonly busy: boolean;
  /** The UID of the meal whose recipe is loading. */
  readonly openingUid: string | null;
  readonly onOpen: (meal: Meal) => void;
  readonly onPlan: (mealType: string, date: string) => void;
}

/** Shows the whole week as a table, with a column for each day and a row for each meal type. */
export function WeekBoard({ weekStart, days, bands, direction, busy, openingUid, onOpen, onPlan }: WeekBoardProps) {
  if (bands.length === 0) return <NoMealTypes />;

  return (
    <div className="min-h-0 flex-1 scrollbar-none overflow-y-auto px-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
      {/* `overflow-hidden` would stop the header row from sticking to the top. */}
      <div className="overflow-clip rounded-lg border">
        <table className="w-full table-fixed border-separate border-spacing-0 text-xs md:text-sm">
          <thead>
            <tr>
              <td className="sticky top-0 z-1 w-17.5 border-b md:w-20 bg-muted" />
              {days.map((day) => (
                <th
                  key={day.date}
                  scope="col"
                  aria-current={day.isToday ? "date" : undefined}
                  className={cn(
                    "sticky top-0 z-1 border-b border-l bg-muted px-1.5 py-1.5 md:px-2 text-left font-medium text-muted-foreground",
                    day.isToday && "text-primary",
                  )}
                >
                  <span className="text-xs">{day.weekday}</span>{" "}
                  <span className={cn("font-semibold tabular-nums", !day.isToday && "text-foreground")}>
                    {day.dayOfMonth}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody
            key={weekStart}
            aria-busy={busy}
            className={cn(
              "transition-opacity [&>tr:last-child>*]:border-b-0",
              direction !== 0 && "animate-in fade-in-0 duration-200 ease-out",
              direction === -1 && "slide-in-from-left-5",
              direction === 1 && "slide-in-from-right-5",
              busy && "opacity-55",
            )}
          >
            {bands.map((band) => (
              <tr key={band.key}>
                <th
                  scope="row"
                  className="border-b px-1.5 py-2.5 text-left md:px-2 align-top text-xs font-medium wrap-anywhere text-muted-foreground"
                >
                  {band.label}
                </th>
                {days.map((day, i) => {
                  const meals = band.cells[i] ?? [];
                  return (
                    <td
                      key={day.date}
                      className={cn("border-b border-l p-0.5 align-top md:p-1", day.isToday && "bg-primary/4")}
                    >
                      <div className="flex flex-col gap-1">
                        {meals.map((meal) => (
                          <BoardMeal
                            key={meal.uid}
                            meal={meal}
                            label={`${meal.name} — ${band.label}, ${day.longDate}`}
                            loading={openingUid === meal.uid}
                            onOpen={onOpen}
                          />
                        ))}
                        {meals.length === 0 && band.plannable && (
                          <Button
                            variant="ghost"
                            aria-label={`Plan ${band.label.toLowerCase()} for ${day.longDate}`}
                            onClick={() => onPlan(band.label, day.date)}
                            className="w-full min-w-0! text-muted-foreground hover:text-primary"
                          >
                            <Plus />
                          </Button>
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface BoardMealProps {
  readonly meal: Meal;
  readonly label: string;
  readonly loading: boolean;
  readonly onOpen: (meal: Meal) => void;
}

/**
 * Shows a meal in a table cell. Only meals with a recipe have a border, because the user can't open
 * the others.
 */
function BoardMeal({ meal, label, loading, onOpen }: BoardMealProps) {
  const name = <span className="line-clamp-3 hyphens-auto wrap-anywhere">{meal.name}</span>;
  const layout = "rounded-md border border-transparent px-1 py-1.5 text-left leading-tight font-medium md:px-1.5";
  if (meal.recipeUid === null) return <span className={layout}>{name}</span>;

  return (
    <button
      type="button"
      aria-label={label}
      disabled={loading}
      aria-busy={loading}
      onClick={() => onOpen(meal)}
      className={cn(
        layout,
        "flex items-center justify-between gap-1 border-border bg-background transition-colors enabled:hover:bg-muted enabled:active:bg-muted pointer-coarse:min-h-11",
      )}
    >
      {name}
      {loading && <Spinner className="size-3 flex-none" />}
    </button>
  );
}
