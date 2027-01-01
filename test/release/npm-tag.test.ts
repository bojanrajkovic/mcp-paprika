import { describe, expect, it } from "vitest";

import { npmTag } from "../../scripts/npm-tag.js";

// `gh release list` prints the newest release first, and the list includes prereleases.
const RELEASES = ["v2.1.1", "v2.2.0", "v2.2.0-beta.0", "v2.1.0", "v1.10.0", "v1.9.0"];

describe("npmTag", () => {
  it.each([
    ["the highest stable version", "v2.2.0", "latest"],
    ["a version that isn't in the list yet", "v2.10.0", "latest"],
    ["a fix for an older version", "v2.1.1", "release-2.1"],
    ["a version whose minor number has two digits", "v1.10.1", "release-1.10"],
    ["a beta", "v3.0.0-beta.0", "beta"],
    ["a release candidate", "v2.2.1-rc.1", "rc"],
    ["a prerelease without a word", "v2.3.0-0", "next"],
  ])("tags %s (%s) as %s", (_case, tag, expected) => {
    expect(npmTag(tag, RELEASES)).toBe(expected);
  });

  it("rejects a tag that isn't a version", () => {
    expect(() => npmTag("nightly", RELEASES)).toThrow("nightly");
  });
});
