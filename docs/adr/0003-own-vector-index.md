# ADR-0003: Write our own index for semantic search

**Status:** Accepted (2026-06-01)

## Context

Semantic search turns each recipe into a list of numbers (a vector) and finds the recipes whose vectors are closest to the question's. The server needs somewhere to keep those vectors between restarts, because creating them costs money. One person's library has hundreds or a few thousand recipes.

We used the Vectra library at first. It installed about 70 MB of packages that we never ran. It also saved each vector's length and didn't always update the length when the vector changed, so some results came back in the wrong order without an error.

## Decision

The server has its own small index. It keeps all vectors in one JSON file and compares the question with every one of them.

It calculates each vector's length again whenever it loads or saves one, and ignores the saved value. If the file is damaged, the server keeps a copy and builds a new index. A crash during a write can't damage the file, because the server writes a new file and then renames it over the old one.

The file uses the same format as Vectra's, so an index that Vectra wrote still loads.

## Rejected alternatives

- **Keep Vectra.** It installed packages that we never ran, and it sometimes returned results in the wrong order.
- **A vector database, an embedded SQL database, or a cloud service.** Each adds a process, native code, or an outside service to search one person's recipes.

## Consequences

- Search needs no extra packages or services, apart from the AI provider that creates the vectors.
- Every search reads every vector. That's fast enough for thousands of recipes, but a much larger library would need a different kind of index.
- We maintain the file format ourselves.
- Directions and nutrition aren't part of the vector, so search can't find a recipe by them. Editing them doesn't create a new vector, so it's free.
