import { Settings } from "luxon";
import { onTestFinished } from "vitest";

/**
 * Sets Luxon's clock to 9 PM on Sunday, June 14, 2026 in New York, when it's already Monday in UTC.
 * Restores the real clock and time zone when the current test finishes.
 */
export function useSundayEveningInNewYork(): void {
  Settings.defaultZone = "America/New_York";
  Settings.now = () => Date.UTC(2026, 5, 15, 1);
  onTestFinished(() => {
    Settings.defaultZone = "system";
    Settings.now = () => Date.now();
  });
}
