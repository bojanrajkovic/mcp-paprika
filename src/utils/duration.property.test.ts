import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { parseDuration } from "./duration.js";

describe("Duration property-based tests", () => {
  describe("Numeric input", () => {
    it("parseDuration(n) returns Ok with a Duration of n minutes for any non-negative finite number", () => {
      fc.assert(
        fc.property(
          fc.double({
            min: 0,
            max: 100000,
            noNaN: true,
          }),
          (num) => {
            // Filter out Infinity
            if (!Number.isFinite(num)) {
              return;
            }

            parseDuration(num).match(
              (duration) => {
                expect(duration.as("minutes")).toBeCloseTo(num, 5);
              },
              () => {
                expect.fail("Expected Ok but got Err");
              },
            );
          },
        ),
      );
    });
  });
});
