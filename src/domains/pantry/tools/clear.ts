import type { DomainCtx } from "../../../kernel/registry.js";
import type { PantryState, PantryWrites } from "../module.js";

import { defineTool } from "../../../kernel/tool.js";
import { confirmOrCancel, errorResult, stillSelected, toolResult } from "../../../shared/tools.js";
import { pantryStartGuard } from "./guards.js";

/**
 * `clear_out_of_stock_pantry_items` — batch soft-delete all out-of-stock pantry items.
 */
export const clearOutOfStockPantryItemsTool = defineTool(
  {
    name: "clear_out_of_stock_pantry_items",
    title: "Remove all out-of-stock pantry items",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    description: "Permanently delete all pantry items marked out of stock. Cannot be undone.",
    inputSchema: {},
  },
  [pantryStartGuard],
  (ctx: DomainCtx<PantryState, "aisle", PantryWrites>) => {
    const log = ctx.infra.log.child({ component: "clear_out_of_stock_pantry_items" });
    return async (_args, extra) => {
      const selectOutOfStock = () => ctx.state.store.getAll().filter((i) => !i.inStock);
      const asked = selectOutOfStock();
      if (asked.length === 0) {
        return toolResult("No out-of-stock items to clear.");
      }

      const stop = await confirmOrCancel(ctx.server.server, {
        extra,
        message: `Permanently remove the ${asked.length.toString()} out-of-stock pantry item(s)? This cannot be undone (there is no restore).`,
        cancelled: "Cancelled — no pantry items were deleted.",
        log,
      });
      if (stop) return stop;

      const outOfStock = stillSelected(asked, selectOutOfStock());
      if (outOfStock.length === 0) {
        return toolResult("Nothing was deleted, because the items were restocked or deleted before the user answered.");
      }

      const toDelete = outOfStock.map((i) => ({ ...i, deleted: true }));
      return (await ctx.infra.client.savePantryItems(toDelete)).match(
        async (saved) => {
          await ctx.writes.commitPantryItemsBatch(saved);
          return toolResult(`Cleared ${toDelete.length.toString()} out-of-stock pantry item(s).`);
        },
        async (e) => {
          log.error({ err: e }, "savePantryItems (clear_out_of_stock_pantry_items) failed");
          return errorResult(`Failed to clear out-of-stock pantry items: ${e.message}`);
        },
      );
    };
  },
);
