import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { SourceFile } from "typescript/ast";
import { API } from "typescript/sync";
import { afterAll } from "vitest";

// TypeScript 7 parses in a child process. Close the API, or the process keeps running after the test file finishes.
const api = new API();
afterAll(() => api.close());

export function parse(file: string): SourceFile {
  return api.createSourceFile(resolve(file), readFileSync(file, "utf8")).sourceFile;
}
