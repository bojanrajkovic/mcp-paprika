import { z } from "zod";

import type { DomainCtx } from "../../../kernel/registry.js";
import type { MenuState } from "../module.js";

import { defineTool } from "../../../kernel/tool.js";
import { integer, structuredResult } from "../../../shared/tools.js";
import { MenuUidSchema } from "../ids.js";
import { menuDaySpan } from "../menu-helpers.js";
import { menuStartGuard } from "./guards.js";

// Structured-output payload (ADR-0019, R1): a menu row per saved menu, carrying the
// `uid` read_menu / schedule_menu / delete_menu consume plus the item count and span.
export const listMenusOutputSchema = z.object({
  items: z.array(
    z.object({
      uid: MenuUidSchema,
      name: z.string(),
      itemCount: integer({ min: 0 }),
      days: integer({ min: 0 }),
    }),
  ),
});

/**
 * `list_menus` — list all menus.
 */
export const listMenusTool = defineTool(
  {
    name: "list_menus",
    title: "List your menus",
    annotations: { readOnlyHint: true, idempotentHint: true },
    description:
      "List all menus (saved meal plans) in Paprika order, with item count and day span per menu. " +
      "Use read_menu to see a menu's full day-by-day breakdown.",
    inputSchema: {},
    outputSchema: listMenusOutputSchema,
  },
  [menuStartGuard],
  (ctx: DomainCtx<MenuState, "recipe" | "meal-type">) => {
    return () => {
      const all = ctx.state.menus.store
        .getAll()
        .sort((a, b) => a.orderFlag - b.orderFlag || a.name.localeCompare(b.name));

      const items = all.map((menu) => {
        const menuItems = ctx.state.items.store.getByMenuUid(menu.uid);
        return {
          uid: menu.uid,
          name: menu.name,
          itemCount: menuItems.length,
          days: menuDaySpan(menu, menuItems),
        };
      });
      return structuredResult({ items });
    };
  },
);
