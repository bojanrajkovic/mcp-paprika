import { scheduler } from "node:timers/promises";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SyncOutcome } from "../kernel/sync.js";

import { SILENT_LOG } from "../utils/log.js";
import {
  BOOT_PACE,
  MAX_CONVERGING_MISSES,
  nextSyncPace,
  PARTIAL_RETRY_MS,
  runSyncLoop,
  startBackgroundSync,
  type SyncPace,
} from "./sync-loop.js";

// ---------------------------------------------------------------------------
// nextSyncPace
// ---------------------------------------------------------------------------

describe("nextSyncPace", () => {
  const INTERVAL = 15 * 60_000;
  const steady: SyncPace = { kind: "steady" };

  it("starts converging, so a zero-progress first loop cycle after boot still retries fast", () => {
    expect(nextSyncPace(BOOT_PACE, "core_aborted", INTERVAL)).toEqual({
      pace: { kind: "converging", misses: 1 },
      delayMs: PARTIAL_RETRY_MS,
    });
  });

  it("settles to the interval after an ok cycle", () => {
    expect(nextSyncPace(BOOT_PACE, "ok", INTERVAL)).toEqual({ pace: steady, delayMs: INTERVAL });
  });

  it("starts converging on a partial cycle, even from steady", () => {
    expect(nextSyncPace(steady, "core_partial", INTERVAL)).toEqual({
      pace: { kind: "converging", misses: 0 },
      delayMs: PARTIAL_RETRY_MS,
    });
  });

  it("resets the miss count when a converging cycle makes progress again", () => {
    expect(nextSyncPace({ kind: "converging", misses: 2 }, "core_partial", INTERVAL).pace).toEqual({
      kind: "converging",
      misses: 0,
    });
  });

  it(`falls back to the interval on the ${MAX_CONVERGING_MISSES.toString()}th zero-progress pass in a row`, () => {
    let pace: SyncPace = { kind: "converging", misses: 0 };
    const delays: number[] = [];
    for (let i = 0; i < MAX_CONVERGING_MISSES; i++) {
      const next = nextSyncPace(pace, "core_aborted", INTERVAL);
      pace = next.pace;
      delays.push(next.delayMs);
    }
    expect(delays).toEqual([...Array<number>(MAX_CONVERGING_MISSES - 1).fill(PARTIAL_RETRY_MS), INTERVAL]);
    expect(pace).toEqual(steady);
  });

  it.each(["core_aborted", "flush_failed", "contract_breach"] as const)(
    "keeps the interval for a %s cycle when steady, so an outage doesn't speed the loop up",
    (outcome) => {
      expect(nextSyncPace(steady, outcome, INTERVAL)).toEqual({ pace: steady, delayMs: INTERVAL });
    },
  );

  it("waits out a login throttle before the next try, and still gives up after the same number of tries", () => {
    const THROTTLED = 5 * 60_000;
    let pace: SyncPace = BOOT_PACE;
    const delays: number[] = [];
    for (let i = 0; i < MAX_CONVERGING_MISSES; i++) {
      const next = nextSyncPace(pace, "core_aborted", INTERVAL, THROTTLED);
      pace = next.pace;
      delays.push(next.delayMs);
    }
    expect(delays).toEqual([THROTTLED + 1_000, THROTTLED + 1_000, INTERVAL]);
    expect(pace).toEqual(steady);
  });

  it("never retries slower than the interval itself", () => {
    expect(nextSyncPace(steady, "core_partial", 30_000).delayMs).toBe(30_000);
  });
});

// ---------------------------------------------------------------------------
// runSyncLoop
// ---------------------------------------------------------------------------

