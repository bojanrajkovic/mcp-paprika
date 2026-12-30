import { useAutoAnimate } from "@formkit/auto-animate/react";
import type { App } from "@modelcontextprotocol/ext-apps";
import { ArrowDownAZ, CookingPot, Image, Search, Star, X } from "lucide-react";
import { useState } from "react";

import type { ReceivedResult } from "../shared/host-bridge.js";
import type { Host } from "../shared/use-host-connection.js";
import type { Browse, Refinement } from "./model.js";

import { BrandMark } from "../shared/BrandMark.js";
import { errorText } from "../shared/host-bridge.js";
import { RecipeDetail } from "../shared/RecipeDetail.js";
import { LoadingScreen, StatusScreen } from "../shared/StatusScreen.js";
import { useHostConnection } from "../shared/use-host-connection.js";
import { type RecipeReader, useRecipeReader } from "../shared/use-recipe-reader.js";
import { WidgetShell } from "../shared/WidgetShell.js";
import { parseBrowse, primaryCategories, refine } from "./model.js";
import { RecipeRow, TITLE_TRANSITION } from "./RecipeRow.js";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

type View =
  | { readonly phase: "loading" }
  | { readonly phase: "error"; readonly message: string | null }
  /** `resultId` is the list's React `key`, so a new result resets the filters and scroll position. */
  | { readonly phase: "ready"; readonly browse: Browse; readonly resultId: number };

export function RecipeBrowserApp({ app }: { app: App }) {
  const [view, setView] = useState<View>({ phase: "loading" });
  // `sort` and `photos` stay the same when a new result arrives. The search and category filters
  // reset.
  const [sort, setSort] = useState<Refinement["sort"]>("name");
  const [photos, setPhotos] = useState(true);
  const reader = useRecipeReader(app);

  function receive(result: ReceivedResult): void {
    const browse = parseBrowse(result.structuredContent);
    if (browse !== null) {
      setView((current) => ({
        phase: "ready",
        browse,
        resultId: current.phase === "ready" ? current.resultId + 1 : 0,
      }));
      reader.reset();
    } else {
      // If a later result isn't a recipe list, the current list stays on screen.
      setView((current) => (current.phase === "loading" ? { phase: "error", message: errorText(result) } : current));
    }
  }

  const host = useHostConnection(app, receive);

  return (
    <WidgetShell host={host}>
      {view.phase === "loading" && <LoadingScreen label="Loading recipes…" />}
      {view.phase === "error" && (
        <StatusScreen icon={CookingPot} title="Couldn’t load recipes" description={view.message} />
      )}
      {view.phase === "ready" && view.browse.recipes.length === 0 && <NoRecipes browse={view.browse} />}
      {view.phase === "ready" && view.browse.recipes.length > 0 && (
        <>
          <RecipeList
            key={view.resultId}
            host={host}
            browse={view.browse}
            reader={reader}
            sort={sort}
            onSortChange={setSort}
            photos={photos}
            onPhotosChange={setPhotos}
          />
          {reader.recipe !== null && (
            <RecipeDetail
              app={app}
              recipe={reader.recipe}
              onBack={reader.close}
              backLabel="Back to recipes"
              titleTransitionName={TITLE_TRANSITION}
            />
          )}
        </>
      )}
    </WidgetShell>
  );
}

function NoRecipes({ browse: { source, query } }: { browse: Browse }) {
  if (source === "list") {
    return (
      <StatusScreen
        icon={CookingPot}
        title="No recipes yet"
        description="Your Paprika recipes appear here. To add one, share a recipe with your assistant and say “save this recipe”."
      />
    );
  }
  if (source === "discover") {
    return (
      <StatusScreen
        icon={Search}
        title="Nothing to suggest"
        description={
          query === null
            ? "No recipes matched. Ask your assistant to try a different search."
            : `No recipes matched “${query}”. Ask for a different dish or ingredient.`
        }
      />
    );
  }
  return (
    <StatusScreen
      icon={Search}
      title={query === null ? "No results" : "Nothing matched"}
      description={
        query === null
          ? "No recipes matched that search. Ask your assistant to try different words."
          : `No recipes matched “${query}”. Ask your assistant to search another way.`
      }
    />
  );
}

function listTitle({ source, query }: Browse): string {
  if (source === "list") return "My recipes";
  if (source === "discover") return "Recipes for you";
  return query === null ? "Search results" : `Results for “${query}”`;
}

/**
 * Returns the message for an empty list. It includes the active filters, so the user knows which
 * one to change.
 */
function noMatchText(category: string | null, search: string): string {
  if (search === "") return `No “${category}” recipes to show.`;
  return category === null ? `Nothing matches “${search}”.` : `Nothing in “${category}” matches “${search}”.`;
}

// A toggle's value can't be empty, so "All" uses `*`, which is unlikely to be a category name.
const ALL = "*";

