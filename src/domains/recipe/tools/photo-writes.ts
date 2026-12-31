import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import type { GeneratedImageStore } from "../../../features/generated-image-store.js";
import type { DomainCtx } from "../../../kernel/registry.js";
import type { RecipeUid } from "../ids.js";
import type { RecipeState, RecipeWrites } from "../module.js";

import { defineTool } from "../../../kernel/tool.js";
import { fetchImageBytes, MAX_IMAGE_BYTES } from "../../../shared/photo-fetch.js";
import { readLocalImage } from "../../../shared/photo-file.js";
import { commitFailure, confirmOrCancel, errorResult, imageResult, toolResult } from "../../../shared/tools.js";
import { toMessage } from "../../../utils/log.js";
import { PhotoUidSchema, RecipeUidSchema } from "../ids.js";
import { GENERATED_MAX_FULL_EDGE, normalizePhoto } from "../photo-helpers.js";
import { photoCatalogGuard, recipeColdStartGuard } from "./guards.js";

/**
 * Image source for `upload_recipe_photo`: exactly one of `url`, `generation_token`,
 * `path`, or `image_base64`. A `z.union` of `.strict()` single-key objects (presence
 * dispatch, like `mealTypeSpecSchema`) so the "exactly one" rule is enforced at
 * the Zod boundary rather than a runtime check.
 */
export const uploadPhotoSourceSchema = z
  .union([
    z
      .object({
        url: z
          .url()
          .describe(
            "HTTP(S) URL of an image. PREFERRED for web images — the server downloads and re-encodes it. " +
              "If you built the recipe from a web page, pass that page's main/hero (og:image) URL.",
          ),
      })
      .strict(),
    z
      .object({
        generation_token: z
          .string()
          .describe(
            "A `gen_` token returned by a generate_recipe_photo preview (attach:false). Attaches THAT exact previewed " +
              "image — no need to regenerate (which would produce a different image) or resend bytes. This is the " +
              "way to save a generated photo you previewed.",
          ),
      })
      .strict(),
    z
      .object({
        path: z
          .string()
          .min(1)
          .describe(
            "Absolute path of an image file on the server's filesystem — for a photo someone sent you or one you " +
              "cropped/edited locally. Only works when the server is configured with allowed directories " +
              "(PAPRIKA_PHOTO_FILE_ROOTS, stdio only); otherwise use `url`.",
          ),
      })
      .strict(),
    z
      .object({
        image_base64: z
          .string()
          .min(1)
          .describe("Base64-encoded image bytes. For programmatic/testing callers only; agents should use `url`."),
      })
      .strict(),
  ])
  .describe("Exactly one image source: { url } | { generation_token } | { path } | { image_base64 }.");

export const uploadPhotoInputSchema = z.object({
  recipe_uid: RecipeUidSchema.describe("UID of the recipe to attach the photo to."),
  source: uploadPhotoSourceSchema,
});

type UploadPhotoSource = z.infer<typeof uploadPhotoSourceSchema>;

export const deletePhotoInputSchema = z.object({
  photo_uid: PhotoUidSchema.describe("UID of the photo to delete."),
});

/**
 * Structured-output payload for `upload_recipe_photo` — the recipe the photo
 * attached to and the new photo's UID, so the model can chain on the just-attached
 * photo (e.g. `delete_recipe_photo`) without a re-read. `photoUrl` is intentionally
 * absent: Paprika stamps the CDN URL server-side on the next sync, so it is not
 * recoverable in-handler.
 */
export const uploadPhotoOutputSchema = z.object({ recipeUid: RecipeUidSchema, photoUid: PhotoUidSchema });

/** Magic-byte sniff for the raster formats sharp decodes (Paprika stores all as JPEG). */
function sniffImage(bytes: Buffer): boolean {
  if (bytes.length < 12) return false;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return true; // JPEG
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return true; // PNG
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return true; // GIF
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return true; // WEBP
  return false;
}

