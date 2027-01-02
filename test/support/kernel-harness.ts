import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { okAsync } from "neverthrow";
import { it as base, vi } from "vitest";

import type { GroceryState } from "../../src/domains/grocery/module.js";
import type { MenuState } from "../../src/domains/menu/module.js";
import type { RecipeState } from "../../src/domains/recipe/module.js";
import type { DomainId, ErasedModule, Infra } from "../../src/kernel/registry.js";
import type { PaprikaClient } from "../../src/paprika/client.js";
import type { PaprikaConfig } from "../../src/utils/config.js";
import type { SeedData } from "../fixtures/seed.js";

import { GeneratedImageStore } from "../../src/features/generated-image-store.js";
import { registeredModules } from "../../src/kernel/registry.js";
import { createIndexEvents } from "../../src/server/index-events.js";
import { SILENT_LOG } from "../../src/utils/log.js";
import { tempDir } from "./disk-caches.js";
import { type ElicitResponder, getText, makeTestServer } from "./tool-test-utils.js";
// Side-effect: every domain/feature module self-registers, so `registeredModules()`
// is populated and the harness can resolve any module + its deps by id.
import "../../src/kernel/modules.generated.js";

// Re-export the declarative seed payload — the same shape the legacy `seed` took, so a
// ported test's `kh.seed({ recipes: [...] })` payload is unchanged.
export type { SeedData } from "../fixtures/seed.js";

/** A built module: the kernel's own erased build result (state/api/tools/resources/...). */
type Built = Awaited<ReturnType<ErasedModule["build"]>>;

function makeTestConfig(): PaprikaConfig {
  // The modules read only `sync.{enabled,pendingWriteTtl}` (store pending-write TTL),
  // `sync.bootTimeout` (buildKernel's wait for the initial sync),
  // `photos.fileRoots` (upload_recipe_photo's path source) and `features` (the
  // discover/photo-gen gates). The cast lets this function
  // return only those fields.
  return {
    transport: "stdio",
    sync: { enabled: true, pendingWriteTtl: 60_000, interval: 60_000, recipeFetchConcurrency: 4, bootTimeout: 60_000 },
    // The schema default: `upload_recipe_photo`'s `{ path }` source disabled.
    photos: { fileRoots: [] },
    // `features` omitted → `config.features?.…` is undefined → embeddings + imageGen off.
  } as unknown as PaprikaConfig;
}

/** The test configuration with semantic search and photo generation turned on. */
export const FEATURES_ON: PaprikaConfig = {
  ...makeTestConfig(),
  features: {
    ai: { apiKey: "test-key", baseUrl: "https://ai.test/v1" },
    embeddings: { model: "test-model" },
    imageGen: { enabled: true },
  },
};

/**
 * A mock {@link PaprikaClient} whose every method is a memoized `vi.fn()`: accessing
 * `client.saveRecipe` lazily creates (and caches) a spy, so a write-tool test configures
 * and asserts on the mock — `vi.mocked(kh.client().saveRecipe).mockReturnValue(okAsync(…))`
 * then `expect(kh.client().saveRecipe).toHaveBeenCalledOnce()` — with no per-test injection.
 * Every auto-stub returns `okAsync(undefined)` (the client surface is Result-native —
 * ADR-0010 — so consumers chain `.match`/`.andThen`/`.orElse` on the return); methods
 * whose ok-VALUE a tool consumes (e.g. `saveRecipe`) must be given one by the test.
 * `overrides` win over a stub.
 */
function makeMockClient(overrides: Partial<Record<keyof PaprikaClient, unknown>> = {}): PaprikaClient {
  const target: Record<string, unknown> = { ...overrides };
  const stubs = new Map<string, ReturnType<typeof vi.fn>>();
  return new Proxy(target, {
    get(t, prop) {
      if (typeof prop !== "string") return undefined;
      if (prop in t) return t[prop];
      let fn = stubs.get(prop);
      if (fn === undefined) {
        fn = vi.fn(() => okAsync(undefined));
        stubs.set(prop, fn);
      }
      return fn;
    },
  }) as unknown as PaprikaClient;
}

