import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { getCacheDir, getConfigDir, getLogDir } from "./xdg.js";

describe("XDG path utilities", () => {
  describe("Path functions", () => {
    it("getConfigDir() returns an absolute path ending with mcp-paprika", () => {
      const configDir = getConfigDir();

      expect(path.isAbsolute(configDir)).toBe(true);
      expect(path.basename(configDir)).toBe("mcp-paprika");
    });

    it("getCacheDir() returns an absolute path ending with mcp-paprika", () => {
      const cacheDir = getCacheDir();

      expect(path.isAbsolute(cacheDir)).toBe(true);
      expect(path.basename(cacheDir)).toBe("mcp-paprika");
    });

    it("getLogDir() returns an absolute path ending with mcp-paprika", () => {
      const logDir = getLogDir();

      expect(path.isAbsolute(logDir)).toBe(true);
      expect(path.basename(logDir)).toBe("mcp-paprika");
    });
  });

  describe("Module characteristics", () => {
    it("each path function returns a string synchronously", () => {
      const configDir = getConfigDir();
      const cacheDir = getCacheDir();
      const logDir = getLogDir();

      expect(typeof configDir).toBe("string");
      expect(typeof cacheDir).toBe("string");
      expect(typeof logDir).toBe("string");

      expect(configDir).not.toBeInstanceOf(Promise);
      expect(cacheDir).not.toBeInstanceOf(Promise);
      expect(logDir).not.toBeInstanceOf(Promise);
    });

    it("env-paths is listed as a runtime dependency in package.json", () => {
      const __filename = fileURLToPath(import.meta.url);
      const __dirname = dirname(__filename);
      // Both src/utils/ and dist/utils/ need to go up two levels to reach project root
      const projectRoot = resolve(__dirname, "../../");
      const packageJsonPath = resolve(projectRoot, "package.json");
      const packageJsonContent = readFileSync(packageJsonPath, "utf-8");
      const parsed = JSON.parse(packageJsonContent);

      expect(parsed.dependencies).toBeDefined();
      expect(parsed.dependencies["env-paths"]).toBeDefined();
      expect(typeof parsed.dependencies["env-paths"]).toBe("string");
    });
  });

  describe("Leaf dependency contract", () => {
    it("src/utils/xdg.ts imports only from env-paths", () => {
      const __filename = fileURLToPath(import.meta.url);
      const __dirname = dirname(__filename);
      // Handle both src and compiled dist directories
      const srcDir = __dirname.includes("/dist/") ? __dirname.replace("/dist/", "/src/") : __dirname;
      const sourceFilePath = resolve(srcDir, "xdg.ts");
      const source = readFileSync(sourceFilePath, "utf-8");

      expect(source).not.toMatch(/from\s+["']\.\//);
      expect(source).not.toMatch(/from\s+["']\.\.\//);
    });
  });
});
