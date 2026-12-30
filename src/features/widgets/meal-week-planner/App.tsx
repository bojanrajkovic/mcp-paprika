import type { App } from "@modelcontextprotocol/ext-apps";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarX, Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import type { ReceivedResult } from "../shared/host-bridge.js";
import type { Host } from "../shared/use-host-connection.js";
import type { Meal, Week } from "./model.js";

import { askAssistant } from "../shared/ask-assistant.js";
import { BrandMark } from "../shared/BrandMark.js";
import { callTool, errorText } from "../shared/host-bridge.js";
import { RecipeDetail } from "../shared/RecipeDetail.js";
import { showError } from "../shared/show-toast.js";
import { LoadingScreen, StatusScreen } from "../shared/StatusScreen.js";
import { useHostConnection } from "../shared/use-host-connection.js";
import { useRecipeReader } from "../shared/use-recipe-reader.js";
import { WidgetShell } from "../shared/WidgetShell.js";
import { DayPane } from "./DayPane.js";
import { DayStrip } from "./DayStrip.js";
import {
  addDays,
  canTurnWeek,
  longDate,
  mealBands,
  mondayOf,
  parseWeek,
  toLocalDate,
  weekDays,
  weekLabel,
} from "./model.js";
import { WeekBoard } from "./WeekBoard.js";
import "./planner.css";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";

type View =
  | { readonly phase: "loading" }
  | { readonly phase: "error"; readonly message: string | null }
  /**
   * `resultId` is the planner's React `key`, so each new result mounts a new planner that opens on
   * that result's week.
   */
  | { readonly phase: "ready"; readonly first: Week; readonly resultId: number };

const WEEKS = ["week"];

/** Returns the query options for reading a whole week from the server. */
const weekQuery = (app: App, weekStart: string) =>
  queryOptions({
    queryKey: [...WEEKS, weekStart],
    queryFn: async (): Promise<Week> => {
      const result = await callTool(app, "read_meal_plan", { startDate: weekStart, days: 7 });
      const week = result.isError ? null : parseWeek(result.structuredContent);
      // If the query rejects, TanStack Query keeps the week that's already cached.
      return week?.weekStart === weekStart ? week : Promise.reject(new Error(`Couldn't read the week of ${weekStart}`));
    },
    // When the user goes back to a cached week, the planner reads that week again unless it loaded
    // in the last 5 seconds.
    staleTime: 5000,
  });

export function MealWeekPlannerApp({ app }: { app: App }) {
  const [view, setView] = useState<View>({ phase: "loading" });
  const client = useQueryClient();

  function receive(result: ReceivedResult): void {
    const first = parseWeek(result.structuredContent);
    if (first === null) {
      // If a later result isn't a week, the current week stays on screen.
      setView((current) => (current.phase === "loading" ? { phase: "error", message: errorText(result) } : current));
      return;
    }

    // The assistant may have changed any week, so read them all again.
    client.removeQueries({ queryKey: WEEKS });
    setView((current) => ({
      phase: "ready",
      first,
      resultId: current.phase === "ready" ? current.resultId + 1 : 0,
    }));
  }

  const host = useHostConnection(app, receive);

  return (
    <WidgetShell host={host}>
      {view.phase === "loading" && <LoadingScreen label="Loading your week…" />}
      {view.phase === "error" && (
        <StatusScreen icon={CalendarX} title="Couldn’t load your meal plan" description={view.message} />
      )}
      {view.phase === "ready" && <Planner key={view.resultId} host={host} first={view.first} />}
    </WidgetShell>
  );
}

/**
 * How long the planner ignores a second tap on the same slot, in milliseconds. Without the delay, a
 * double tap would send the assistant two requests.
 */
const REPEAT_PLAN_MS = 1500;

interface PlannerProps {
  readonly host: Host;
  /**
   * The week that the host sent. Some of its days can be missing, because the assistant chooses the
   * first day and the number of days. The planner shows this week until it has read the whole week.
   */
  readonly first: Week;
}

