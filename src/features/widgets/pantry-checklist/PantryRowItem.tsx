import { cn } from "cn";
import { memo } from "react";

import type { SwipeActionConfig } from "../shared/swipe-action.js";
import type { PantryRow, PantryStore } from "./store.js";

import { ItemName } from "../shared/ItemName.js";
import { SwipeReveal } from "../shared/SwipeReveal.js";
import { useSwipe } from "../shared/use-swipe.js";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/** Swiping left marks an item as out of stock. The row then leaves the list. */
const SWIPE: SwipeActionConfig = {
  axis: "x",
  direction: "left",
  resist: (raw) => Math.max(-120, Math.min(0, raw)),
  armPx: 80,
  flick: { px: 40, velocityPxMs: 0.8 },
  commitTransform: "translateX(-110%)",
};

const FLASH = {
  failed: "animate-flash [--flash:var(--destructive)]",
  restocked: "animate-flash [--flash:var(--success)]",
};

interface PantryRowItemProps {
  readonly item: PantryRow;
  readonly touch: boolean;
  readonly onMarkOut: PantryStore["markOut"];
}

export const PantryRowItem = memo(function PantryRowItem({ item, touch, onMarkOut }: PantryRowItemProps) {
  const { ingredient, quantity, expiry, busy, returned } = item;
  const markOut = () => void onMarkOut(item.uid);
  const swipe = useSwipe<HTMLDivElement>(SWIPE, { enabled: touch && !busy, onCommit: markOut });

  return (
    <li className="group relative isolate overflow-hidden [contain-intrinsic-size:auto_44px] [content-visibility:auto]">
      {touch && (
        <SwipeReveal
          label="Out of stock"
          armed={swipe.armed}
          className="justify-end bg-destructive text-destructive-foreground"
        />
      )}
      <div
        ref={swipe.ref}
        className={cn(
          "relative flex min-h-11 touch-pan-y touch-pinch-zoom items-center gap-3 bg-background px-4 py-2",
          touch && "select-none",
          returned && FLASH[returned],
          swipe.dragging && "shadow-[12px_0_16px_-10px_oklch(0_0_0/0.22)]",
        )}
      >
        <span className={cn("min-w-0 flex-1", busy && "opacity-50")}>
          <ItemName ingredient={ingredient} quantity={quantity} />
          {expiry && (
            <Badge
              variant={expiry.status === "expired" ? "destructive" : "default"}
              className={cn(expiry.status === "soon" && "bg-warning-background text-warning")}
            >
              {expiry.label}
            </Badge>
          )}
        </span>
        {/* Screen reader users can't swipe, so touch rows also have this button. It's visible only when it has keyboard focus. */}
        <Button
          variant="destructive"
          size="sm"
          aria-label={`Mark ${ingredient} out of stock`}
          onClick={markOut}
          className={
            touch
              ? "not-focus-visible:sr-only"
              : "transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:opacity-0"
          }
        >
          Out of stock
        </Button>
      </div>
    </li>
  );
});
