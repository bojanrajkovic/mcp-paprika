import { it as base } from "vitest";

import { collectToolSpecs } from "../../scripts/tool-specs.js";

// Load the tools here instead of in a fixture function, because Vitest counts a fixture function's
// running time toward the test's time limit.
const specs = await collectToolSpecs();

/** An `it` that passes the specs of all the tools to each test as `specs`. */
export const it = base.extend("specs", specs);
