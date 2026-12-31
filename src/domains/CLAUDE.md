# Domain Modules

Each directory is one domain: a group of related Paprika entities with their storage, sync, and tools. `module.ts` registers the domain with the [kernel](../kernel/CLAUDE.md), and its `defineModule(...)` call lists the domains that it depends on. `api.ts` holds the functions that other domains can call.

## Sharp edges

- **Reach another domain's data only through `ctx.deps`.** Import ID types, schemas, and pure functions directly, because they're stateless.
- **An `ids.ts` file imports only zod, and each ID type belongs to one domain.** Otherwise, two domains that refer to each other would create a circular import ([ADR-0016](../../docs/adr/0016-per-domain-uid-leafs.md)). A conformance test checks both requirements.
- **Don't rename a cache folder to match the source layout.** `recipe/category/` saves to `categories/` on disk. If you rename the folder, existing installations lose that cache.
- **Add `hasSynced` to a domain's `api.ts` only when another domain needs to check it.** A domain's own tools read it from their store.
- **Keep small things in one file.** A cache descriptor goes in `types.ts`, and a single sync function goes in `sync.ts`. Add a `syncs/` directory when there are several sync functions or they have tests, and a `disk.ts` when a cache needs its own code.
- **Put readiness checks in `tools/guards.ts` and pass them to `defineTool`.** Confirmation prompts belong in the handler, after its other checks, because the prompt includes the item's name and sometimes the number of items to delete.
- **Don't add `paprika://` resources.** Return data from tools and widgets instead ([ADR-0026](../../docs/adr/0026-drop-user-attached-resource-surface.md)).
