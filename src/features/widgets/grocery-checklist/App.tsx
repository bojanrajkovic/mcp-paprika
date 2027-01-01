import type { App } from "@modelcontextprotocol/ext-apps";
import { Check, ShoppingBasket } from "lucide-react";
import { useState } from "react";
import { useStore } from "zustand";

import type { Host } from "../shared/use-host-connection.js";

import { BrandMark } from "../shared/BrandMark.js";
import { groupBy } from "../shared/group.js";
import { GroupedList } from "../shared/GroupedList.js";
import { serverConfirms } from "../shared/host-bridge.js";
import { LoadingScreen, StatusScreen } from "../shared/StatusScreen.js";
import { useHostConnection } from "../shared/use-host-connection.js";
import { WidgetShell } from "../shared/WidgetShell.js";
import { GroceryRowItem } from "./GroceryRowItem.js";
import { createGroceryStore, type GroceryList, type GroceryStore } from "./store.js";
import { Button } from "@/components/ui/button";

export function GroceryChecklistApp({ app }: { app: App }) {
  const [grocery] = useState(() => createGroceryStore(app));
  const state = useStore(grocery.store);
  const host = useHostConnection(app, grocery.receive);

  return (
    <WidgetShell host={host}>
      {state.phase === "loading" && <LoadingScreen label="Loading your list…" />}
      {state.phase === "error" && (
        <StatusScreen icon={ShoppingBasket} title="Couldn’t load this list" description={state.message} />
      )}
      {state.phase === "ready" && state.items.length === 0 && (
        <StatusScreen
          icon={ShoppingBasket}
          title={state.justCleared ? "List’s clear" : "Nothing on this list yet"}
          description={
            state.justCleared
              ? "Nice work! When you’re ready, ask your assistant to start a new list."
              : "Ask your assistant to add items. They’ll appear here, grouped by aisle in the order you walk the store."
          }
        />
      )}
      {state.phase === "ready" && state.items.length > 0 && <Checklist host={host} list={state} grocery={grocery} />}
    </WidgetShell>
  );
}

interface ChecklistProps {
  readonly host: Host;
  readonly list: Pick<GroceryList, "name" | "items" | "resultId" | "removing">;
  readonly grocery: GroceryStore;
}

function Checklist({ host, list: { name, items, resultId, removing }, grocery }: ChecklistProps) {
  const purchased = items.filter((item) => item.purchased).length;
  const saving = items.some((item) => item.busy);
  // The server sorts the items by aisle, in the order that the user walks the supermarket. This
  // code moves purchased items to the bottom of their aisle.
  const aisles = groupBy(items, (item) => item.aisle ?? "Other").map(({ key, items: rows }) => ({
    key,
    items: rows.toSorted((a, b) => Number(a.purchased) - Number(b.purchased)),
  }));

  return (
    <>
      <header className="flex flex-none flex-col gap-2.5 px-4 pt-[calc(14px+env(safe-area-inset-top))] pb-3">
        <div className="flex items-center justify-between gap-2.5">
          <BrandMark title={name} />
          <DoneRing key={resultId} done={purchased} total={items.length} saving={saving} />
        </div>
        {purchased > 0 && (
          <PurchasedActions key={resultId} count={purchased} disabled={removing || saving} grocery={grocery} />
        )}
      </header>
      <GroupedList
        groups={aisles}
        renderCount={({ items: rows }) => {
          const left = rows.filter((row) => !row.purchased).length;
          return (
            <span className={left === 0 ? "text-success" : ""}>
              {left}/{rows.length}
            </span>
          );
        }}
        renderItem={(item) => (
          <GroceryRowItem key={item.uid} item={item} touch={host.touch} onToggle={grocery.toggle} />
        )}
        footer={
          <p className="border-t px-4 pt-3 pb-[calc(20px+env(safe-area-inset-bottom))] text-xs text-muted-foreground">
            Tap a purchased item to add it back to the list.
          </p>
        }
      />
    </>
  );
}

