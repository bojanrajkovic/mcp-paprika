/**
 * True when the user prefers reduced motion. The module reads the media query once, when it loads.
 * `theme.css` turns off CSS animations and transitions, but it can't change a duration that JavaScript
 * sets, so pass that duration through `motion`.
 */
export const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Returns `ms`, or 0 when the user prefers reduced motion. */
export const motion = (ms: number): number => (reduced ? 0 : ms);
