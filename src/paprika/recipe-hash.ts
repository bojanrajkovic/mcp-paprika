import { createHash } from "node:crypto";

import type { Recipe } from "../domains/recipe/types.js";

/**
 * Computes a content hash for a recipe, so that writes send a stable `hash` instead of
 * `""` (which forces the next sync to re-fetch the recipe to reconcile). The algorithm
 * comes from the shipped `Paprika.framework`'s `Recipe.hashValues` getter. The result
 * matches the app's hash (#167).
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
 * - `hash` → the recipe's previous hash, or `null` if the recipe is new. Every write
 *   therefore sends a new hash.
 * - `in_trash` → the real value. The Paprika apps fetch a recipe again only when its hash
 *   changes. If we sent the old hash when we trashed or restored a recipe, the apps would
 *   keep showing the recipe where it was before.
 * - `deleted` → always `false`. To delete a recipe permanently, the client sends the stored
 *   hash instead of calling this function.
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
    recipe.hash || null, // hash (the previous one)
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
