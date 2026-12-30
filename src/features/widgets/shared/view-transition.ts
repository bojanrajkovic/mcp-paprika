import { reduced } from "./motion.js";

type ViewTransitionDoc = Document & {
  startViewTransition?: (callback: () => void | Promise<void>) => {
    finished: Promise<void>;
  };
};

// The most recent transition per `dirAttr` key.
const latest = new Map<string, object>();

/**
 * Run `mutate` inside a View Transition so a view swap MORPHS instead of hard-cutting. Degrades to an
 * instant `mutate()` where the API is absent (Firefox) or the user prefers reduced motion.
 *
 * The API captures the "after" frame when `mutate` finishes, so `mutate` must update the DOM before
 * it finishes. In React, set state with `flushSync`. In Svelte, await `tick()`.
 *
 * `dirAttr` (e.g. `["cookVt", "fwd"]`) sets `documentElement.dataset[key] = value` for the duration of
 * the transition, so directional `::view-transition` CSS can key on it (the cook flow's slide
 * direction); it is cleared when the transition finishes. Omit it for a plain cross-fade + shared
 * element morph (the recipe-browser's browse ↔ detail swap).
 */
export function viewTransition(
  mutate: () => void | Promise<void>,
  dirAttr?: readonly [key: string, value: string],
): void {
  const doc = document as ViewTransitionDoc;
  if (reduced || typeof doc.startViewTransition !== "function") {
    void mutate();
    return;
  }
  const token = {};
  if (dirAttr) {
    latest.set(dirAttr[0], token);
    document.documentElement.dataset[dirAttr[0]] = dirAttr[1];
  }
  const transition = doc.startViewTransition(mutate);
  if (dirAttr) {
    // A new transition skips the running one, whose `finished` then settles while the new one is
    // still animating. Only the latest transition for a key may clear its attribute.
    const clear = (): void => {
      if (latest.get(dirAttr[0]) !== token) return;
      latest.delete(dirAttr[0]);
      delete document.documentElement.dataset[dirAttr[0]];
    };
    transition.finished.then(clear, clear);
  }
}