/** Returns the user's current date, and updates it when the user comes back to the page. */
const useToday = (): string =>
  useSyncExternalStore(
    (onChange) => {
      document.addEventListener("visibilitychange", onChange);
      return () => document.removeEventListener("visibilitychange", onChange);
    },
    () => toLocalDate(new Date()),
  );

function Planner({ host: { app }, first }: PlannerProps) {
  const today = useToday();
  const client = useQueryClient();
  const reader = useRecipeReader(app);
  // `date` is the selected day, and it also determines which week is on screen. `direction` is the
  // side that the new day or week slides in from.
  const [{ date, direction }, setDay] = useState<{ readonly date: string; readonly direction: -1 | 0 | 1 }>(() => ({
    date: first.weekStart === mondayOf(today) ? today : first.weekStart,
    direction: 0,
  }));
  const [celebrated, setCelebrated] = useState<readonly string[]>([]);
  const lastPlan = useRef({ slot: "", at: 0 });

  const weekStart = mondayOf(date);
  const { data, isError, isFetching } = useQuery(weekQuery(app, weekStart));
  // The planner moves to a week only after it's cached, so `data` is undefined only for the first
  // week.
  const loaded = data !== undefined;
  const week = data ?? first;

  const loadWeek = useMutation({ mutationFn: (target: string) => client.fetchQuery(weekQuery(app, target)) });
  const busy = loadWeek.isPending || (!loaded && isFetching);

  // Load the weeks on either side, so that the user doesn't wait for them.
  useEffect(() => {
    if (!loaded) return;
    for (const delta of [-1, 1] as const) {
      if (canTurnWeek(weekStart, delta, today)) {
        void client.prefetchQuery({ ...weekQuery(app, addDays(weekStart, delta * 7)), staleTime: Infinity });
      }
    }
  }, [app, client, loaded, today, weekStart]);

  const readFailed = isError && !isFetching;
  useEffect(() => {
    if (!readFailed) return;
    showError(
      loaded
        ? "Couldn’t refresh this week. The meals shown may be out of date."
        : "Couldn’t load the whole week. Some days that look empty may have meals.",
    );
  }, [readFailed, loaded]);

  function selectDay(next: string): void {
    reader.reset();
    setDay({ date: next, direction: next < date ? -1 : 1 });
  }

  const canTurn = (delta: -1 | 1): boolean => !busy && canTurnWeek(weekStart, delta, today);

  /**
   * Goes to the next or previous week, and loads it first if it isn't cached. Selects `target`,
   * unless it's undefined or the user selects another day during the load. In those cases, the
   * selected weekday stays the same.
   */
  function turnWeek(delta: -1 | 1, target?: string): void {
    if (!canTurn(delta)) return;
    reader.reset();

    const show = (): void =>
      setDay((current) => ({
        date: target !== undefined && current.date === date ? target : addDays(current.date, delta * 7),
        direction: delta,
      }));
    const nextWeek = addDays(weekStart, delta * 7);
    if (client.getQueryData(weekQuery(app, nextWeek).queryKey) !== undefined) {
      show();
      return;
    }
    loadWeek.mutate(nextWeek, {
      onSuccess: show,
      onError: () => showError("Couldn’t load that week. Try again."),
    });
  }

  function swipeDay(delta: -1 | 1): void {
    const target = addDays(date, delta);
    if (mondayOf(target) === weekStart) selectDay(target);
    else turnWeek(delta, target);
  }

  function openRecipe(meal: Meal): void {
    if (meal.recipeUid === null) return;
    // The week is hidden while the recipe is open, so its slide animation would play again when the
    // user goes back. Setting `direction` to 0 removes the animation.
    setDay((current) => ({ ...current, direction: 0 }));
    reader.open(meal.uid, meal.recipeUid);
  }

  /** Asks the assistant to plan a meal, because the widget can't choose the recipe. */
  function planMeal(mealType: string, planDate: string): void {
    const slot = `${mealType} ${planDate}`;
    const now = Date.now();
    if (lastPlan.current.slot === slot && now - lastPlan.current.at < REPEAT_PLAN_MS) return;
    lastPlan.current = { slot, at: now };

    const when = planDate === today ? "today" : longDate(planDate);
    void askAssistant(
      app,
      `Help me plan ${mealType.toLowerCase()} for ${when}.`,
      "Asked the assistant to help plan this.",
    );
  }

  const days = weekDays(week, today);
  const bands = mealBands(week);
  const selectedIndex = days.findIndex((day) => day.date === date);
  const slots = bands
    .map(({ key, label, plannable, cells }) => ({ key, label, plannable, meals: cells[selectedIndex] ?? [] }))
    .filter((slot) => slot.plannable || slot.meals.length > 0);

  return (
    <>
      <div className={reader.recipe === null ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
        <header className="flex flex-none items-center justify-between gap-2.5 border-b px-4 pt-[calc(14px+env(safe-area-inset-top))] pb-3">
          <BrandMark title="Meal plan" />
          <PlannedDays
            key={weekStart}
            count={days.filter((day) => day.isPlanned).length}
            celebrated={celebrated.includes(weekStart)}
            onCelebrated={() => setCelebrated((current) => [...current, weekStart])}
          />
        </header>
        <div className="flex flex-none items-center justify-between px-4 py-2.5">
          <h2 className="font-semibold tabular-nums">{weekLabel(weekStart)}</h2>
          <ButtonGroup aria-label="Change week">
            <Button
              variant="outline"
              size="icon"
              aria-label="Previous week"
              disabled={!canTurn(-1)}
              onClick={() => turnWeek(-1)}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="Next week"
              disabled={!canTurn(1)}
              onClick={() => turnWeek(1)}
            >
              <ChevronRight />
            </Button>
          </ButtonGroup>
        </div>
        {/* The planner always renders both layouts, and CSS hides one. */}
        <div className="flex min-h-0 flex-1 flex-col sm:hidden">
          <DayStrip days={days} selected={date} onSelect={selectDay} />
          <DayPane
            date={date}
            title={date === today ? "Today" : longDate(date)}
            slots={slots}
            direction={direction}
            busy={busy}
            openingUid={reader.openingKey}
            onOpen={openRecipe}
            onPlan={(mealType) => planMeal(mealType, date)}
            onSwipe={swipeDay}
          />
        </div>
        <div className="hidden min-h-0 flex-1 flex-col sm:flex">
          <WeekBoard
            weekStart={weekStart}
            days={days}
            bands={bands}
            direction={direction}
            busy={busy}
            openingUid={reader.openingKey}
            onOpen={openRecipe}
            onPlan={planMeal}
          />
        </div>
      </div>
      {reader.recipe !== null && (
        <RecipeDetail app={app} recipe={reader.recipe} onBack={reader.close} backLabel="Back to the week" />
      )}
    </>
  );
}

interface PlannedDaysProps {
  readonly count: number;
  readonly celebrated: boolean;
  /** Called when the animation for a full week ends. */
  readonly onCelebrated: () => void;
}

/**
 * Shows how many days have a meal. When all seven days have a meal, a sheen animation plays across
 * the text once.
 */
function PlannedDays({ count, celebrated, onCelebrated }: PlannedDaysProps) {
  const full = count === 7;

  return (
    <Badge variant="secondary" className="relative flex-none tabular-nums">
      {full && (
        <Check
          aria-hidden
          className={`text-success ${celebrated ? "" : "animate-in duration-300 fade-in-0 zoom-in-50"}`}
        />
      )}
      {count} of 7 planned
      {full && !celebrated && (
        <span
          aria-hidden
          onAnimationEnd={onCelebrated}
          className="pointer-events-none absolute inset-0 animate-[sheen_0.7s_ease-out_0.3s_both] bg-linear-105 from-transparent from-30% via-brand/50 to-transparent to-70%"
        />
      )}
    </Badge>
  );
}