export interface MakeKernelInfraOptions {
  readonly cacheDir: string;
  /** Client-method overrides; any method not overridden auto-stubs to a memoized `vi.fn()`. */
  readonly client?: Partial<Record<keyof PaprikaClient, unknown>>;
  readonly config?: PaprikaConfig;
}

/**
 * A minimal test {@link Infra}: a silent log, a cache dir that each module's
 * `DiskCache` opens under, features OFF, and an auto-stubbing mock `client` (see
 * {@link makeMockClient}).
 */
export function makeKernelInfra(opts: MakeKernelInfraOptions): Infra {
  const client = makeMockClient(opts.client);
  return {
    client,
    cacheDir: opts.cacheDir,
    log: SILENT_LOG,
    config: opts.config ?? makeTestConfig(),
    indexEvents: createIndexEvents(SILENT_LOG),
    generatedImageStore: new GeneratedImageStore(),
  };
}

/** Builds one module without its dependencies, and returns the names of its tools. */
export async function builtToolNames(id: DomainId, opts: MakeKernelInfraOptions): Promise<Array<string>> {
  const { tools } = await registeredModules()
    .find((m) => m.id === id)!
    .build(makeKernelInfra(opts), {});
  return tools.map((tool) => tool.spec.name);
}

/** Resolve `rootId` + its transitive `dependsOn` closure, deps before dependents. */
function closure(rootId: string): ReadonlyArray<ErasedModule> {
  const byId = new Map(registeredModules().map((m) => [m.id, m] as const));
  const order: Array<ErasedModule> = [];
  const seen = new Set<string>();
  const visit = (id: string): void => {
    if (seen.has(id)) return;
    seen.add(id);
    const m = byId.get(id);
    if (m === undefined) throw new Error(`kernel-harness: no registered module "${id}"`);
    for (const dep of m.dependsOn) visit(dep);
    order.push(m);
  };
  visit(rootId);
  return order;
}

interface StoreLike {
  load(items: ReadonlyArray<never>): void;
}

/** Route a declarative payload to the built modules' (private) stores — kernel analogue of `seed`. */
function seedBuilt(built: ReadonlyMap<string, Built>, data: SeedData): void {
  const recipe = built.get("recipe");
  if (recipe !== undefined) {
    const state = recipe.state as RecipeState;
    if (data.recipes) state.recipe.store.load(data.recipes);
    if (data.categories) state.category.store.load(data.categories);
    if (data.photos) state.photo.store.load(data.photos);
  }
  const single = (id: string, items: ReadonlyArray<never> | undefined): void => {
    const b = built.get(id);
    if (b !== undefined && items) (b.state as { store: StoreLike }).store.load(items);
  };
  single("pantry", data.pantry as ReadonlyArray<never> | undefined);
  single("aisle", data.aisles as ReadonlyArray<never> | undefined);
  single("meal", data.meals as ReadonlyArray<never> | undefined);
  single("meal-type", data.mealTypes as ReadonlyArray<never> | undefined);
  const grocery = built.get("grocery");
  if (grocery !== undefined) {
    const state = grocery.state as GroceryState;
    if (data.groceryLists) state.lists.store.load(data.groceryLists);
    if (data.groceryItems) state.items.store.load(data.groceryItems);
    if (data.groceryIngredients) state.ingredients.store.load(data.groceryIngredients);
  }
  const menu = built.get("menu");
  if (menu !== undefined) {
    const state = menu.state as MenuState;
    if (data.menus) state.menus.store.load(data.menus);
    if (data.menuItems) state.items.store.load(data.menuItems);
  }
}

interface KernelTestOptions {
  readonly client?: Partial<Record<keyof PaprikaClient, unknown>>;
  readonly config?: PaprikaConfig;
}

/**
 * A module and its dependencies, built for one test. {@link kernelTest} registers the module's own
 * tools and resources on a stub server.
 */
