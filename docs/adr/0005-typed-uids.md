# ADR-0005: Check the kind of a UID in TypeScript, not at run time

**Status:** Accepted (2026-06-02)

## Context

Every Paprika item has a UID, and items refer to each other by UID. The UIDs of a recipe and a meal look the same, so mixing them up is easy.

Paprika controls the format. It rejects a new item whose UID isn't a standard UUID, but it creates UIDs in other formats itself. We also can't assume that a reference is valid. Paprika can send an item before the item that it refers to, or keep a reference to something that was deleted.

## Decision

Each kind of UID has its own TypeScript type, so passing a meal's UID where a recipe's belongs is a compile error. At run time, the server checks only that a UID isn't empty.

Each domain defines the UID types for the entities that it owns, in a file that imports nothing from other domains. A domain that refers to another domain's entity imports the type from there.

A missing reference is `null`. The exception is an item without an aisle, whose aisle UID is an empty string.

## Rejected alternatives

- **Put the kind in the UID, such as `recipe_…`.** Paprika rejects a UID in that format.
- **Hide the kind in the digits of a valid UUID.** Existing items don't have it, and the Paprika apps keep creating items without it.
- **Give every existing item a new UID.** This would recreate the user's whole library, and Paprika's built-in items can't be recreated.
- **One file with all UID types.** It hides which domains depend on each other.
- **Define UID types beside the other types.** Two domains that refer to each other would import each other, and the server would crash at startup.
- **Use `null` for a missing aisle too.** The rest of the code expects the empty string, and the change wouldn't fix anything.

## Consequences

- TypeScript can't catch a UID of the wrong kind that arrives at run time, such as one from the model. The server looks it up and doesn't find an item.
- A valid UID can refer to an item that doesn't exist, so every lookup must handle that.
- A test checks that each UID type has one owner. It reads the source text, so unusual code could get past it.
- If this server ever stores its own data, we can put the kind in the UID.
