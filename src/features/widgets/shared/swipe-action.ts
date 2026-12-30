import { motion } from "./motion.js";
import { createSwipeRecognizer, type SwipeConfig } from "./swipe-gesture.js";

export interface SwipeActionConfig extends SwipeConfig {
  /**
   * The row's `transform` when a swipe commits. `"translateX(-110%)"` moves the row out of the list,
   * and `""` returns it to its place.
   */
  readonly commitTransform: string;
}

export interface SwipeHandlers {
  readonly enabled: () => boolean;
  readonly commit: () => void;
  /**
   * Called with `true` when the drag passes `armPx`, and with `false` when the drag goes back below
   * `armPx` or ends.
   */
  readonly arm: (armed: boolean) => void;
  readonly drag: (dragging: boolean) => void;
}

/**
 * Adds a swipe gesture to a row, and returns a function that removes the gesture. The row follows
 * the finger. When the user lifts the finger, this either finishes the swipe and calls `commit`, or
 * slides the row back.
 */
export function attachSwipe(node: HTMLElement, config: SwipeActionConfig, handlers: SwipeHandlers): () => void {
  const gesture = createSwipeRecognizer(config);
  let armed = false;
  // The browser sends a click right after a drag ends. The `click` handler ignores that click if it
  // arrives by `suppressUntil`.
  let suppressClick = false;
  let suppressUntil = 0;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  // True between the release and `commit`, while the row finishes moving. A new drag during that
  // time would cancel the timer that calls `commit`.
  let committing = false;

  const setArmed = (on: boolean) => {
    if (armed === on) return;
    armed = on;
    handlers.arm(on);
    // iOS Safari and some iframes don't have `vibrate`.
    if (on && typeof navigator.vibrate === "function") navigator.vibrate(10);
  };
  const down = (e: PointerEvent) => {
    if (!handlers.enabled() || gesture.active || committing || !e.isPrimary || e.button !== 0) return;
    clearTimeout(settleTimer);
    node.style.transition = "";
    suppressClick = false;
    gesture.start(e.clientX, e.clientY, e.timeStamp);
  };
  const move = (e: PointerEvent) => {
    if (!gesture.active) return;
    if (!handlers.enabled()) {
      node.style.transform = "";
      gesture.cancel();
      handlers.drag(false);
      setArmed(false);
      return;
    }
    const wasEngaged = gesture.engaged;
    gesture.move(e.clientX, e.clientY, e.timeStamp);
    if (!wasEngaged && gesture.engaged) {
      handlers.drag(true);
      try {
        // After the row captures the pointer, the browser sends the click to the row instead of to
        // a button inside it. So capture the pointer only after a drag starts.
        node.setPointerCapture(e.pointerId);
      } catch {
        // A synthetic pointer in a test can't be captured, but its events still reach the row.
      }
    }
    node.style.transform = `translateX(${gesture.dx.toString()}px)`;
    setArmed(Math.abs(gesture.dx) > config.armPx);
  };
  const settleBack = () => {
    // Clear the inline transition afterward. Otherwise, the row would lag behind the finger during
    // the next drag.
    node.style.transition = `transform ${motion(180).toString()}ms cubic-bezier(0.22, 1, 0.36, 1)`;
    node.style.transform = "";
    settleTimer = setTimeout(() => {
      node.style.transition = "";
    }, motion(200));
  };
  const up = (e: PointerEvent) => {
    if (!gesture.active) return;
    const { committed, wasEngaged } = gesture.release(e.timeStamp);
    handlers.drag(false);
    setArmed(false);
    suppressClick = wasEngaged;
    suppressUntil = e.timeStamp + 500;
    // The swipe can be turned off between the last move and the release.
    if (committed && handlers.enabled()) {
      node.style.transition = `transform ${motion(130).toString()}ms cubic-bezier(0.25, 1, 0.5, 1)`;
      node.style.transform = config.commitTransform;
      committing = true;
      settleTimer = setTimeout(() => {
        committing = false;
        node.style.transition = "";
        handlers.commit();
      }, motion(130));
    } else if (wasEngaged) {
      settleBack();
    } else {
      node.style.transform = "";
    }
  };
  const click = (e: MouseEvent) => {
    if (suppressClick && !(e.timeStamp > suppressUntil)) {
      e.preventDefault();
      e.stopPropagation();
    }
    suppressClick = false;
  };
  const cancel = () => {
    // The browser cancels the pointer when the page starts to scroll. A canceled swipe never
    // commits.
    if (!gesture.active) return;
    const wasEngaged = gesture.engaged;
    gesture.cancel();
    handlers.drag(false);
    setArmed(false);
    if (wasEngaged) settleBack();
    else node.style.transform = "";
  };
  node.addEventListener("pointerdown", down);
  node.addEventListener("pointermove", move);
  node.addEventListener("pointerup", up);
  node.addEventListener("pointercancel", cancel);
  node.addEventListener("click", click, true);
  return () => {
    clearTimeout(settleTimer);
    node.removeEventListener("pointerdown", down);
    node.removeEventListener("pointermove", move);
    node.removeEventListener("pointerup", up);
    node.removeEventListener("pointercancel", cancel);
    node.removeEventListener("click", click, true);
  };
}
