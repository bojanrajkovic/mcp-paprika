/**
 * Prints the npm tag for a release. If the tag is `latest`, the publish workflow also moves the
 * container's `latest` tag to that release.
 *
 * Run: tsx scripts/npm-tag.ts v1.2.0, with every release's tag on stdin, one per line.
 */

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import semver from "semver";

export function npmTag(tag: string, releases: ReadonlyArray<string>): string {
  const version = semver.parse(tag);
  if (version === null) throw new Error(`The release tag "${tag}" isn't a version`);

  const [word] = version.prerelease;
  if (word !== undefined) return typeof word === "string" ? word : "next";

  // The range `*` matches every stable version, but no prerelease.
  if (semver.maxSatisfying([...releases, tag], "*") === tag) return "latest";

  // npm rejects tags that look like version ranges, such as `v2.1`, so the tag for an older
  // version starts with `release-`.
  return `release-${version.major.toString()}.${version.minor.toString()}`;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const releases = readFileSync(0, "utf8").split("\n").filter(Boolean);
  process.stdout.write(`${npmTag(process.argv[2] ?? "", releases)}\n`);
}
