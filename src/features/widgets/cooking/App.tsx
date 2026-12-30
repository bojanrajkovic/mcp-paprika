import type { App } from "@modelcontextprotocol/ext-apps";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, CookingPot } from "lucide-react";
import { useState } from "react";
import { flushSync } from "react-dom";

import type { ReceivedResult } from "../shared/host-bridge.js";
import type { Marks, Recipe } from "./model.js";

import { askAssistant } from "../shared/ask-assistant.js";
import { callTool, errorText } from "../shared/host-bridge.js";
import { usePhoto } from "../shared/queries.js";
import { showError } from "../shared/show-toast.js";
import { LoadingScreen, StatusScreen } from "../shared/StatusScreen.js";
import { useHostConnection } from "../shared/use-host-connection.js";
import { viewTransition } from "../shared/view-transition.js";
import { WidgetShell } from "../shared/WidgetShell.js";
import { DoneScreen } from "./DoneScreen.js";
import { StepChips } from "./IngredientChips.js";
import { doneScreen, parseMealTypes, parseRecipe, producerOf, screenOf, selectedMealType, stepsIn } from "./model.js";
import { PrepScreen } from "./PrepScreen.js";
import { Review } from "./Review.js";
import "./cooking.css";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type View =
  | { readonly phase: "loading" }
  | { readonly phase: "error"; readonly message: string | null }
  /** `resultId` is the React `key`, so React mounts a new view, on the Review tab, for each recipe. */
  | { readonly phase: "ready"; readonly recipe: Recipe; readonly resultId: number };

/** The built-in meal types, shown until the user's own list loads. */
const BUILT_IN_MEAL_TYPES = ["Breakfast", "Lunch", "Dinner", "Snacks"];

export function CookingApp({ app }: { app: App }) {
  const [view, setView] = useState<View>({ phase: "loading" });

  function receive(result: ReceivedResult): void {
    const recipe = parseRecipe(result.structuredContent);
    setView((current) => {
      if (recipe !== null) {
        return { phase: "ready", recipe, resultId: current.phase === "ready" ? current.resultId + 1 : 0 };
      }
      // If a later result isn't a recipe, the current recipe stays on screen.
      return current.phase === "ready" ? current : { phase: "error", message: errorText(result) };
    });
  }

  const host = useHostConnection(app, receive);

  return (
    <WidgetShell host={host}>
      {view.phase === "loading" && <LoadingScreen label="Loading the recipe…" />}
      {view.phase === "error" && (
        <StatusScreen
          icon={CookingPot}
          title="Couldn’t open the cooking view"
          description={view.message ?? "Ask to cook a recipe, and its steps appear here."}
        />
      )}
      {view.phase === "ready" && <Cooking key={view.resultId} app={app} recipe={view.recipe} />}
    </WidgetShell>
  );
}

interface Place {
  readonly tab: "review" | "cook";
  /** The Cook tab's screen, numbered as `doneScreen` describes. It stays the same while the Review tab is open. */
  readonly screen: number;
}

