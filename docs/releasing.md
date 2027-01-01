# Releasing

Every release publishes two things:

- the npm package `@bojanrajkovic/mcp-paprika`
- the container image `ghcr.io/bojanrajkovic/mcp-paprika`, for amd64 and arm64

```mermaid
flowchart LR
  M["commits on main"] --> PR["release PR:<br/>version and changelog"]
  PR -->|merge| R["GitHub release"]
  R --> S["image scan"] --> I["container image"] --> N["npm package"]
```

## Stable releases

[release-please](https://github.com/googleapis/release-please) keeps a release PR open with the next version and the changelog. **To publish a release, merge that PR.** release-please then creates a GitHub release, which starts the publish workflow.

- Only `feat`, `fix`, `perf`, `refactor`, and breaking changes appear in the changelog.
- The workflow publishes the image first, then the npm package. If the scan finds a critical vulnerability that has a fix, the workflow fails before it publishes anything.
- If the workflow fails for another reason, such as a network error, re-run all jobs. Don't re-run only the failed jobs, because they don't check whether a higher version has been released since.

To fix an older version:

1. Create a hotfix branch from that version's tag, add the fix, and change the version in `package.json`.
2. Copy `publish.yml` and `publish-container.yml` from `main` to the branch. GitHub runs the workflow files from the commit that the new release's tag points to. If the branch still has the old files, they can move `latest` back to the version that you're releasing.
3. Create the release from the branch by hand.

The `latest` tag stays on the highest stable version, both on npm and on ghcr.io. On npm, the workflow tags the fixed version with its minor version, such as `release-2.1`.

## Prereleases

Publish a prerelease to try the real package and image before a stable release.

1. Create the release:

   ```sh
   gh release create v1.2.0-beta.0 --target main --prerelease --notes "Testing 1.2.0"
   ```

2. Install `@bojanrajkovic/mcp-paprika@beta`, or pull the image with the tag `1.2.0-beta.0`, and try it.
3. If the prerelease works, merge the release PR. Don't merge anything else into `main` first, or the stable release will include changes that you didn't test.
4. If the prerelease doesn't work, fix the problem and create a new one tagged `v1.2.0-beta.1`. Don't reuse a tag.

**Always pass `--prerelease`.** Without it, GitHub shows the test version as a stable release.

The workflow uses the word in the version, such as `beta` or `rc`, as the npm tag. For a version without a word, such as `1.2.0-0`, the workflow uses `next`. A prerelease doesn't change `package.json`, the changelog, or the release PR.

To test a change to the publish workflow, use `--target` to create the prerelease from your PR branch. The prerelease still uses `scripts/npm-tag.ts` from `main`, so test a change to that script with its unit tests.

## Verifying a published image

```sh
IMAGE=ghcr.io/bojanrajkovic/mcp-paprika:1.2.0

# Where and how the image was built
gh attestation verify "oci://$IMAGE" --owner bojanrajkovic \
  --predicate-type https://slsa.dev/provenance/v1

# The list of packages in the image
gh attestation verify "oci://$IMAGE" --owner bojanrajkovic \
  --predicate-type https://spdx.dev/Document/v2.3

# The signature
cosign verify "$IMAGE" \
  --certificate-identity-regexp '^https://github\.com/bojanrajkovic/mcp-paprika/' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

Use cosign 3. Cosign 2.6 also works if you add `--new-bundle-format`. Older versions report "no signatures found" for an image that is signed correctly.

## Deleting a release

Normally, leave published versions in place. If you must delete one, for example because it contains a secret:

```sh
TAG=v1.2.0-beta.0

gh release delete "$TAG" --yes --cleanup-tag

gh api --paginate /user/packages/container/mcp-paprika/versions \
  --jq ".[] | select(.metadata.container.tags | index(\"${TAG#v}\")) | .id" |
  xargs -I{} gh api -X DELETE "/user/packages/container/mcp-paprika/versions/{}"

npm unpublish "@bojanrajkovic/mcp-paprika@${TAG#v}"
```

- **The image command deletes only the tagged version.** The amd64 and arm64 images stay available by digest. To delete those too, first list their digests with `docker manifest inspect`.
- **npm limits unpublishing, and the limits are stricter after 72 hours.** See the [npm unpublish policy](https://docs.npmjs.com/policies/unpublish).
- **The signature stays in a public log that nobody can edit.**
- **Replace any secret that was published,** even after you delete the release.

## Setting up a fork

- release-please runs as a GitHub App, because a release created with the default GitHub token doesn't start the publish workflow. Set the `RELEASE_APP_ID` variable and the `RELEASE_APP_PRIVATE_KEY` secret.
- GitHub makes a new container package private. Make it public once in the package's settings.
