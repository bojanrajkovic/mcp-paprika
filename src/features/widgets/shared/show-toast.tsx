import { toast } from "sonner";

export interface ToastAction {
  readonly label: string;
  readonly onClick: () => void;
}

const DURATION_MS = 2600;
const ACTION_DURATION_MS = 3500;

let current: string | number | undefined;

/**
 * Dismisses the toast on screen, then shows a new one. Each toast needs its own ID, because Sonner
 * removes a toast by ID 200ms after a click on its action. If a newer toast used the same ID,
 * Sonner would remove that toast too.
 */
function replace(show: () => string | number): void {
  dismissToast();
  current = show();
}

/** Removes the toast on screen. Call this when a change makes the toast's action out of date. */
export function dismissToast(): void {
  if (current !== undefined) toast.dismiss(current);
  current = undefined;
}

export const showInfo = (message: string, action?: ToastAction): void =>
  replace(() => toast(message, { duration: action ? ACTION_DURATION_MS : DURATION_MS, action }));

/**
 * Shows an error toast. The `alert` role makes screen readers announce it immediately, but Sonner's
 * own live region is polite, so it waits for the current speech to finish.
 */
export const showError = (message: string): void =>
  replace(() => toast.error(<span role="alert">{message}</span>, { duration: DURATION_MS }));
