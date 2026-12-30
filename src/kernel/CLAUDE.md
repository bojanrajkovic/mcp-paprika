# Composition Kernel

The kernel builds the domain and feature modules in dependency order, runs their sync functions, and registers their tools and resources. Each tool can use only its own module's `state` and `writes`, the contracts of the modules it depends on (`deps`), and process-wide services (`infra`). Using a module that you didn't declare as a dependency is a compile error.

[ADR-0009](../../docs/adr/0009-domain-isolated-tool-modules-kernel.md) explains why we wrote our own kernel. The doc comments in `registry.ts`, `tool.ts`, and `resource.ts` describe the API.

## Modules

- **Run `pnpm generate:modules` after you add or remove a `module.ts`.**
- **If you move a module, fix its `declare module "../../kernel/registry.js"` path by hand.** It isn't an import, so refactoring tools miss it. A wrong path causes hundreds of unrelated type errors.
- **Keep the `as unknown as ErasedModule` cast in `defineModule`.** The kernel looks up modules by string ID, so it can't use their specific types. TypeScript checks those types where each tool is defined.
- **Put only stores, caches, and clients in `state`.** Functions that save changes go in `writes`, which only tools receive. A write that another module needs goes in `api`.

## Tools and resources

- **Let `defineTool` and `defineResource` handle registration, spans, metrics, and the log line for each call.** Don't add your own, and don't call `registerResource` or `tracedResourceRead` directly.
- **Pass readiness checks to `defineTool` as preconditions instead of checking inside the handler.** Use a named function, or annotate the parameter of an inline one. Without the annotation, TypeScript infers the tool's state as `unknown`.
- **Return precise types from a tool that has an `outputSchema`.** The compiler checks the handler's result against the schema. Annotating an inner `.match` branch as `Promise<CallToolResult>` turns that check off. Use `ErrorResult` for errors.
- **Don't add or remove `NoInfer` in `tool.ts`.** The handler's return type needs it. Adding it to the precondition array breaks type inference.

## Sync

```mermaid
flowchart LR
  R["reference<br/>(aisles, categories, meal types)"] --> C["core<br/>(recipes first)"] --> A["additive<br/>(meals, menus, photos)"] --> F["flush caches,<br/>then expire old pending writes"]
  C -->|"a sync function fails"| X["cycle stops:<br/>no flush, no changes reported"]
```

- **When a sync function fails, it returns an `err` instead of throwing.** A failure in the reference or additive tier is logged, and the cycle continues. A failure in the core tier stops the cycle ([ADR-0010](../../docs/adr/0010-reference-sync-tier.md)).
- **Recipes sync first in the core tier,** so that a later failure can't leave the recipe tools waiting for a first sync.
- **A sync function must flush its cache before it returns `PartialSyncError`,** because the kernel skips its own flush when a cycle stops early.
- **`syncOnce` runs one cycle at a time.** The background loop relies on this, because its first cycle can start while the startup cycle is still running.
- **`onIndexReady` runs after the first sync cycle ends, even if that cycle failed.** After a failed cycle, the stores may have only the data from the disk cache.
- **Under stdio, the server connects to the client before it calls Paprika,** because a client gives up on a server that takes too long to respond. Under HTTP, startup waits up to `PAPRIKA_SYNC_BOOT_TIMEOUT` for the first sync. If the sync takes longer, it finishes in the background.