describe("runSyncLoop", () => {
  it("calls onCycle immediately (before the first interval elapses)", async () => {
    const onCycle = vi.fn().mockResolvedValue("ok");

    const handle = runSyncLoop(onCycle, 10_000); // very long interval — should never fire

    // Yield one microtask turn so the async IIFE's first `await onCycle()` resolves
    await new Promise<void>((r) => setTimeout(r, 0));

    expect(onCycle).toHaveBeenCalledTimes(1);
    handle.stop();
  });

  it("calls onCycle multiple times across short intervals then stabilises after stop()", async () => {
    const onCycle = vi.fn().mockResolvedValue("ok");

    const INTERVAL = 15; // ms — small enough to get ≥2 calls quickly

    const handle = runSyncLoop(onCycle, INTERVAL);

    // Wait long enough for at least 2 cycles to complete (first immediate + 1 interval)
    await new Promise<void>((r) => setTimeout(r, INTERVAL * 3));

    const countBeforeStop = onCycle.mock.calls.length;
    expect(countBeforeStop).toBeGreaterThanOrEqual(2);

    handle.stop();

    // Wait one more interval — count must not grow after stop()
    await new Promise<void>((r) => setTimeout(r, INTERVAL * 2));

    expect(onCycle.mock.calls.length).toBe(countBeforeStop);
  });

  it("does not kill the loop when onCycle throws", async () => {
    let callCount = 0;
    const onCycle = vi.fn().mockImplementation(async () => {
      callCount++;
      throw new Error("sync failed");
    });

    const INTERVAL = 15;
    const handle = runSyncLoop(onCycle, INTERVAL);

    // Give it time for multiple failing cycles
    await new Promise<void>((r) => setTimeout(r, INTERVAL * 3));

    expect(callCount).toBeGreaterThanOrEqual(2);

    handle.stop();
  });

  it("stop() aborts the in-flight wait promptly, with no extra onCycle calls", async () => {
    const onCycle = vi.fn().mockResolvedValue("ok");

    const INTERVAL = 500; // long interval — only the immediate call should fire

    const handle = runSyncLoop(onCycle, INTERVAL);

    // Wait for the first immediate cycle, then stop before the next interval fires
    await new Promise<void>((r) => setTimeout(r, 20));
    handle.stop();

    const countAfterStop = onCycle.mock.calls.length;
    expect(countAfterStop).toBe(1);

    // Wait well past the interval — confirm the count is still 1
    await new Promise<void>((r) => setTimeout(r, INTERVAL + 50));
    expect(onCycle.mock.calls.length).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// startBackgroundSync (#698)
// ---------------------------------------------------------------------------

describe("startBackgroundSync after a login throttled at startup", () => {
  const MINUTE = 60_000;
  const INTERVAL = 15 * MINUTE;
  const THROTTLED_UNTIL = 5 * MINUTE;
  let handle: { stop(): void } | undefined;

  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
    // Fake timers don't reach node:timers/promises, which the loop sleeps on.
    vi.spyOn(scheduler, "wait").mockImplementation(
      (ms, options) =>
        new Promise((resolve, reject) => {
          setTimeout(resolve, ms);
          options?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
  });
  afterEach(() => {
    handle?.stop();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  /** A kernel whose cycles fail until `recoversAt`, recording when each one ran. */
  function start(enabled: boolean, recoversAt: number): { cycles: number[] } {
    const cycles: number[] = [];
    let synced = recoversAt <= 0;
    const kernel = {
      runBoot: () => Promise.resolve(),
      hasSynced: () => synced,
      syncOnce: () => {
        cycles.push(Date.now());
        synced ||= Date.now() >= recoversAt;
        const outcome: SyncOutcome = synced ? "ok" : "core_aborted";
        return Promise.resolve({ outcome, results: [] });
      },
    };
    const client = { loginThrottledForMs: () => Math.max(0, THROTTLED_UNTIL - Date.now()) };
    handle = startBackgroundSync(kernel, client, { enabled, interval: INTERVAL }, SILENT_LOG);
    return { cycles };
  }

  it("retries right after the throttle ends, then keeps the interval", async () => {
    const { cycles } = start(true, THROTTLED_UNTIL);
    await vi.advanceTimersByTimeAsync(21 * MINUTE);
    expect(cycles).toEqual([0, THROTTLED_UNTIL + 1_000, THROTTLED_UNTIL + 1_000 + INTERVAL]);
  });

  it("with sync disabled, retries until one cycle succeeds, then stops", async () => {
    const { cycles } = start(false, THROTTLED_UNTIL);
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(cycles).toEqual([0, THROTTLED_UNTIL + 1_000]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("with sync disabled, never syncs again if the boot sync succeeded", async () => {
    const { cycles } = start(false, 0);
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(cycles).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
