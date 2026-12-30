import type { EmptyApi } from "../../kernel/registry.js";

/**
 * Photo-gen's public contract — EMPTY. Photo-gen is a FEATURE module (the AI
 * recipe-photo generation surface): no sibling reaches into it via `ctx.deps`, so
 * it exposes no methods, exactly like discover.
 *
 * Recipe's `upload_recipe_photo` consumes a `gen_…` token to attach an image that
 * photo-gen previewed. Both modules reach those previews through
 * `Infra.generatedImageStore`. Don't add a method here to share them, because recipe
 * would then depend on photo-gen.
 */
export type PhotoGenApi = EmptyApi;
