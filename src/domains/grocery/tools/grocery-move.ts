import { z } from "zod";

import type { DomainCtx } from "../../../kernel/registry.js";
import type { PantryItem } from "../../pantry/types.js";
import type { GroceryItem } from "../grocery-item/types.js";
import type { GroceryState, GroceryWrites } from "../module.js";

import { defineTool } from "../../../kernel/tool.js";
import { confirmGate } from "../../../shared/elicit.js";
import { errorResult, stillSelected, structuredResult, toolResult, UNANSWERED } from "../../../shared/tools.js";
import { todayWire } from "../../../utils/dates.js";
import { PantryItemUidSchema } from "../../pantry/ids.js";
import { addPantryItemsOutputSchema } from "../../pantry/pantry-helpers.js";
import { GroceryItemUidSchema } from "../ids.js";
import { groceryStartGuard, pantrySyncedGuard } from "./guards.js";

/**
 * `move_grocery_items_to_pantry` — move grocery items into the pantry. This IS a
 * grocery tool despite the name: its input is grocery-item UIDs, its primary store is
 * grocery's own item store, and the pantry side goes THROUGH the declared `pantry`
 * dependency contract (`createItems`; `hasSynced` runs as `pantrySyncedGuard` precondition).
 *
 * Create-first/delete-second ordering matters: pantry items are created first (so a
 * pantry failure leaves the grocery items intact), then the grocery items are
 * soft-deleted. If `ctx.deps.pantry.createItems` errs, Paprika created nothing, so the
 * tool can stop there.
 */
export const moveToPantryTool = defineTool(
  {
    name: "move_grocery_items_to_pantry",
    title: "Move grocery items to the pantry",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    description:
      "Move one or more grocery items to the pantry. Creates pantry items (with today's purchase date), then deletes the grocery items.",
    inputSchema: {
      uids: z.array(GroceryItemUidSchema).min(1).describe("Grocery item UIDs to move to pantry"),
    },
    outputSchema: addPantryItemsOutputSchema,
  },
  [groceryStartGuard, pantrySyncedGuard],
  (ctx: DomainCtx<GroceryState, "aisle" | "pantry", GroceryWrites>) => {
    const log = ctx.infra.log.child({ component: "move_grocery_items_to_pantry" });
    return async (args, extra) => {
      // Step 1: Validate all UIDs exist and deduplicate.
      // uids are already brand-typed by the input schema — no per-element parse.
      const seen = new Set<string>();
      const asked: Array<GroceryItem> = [];
      for (const uid of args.uids) {
        if (seen.has(uid)) continue;
        seen.add(uid);
        const item = ctx.state.items.store.get(uid);
        if (!item) {
          return errorResult(
            `No grocery item found with UID "${uid}" (it may not exist or was already deleted). Use \`read_grocery_list\` to inspect its list.`,
          );
        }
        asked.push(item);
      }

      // `confirmOrCancel` returns only text, but this tool's output schema also requires `items`.
      const confirm = await confirmGate(ctx.server.server, {
        extra,
        message: `Move ${asked.length.toString()} item(s) to the pantry? They'll leave the grocery list.`,
        log,
      });
      if (confirm === "declined")
        return toolResult("Cancelled — the items are still on the grocery list.", { items: [] });
      if (confirm === "unanswered") return toolResult(UNANSWERED, { items: [] });

      const items = stillSelected(asked, ctx.state.items.store.getAll());
      if (items.length === 0) {
        return toolResult("Nothing was moved, because the items were deleted before the user answered.", { items: [] });
      }

      // Step 2: Build PantryItem objects from GroceryItem fields
      const pantryItems: Array<PantryItem> = items.map((gi) => ({
        uid: PantryItemUidSchema.parse(crypto.randomUUID().toUpperCase()),
        ingredient: gi.ingredient,
        quantity: "", // Intentionally empty — grocery quantity is purchase amount, not stock
        aisle: gi.aisle,
        aisleUid: gi.aisleUid,
        expirationDate: null,
        hasExpiration: false,
        inStock: true,
        purchaseDate: todayWire(),
        notes: null,
        deleted: false,
      }));

      // Step 3: CREATE FIRST — persist pantry items through the pantry contract.
      const createResult = await ctx.deps.pantry.createItems(pantryItems);
      return createResult.match(
        async (savedPantry) => {
          // The CREATED pantry side rides structuredContent so the model can chain
          // update_pantry_item / mark_pantry_item_out_of_stock on what it just moved.
          const structured = { items: [...ctx.deps.pantry.toRows(savedPantry)] };

          // Step 4: THEN DELETE — soft-delete grocery items
          const trashedGrocery = items.map((gi) => ({ ...gi, deleted: true }));
          const savedGrocery = (await ctx.infra.client.saveGroceryItems(trashedGrocery)).match(
            (v) => v,
            (e) => {
              // Partial-but-real success: the pantry items were created (the entity
              // this tool mints), so this stays success-with-structured — only the
              // grocery DELETE failed. Marking it isError would discard the created
              // pantry UIDs and read as a failed move.
              log.error({ err: e, uids: args.uids }, "saveGroceryItems (delete) failed after pantry create");
              const pantryUids = savedPantry.map((p) => p.uid).join(", ");
              return toolResult(
                `Partial failure: ${savedPantry.length.toString()} pantry item(s) were created (UIDs: ${pantryUids}), ` +
                  `but the grocery item delete failed: ${e.message}. ` +
                  `The items may exist in both grocery and pantry. You can manually delete the grocery items.`,
                structured,
              );
            },
          );
          if ("content" in savedGrocery) return savedGrocery;
          await ctx.writes.commitGroceryItemsBatch(savedGrocery);

          // Step 5: Success response — the moved (now-pantry) item rows ride structured.
          return structuredResult(structured);
        },
        async (error) => {
          log.error({ err: error, uids: args.uids }, "createItems failed");
          return errorResult(`Failed to create pantry items: ${error.message}. No grocery items were deleted.`);
        },
      );
    };
  },
);
