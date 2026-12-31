# Recipe hash fixtures

This tool checks that `computeRecipeHash` still matches Paprika. It runs the hash code from the macOS app on made-up recipes and saves the results as test fixtures.

You need a Mac with Paprika Recipe Manager 3, the Xcode command-line tools, and `jq`. If Paprika isn't in `/Applications`, set `PAPRIKA_FRAMEWORK` to the path of its `Paprika.framework`.

```bash
bash scripts/recipe-hash-fixtures/run.sh
pnpm vitest run src/paprika/recipe-hash.test.ts
```

If the test passes, the algorithm for new recipes hasn't changed. If it fails, Paprika changed its algorithm, and `src/paprika/recipe-hash.ts` needs the same change. Ignore the diff in the generated fixture file. The script always changes that file's formatting, and the hashes depend on the Mac's time zone.

To see the text that Paprika hashed, edit `run.sh` to copy `$tmp/fixtures.json` somewhere before it exits, and read `frameworkJson` in the copy.

These fixtures cover only new recipes outside the trash. For edits and the trash, the test uses hashes from the [recorded writes](../../docs/wire-captures/README.md), so checking those against a newer app needs a new recording.
