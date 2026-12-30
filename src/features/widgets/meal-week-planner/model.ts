import type { MealRow, MealTypeRef, MealWeekStructured } from "../shared/server-types.js";

export type Meal = Pick<MealRow, "uid" | "name" | "recipeUid" | "date" | "typeUid">;

export interface Week {
  /** The week's Monday. */
  readonly weekStart: string;
  readonly meals: readonly Meal[];
  /** Every meal type, in display order. */
  readonly mealTypes: readonly MealTypeRef[];
}

/** How many weeks the user can go before or after the current one. */
const MAX_WEEKS_AWAY = 4;

// Dates are `yyyy-MM-dd` strings, like the dates from `read_meal_plan`. All date math is in UTC.
const parseDate = (date: string): Date => new Date(`${date}T00:00:00Z`);

export const toDate = (time: Date): string => time.toISOString().slice(0, 10);

/** Returns the date in the user's time zone. The UTC date is a day ahead during the evening in the US. */
export const toLocalDate = (time: Date): string =>
  toDate(new Date(Date.UTC(time.getFullYear(), time.getMonth(), time.getDate())));

export function addDays(date: string, days: number): string {
  const time = parseDate(date);
  time.setUTCDate(time.getUTCDate() + days);
  return toDate(time);
}

/** Returns the Monday of the week that `date` is in. */
export const mondayOf = (date: string): string => addDays(date, -((parseDate(date).getUTCDay() + 6) % 7));

/**
 * Returns true if the user can go to the week before (-1) or after (1) `weekStart`. The assistant
 * can open a week that's more than `MAX_WEEKS_AWAY` weeks away. From there, the user can go only
 * toward the current week.
 */
export function canTurnWeek(weekStart: string, delta: -1 | 1, today: string): boolean {
  const days = (parseDate(weekStart).getTime() - parseDate(mondayOf(today)).getTime()) / 86_400_000;
  const weeksAway = days / 7;
  const nextWeeksAway = Math.abs(weeksAway + delta);
  return nextWeeksAway <= MAX_WEEKS_AWAY || nextWeeksAway < Math.abs(weeksAway);
}

const format = (date: string, options: Intl.DateTimeFormatOptions): string =>
  parseDate(date).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });

export const longDate = (date: string): string => format(date, { weekday: "long", month: "long", day: "numeric" });

const shortDate = (date: string): string => format(date, { month: "short", day: "numeric" });

export const weekLabel = (weekStart: string): string => `${shortDate(weekStart)} – ${shortDate(addDays(weekStart, 6))}`;

export interface Day {
  readonly date: string;
  readonly weekday: string;
  readonly dayOfMonth: number;
  readonly longDate: string;
  readonly isToday: boolean;
  readonly isPlanned: boolean;
}

/** Returns the week's seven days, from Monday to Sunday. */
export function weekDays({ weekStart, meals }: Week, today: string): readonly Day[] {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(weekStart, i);
    return {
      date,
      weekday: format(date, { weekday: "short" }),
      dayOfMonth: parseDate(date).getUTCDate(),
      longDate: longDate(date),
      isToday: date === today,
      isPlanned: meals.some((meal) => meal.date === date),
    };
  });
}

export interface Band {
  readonly key: string;
  readonly label: string;
  /**
   * False for the band of meals without a known type, because the user can plan a meal only for a
   * known type.
   */
  readonly plannable: boolean;
  /** The band's meals for each day, from Monday to Sunday. */
  readonly cells: readonly (readonly Meal[])[];
}

/**
 * Groups the week's meals by meal type. Puts meals that have no type, or a type that isn't in
 * `mealTypes`, in a last band called "Meal".
 */
export function mealBands({ weekStart, meals, mealTypes }: Week): readonly Band[] {
  const cells = (inBand: (meal: Meal) => boolean) =>
    Array.from({ length: 7 }, (_, i) => {
      const date = addDays(weekStart, i);
      return meals.filter((meal) => meal.date === date && inBand(meal));
    });

  const known = new Set<string | null>(mealTypes.map((type) => type.uid));
  const other = cells((meal) => !known.has(meal.typeUid));
  return [
    ...mealTypes.map((type) => ({
      key: type.uid,
      label: type.name,
      plannable: true,
      cells: cells((meal) => meal.typeUid === type.uid),
    })),
    ...(other.some((cell) => cell.length > 0) ? [{ key: "other", label: "Meal", plannable: false, cells: other }] : []),
  ];
}

/** Parses a `read_meal_plan` result. Returns null for any other payload. */
export function parseWeek(data: Record<string, unknown> | undefined): Week | null {
  const weekStart = data?.["weekStart"];
  if (
    typeof weekStart !== "string" ||
    // Check the weekday first, because `toDate` throws on an invalid date. The weekday of an
    // invalid date is NaN, so this check rejects it.
    parseDate(weekStart).getUTCDay() !== 1 ||
    // JavaScript reads February 30 as March 2.
    toDate(parseDate(weekStart)) !== weekStart ||
    !Array.isArray(data?.["meals"]) ||
    !Array.isArray(data["mealTypes"])
  ) {
    return null;
  }

  // The payload has the expected shape, so use the meals and types as they are.
  const { meals, mealTypes } = data as unknown as MealWeekStructured;
  return { weekStart, meals, mealTypes };
}
