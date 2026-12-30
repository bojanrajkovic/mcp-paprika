import { createHash } from "node:crypto";

import type { Recipe } from "../domains/recipe/types.js";

/**
 * Computes a content hash for a recipe, so that writes send a stable `hash` instead of
 * `""` (which forces the next sync to re-fetch the recipe to reconcile). The algorithm
 * comes from the shipped `Paprika.framework`'s `Recipe.hashValues` getter. The result
 * matches the app's hash for new recipes (#167).
 *
 * Algorithm:
 *
 *   hash = UPPERCASE_HEX( SHA256( NSJSONSerialization(hashValues, options: 0) ) )
 *
 * `hashValues` is a JSON **array** (not an object) of 27 fields sorted
 * alphabetically by their wire key. Per-field rules:
 *
 * - `categories` → the category UIDs sorted ascending by plain code-unit order
 *   (`Array.prototype.sort()`), emitted as a nested array. The live framework
 *   canonicalizes its category Set to this order regardless of insertion order.
 * - `hash` → always `null` here. The app uses the recipe's previous hash, or `null` if
 *   the recipe is new. Sync still works: Paprika stores whatever hash a client sends,
 *   except on a permanent delete, which must repeat the stored hash. Sync only checks
 *   whether the stored hash differs from the cached one.
 * - `in_trash` → the real value. Other Paprika apps fetch a recipe again only when its
 *   hash changes, so without this field they'd never see a recipe move to or from the
 *   trash.
 * - `deleted` → always `false`, because a permanent delete repeats the stored hash.
 * - `image_url`, `photo`, `photo_hash`, `photo_large`, `scale` → emitted **as-is**
 *   (the stored value: `null` stays `null`, `""` stays `""`). No coercion.
 * - Every other string field → `value ?? ""` (the framework stores these as `""`
 *   when empty, never `null`).
 * - `rating` → integer; `is_pinned` / `on_favorites` → booleans.
 *
 * Serialization matches `NSJSONSerialization` with `options: 0`: compact, UTF-8,
 * and — the one place Node's `JSON.stringify` diverges from Foundation — forward
 * slashes escaped (`/` → `\/`). Slashes only ever appear inside string values, so a
 * global replace on the serialized output is exact.
 */
export function computeRecipeHash(recipe: Readonly<Recipe>): string {
  // Order matters: alphabetical by wire key. Do not reorder.
  const hashValues: ReadonlyArray<unknown> = [
    [...recipe.categories].sort(), // categories
    recipe.cookTime ?? "", // cook_time
    recipe.created, // created
    false, // deleted (always false)
    recipe.description ?? "", // description
    recipe.difficulty ?? "", // difficulty
    recipe.directions, // directions (schema coerces null → "")
    null, // hash (always null)
    recipe.imageUrl, // image_url (as-is)
    recipe.inTrash, // in_trash
    recipe.ingredients, // ingredients (schema coerces null → "")
    recipe.isPinned, // is_pinned
    recipe.name, // name
    recipe.notes ?? "", // notes
    recipe.nutritionalInfo ?? "", // nutritional_info
    recipe.onFavorites, // on_favorites
    recipe.photo, // photo (as-is)
    recipe.photoHash, // photo_hash (as-is)
    recipe.photoLarge, // photo_large (as-is)
    recipe.prepTime ?? "", // prep_time
    recipe.rating, // rating
    recipe.scale, // scale (as-is)
    recipe.servings ?? "", // servings
    recipe.source ?? "", // source
    recipe.sourceUrl ?? "", // source_url
    recipe.totalTime ?? "", // total_time
    recipe.uid, // uid
  ];

  // NSJSONSerialization(options: 0) escapes forward slashes; JSON.stringify does not.
  const serialized = JSON.stringify(hashValues).replaceAll("/", "\\/");
  return createHash("sha256").update(serialized, "utf8").digest("hex").toUpperCase();
}
