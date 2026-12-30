import type { App } from "@modelcontextprotocol/ext-apps";
import { CalendarPlus, ChevronRight, ClipboardList, UtensilsCrossed } from "lucide-react";
import { Fragment, useState } from "react";

import type { ReceivedResult } from "../shared/host-bridge.js";
import type { Host } from "../shared/use-host-connection.js";
import type { Menu, MenuItem } from "./model.js";

import { askAssistant } from "../shared/ask-assistant.js";
import { errorText } from "../shared/host-bridge.js";
import { RatingDots } from "../shared/RatingDots.js";
import { relevantTime } from "../shared/recipe-time.js";
import { RecipeDetail } from "../shared/RecipeDetail.js";
import { RecipeThumb } from "../shared/RecipeThumb.js";
import { LoadingScreen, StatusScreen } from "../shared/StatusScreen.js";
import { nameTile } from "../shared/tile.js";
import { useHostConnection } from "../shared/use-host-connection.js";
import { useRecipeReader } from "../shared/use-recipe-reader.js";
import { WidgetShell } from "../shared/WidgetShell.js";
import { daySpan, menuSections, parseMenu } from "./model.js";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

type View =
  | { readonly phase: "loading" }
  | { readonly phase: "error"; readonly message: string | null }
  /** `resultId` is the menu's React `key`, so each new result starts at the top. */
  | { readonly phase: "ready"; readonly menu: Menu; readonly resultId: number };

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export function MenuApp({ app }: { app: App }) {
  const [view, setView] = useState<View>({ phase: "loading" });
  const reader = useRecipeReader(app);

  function receive(result: ReceivedResult): void {
    const menu = parseMenu(result.structuredContent);
    if (menu !== null) {
      setView((current) => ({
        phase: "ready",
        menu,
        resultId: current.phase === "ready" ? current.resultId + 1 : 0,
      }));
      reader.reset();
    } else {
      // If a later result isn't a menu, the current menu stays on screen.
      setView((current) => (current.phase === "loading" ? { phase: "error", message: errorText(result) } : current));
    }
  }

  const host = useHostConnection(app, receive);

  return (
    <WidgetShell host={host}>
      {view.phase === "loading" && <LoadingScreen label="Loading menu…" />}
      {view.phase === "error" && (
        <StatusScreen icon={ClipboardList} title="Couldn’t load menu" description={view.message} />
      )}
      {view.phase === "ready" && reader.recipe !== null && (
        <RecipeDetail app={app} recipe={reader.recipe} onBack={reader.close} backLabel="Back to menu" />
      )}
      {view.phase === "ready" && (
        // The menu stays mounted but hidden while a recipe is open, so its scroll position doesn't change.
        <div key={view.resultId} className={reader.recipe === null ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
          <MenuHeader menu={view.menu} dark={host.dark} />
          {view.menu.items.length === 0 ? (
            <StatusScreen
              icon={UtensilsCrossed}
              title="Nothing on this menu yet"
              description="Dishes land here day by day. Ask your assistant to add some — “put eggs Benedict on day 1” — or let it plan the whole menu."
            >
              <Button
                variant="outline"
                aria-label="Ask the assistant to suggest dishes for this menu"
                onClick={() =>
                  void askAssistant(
                    app,
                    `Suggest dishes to fill out my “${view.menu.name}” menu.`,
                    "Asked the assistant to plan this menu.",
                  )
                }
              >
                Plan this menu…
              </Button>
            </StatusScreen>
          ) : (
            <>
              <MenuDays host={host} menu={view.menu} openingKey={reader.openingKey} onOpen={reader.open} />
              <footer className="flex flex-none justify-center border-t px-4 pt-2.5 pb-[calc(10px+env(safe-area-inset-bottom))]">
                {/* The button asks the assistant to schedule the menu, because the user has to choose a start
                    date. A button that scheduled the menu itself could also add every meal twice. */}
                <Button
                  aria-label="Schedule this menu onto the planner"
                  onClick={() =>
                    void askAssistant(
                      app,
                      `Schedule the “${view.menu.name}” menu onto my meal plan — help me pick a start date.`,
                      "Asked the assistant to schedule this menu.",
                    )
                  }
                >
                  <CalendarPlus data-icon="inline-start" />
                  Schedule this menu…
                </Button>
              </footer>
            </>
          )}
        </div>
      )}
    </WidgetShell>
  );
}

function MenuHeader({ menu, dark }: { menu: Menu; dark: boolean }) {
  return (
    <header className="flex flex-none items-start gap-3 border-b px-4 pt-[calc(14px+env(safe-area-inset-top))] pb-3">
      <div aria-hidden className="size-12 flex-none rounded-lg" style={{ background: nameTile(menu.name, dark) }} />
      <div className="min-w-0 flex-1">
        <h2 className="text-xl leading-tight font-[650] tracking-[-0.01em] text-balance">{menu.name}</h2>
        <p className="mt-0.5 font-ui text-sm text-muted-foreground tabular-nums">
          {count(daySpan(menu), "day", "days")} · {count(menu.items.length, "dish", "dishes")}
        </p>
        {menu.notes !== "" && <p className="mt-1 text-sm text-faint italic">{menu.notes}</p>}
      </div>
    </header>
  );
}

interface MenuDaysProps {
  readonly host: Host;
  readonly menu: Menu;
  readonly openingKey: string | null;
  readonly onOpen: (rowKey: string, recipeUid: string) => void;
}

function MenuDays({ host, menu, openingKey, onOpen }: MenuDaysProps) {
  const days = daySpan(menu);

  return (
    <div className="min-h-0 flex-1 scrollbar-none overflow-y-auto pb-1">
      {menuSections(menu).map(({ from, to, items }) => (
        <Fragment key={from}>
          {days > 1 && (
            <h3 className="px-4 pt-3.5 pb-1 font-[650] tracking-[-0.01em]">
              {from === to ? `Day ${from}` : `Days ${from}–${to}`}{" "}
              <span className="font-normal text-faint">of {days}</span>
            </h3>
          )}
          {items.length === 0 && <p className="px-4 pt-0.5 pb-2 text-sm text-faint italic">No meals planned</p>}
          {items.map((item) => (
            <MenuRow key={item.uid} host={host} item={item} openingKey={openingKey} onOpen={onOpen} />
          ))}
        </Fragment>
      ))}
    </div>
  );
}

interface MenuRowProps {
  readonly host: Host;
  readonly item: MenuItem;
  readonly openingKey: string | null;
  readonly onOpen: (rowKey: string, recipeUid: string) => void;
}

function MenuRow({ host, item, openingKey, onOpen }: MenuRowProps) {
  const { recipe, recipeUid } = item;
  if (recipeUid === null) {
    return (
      <div className="flex items-baseline gap-2 px-4 py-2">
        <MealType name={item.typeName} />
        <span className="min-w-0 truncate text-muted-foreground">{item.name}</span>
      </div>
    );
  }

  const time = recipe === null ? null : relevantTime(recipe);
  return (
    <button
      type="button"
      className="flex w-full items-center gap-3 px-4 py-2 text-left transition-colors enabled:hover:bg-muted focus-visible:-outline-offset-2 enabled:active:bg-muted"
      disabled={openingKey !== null}
      aria-label={`Open ${item.name}`}
      onClick={() => onOpen(item.uid, recipeUid)}
    >
      {recipe !== null && <RecipeThumb host={host} photoResourceUri={recipe.photoResourceUri} name={item.name} />}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{item.name}</span>
        <span className="flex items-center gap-1.5">
          <MealType name={item.typeName} />
          {time !== null && <span className="text-xs text-faint">{time}</span>}
          {recipe !== null && <RatingDots rating={recipe.rating} />}
        </span>
      </span>
      {openingKey === item.uid ? (
        <Spinner className="text-primary" />
      ) : (
        <ChevronRight aria-hidden className="size-4 text-faint" />
      )}
    </button>
  );
}

function MealType({ name }: { name: string | null }) {
  if (name === null) return null;
  return <span className="flex-none font-ui text-xs font-medium text-muted-foreground">{name}</span>;
}
