# Test Support

Tests sit beside the code in `src/`. This directory holds shared helpers, fixtures, and `conformance/`, whose tests scan the whole source tree. [`CONTRIBUTING.md`](../CONTRIBUTING.md#testing) explains the kinds of tests and how to run them.

- **Test tools with the `it` that `kernelTest` returns.** It passes each test a harness that contains a module and its dependencies, without a sync or a transport.
- **Get a temporary folder from the `tempDir` fixture.** If the code under test reads `XDG_CACHE_HOME` or `XDG_CONFIG_HOME`, use `xdgDir` instead.
- **Import slow modules at the top of a file, not in a fixture function.** Vitest counts a fixture function's running time toward the test's time limit.
- **Use `connectInMemoryMcp` to check the tool list that a client sees.** The harness doesn't build that list.
- **Don't edit the files in `fixtures/wire-captures/`,** except the tests. Edit the capture in `docs/wire-captures/`, and then run `pnpm generate:fixtures`.
- **Import with relative paths, not aliases.**
