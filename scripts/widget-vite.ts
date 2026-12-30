import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import type { UserConfig } from "vite";

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), "../..");

export const WIDGETS_SRC_DIR = join(REPO_ROOT, "src", "features", "widgets");

// The stock preset finds the compiler with `import.meta.resolve`, which fails under tsx because tsx
// loads the preset as CommonJS. This preset refers to the plugin by its package name and uses the
// stock file filter.
const compilerPreset = {
  ...reactCompilerPreset(),
  preset: () => ({ plugins: ["babel-plugin-react-compiler"] }),
};

/**
 * Returns the Vite settings that the widget build and the browser tests share.
 */
export const widgetViteConfig = (): Pick<UserConfig, "plugins" | "resolve"> => ({
  plugins: [react(), babel({ presets: [compilerPreset] }), tailwindcss()],
  // Resolves the `@/` imports in components that the shadcn CLI installs.
  resolve: { alias: { "@": WIDGETS_SRC_DIR } },
});
