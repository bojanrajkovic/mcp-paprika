import { toast } from "sonner";

// Every toast has the same id, so a new one replaces the one on screen.
const ID = "widget";
const DURATION_MS = 2600;

export const showInfo = (message: string): void => void toast(message, { id: ID, duration: DURATION_MS });

/**
 * Shows an error toast. The `alert` role makes screen readers announce it immediately, but Sonner's
 * own live region is polite, so it waits for the current speech to finish.
 */
export const showError = (message: string): void =>
  void toast.error(<span role="alert">{message}</span>, { id: ID, duration: DURATION_MS });
