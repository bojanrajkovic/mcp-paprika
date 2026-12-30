import { cn } from "cn";

import type { Day } from "./model.js";

import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

interface DayStripProps {
  readonly days: readonly Day[];
  readonly selected: string;
  readonly onSelect: (date: string) => void;
}

/** Shows a button for each day of the week. A dot marks each day that has a meal. */
export function DayStrip({ days, selected, onSelect }: DayStripProps) {
  return (
    <div className="flex-none px-4">
      <ToggleGroup
        aria-label="Day"
        spacing={0.5}
        className="w-full bg-muted p-1"
        value={[selected]}
        onValueChange={([date]) => {
          // When the user clicks the selected day, `ToggleGroup` passes an empty array. Ignore it,
          // so that the day stays selected.
          if (date !== undefined) onSelect(date);
        }}
      >
        {days.map((day) => (
          <ToggleGroupItem
            key={day.date}
            value={day.date}
            aria-label={day.longDate}
            aria-current={day.isToday ? "date" : undefined}
            // Seven 44px buttons don't fit on a small phone, so the buttons share the row's width.
            className={cn(
              "h-auto min-w-0! flex-1 flex-col gap-0 rounded-md px-0.5 py-1.5 text-foreground aria-pressed:bg-background aria-pressed:shadow-sm dark:aria-pressed:bg-input",
              day.isToday && "text-primary hover:text-primary",
            )}
          >
            <span className={cn("text-xs", !day.isToday && "text-muted-foreground")}>{day.weekday}</span>
            <span className="text-base font-semibold tabular-nums">{day.dayOfMonth}</span>
            <span className={cn("mt-0.5 size-1 rounded-full", day.isPlanned && "bg-primary")} />
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}
