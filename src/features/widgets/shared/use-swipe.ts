import { type RefObject, useEffect, useEffectEvent, useRef, useState } from "react";

import { attachSwipe, type SwipeActionConfig } from "./swipe-action.js";

interface Swipe<T extends HTMLElement> {
  /** Attach this ref to the element that moves. Buttons inside that element still receive taps. */
  readonly ref: RefObject<T | null>;
  readonly dragging: boolean;
  /** True while the drag is far enough that a release commits the swipe. */
  readonly armed: boolean;
}

/**
 * Adds a swipe to a row. Define `config` outside the component, so that it's the same object on
 * every render.
 */
export function useSwipe<T extends HTMLElement>(
  config: SwipeActionConfig,
  { enabled, onCommit }: { enabled: boolean; onCommit: () => void },
): Swipe<T> {
  const ref = useRef<T>(null);
  const [armed, setArmed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const isEnabled = useEffectEvent(() => enabled);
  const commit = useEffectEvent(onCommit);

  useEffect(() => {
    if (ref.current === null) return undefined;
    return attachSwipe(ref.current, config, {
      enabled: () => isEnabled(),
      commit: () => commit(),
      arm: setArmed,
      drag: setDragging,
    });
  }, [config]);

  return { ref, dragging, armed };
}
