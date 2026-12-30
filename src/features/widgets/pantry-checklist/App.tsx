import type { App } from "@modelcontextprotocol/ext-apps";
import { Milk } from "lucide-react";
import { useState } from "react";
import { useStore } from "zustand";

import type { Host } from "../shared/use-host-connection.js";

import { BrandMark } from "../shared/BrandMark.js";
import { GroupedList } from "../shared/GroupedList.js";
import { LoadingScreen, StatusScreen } from "../shared/StatusScreen.js";
import { useHostConnection } from "../shared/use-host-connection.js";
import { WidgetShell } from "../shared/WidgetShell.js";
import { groupByAisle } from "./model.js";
import { OutOfStockDrawer } from "./OutOfStockDrawer.js";
import { PantryRowItem } from "./PantryRowItem.js";
import { createPantryStore, type PantryRow, type PantryStore } from "./store.js";

export function PantryChecklistApp({ app }: { app: App }) {
  const [pantry] = useState(() => createPantryStore(app));
  const state = useStore(pantry.store);
  const host = useHostConnection(app, pantry.receive);

  return (
    <WidgetShell host={host}>
      {state.phase === "loading" && <LoadingScreen label="Loading your pantry…" />}
      {state.phase === "error" && (
        <StatusScreen icon={Milk} title="Couldn’t load your pantry" description={state.message} />
      )}
      {state.phase === "ready" && state.items.length === 0 && (
        <StatusScreen
          icon={Milk}
          title="Your pantry is empty"
          description="Tell your assistant what you have. For example, say “add flour, olive oil, and eggs to my pantry”. The items appear here, grouped by aisle."
        />
      )}
      {state.phase === "ready" && state.items.length > 0 && (
        <PantryList
          host={host}
          items={state.items}
          resultId={state.resultId}
          clearing={state.clearing}
          pantry={pantry}
        />
      )}
    </WidgetShell>
  );
}

interface PantryListProps {
  readonly host: Host;
  readonly items: readonly PantryRow[];
  readonly resultId: number;
  readonly clearing: boolean;
  readonly pantry: PantryStore;
}

function PantryList({ host, items, resultId, clearing, pantry }: PantryListProps) {
  const inStock = items.filter((item) => item.inStock);
  const outOfStock = items.filter((item) => !item.inStock);

  return (
    <>
      <header className="flex-none px-4 pt-[calc(14px+env(safe-area-inset-top))] pb-3">
        <div className="flex items-center justify-between gap-2.5">
          <BrandMark title="Pantry" />
          <span className="flex-none text-xs text-muted-foreground tabular-nums">{inStock.length} in stock</span>
        </div>
        {host.touch && inStock.length > 0 && (
          <p className="mt-1 text-xs text-muted-foreground">Swipe a row left to mark it out of stock.</p>
        )}
      </header>
      {inStock.length === 0 ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <StatusScreen
            icon={Milk}
            title="Everything’s out of stock"
            description="When you restock an item, it goes back to its aisle."
          />
        </div>
      ) : (
        <GroupedList
          groups={groupByAisle(inStock)}
          renderCount={({ items: rows }) => rows.length}
          renderItem={(item) => (
            <PantryRowItem key={item.uid} item={item} touch={host.touch} onMarkOut={pantry.markOut} />
          )}
          footer={outOfStock.length === 0 && <div className="h-[env(safe-area-inset-bottom)]" />}
        />
      )}
      {outOfStock.length > 0 && (
        <OutOfStockDrawer
          items={outOfStock}
          nothingInStock={inStock.length === 0}
          resultId={resultId}
          disableClear={clearing || items.some((item) => item.busy)}
          pantry={pantry}
        />
      )}
    </>
  );
}
