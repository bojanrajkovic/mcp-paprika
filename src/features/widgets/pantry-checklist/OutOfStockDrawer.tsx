import { ChevronDown } from "lucide-react";
import { useState } from "react";

import type { PantryRow, PantryStore } from "./store.js";

import { serverConfirms } from "../shared/host-bridge.js";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

interface OutOfStockDrawerProps {
  readonly items: readonly PantryRow[];
  readonly nothingInStock: boolean;
  readonly resultId: number;
  /**
   * True while the server clears the items or saves a change to an item. If the user cleared the
   * items during a save, the unsaved item would stay in the pantry.
   */
  readonly disableClear: boolean;
  readonly pantry: PantryStore;
}

/**
 * Lists the out-of-stock items below the in-stock items. The drawer starts closed, and opens by
 * itself when every item is out of stock.
 */
export function OutOfStockDrawer({ items, nothingInStock, resultId, disableClear, pantry }: OutOfStockDrawerProps) {
  const [open, setOpen] = useState(nothingInStock);
  const [wasNothingInStock, setWasNothingInStock] = useState(nothingInStock);
  if (nothingInStock !== wasNothingInStock) {
    setWasNothingInStock(nothingInStock);
    if (nothingInStock) setOpen(true);
  }

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="flex-none animate-in border-t pb-[env(safe-area-inset-bottom)] fade-in slide-in-from-bottom-4"
    >
      <div className="flex min-h-11 items-center gap-2 pr-4">
        <CollapsibleTrigger className="group flex min-w-0 flex-1 items-center gap-2 self-stretch py-2 pl-4 text-left text-sm font-semibold text-muted-foreground focus-visible:-outline-offset-2">
          <ChevronDown aria-hidden className="size-4 -rotate-90 transition-transform group-data-panel-open:rotate-0" />
          Out of stock
          {/* The `key` changes with the count, so React creates a new element and the animation plays again. */}
          <span key={items.length} className="animate-in text-xs font-normal text-faint tabular-nums zoom-in-125">
            {items.length}
          </span>
        </CollapsibleTrigger>
        {/* Only offer to clear the items while the user can see them. */}
        {open && (
          <ClearAll
            key={resultId}
            count={items.length}
            disabled={disableClear}
            onClear={() => void pantry.clearOutOfStock()}
          />
        )}
      </div>
      <CollapsibleContent className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-200 data-ending-style:h-0 data-starting-style:h-0">
        <ul className="max-h-[calc(var(--widget-max-h,640px)*0.38)] overflow-y-auto border-t bg-muted">
          {items.map((item) => (
            <li key={item.uid} className={`flex items-center gap-2.5 px-4 py-1.5 ${item.busy ? "opacity-50" : ""}`}>
              <span className="min-w-0 flex-1 wrap-anywhere text-muted-foreground line-through decoration-muted-foreground/55">
                {item.ingredient}
              </span>
              <Button
                size="sm"
                variant="outline"
                className="text-primary hover:text-primary"
                aria-label={`Restock ${item.ingredient}`}
                onClick={() => void pantry.restock(item.uid)}
              >
                Restock
              </Button>
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Asks for a second click before it clears the items, unless the server asks the user to confirm. */
function ClearAll({ count, disabled, onClear }: { count: number; disabled: boolean; onClear: () => void }) {
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <Button
        size="sm"
        variant="destructive"
        disabled={disabled}
        onClick={() => (serverConfirms() ? onClear() : setConfirming(true))}
      >
        Clear all
      </Button>
    );
  }
  return (
    <>
      <span className="text-xs whitespace-nowrap text-muted-foreground">Remove {count}?</span>
      <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
        Keep
      </Button>
      <Button
        size="sm"
        variant="destructive"
        disabled={disabled}
        onClick={() => {
          setConfirming(false);
          onClear();
        }}
      >
        Clear
      </Button>
    </>
  );
}
