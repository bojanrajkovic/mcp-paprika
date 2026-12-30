import { type Group, groupBy } from "../shared/group.js";

export interface Expiry {
  readonly status: "soon" | "expired";
  readonly label: string;
}

const SOON_DAYS = 7;
const DAY_MS = 86_400_000;

/**
 * Returns the status and label for an item's expiration date, or null when the date is missing,
 * invalid, or more than a week away. The server sends dates as `YYYY-MM-DD HH:mm:ss`, with the time
 * set to midnight. This function compares calendar days, so an item that expires today is `soon`,
 * not `expired`.
 */
export function expiry(date: string | null, now: Date): Expiry | null {
  const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})/.exec(date ?? "") ?? [];
  if (year === undefined || month === undefined || day === undefined) return null;

  const expires = new Date(Number(year), Number(month) - 1, Number(day)).getTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  // A day has 23 or 25 hours when the clocks change, so round.
  const days = Math.round((expires - today) / DAY_MS);

  if (days < 0) return { status: "expired", label: `expired ${-days}d ago` };
  if (days === 0) return { status: "soon", label: "expires today" };
  return days <= SOON_DAYS ? { status: "soon", label: `expires in ${days}d` } : null;
}

/**
 * Groups items by aisle, and sorts both the aisles and the items in each aisle by name. Items
 * without an aisle go last, under "Other".
 */
export function groupByAisle<T extends { readonly aisle: string | null; readonly ingredient: string }>(
  items: readonly T[],
): readonly Group<T>[] {
  const sorted = items.toSorted(
    (a, b) =>
      Number(a.aisle === null) - Number(b.aisle === null) ||
      (a.aisle ?? "").localeCompare(b.aisle ?? "") ||
      a.ingredient.localeCompare(b.ingredient),
  );
  return groupBy(sorted, (item) => item.aisle ?? "Other");
}
