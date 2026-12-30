import type { App } from "@modelcontextprotocol/ext-apps";
import { QueryClient, queryOptions, useQuery } from "@tanstack/react-query";

import { blobDataUri, callTool, readResource } from "./host-bridge.js";
import { parseRecipeDetail } from "./recipe-detail.js";

/**
 * Creates a widget's query client. Queries call the host over `postMessage`, so they run even when
 * the browser reports that it's offline. The client doesn't retry failed queries, or refetch when
 * the window regains focus or the network reconnects.
 */
export const createQueryClient = (): QueryClient =>
  new QueryClient({
    defaultOptions: {
      queries: { networkMode: "always", retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false },
      mutations: { networkMode: "always" },
    },
  });

/** Returns the query options for reading a recipe. The query's data is null when the read fails. */
export const recipeQuery = (app: App, uid: string) =>
  queryOptions({
    queryKey: ["recipe", uid],
    queryFn: async () => {
      const result = await callTool(app, "read_recipe", { lookup: { uid } });
      return result.isError ? null : parseRecipeDetail(result.structuredContent);
    },
  });

/**
 * Loads a photo resource at `width` pixels and returns it as a `data:` URI. Returns null while the
 * photo loads, when the read fails, and while `uri` is null.
 */
export function usePhoto(app: App, uri: string | null, width: number): string | null {
  const { data } = useQuery({
    queryKey: ["photo", uri, width],
    queryFn: async () => blobDataUri(await readResource(app, `${uri}?w=${width}`), "image/jpeg"),
    enabled: uri !== null,
    // A failed read returns null, which is stale at once, so the next component that shows the
    // photo reads it again.
    staleTime: (query) => (query.state.data === null ? 0 : Infinity),
  });

  return data ?? null;
}
