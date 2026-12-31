import type { DomainCtx } from "../../../kernel/registry.js";
import type { PantryState, PantryWrites } from "../module.js";

import { defineTool } from "../../../kernel/tool.js";
import { commitFailure, confirmOrCancel, toolResult } from "../../../shared/tools.js";
import { PantryItemUidSchema } from "../ids.js";
import { pantryStartGuard } from "./guards.js";

/**
 * `delete_pantry_item` — remove a pantry item (soft-delete tombstone).
 */
export const deletePantryItemTool = defineTool(
  {
    name: "delete_pantry_item",
    title: "Delete a pantry item",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    description:
      "Soft-delete a pantry item by UID. Idempotent: a second delete on the same UID " +
      "returns a friendly 'already deleted' message without re-saving. Requires an exact UID.",
    inputSchema: {
      uid: PantryItemUidSchema.describe("Pantry item UID to delete"),
    },
  },
  [pantryStartGuard],
  (ctx: DomainCtx<PantryState, "aisle", PantryWrites>) => {
    const log = ctx.infra.log.child({ component: "delete_pantry_item" });
    return async (args, extra) => {
      const existing = ctx.state.store.get(args.uid);

      if (!existing) {
        return toolResult(`No pantry item found with UID "${args.uid}" (it may not exist or was already deleted).`);
      }

      const stop = await confirmOrCancel(ctx.server.server, {
        extra,
        message: `Permanently delete pantry item "${existing.ingredient}"? This cannot be undone (there is no restore).`,
        cancelled: `Cancelled — "${existing.ingredient}" was not deleted.`,
        log,
      });
      if (stop) return stop;

      const trashed = { ...existing, deleted: true };

      return (await ctx.infra.client.savePantryItems([trashed])).match(
        async (items) => {
          const commitErr = commitFailure("pantry", await ctx.writes.commitPantryItem(items[0]!));
          if (commitErr) return commitErr;
          return toolResult(`Pantry item "${existing.ingredient}" has been deleted.`);
        },
        async (e) => {
          log.error({ err: e, uid: args.uid }, "savePantryItems failed");
          return toolResult(`Failed to delete pantry item: ${e.message}`);
        },
      );
    };
  },
);