/** Resolved image bytes plus provenance, or an error message. */
type ResolvedSource = { bytes: Buffer; generated: boolean } | { error: string };

/**
 * Resolves the image bytes from the chosen source, or returns an error message. The
 * `generation_token` source consumes the shared `infra.generatedImageStore` preview ring
 * buffer — the recipe↔photo-gen handoff a dependency edge can't carry, so it rides
 * `infra` (`generate_recipe_photo` attach:false stashes; this consumes), validating the
 * token was minted for THIS recipe. `url` is SSRF-safe-fetched; `image_base64` is decoded.
 */
async function resolveSource(
  source: UploadPhotoSource,
  recipeUid: RecipeUid,
  generatedImageStore: GeneratedImageStore,
  photoFileRoots: readonly string[],
): Promise<ResolvedSource> {
  if ("url" in source) {
    // SSRF-safe fetch (scheme + IP-literal guard, rebinding-safe dispatcher,
    // redirect block, streaming size cap) — shared with generate_recipe_photo's restyle.
    const fetched = await fetchImageBytes(source.url);
    return "error" in fetched ? fetched : { bytes: fetched.bytes, generated: false };
  }

  if ("generation_token" in source) {
    // consume() is atomic + synchronous (no await precedes it on this branch), so two
    // racing uploads can't both spend one token. A token minted for a DIFFERENT recipe is
    // restored and rejected before any write; a consumed token whose attach later fails is
    // deliberately NOT restored (duplicate-safe — regenerate instead).
    const entry = generatedImageStore.consume(source.generation_token);
    if (entry === null) {
      return {
        error:
          "That generation_token is unknown or expired (previews last about an hour). " +
          "Generate a new one with generate_recipe_photo (attach:false).",
      };
    }
    if (entry.recipeUid !== recipeUid) {
      generatedImageStore.restore(source.generation_token, entry);
      return {
        error:
          "That generation_token was created for a different recipe. " +
          "Generate a preview for THIS recipe and use its token.",
      };
    }
    return { bytes: entry.bytes, generated: true };
  }

  if ("path" in source) {
    const read = await readLocalImage(source.path, photoFileRoots);
    return "error" in read ? read : { bytes: read.bytes, generated: false };
  }

  const buf = Buffer.from(source.image_base64, "base64");
  if (buf.length === 0) return { error: "Invalid or empty base64 image data." };
  if (buf.length > MAX_IMAGE_BYTES) {
    return { error: `Image too large (${buf.length.toString()} bytes; max ${MAX_IMAGE_BYTES.toString()}).` };
  }
  return { bytes: buf, generated: false };
}

/**
 * `upload_recipe_photo` — attach a photo to a recipe (recipe owns photo, so the attach
 * is intra-domain). The `generation_token` source consumes the shared
 * `infra.generatedImageStore` preview buffer (see `resolveSource`).
 */
