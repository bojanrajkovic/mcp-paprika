# Paprika's sync API

Paprika doesn't document the API that its apps use to sync. This page describes what we learned by recording the macOS app and testing requests against the live server. The [recordings](wire-captures/README.md) show the exact fields, and `src/paprika/` has our client.

Our tests compare the code with those recordings, so they can't detect a change in Paprika until someone records the app again.

## Requests

Log in with a form-encoded POST to `/api/v1/account/login/`, which returns a token. Every other request goes to `/api/v2/sync/` with that token.

Writes are multipart forms. The JSON body is compressed with gzip and sent as the `data` field, and Paprika rejects plain JSON. The shape of the body depends on the URL:

| URL                                    | Body                                     |
| -------------------------------------- | ---------------------------------------- |
| `/recipe/{uid}/` and `/photo/{uid}/`   | One object, with the UID in the body too |
| Everything else, such as `/groceries/` | An array, even for one item              |

The same request creates and updates items. If Paprika already has an item with that UID, it updates the item. Otherwise, it creates one.

**A write replaces the whole object.** Send every field, including the ones that didn't change. The app leaves out a few fields that Paprika returns. We leave out two of them, the pantry's `notes` and `location_uid`.

**Dates are `yyyy-MM-dd HH:mm:ss` with no time zone.** The time on a meal's date is always midnight. Paprika responds to an ISO 8601 date with a 500 error that doesn't identify the field.

After each saved change, our client sends a POST to `/notify/` so that other devices sync sooner.

## Errors

**Paprika reports some errors with status 200.** The body is then `{"error": {"message": "…"}}` instead of `{"result": …}`. Examples are `Invalid uid.`, `Recipe not found.`, and `Too many attempts`, which means that Paprika is limiting logins.

Too many logins can lock the account out for a while. Our client therefore never retries a rate-limited login, and it waits after any failed login before it logs in again. We've never recorded the message for a wrong password, so our client recognizes it by likely words such as "password" or "invalid email".

## UIDs

Paprika accepts more UID formats than it lets clients create:

| Format                                      | Where it appears                                          | Can we create it? |
| ------------------------------------------- | --------------------------------------------------------- | ----------------- |
| UUID: 8-4-4-4-12 hex digits, in either case | Most items                                                | Yes               |
| 64 hex digits                               | Built-in aisles, meal types, and the default grocery list | No                |
| `<uuid>-<number>-<hex>`                     | Imported and shared recipes, and some categories          | No                |

We can still update an item whose UID is in one of the last two formats. We create uppercase UUIDs, as the app does, and treat every UID as plain text ([ADR-0007](adr/0007-uid-branding-compile-time-only.md)).

## Deleting

Only recipes have a trash:

| Action                      | What to send                                                                            | Reversible |
| --------------------------- | --------------------------------------------------------------------------------------- | ---------- |
| Move a recipe to the trash  | The recipe with `in_trash: true` and a new `hash`                                       | Yes        |
| Delete a recipe permanently | The recipe with `in_trash: true`, `deleted: true`, and its current `hash` and `created` | No         |
| Delete anything else        | The item with `deleted: true`                                                           | No         |

For a permanent delete, send the hash that Paprika already has. When we tested recipe writes that included `deleted`, Paprika rejected empty and made-up hashes with a 500 error. We don't know exactly what it checks.

There's no bulk delete. To clear a grocery list, send all its items with `deleted: true`.

## Recipe hashes

Paprika lists each recipe as a UID and a `hash`, and its apps download a recipe only when the hash changes. Paprika doesn't compute the hash. It stores whatever a client sends, so send a new hash with every recipe write. Otherwise, the other apps keep showing the old version.

We worked out the algorithm from the macOS app. The hash covers every field, including whether the recipe is in the trash and what its previous hash was. `src/paprika/recipe-hash.ts` describes each step. The tests check it against hashes that [Paprika's own code produced](../scripts/recipe-hash-fixtures/README.md) and hashes from recorded writes.

Some recipes from before 2020 have hashes that neither we nor the current app can reproduce. The mismatch is harmless, because a client compares a recipe's hash only with the one that it saved earlier.

## Photos

A photo is two images with two UIDs. The recipe's `photo` field contains the thumbnail's filename. Its `photo_large` field contains the filename of the full image, which is also a separate photo entity. Attaching a photo takes three requests, in this order:

```mermaid
sequenceDiagram
  participant C as Client
  participant P as Paprika
  C->>P: POST /recipe/{uid}/ with the thumbnail
  C->>P: POST /photo/{uid}/ with the full image
  C->>P: POST /recipe/{uid}/ again, without an image
```

Send each image as a raw JPEG in a form part named `photo_upload`. Don't compress it with gzip. The recipe's `photo_hash` is the SHA-256 of the thumbnail, and the photo's own `hash` is the SHA-256 of the full image. To delete a photo, send it with `deleted: true` and its original hash.

**The photo list has no download links.** Read `/photo/{uid}/` to get a `photo_url` that works for a short time. We haven't recorded that request, so the tests for it use responses that we wrote by hand. A recipe has its own `photo_url` field, which is empty for uploaded photos.

## Groceries and aisles

**An item without an aisle has a null `aisle_uid`.** We store it as an empty string.

**Clients record which aisle an ingredient belongs to.** Paprika stores each ingredient's aisle in a separate list, and it doesn't update that list when a client adds a grocery item. When the caller specifies an aisle, we also save an ingredient record, so that the next item with that ingredient goes to the same aisle.
