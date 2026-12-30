import { useAutoAnimate } from "@formkit/auto-animate/react";
import type { ReactNode } from "react";

import type { Group } from "./group.js";

interface GroupedListProps<T> {
  readonly groups: readonly Group<T>[];
  /** Renders the count next to a group's heading. */
  readonly renderCount: (group: Group<T>) => ReactNode;
  /** Renders one item as an `<li>` with a `key`. */
  readonly renderItem: (item: T) => ReactNode;
  readonly footer?: ReactNode;
}

/** Shows a scrolling list of groups. Each group's heading stays at the top while its items scroll. */
export function GroupedList<T>({ groups, renderCount, renderItem, footer }: GroupedListProps<T>) {
  return (
    <div className="min-h-0 flex-1 scrollbar-none overflow-y-auto">
      {groups.map((group) => (
        <section key={group.key}>
          <div className="sticky top-0 z-1 flex items-baseline gap-2 border-t bg-background px-4 pt-3 pb-1">
            <h2 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{group.key}</h2>
            <span className="text-xs text-faint tabular-nums">{renderCount(group)}</span>
          </div>
          <Rows>{group.items.map(renderItem)}</Rows>
        </section>
      ))}
      {footer}
    </div>
  );
}

function Rows({ children }: { children: ReactNode }) {
  const [rows] = useAutoAnimate<HTMLUListElement>({ duration: 200 });
  return <ul ref={rows}>{children}</ul>;
}
