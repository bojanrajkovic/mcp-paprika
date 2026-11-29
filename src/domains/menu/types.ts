import { z } from "zod";

import type { DiskCacheDescriptor } from "../../cache/disk-cache.js";

import { makeSchemaEquals } from "../../entity/index.js";
import { MenuUidSchema } from "./ids.js";

// MenuStoredSchema — validates camelCase JSON read back from disk. No transform.
// `days` is nullable: the live sync API returns `days: null` for some menus. It is
// kept as null (not coerced) so a write-back doesn't invent a span; readers derive
// the effective span with `menuDaySpan`.
export const MenuStoredSchema = z.object({
  uid: MenuUidSchema,
  name: z.string(),
  days: z.number().int().nonnegative().nullable(),
  orderFlag: z.number().int(),
  notes: z.string(),
  deleted: z.boolean().optional().default(false),
});

export type Menu = z.infer<typeof MenuStoredSchema>;

// Disk-cache descriptor — how the per-entity DiskCache persists & re-reads a menu.
export const menuDiskDescriptor: DiskCacheDescriptor<Menu> = {
  subdir: "menus",
  parse: (raw) => MenuStoredSchema.parse(raw),
  getKey: (m) => m.uid,
};

// Schema-derived content equality (all stored fields but the inert `deleted`).
export const menusEqual = makeSchemaEquals(MenuStoredSchema);

// MenuSchema — accepts snake_case wire format, transforms to camelCase Menu.
export const MenuSchema = z
  .object({
    uid: MenuUidSchema,
    name: z.string(),
    days: z.number().int().nonnegative().nullable(),
    order_flag: z.number().int(),
    notes: z.string(),
    deleted: z.boolean().optional().default(false),
  })
  .transform(({ order_flag, ...rest }): Menu => ({ ...rest, orderFlag: order_flag }));

// menuToApiPayload — inverse of MenuSchema's read transform. Accepts the camelCase
// Menu shape and emits the snake_case wire payload expected by the Paprika Cloud Sync API.
export function menuToApiPayload(item: Readonly<Menu>): Record<string, unknown> {
  return {
    uid: item.uid,
    name: item.name,
    days: item.days,
    order_flag: item.orderFlag,
    notes: item.notes,
    deleted: item.deleted,
  };
}
