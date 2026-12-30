/**
 * Tests `attachSwipe`, which adds the swipe gesture to rows in the pantry and grocery checklists.
 *
 * Browser tier: excluded from node-side tsconfigs, typechecked by `tsconfig.widgets.json`. A fake
 * node stands in for the DOM element — it only needs `style`, `addEventListener`/
 * `removeEventListener` (captured into a map so a test can invoke a handler directly), and
 * `setPointerCapture` (the source already try/catches a throwing one, but a no-op is closer to a
 * real host). Fake timers control the motion()-gated settle/commit delays.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { attachSwipe, type SwipeHandlers } from "./swipe-action.js";

function fakeNode() {
  const listeners = new Map<string, EventListener>();
  return {
    style: {} as { transform: string; transition: string },
    listeners,
    addEventListener(type: string, fn: EventListener) {
      listeners.set(type, fn);
    },
    removeEventListener(type: string) {
      listeners.delete(type);
    },
    setPointerCapture() {
      // no-op — a real host captures the pointer; the handler under test doesn't depend on it
    },
  };
}

function pointerEvent(over: Partial<PointerEvent>): PointerEvent {
  return { clientX: 0, clientY: 0, timeStamp: 0, isPrimary: true, button: 0, pointerId: 1, ...over } as PointerEvent;
}

function fakeHandlers(over: Partial<SwipeHandlers> = {}): SwipeHandlers {
  return { enabled: () => true, commit: vi.fn(), arm: vi.fn(), drag: vi.fn(), ...over };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const leftConfig = {
  axis: "x" as const,
  direction: "left" as const,
  resist: (raw: number) => Math.max(-120, Math.min(0, raw)),
  armPx: 80,
  flick: { px: 40, velocityPxMs: 0.8 },
  commitTransform: "translateX(-110%)",
};

const rightConfig = {
  axis: "x" as const,
  direction: "right" as const,
  resist: (raw: number) => Math.max(0, Math.min(120, raw)),
  armPx: 80,
  commitTransform: "",
};

describe("attachSwipe — drag and arm callbacks", () => {
  it("fires drag(true) once the gesture engages, and arm(true) past the threshold", () => {
    const drag = vi.fn();
    const arm = vi.fn();
    const node = fakeNode();
    attachSwipe(node as unknown as HTMLElement, leftConfig, fakeHandlers({ drag, arm }));
    const down = node.listeners.get("pointerdown")!;
    const move = node.listeners.get("pointermove")!;

    down(pointerEvent({ clientX: 0, timeStamp: 0 }) as unknown as Event);
    move(pointerEvent({ clientX: -10, timeStamp: 5 }) as unknown as Event); // past slop, engaged
    expect(drag).toHaveBeenCalledWith(true);
    expect(arm).not.toHaveBeenCalledWith(true);

    move(pointerEvent({ clientX: -90, timeStamp: 10 }) as unknown as Event); // past the 80px arm
    expect(arm).toHaveBeenCalledWith(true);
    expect(node.style.transform).toBe("translateX(-90px)");
  });

  it("clears drag and arm on release", () => {
    const drag = vi.fn();
    const arm = vi.fn();
    const commit = vi.fn();
    const node = fakeNode();
    attachSwipe(node as unknown as HTMLElement, leftConfig, fakeHandlers({ drag, arm, commit }));
    node.listeners.get("pointerdown")!(pointerEvent({ clientX: 0, timeStamp: 0 }) as unknown as Event);
    node.listeners.get("pointermove")!(pointerEvent({ clientX: -90, timeStamp: 10 }) as unknown as Event);
    node.listeners.get("pointerup")!(pointerEvent({ clientX: -90, timeStamp: 10 }) as unknown as Event);
    expect(drag).toHaveBeenLastCalledWith(false);
    expect(arm).toHaveBeenLastCalledWith(false);
  });
});

describe("attachSwipe — commit", () => {
  it("eases to commitTransform, then calls commit() after the motion delay", () => {
    const commit = vi.fn();
    const node = fakeNode();
    attachSwipe(node as unknown as HTMLElement, leftConfig, fakeHandlers({ commit }));
    node.listeners.get("pointerdown")!(pointerEvent({ clientX: 0, timeStamp: 0 }) as unknown as Event);
    node.listeners.get("pointermove")!(pointerEvent({ clientX: -90, timeStamp: 10 }) as unknown as Event);
    node.listeners.get("pointerup")!(pointerEvent({ clientX: -90, timeStamp: 10 }) as unknown as Event);

    expect(node.style.transform).toBe("translateX(-110%)");
    expect(commit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(130);
    expect(commit).toHaveBeenCalledOnce();
  });

  it("a re-tap during the commit-ease window does not cancel the pending commit", () => {
    // gesture.release() resets gesture.active synchronously, well before the eased commit
    // transform finishes and commit() actually fires — a naive re-entry guard on gesture.active
    // alone would let a re-tap in that window clearTimeout the pending commit and silently drop
    // it. The `committing` flag closes that window.
    const commit = vi.fn();
    const node = fakeNode();
    attachSwipe(node as unknown as HTMLElement, leftConfig, fakeHandlers({ commit }));
    node.listeners.get("pointerdown")!(pointerEvent({ clientX: 0, timeStamp: 0 }) as unknown as Event);
    node.listeners.get("pointermove")!(pointerEvent({ clientX: -90, timeStamp: 10 }) as unknown as Event);
    node.listeners.get("pointerup")!(pointerEvent({ clientX: -90, timeStamp: 10 }) as unknown as Event);

    // Re-tap inside the ~130ms commit-ease window, before the delayed commit() has fired.
    node.listeners.get("pointerdown")!(pointerEvent({ clientX: -90, timeStamp: 20 }) as unknown as Event);
    node.listeners.get("pointermove")!(pointerEvent({ clientX: -50, timeStamp: 25 }) as unknown as Event);

    vi.advanceTimersByTime(130);
    expect(commit).toHaveBeenCalledOnce();
  });

  it("a row that stays (commitTransform '') eases back to rest instead of exiting", () => {
    const commit = vi.fn();
    const node = fakeNode();
    attachSwipe(node as unknown as HTMLElement, rightConfig, fakeHandlers({ commit }));
    node.listeners.get("pointerdown")!(pointerEvent({ clientX: 0, timeStamp: 0 }) as unknown as Event);
    node.listeners.get("pointermove")!(pointerEvent({ clientX: 90, timeStamp: 10 }) as unknown as Event);
    node.listeners.get("pointerup")!(pointerEvent({ clientX: 90, timeStamp: 10 }) as unknown as Event);

    expect(node.style.transform).toBe("");
    vi.advanceTimersByTime(130);
    expect(commit).toHaveBeenCalledOnce();
  });
});

describe("attachSwipe — settle back", () => {
  it("settles to rest without committing when released short of the threshold", () => {
    const commit = vi.fn();
    const node = fakeNode();
    attachSwipe(node as unknown as HTMLElement, leftConfig, fakeHandlers({ commit }));
    node.listeners.get("pointerdown")!(pointerEvent({ clientX: 0, timeStamp: 0 }) as unknown as Event);
    node.listeners.get("pointermove")!(pointerEvent({ clientX: -30, timeStamp: 10 }) as unknown as Event);
    node.listeners.get("pointerup")!(pointerEvent({ clientX: -30, timeStamp: 10 }) as unknown as Event);

    expect(node.style.transform).toBe("");
    expect(node.style.transition).toContain("180ms");
    vi.advanceTimersByTime(200);
    expect(commit).not.toHaveBeenCalled();
  });
});

describe("attachSwipe — click suppression", () => {
  it("ignores the click that the browser sends right after a drag", () => {
    const node = fakeNode();
    attachSwipe(node as unknown as HTMLElement, leftConfig, fakeHandlers());
    node.listeners.get("pointerdown")!(pointerEvent({ clientX: 0, timeStamp: 0 }) as unknown as Event);
    node.listeners.get("pointermove")!(pointerEvent({ clientX: -30, timeStamp: 10 }) as unknown as Event);
    node.listeners.get("pointerup")!(pointerEvent({ clientX: -30, timeStamp: 10 }) as unknown as Event);

    const click = node.listeners.get("click")!;
    const preventDefault = vi.fn();
    const stopPropagation = vi.fn();
    click({ preventDefault, stopPropagation } as unknown as Event);
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(stopPropagation).toHaveBeenCalledOnce();

    // Only the click immediately after a drag is swallowed — a later plain click passes through.
    const preventDefault2 = vi.fn();
    click({ preventDefault: preventDefault2, stopPropagation: vi.fn() } as unknown as Event);
    expect(preventDefault2).not.toHaveBeenCalled();
  });
});

describe("attachSwipe — release edge cases", () => {
  it("does not commit when the row was disabled before the release", () => {
    const commit = vi.fn();
    let enabled = true;
    const node = fakeNode();
    attachSwipe(node as unknown as HTMLElement, leftConfig, fakeHandlers({ commit, enabled: () => enabled }));
    node.listeners.get("pointerdown")!(pointerEvent({ clientX: 0, timeStamp: 0 }) as unknown as Event);
    node.listeners.get("pointermove")!(pointerEvent({ clientX: -90, timeStamp: 10 }) as unknown as Event);
    enabled = false;
    node.listeners.get("pointerup")!(pointerEvent({ clientX: -90, timeStamp: 10 }) as unknown as Event);
    vi.advanceTimersByTime(200);
    expect(commit).not.toHaveBeenCalled();
    expect(node.style.transform).toBe("");
  });

  it("clears the inline transition once the commit lands", () => {
    const node = fakeNode();
    attachSwipe(node as unknown as HTMLElement, rightConfig, fakeHandlers());
    node.listeners.get("pointerdown")!(pointerEvent({ clientX: 0, timeStamp: 0 }) as unknown as Event);
    node.listeners.get("pointermove")!(pointerEvent({ clientX: 90, timeStamp: 10 }) as unknown as Event);
    node.listeners.get("pointerup")!(pointerEvent({ clientX: 90, timeStamp: 10 }) as unknown as Event);
    vi.advanceTimersByTime(130);
    expect(node.style.transition).toBe("");
  });

  it("does not swallow a click that arrives long after the drag", () => {
    const node = fakeNode();
    attachSwipe(node as unknown as HTMLElement, leftConfig, fakeHandlers());
    node.listeners.get("pointerdown")!(pointerEvent({ clientX: 0, timeStamp: 0 }) as unknown as Event);
    node.listeners.get("pointermove")!(pointerEvent({ clientX: -30, timeStamp: 10 }) as unknown as Event);
    node.listeners.get("pointerup")!(pointerEvent({ clientX: -30, timeStamp: 10 }) as unknown as Event);
    const preventDefault = vi.fn();
    node.listeners.get("click")!({ preventDefault, stopPropagation: vi.fn(), timeStamp: 5000 } as unknown as Event);
    expect(preventDefault).not.toHaveBeenCalled();
  });
});

describe("attachSwipe — cancel never commits", () => {
  it("settles back on a pointercancel without calling commit", () => {
    const commit = vi.fn();
    const node = fakeNode();
    attachSwipe(node as unknown as HTMLElement, leftConfig, fakeHandlers({ commit }));
    node.listeners.get("pointerdown")!(pointerEvent({ clientX: 0, timeStamp: 0 }) as unknown as Event);
    node.listeners.get("pointermove")!(pointerEvent({ clientX: -90, timeStamp: 10 }) as unknown as Event); // past armPx
    node.listeners.get("pointercancel")!(pointerEvent({ clientX: -90, timeStamp: 10 }) as unknown as Event);

    vi.advanceTimersByTime(200);
    expect(commit).not.toHaveBeenCalled();
  });
});

describe("attachSwipe — ignored pointers", () => {
  it("ignores a pointerdown when enabled is false", () => {
    const drag = vi.fn();
    const node = fakeNode();
    attachSwipe(node as unknown as HTMLElement, leftConfig, fakeHandlers({ enabled: () => false, drag }));
    node.listeners.get("pointerdown")!(pointerEvent({ clientX: 0, timeStamp: 0 }) as unknown as Event);
    node.listeners.get("pointermove")!(pointerEvent({ clientX: -90, timeStamp: 10 }) as unknown as Event);
    expect(drag).not.toHaveBeenCalled();
    expect(node.style.transform).toBeUndefined();
  });

  it("ignores a non-primary pointer or a non-left button", () => {
    const node = fakeNode();
    attachSwipe(node as unknown as HTMLElement, leftConfig, fakeHandlers());
    node.listeners.get("pointerdown")!(pointerEvent({ isPrimary: false }) as unknown as Event);
    node.listeners.get("pointermove")!(pointerEvent({ clientX: -90, timeStamp: 10 }) as unknown as Event);
    expect(node.style.transform).toBeUndefined();

    node.listeners.get("pointerdown")!(pointerEvent({ button: 2 }) as unknown as Event);
    node.listeners.get("pointermove")!(pointerEvent({ clientX: -90, timeStamp: 10 }) as unknown as Event);
    expect(node.style.transform).toBeUndefined();
  });
});
