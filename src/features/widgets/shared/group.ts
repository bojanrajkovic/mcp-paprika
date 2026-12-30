export interface Group<T> {
  readonly key: string;
  readonly items: readonly T[];
}

/**
 * Groups items by key. The groups are in the order of their first items, and the items in each
 * group stay in input order.
 */
export function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): readonly Group<T>[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups].map(([key, grouped]) => ({ key, items: grouped }));
}

/** Starts a new group each time the key changes, so the same key can appear in several groups. */
export function groupConsecutive<T>(items: readonly T[], keyOf: (item: T) => string): { key: string; items: T[] }[] {
  const out: { key: string; items: T[] }[] = [];
  for (const item of items) {
    const key = keyOf(item);
    const last = out.at(-1);
    if (last?.key === key) last.items.push(item);
    else out.push({ key, items: [item] });
  }
  return out;
}