export const uploadPhotoTool = defineTool(
  {
    name: "upload_recipe_photo",
    title: "Upload a photo to a recipe",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    description:
      "Attach a photo to a recipe from exactly one `source`: a `url` (PREFERRED for web images — the server " +
      "downloads it), a `generation_token` (to save an image you previewed with generate_recipe_photo, attach:false — " +
      "no need to regenerate), a local file `path` (when the server allows it — for photos sent to you or cropped " +
      "locally; never base64-encode a file yourself), or, for programmatic callers, inline `image_base64`. If you " +
      "built the recipe from a web page, pass that page's main/hero (og:image) URL. The server normalizes any " +
      "format (JPEG/PNG/WEBP/GIF) to JPEG and generates the thumbnail automatically. Photos are appended to the " +
      "recipe's gallery in order.",
    inputSchema: uploadPhotoInputSchema.shape,
    outputSchema: uploadPhotoOutputSchema,
  },
  [recipeColdStartGuard, photoCatalogGuard],
  (ctx: DomainCtx<RecipeState, never, RecipeWrites>) => {
    const log = ctx.infra.log.child({ component: "upload_recipe_photo" });
    return async (args) => {
      const recipe = ctx.state.recipe.store.get(args.recipe_uid);
      if (recipe === undefined)
        return errorResult(
          `No recipe found with UID "${args.recipe_uid}" (it may not exist or was already deleted). Use \`search_recipes\` to find it.`,
        );

      const resolved = await resolveSource(
        args.source,
        args.recipe_uid,
        ctx.infra.generatedImageStore,
        ctx.infra.config.photos.fileRoots,
      );
      if ("error" in resolved) return errorResult(resolved.error);
      if (!sniffImage(resolved.bytes)) {
        return errorResult("Unsupported image format. Provide a JPEG, PNG, WEBP, or GIF image.");
      }

      let thumbnail: Buffer;
      let full: Buffer;
      try {
        // Cap generated-image output the same way generate_recipe_photo's attach
        // path does, so preview-then-save and generate-and-attach store the
        // same size. User-supplied url/base64 keep their native resolution.
        ({ thumbnail, full } = await normalizePhoto(
          resolved.bytes,
          resolved.generated ? { maxFullEdge: GENERATED_MAX_FULL_EDGE } : undefined,
        ));
      } catch (error) {
        log.error({ err: error, recipe_uid: args.recipe_uid }, "normalizePhoto failed");
        return errorResult(`Failed to process image: ${toMessage(error)}`);
      }

      return (await ctx.writes.attachPhotoToRecipe(recipe, thumbnail, full)).match(
        // Return the normalized thumbnail (already in memory) as an image block so the
        // person can confirm the right photo attached (ADR-0013), and the recipe +
        // new photo UIDs over structuredContent so the model can chain on them.
        (photo) =>
          imageResult(`Attached photo ${photo.name} to "${recipe.name}" (photo UID: ${photo.uid}).`, thumbnail, {
            recipeUid: args.recipe_uid,
            photoUid: photo.uid,
          }),
        (e) => {
          log.error({ err: e.cause ?? e, recipe_uid: args.recipe_uid }, "uploadPhoto failed");
          return errorResult(`Failed to upload photo: ${e.message}`);
        },
      );
    };
  },
);

/** `delete_recipe_photo` — remove a recipe photo (soft-delete). */
export const deletePhotoTool = defineTool(
  {
    name: "delete_recipe_photo",
    title: "Delete a recipe photo",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    description:
      "Delete a photo from a recipe by UID. Idempotent: a second delete on the same UID returns a friendly " +
      "'already deleted' message without re-POSTing. Requires an exact photo UID.",
    inputSchema: deletePhotoInputSchema.shape,
  },
  [recipeColdStartGuard, photoCatalogGuard],
  (ctx: DomainCtx<RecipeState, never, RecipeWrites>) => {
    const log = ctx.infra.log.child({ component: "delete_recipe_photo" });
    return async (args, extra) => {
      const existing = ctx.state.photo.store.get(args.photo_uid);
      if (existing === undefined) {
        return toolResult(`No photo found with UID "${args.photo_uid}" (it may not exist or was already deleted).`);
      }

      const stop = await confirmOrCancel(ctx.server.server, {
        extra,
        message: `Delete the photo "${existing.name}" from this recipe? Photos are identified only by opaque UID, so confirm this is the right one.`,
        cancelled: `Cancelled — the photo was not deleted.`,
        log,
      });
      if (stop) return stop;

      return (await ctx.infra.client.deletePhoto(existing)).match(
        async (): Promise<CallToolResult> => {
          const commitErr = commitFailure("photo", await ctx.writes.commitPhotoDelete({ ...existing, deleted: true }));
          if (commitErr) return commitErr;
          return toolResult(`Deleted photo ${existing.name} from recipe.`);
        },
        async (e) => {
          log.error({ err: e, photo_uid: args.photo_uid }, "deletePhoto failed");
          return toolResult(`Failed to delete photo: ${e.message}`);
        },
      );
    };
  },
);

/** Both photo-write registrars, in registration order. */
export const photoWriteTools = [uploadPhotoTool, deletePhotoTool];