interface DoneRingProps {
  readonly done: number;
  readonly total: number;
  /** True while the server saves a change to an item. The change can still fail. */
  readonly saving: boolean;
}

const CONFETTI = [
  "bg-brand",
  "bg-success",
  "bg-warning",
  "bg-brand",
  "bg-success",
  "bg-warning",
  "bg-brand",
  "bg-success",
];

/** Shows how many items the user has purchased. */
function DoneRing({ done, total, saving }: DoneRingProps) {
  const circle = { cx: 10, cy: 10, r: 8, strokeWidth: 3, pathLength: 1 };
  const finished = done === total && !saving;
  // Show confetti only if the list was unfinished when the host sent it.
  const [arrivedUnfinished] = useState(!finished);
  // The check mark and the confetti appear after the ring's animation ends.
  const [full, setFull] = useState(done === total);

  return (
    <div className="flex flex-none items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
      <div role="img" aria-label={`${done} of ${total} done`} className="relative grid size-5 place-items-center">
        <svg viewBox="0 0 20 20" className="absolute inset-0 -rotate-90 fill-none">
          <circle {...circle} className="stroke-border" />
          <circle
            {...circle}
            strokeDasharray={1}
            strokeDashoffset={1 - done / total}
            onTransitionEnd={() => setFull(done === total)}
            className={`transition-[stroke-dashoffset] duration-400 ${done === total ? "stroke-success" : "stroke-primary"}`}
          />
        </svg>
        {finished && full && (
          <Check strokeWidth={4} className="size-2.5 animate-in text-success duration-300 fade-in-0 zoom-in-0" />
        )}
        {finished &&
          full &&
          arrivedUnfinished &&
          CONFETTI.map((color, i) => (
            <span
              key={i}
              style={{ rotate: `${22 + i * 45}deg` }}
              className={`absolute size-[3px] animate-[confetti_0.7s_ease-out] rounded-full opacity-0 ${color}`}
            />
          ))}
      </div>
      <span aria-hidden>
        {done}/{total}
      </span>
      <span role="status" className="sr-only">
        {finished && "You’ve got everything."}
      </span>
    </div>
  );
}

interface PurchasedActionsProps {
  readonly count: number;
  /**
   * True while the server removes items or saves a change to an item. If the user moved or cleared
   * the items during a save, the unsaved item would stay on the list.
   */
  readonly disabled: boolean;
  readonly grocery: GroceryStore;
}

/**
 * Shows the "Move to pantry" and "Clear" buttons. Each button asks for a second click, unless the
 * server asks the user to confirm.
 */
function PurchasedActions({ count, disabled, grocery }: PurchasedActionsProps) {
  const [confirming, setConfirming] = useState<"move" | "clear" | null>(null);

  function run(action: "move" | "clear"): void {
    setConfirming(null);
    void (action === "move" ? grocery.movePurchasedToPantry() : grocery.clearPurchased());
  }
  const start = (action: "move" | "clear") => (serverConfirms() ? run(action) : setConfirming(action));

  if (confirming !== null) {
    return (
      <div className="flex animate-in items-center gap-2 fade-in">
        <span className="flex-1 text-sm text-muted-foreground">
          {confirming === "move" ? `Move ${count} to pantry?` : `Clear ${count} purchased?`}
        </span>
        <Button size="sm" variant="outline" onClick={() => setConfirming(null)}>
          Keep
        </Button>
        <Button
          size="sm"
          disabled={disabled}
          variant={confirming === "move" ? "default" : "destructive"}
          onClick={() => run(confirming)}
        >
          {confirming === "move" ? "Move" : "Clear"}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex animate-in items-center gap-2 fade-in *:flex-1">
      <Button size="sm" disabled={disabled} onClick={() => start("move")}>
        Move {count} to pantry
      </Button>
      <Button size="sm" variant="outline" disabled={disabled} onClick={() => start("clear")}>
        Clear {count}
      </Button>
    </div>
  );
}