function Cooking({ app, recipe }: { app: App; recipe: Recipe }) {
  const [{ tab, screen }, setPlace] = useState<Place>({ tab: "review", screen: 0 });
  const [note, setNote] = useState<string | null>(null);
  const [chosenMealType, setChosenMealType] = useState<string | null>(null);
  const marks = useMarks();
  const client = useQueryClient();
  const photo = usePhoto(app, recipe.photoResourceUri, 600);

  const { data: mealTypes = BUILT_IN_MEAL_TYPES } = useQuery({
    queryKey: ["meal-types"],
    queryFn: async () => {
      const result = await callTool(app, "list_meal_types", {});
      return parseMealTypes(result.structuredContent) ?? Promise.reject(new Error("Couldn't read the meal types"));
    },
  });
  const mealType = selectedMealType(mealTypes, chosenMealType);

  const log = useMutation({
    mutationFn: async () => {
      const result = await callTool(app, "log_cooked_meal", {
        recipe_uid: recipe.recipe_uid,
        type: { name: mealType },
      });
      return result.isError ? Promise.reject(new Error("Couldn't log the meal")) : result;
    },
    onError: () => showError("Couldn’t log that — try again."),
  });

  function logToday(): void {
    // React disables the button on the next render. A second tap before that render would log the
    // meal twice.
    if (client.isMutating() === 0) log.mutate();
  }

  const steps = stepsIn(recipe, "cook");
  const done = doneScreen(recipe);
  const step = steps[screen - 1];

  function go(direction: "forward" | "back", update: (current: Place) => Place): void {
    viewTransition(() => flushSync(() => setPlace(update)), ["cookDirection", direction]);
  }

  const showTab = (next: Place["tab"]): void =>
    go(next === "cook" ? "forward" : "back", (current) => ({ ...current, tab: next }));

  const showScreen = (direction: "forward" | "back", next: number): void =>
    go(direction, (current) => ({ ...current, screen: next }));

  /**
   * Goes to the next or previous screen, and stops at the prep and done screens. Two quick taps move
   * two screens.
   */
  const turn = (delta: -1 | 1): void =>
    go(delta === 1 ? "forward" : "back", (current) => ({
      ...current,
      screen: Math.min(done, Math.max(0, current.screen + delta)),
    }));

  function jumpToProducer(name: string): void {
    const producer = producerOf(recipe, name);
    if (producer !== undefined) showScreen("back", screenOf(recipe, producer));
  }

  async function sendNote(): Promise<void> {
    if (note === null || note.trim() === "") return;
    setNote(null);
    const sent = await askAssistant(
      app,
      `Re-anchor the cooking steps for ${recipe.name} differently: ${note.trim()}`,
      "Asked the assistant to re-anchor the steps.",
    );
    // Open the form again with the user's text, unless the user has already opened it.
    if (!sent) setNote((current) => current ?? note);
  }

  function logOtherDay(): void {
    void askAssistant(
      app,
      `I cooked ${recipe.name}. Log it as ${mealType.toLowerCase()} for a different day — ask me which day, then log it.`,
      "Asked the assistant to log it for another day.",
    );
  }

  const meta = [recipe.servings && `${recipe.servings} servings`, recipe.totalTime].filter(Boolean).join(" · ");

  return (
    <Tabs value={tab} onValueChange={showTab} className="min-h-0 flex-1 gap-0">
      <header className="flex flex-none items-center justify-between gap-3 border-b px-4 pt-[calc(14px+env(safe-area-inset-top))] pb-3">
        <div className="flex min-w-0 items-center gap-3">
          {photo !== null && <img src={photo} alt="" className="size-10 flex-none rounded-lg object-cover" />}
          <div className="min-w-0">
            <h1 className="line-clamp-2 text-lg leading-tight font-semibold wrap-anywhere">{recipe.name}</h1>
            {meta && <p className="text-sm text-muted-foreground tabular-nums">{meta}</p>}
          </div>
        </div>
        <TabsList className="flex-none">
          <TabsTrigger value="review" className="px-3 text-muted-foreground">
            Review
          </TabsTrigger>
          <TabsTrigger value="cook" className="px-3 text-muted-foreground">
            Cook
          </TabsTrigger>
        </TabsList>
      </header>

      {/* Both tabs share one panel. With two panels, the old and new bodies could be in the page at
          once with the same `view-transition-name`, and the browser would skip the transition. */}
      <TabsContent value={tab} className="flex min-h-0 flex-col text-base">
        {tab === "cook" && screen < done && (
          <div className="flex flex-none flex-col gap-2 px-4 pt-4 pb-2 [view-transition-name:cook-progress]">
            <CookProgress value={screen + 1} max={done} />
            <div aria-live="polite" className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
              <p>{step === undefined ? "Prep · gather & measure" : `Step ${screen} of ${steps.length}`}</p>
              {step?.group && <Badge variant="secondary">{step.group}</Badge>}
            </div>
          </div>
        )}

        <div
          key={`${tab} ${screen}`}
          className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto [view-transition-name:cook-body]"
        >
          {tab === "review" && (
            <Review recipe={recipe} marks={marks} note={note} onNoteChange={setNote} onSend={() => void sendNote()} />
          )}
          {tab === "cook" && screen === 0 && <PrepScreen recipe={recipe} marks={marks} />}
          {tab === "cook" && step !== undefined && (
            <div className="flex flex-col gap-4 px-4 pt-2 pb-6">
              <p className="text-xl leading-normal wrap-anywhere">{step.text}</p>
              <StepChips
                step={step}
                ingredients={recipe.ingredients}
                isCrossedOut={(ref) => marks.has(`used ${step.index} ${ref}`)}
                onToggle={(ref) => marks.toggle(`used ${step.index} ${ref}`)}
                onJump={jumpToProducer}
              />
            </div>
          )}
          {tab === "cook" && screen === done && (
            <DoneScreen
              name={recipe.name}
              photo={photo}
              log={log.isPending ? "saving" : log.isSuccess ? "saved" : "idle"}
              mealTypes={mealTypes}
              mealType={mealType}
              onMealTypeChange={setChosenMealType}
              onLogToday={logToday}
              onLogOtherDay={logOtherDay}
              onBackToSteps={() => showScreen("back", done - 1)}
              onReview={() => showTab("review")}
            />
          )}
        </div>

        {(tab === "review" || screen < done) && (
          <footer className="flex flex-none gap-2 border-t bg-background px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] [view-transition-name:cook-footer]">
            {tab === "cook" && screen > 0 && (
              <Button variant="outline" size="lg" className="flex-1" onClick={() => turn(-1)}>
                <ChevronLeft aria-hidden data-icon="inline-start" />
                {screen === 1 ? "Prep" : "Previous"}
              </Button>
            )}
            <Button
              size="lg"
              className="flex-1"
              onClick={() => {
                if (tab === "review") go("forward", () => ({ tab: "cook", screen: 0 }));
                else if (screen === 0) showScreen("forward", 1);
                else turn(1);
              }}
            >
              {tab === "review" || screen === 0 ? "Start cooking" : screen === steps.length ? "Finish" : "Next"}
              <ChevronRight aria-hidden data-icon="inline-end" />
            </Button>
          </footer>
        )}
      </TabsContent>
    </Tabs>
  );
}

function useMarks(): Marks {
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());

  return {
    has: (key) => marked.has(key),
    toggle: (key) =>
      setMarked((current) => {
        const next = new Set(current);
        if (!next.delete(key)) next.add(key);
        return next;
      }),
  };
}

/** Shows how far the user is through the screens. A sheen plays across the bar once when it's full. */
function CookProgress({ value, max }: { value: number; max: number }) {
  return (
    <div className="relative overflow-hidden rounded-full">
      <Progress aria-label="Cooking progress" value={value} max={max} />
      {value === max && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 animate-[sheen_0.7s_ease-out_0.3s_both] bg-linear-105 from-transparent from-30% via-white/60 to-transparent to-70%"
        />
      )}
    </div>
  );
}