interface RecipeListProps {
  readonly host: Host;
  readonly browse: Browse;
  readonly reader: RecipeReader;
  readonly sort: Refinement["sort"];
  readonly onSortChange: (sort: Refinement["sort"]) => void;
  readonly photos: boolean;
  readonly onPhotosChange: (photos: boolean) => void;
}

/**
 * Shows the searchable recipe list. The list stays mounted but hidden while a recipe is open, so
 * its scroll position doesn't change.
 */
function RecipeList({ host, browse, reader, sort, onSortChange, photos, onPhotosChange }: RecipeListProps) {
  const { reset: resetReader } = reader;
  const [category, setCategory] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [openUid, setOpenUid] = useState<string | null>(null);

  const [rows, animateRows] = useAutoAnimate<HTMLUListElement>({ duration: 200 });

  const categories = primaryCategories(browse.recipes);
  const shown = refine(browse, { category, search, sort });

  /**
   * Opens the row with this UID, or closes the open row when `uid` is null. Ignores a recipe that's
   * still loading.
   */
  function openRow(uid: string | null): void {
    setOpenUid(uid);
    resetReader();
  }

  function filter(next: { category?: string | null; search?: string }): void {
    // auto-animate measures every row again for each row that a filter removes. That's slow in a
    // big library.
    animateRows(false);
    if (next.category !== undefined) setCategory(next.category);
    if (next.search !== undefined) setSearch(next.search);
    openRow(null);
  }

  return (
    <div className={reader.recipe === null ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
      <header className="flex flex-none items-center justify-between gap-2.5 border-b px-4 pt-[calc(14px+env(safe-area-inset-top))] pb-3">
        <BrandMark title={listTitle(browse)} />
        <Badge variant="secondary" className="tabular-nums">
          {shown.length} {shown.length === 1 ? "recipe" : "recipes"}
        </Badge>
      </header>

      <div className="flex flex-none flex-col gap-2 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <InputGroup>
            <InputGroupAddon>
              <Search aria-hidden />
            </InputGroupAddon>
            <InputGroupInput
              aria-label="Search recipes"
              placeholder="Search recipes…"
              autoComplete="off"
              value={search}
              onChange={(event) => filter({ search: event.currentTarget.value })}
            />
            {search !== "" && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton size="icon-xs" aria-label="Clear search" onClick={() => filter({ search: "" })}>
                  <X />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
          {browse.source === "list" && browse.recipes.length > 1 && (
            <Button
              variant="outline"
              aria-label={sort === "name" ? "Sorted by name. Sort by rating" : "Sorted by rating. Sort by name"}
              onClick={() => {
                animateRows(true);
                onSortChange(sort === "name" ? "rating" : "name");
                openRow(null);
              }}
            >
              {sort === "name" ? <ArrowDownAZ data-icon="inline-start" /> : <Star data-icon="inline-start" />}
              {sort === "name" ? "Name" : "Rating"}
            </Button>
          )}
          <Toggle variant="outline" aria-label="Show photos" pressed={photos} onPressedChange={onPhotosChange}>
            <Image className={photos ? "" : "opacity-50"} />
          </Toggle>
        </div>

        {categories.length > 0 && (
          <ToggleGroup
            aria-label="Category"
            spacing={0.5}
            className="w-full scrollbar-none overflow-x-auto bg-muted p-1"
            value={[category ?? ALL]}
            onValueChange={([value]) => {
              // When the user clicks the selected category, `ToggleGroup` passes an empty array. Ignore
              // it, so that the category stays selected.
              if (value !== undefined) filter({ category: value === ALL ? null : value });
            }}
          >
            {[ALL, ...categories].map((value) => (
              <ToggleGroupItem
                key={value}
                value={value}
                className="grow rounded-md text-muted-foreground focus-visible:ring-inset aria-pressed:bg-background aria-pressed:text-primary aria-pressed:shadow-sm dark:aria-pressed:bg-input"
              >
                {value === ALL ? "All" : value}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
      </div>

      <div className="min-h-0 flex-1 scrollbar-none overflow-y-auto">
        {shown.length === 0 && (
          <StatusScreen icon={Search} title="No matches" description={noMatchText(category, search.trim())}>
            <Button variant="outline" onClick={() => filter({ category: null, search: "" })}>
              Clear filters
            </Button>
          </StatusScreen>
        )}
        <ul
          ref={rows}
          className="grid grid-cols-1 items-start gap-2 px-4 pt-0.5 pb-[calc(16px+env(safe-area-inset-bottom))] sm:grid-cols-2"
        >
          {shown.map((recipe) => (
            <RecipeRow
              key={recipe.uid}
              host={host}
              recipe={recipe}
              photos={photos}
              open={openUid === recipe.uid}
              onOpenChange={openRow}
              loading={reader.openingKey === recipe.uid}
              onRead={reader.open}
            />
          ))}
        </ul>
      </div>
    </div>
  );
}
