import type { App } from "@modelcontextprotocol/ext-apps";
import { ChevronLeft } from "lucide-react";

import type { RecipeDetailData } from "./recipe-detail.js";

import { usePhoto } from "./queries.js";
import { servingsText } from "./servings.js";
import { Button } from "@/components/ui/button";

const HERO_WIDTH_PX = 1024;

const lines = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");

interface RecipeDetailProps {
  readonly app: App;
  readonly recipe: RecipeDetailData;
  readonly onBack: () => void;
  /** The Back button's accessible name, which says where it goes. */
  readonly backLabel: string;
  /**
   * The `view-transition-name` of the title in the list row. The browser animates the title into
   * the heading.
   */
  readonly titleTransitionName?: string;
}

/** Shows a read-only recipe in place of the widget's list. */
export function RecipeDetail({ app, recipe, onBack, backLabel, titleTransitionName }: RecipeDetailProps) {
  const hero = usePhoto(app, recipe.photoResourceUri, HERO_WIDTH_PX);
  const ingredients = lines(recipe.ingredients);
  const directions = lines(recipe.directions);
  const meta = [servingsText(recipe.servings), recipe.totalTime].filter((value) => value !== null).join(" · ");

  return (
    <>
      <header className="flex-none px-4 pt-[calc(12px+env(safe-area-inset-top))] pb-2">
        <Button variant="outline" onClick={onBack} aria-label={backLabel}>
          <ChevronLeft data-icon="inline-start" />
          Back
        </Button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-1 pb-[calc(20px+env(safe-area-inset-bottom))]">
        <div className="max-w-160">
          {hero !== null && (
            <img
              src={hero}
              alt={`Photo of ${recipe.name}`}
              className="mt-1.5 mb-2.5 block max-h-55 w-full rounded-lg object-cover"
            />
          )}
          <h2
            className="mt-1.5 mb-0.5 text-xl leading-tight font-[650] tracking-[-0.01em]"
            style={{ viewTransitionName: titleTransitionName }}
          >
            {recipe.name}
          </h2>
          {meta !== "" && <p className="text-sm text-muted-foreground">{meta}</p>}

          {ingredients.length > 0 && (
            <section className="mt-4.5">
              <SectionHeading>Ingredients</SectionHeading>
              <ul>
                {ingredients.map((line, i) => (
                  <li
                    key={i}
                    className="relative py-1 pl-4 before:absolute before:top-3 before:left-0.5 before:size-1 before:rounded-full before:bg-primary"
                  >
                    {line}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {directions.length > 0 && (
            <section className="mt-4.5">
              <SectionHeading>Directions</SectionHeading>
              {/* The directions are paragraphs because many Paprika recipes already number their steps. */}
              <div className="space-y-2.5">
                {directions.map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
              </div>
            </section>
          )}

          {ingredients.length === 0 && directions.length === 0 && (
            <p className="mt-4.5 text-sm text-faint">No ingredients or directions recorded for this recipe.</p>
          )}
        </div>
      </div>
    </>
  );
}

function SectionHeading({ children }: { children: string }) {
  return <h3 className="mb-2 text-xs font-[650] tracking-[0.04em] text-muted-foreground uppercase">{children}</h3>;
}
