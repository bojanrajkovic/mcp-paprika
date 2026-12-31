# ADR-0007: Build the server from modules that declare their dependencies

**Status:** Accepted (2026-06-03)

## Context

Every tool used to receive every store and service in the server. A recipe tool could read the pantry by accident without causing an error. Adding an entity meant editing several central lists.

Some tools do need more than one domain. Adding a grocery item, for example, needs the aisles.

## Decision

Each domain is a module. It declares which other domains it depends on, and it publishes the functions that they may call. A tool can use only its own module's data and the published functions of the modules that it declared. Using anything else is a compile error.

A small layer of our own, the [kernel](../../src/kernel/CLAUDE.md), builds the modules in the right order and registers their tools. Each module also supplies the code that syncs its own data, and the kernel only decides when to run it.

A domain owns an entity if it's the only domain that uses it. When two domains use an entity, such as an aisle, we put it in its own domain.

A module keeps its data apart from the functions that change it. Only tools receive those functions, because a module's sync function writes to the store directly.

## Rejected alternatives

- **Effect.** It would replace how the whole codebase handles errors.
- **NestJS.** It isolates services, but MCP tools are registered outside it.
- **Fastify plugins.** Their isolation exists only at run time.
- **Dependency injection libraries (typed-inject, awilix).** They can't limit what each tool can access. They also can't express that the first sync must finish before the search index is built.
- **One module per entity.** Many modules would have circular dependencies.
- **One central sync function.** It would have to know about every store.

## Consequences

- To add a domain, add a folder. You must also run `pnpm generate:modules`, or the server starts without the domain and doesn't log a warning.
- We have to keep each module's published functions few and stable.
- A domain can import a UID type from another domain without declaring the dependency, and no test catches it.
- The cache folders on disk don't follow the source layout. Renaming them would lose the cache of every existing installation.
