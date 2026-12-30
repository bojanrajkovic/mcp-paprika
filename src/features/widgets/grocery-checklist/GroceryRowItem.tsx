import { cn } from "cn";
import { memo } from "react";

import type { SwipeActionConfig } from "../shared/swipe-action.js";
import type { GroceryRow, GroceryStore } from "./store.js";

import { ItemName } from "../shared/ItemName.js";
import { SwipeReveal } from "../shared/SwipeReveal.js";
import { useSwipe } from "../shared/use-swipe.js";
import { Checkbox } from "@/components/ui/checkbox";
import { Spinner } from "@/components/ui/spinner";

/** Swiping right marks an item as purchased. The row then returns to its place in the list. */
const SWIPE: SwipeActionConfig = {
  axis: "x",
  direction: "right",
  resist: (raw) => Math.max(0, Math.min(120, raw)),
  armPx: 80,
  flick: { px: 40, velocityPxMs: 0.8 },
  commitTransform: "",
};

interface GroceryRowItemProps {
  readonly item: GroceryRow;
  readonly touch: boolean;
  readonly onToggle: GroceryStore["toggle"];
}

export const GroceryRowItem = memo(function GroceryRowItem({ item, touch, onToggle }: GroceryRowItemProps) {
  const { ingredient, quantity, purchased, busy, failed } = item;
  const canSwipe = touch && !purchased;
  const toggle = () => void onToggle(item.uid);
  const swipe = useSwipe<HTMLLabelElement>(SWIPE, { enabled: canSwipe, onCommit: toggle });

  return (
    // The browser skips drawing rows that are scrolled out of view, and assumes that they're 44px tall.
    <li className="relative isolate overflow-hidden [contain-intrinsic-size:auto_44px] [content-visibility:auto]">
      {canSwipe && <SwipeReveal label="Purchased" armed={swipe.armed} className="bg-success text-success-foreground" />}
      <label
        ref={swipe.ref}
        className={cn(
          "relative flex min-h-11 cursor-pointer touch-pan-y touch-pinch-zoom items-center gap-3 bg-background px-4 py-2 transition-colors select-none hover:bg-muted active:bg-muted",
          failed && "animate-flash [--flash:var(--destructive)]",
          swipe.dragging && "shadow-[-12px_0_16px_-10px_oklch(0_0_0/0.22)]",
        )}
      >
        <span className="relative">
          <Checkbox
            checked={purchased}
            onCheckedChange={toggle}
            aria-busy={busy}
            className={cn(
              "size-5 border-foreground/40 data-checked:border-success data-checked:bg-success data-checked:text-success-foreground dark:data-checked:bg-success",
              busy && "*:invisible",
            )}
          />
          {busy && (
            <Spinner
              aria-hidden
              className={cn("absolute inset-0 m-auto size-3.5", purchased ? "text-success-foreground" : "text-success")}
            />
          )}
        </span>
        <span className={cn("min-w-0 flex-1 transition-opacity", purchased && "opacity-38")}>
          <ItemName ingredient={ingredient} quantity={quantity} />
        </span>
      </label>
    </li>
  );
});