export interface KernelHarness<State = unknown, Writes = unknown> {
  readonly callTool: (name: string, args: Record<string, unknown>) => Promise<CallToolResult>;
  /** `callTool` then the text of the first content block — the common read-assertion shorthand. */
  readonly callToolText: (name: string, args: Record<string, unknown>) => Promise<string>;
  /** `callTool` then the text block parsed as JSON — for schema-bearing tools, whose text is the structured payload as JSON. */
  readonly callToolJson: <T = Record<string, unknown>>(name: string, args: Record<string, unknown>) => Promise<T>;
  readonly callResourceList: (name: string) => Promise<unknown>;
  readonly callResource: (name: string, uid: string, uri?: string) => Promise<unknown>;
  /** Drive the elicitation gate (ADR-0012): set an accept/decline responder, or unset to fail-open. */
  readonly setElicitResponder: (responder?: ElicitResponder) => void;
  readonly seed: (data: SeedData) => void;
  /** The root module's `state`, typed via the `State` generic (e.g. `kernelTest<RecipeState>("recipe")`). */
  readonly state: () => State;
  /** Any built module's `state`, keyed by id (root + transitive deps); cast at the call site (cross-module). */
  readonly stateOf: (id: string) => unknown;
  /** Any built module's public `api` contract, keyed by id (root + transitive deps); cast at the call site. */
  readonly apiOf: (id: string) => unknown;
  /** The root module's write chokepoints (`ctx.writes`), typed via the `Writes` generic. */
  readonly writes: () => Writes;
  readonly infra: () => Infra;
  readonly client: () => PaprikaClient;
  /** The stub server the root module's tools/resources are registered on (e.g. to stash a session id). */
  readonly server: () => McpServer;
}

/**
 * Creates an `it` that passes each test a new {@link KernelHarness} as `kh`. The harness contains
 * the `rootId` module and its dependencies, but `kernelTest` registers only the `rootId` module's
 * tools and resources. Each harness has its own cache folder, which `kernelTest` deletes after the
 * test. Vitest builds a harness only when a test or hook uses `kh`.
 *
 * ```ts
 * const it = kernelTest("recipe");
 *
 * it("reads a recipe", async ({ kh }) => {
 *   kh.seed({ recipes: [makeRecipe({ name: "Soup" })] });
 *   expect((await kh.callToolJson("read_recipe", { lookup: { title: "Soup" } })).name).toBe("Soup");
 * });
 * ```
 *
 * To use the harness in a hook, call `it.beforeEach(({ kh }) => …)`.
 */
export function kernelTest<State = unknown, Writes = unknown>(rootId: DomainId, opts: KernelTestOptions = {}) {
  return base.extend("dir", tempDir).extend("kh", async ({ dir }): Promise<KernelHarness<State, Writes>> => {
    const infra = makeKernelInfra({
      cacheDir: dir,
      ...(opts.client ? { client: opts.client } : {}),
      ...(opts.config ? { config: opts.config } : {}),
    });

    const order = closure(rootId);
    const built = new Map<string, Built>();
    // `closure` is dependency-ordered, so every dep is already built when m builds —
    // thread its declared deps' contracts into `.build` exactly as the kernel does.
    for (const m of order) {
      const buildDeps: Record<string, unknown> = {};
      for (const depId of m.dependsOn) buildDeps[depId] = built.get(depId)!.api;
      built.set(m.id, await m.build(infra, buildDeps));
    }

    const rootModule = order[order.length - 1]!;
    const root = built.get(rootId)!;
    const deps: Record<string, unknown> = {};
    for (const depId of rootModule.dependsOn) deps[depId] = built.get(depId)!.api;

    const { server, callTool, callResourceList, callResource, setElicitResponder } = makeTestServer();
    const writes = root.writes ?? {};
    const ctx = { state: root.state, writes, deps, infra, server };
    for (const tool of root.tools) tool.register(ctx);
    for (const resource of root.resources ?? []) resource.register(ctx);

    return {
      callTool,
      callToolText: async (name, args) => getText(await callTool(name, args)),
      callToolJson: async (name, args) => JSON.parse(getText(await callTool(name, args))),
      callResourceList,
      callResource,
      setElicitResponder,
      seed: (data) => {
        seedBuilt(built, data);
      },
      state: () => root.state as State,
      stateOf: (id) => built.get(id)?.state,
      apiOf: (id) => built.get(id)?.api,
      writes: () => writes as Writes,
      infra: () => infra,
      server: () => server,
      client: () => infra.client,
    };
  });
}
