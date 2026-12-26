import type { Page, Router as UrlRouter } from "@nanostores/router";
import { atom, onMount, type ReadableAtom } from "nanostores";
import type { Decision } from "./decision";
import type { RouteNode } from "./route";

const MAX_REDIRECTS = 10;

/** One route of the current page, with what its component receives. */
export type Match = {
  node: RouteNode;
  params: Record<string, string>;
  search: unknown;
  data: unknown;
};

export type View =
  | { kind: "pending" }
  | { kind: "not-found" }
  | { kind: "error"; error: unknown }
  | {
      kind: "ready";
      /** The next page is loading. This one stays up until it's ready. */
      isLoading: boolean;
      /** The outermost layout first, and the page itself last. */
      matches: Match[];
    };

/** A loader's run, kept for as long as its route stays on the page with the same key. */
type Load = {
  node: RouteNode;
  key: string;
  controller: AbortController;
  state: { kind: "loading"; done: Promise<void> } | { kind: "loaded"; data: unknown };
};

/**
 * Works out what to show from the URL and the context, for as long as something listens. Knows
 * nothing of React.
 */
export function createView(
  $url: UrlRouter<Record<string, string>>,
  $context: ReadableAtom<unknown>,
  /** Each page's path, with its routes from the outermost layout in. */
  pages: ReadonlyMap<string, RouteNode[]>,
): { $view: ReadableAtom<View>; refresh: () => Promise<void> } {
  const $view = atom<View>({ kind: "pending" });
  let loads: Load[] = [];
  /** Identifies the latest update, so that earlier ones can tell they're stale. */
  let latest = {};
  let redirectCount = 0;
  /** Where the page that's up came from. The URL moves on while the next one loads. */
  let shownUrl: Page<Record<string, string>> | undefined;

  function show(view: View) {
    redirectCount = 0;
    $view.set(view);
  }

  /** Keeps these loads, and aborts the rest. */
  function keepLoads(kept: Load[]) {
    for (const load of loads) {
      if (!kept.includes(load)) load.controller.abort();
    }
    loads = kept;
  }

  function fail(error: unknown) {
    keepLoads([]);
    show({ kind: "error", error });
  }

  async function update(handleError = fail): Promise<void> {
    const current = (latest = {});

    const page = $url.get();
    if (!page) {
      keepLoads([]);
      return show({ kind: "not-found" });
    }

    const nodes = pages.get(page.route)!;
    const params = withoutMissing(page.params);
    const context = $context.get();

    try {
      const decision = firstDecision(nodes, { params, context });
      if (decision) {
        keepLoads([]);
        $view.set({ kind: "pending" });
        if (decision.kind === "redirect") {
          // Waits for the navigation that led here to reach the history. Otherwise this would
          // replace the entry before it.
          queueMicrotask(() => {
            if (current === latest) follow(decision.to);
          });
        }
        return;
      }

      const routes = nodes.map((node) => {
        const search = node.search ? node.search(page.search) : {};
        return { node, search, load: load(node, { params, search, context }) };
      });
      keepLoads(routes.flatMap(({ load }) => load ?? []));

      const waiting = loads.flatMap(({ state }) =>
        state.kind === "loading" ? state.done : [],
      );
      if (waiting.length > 0) {
        const view = $view.get();
        $view.set(
          view.kind === "ready"
            ? { ...view, isLoading: true }
            : { kind: "pending" },
        );
        await Promise.all(waiting);
        if (current !== latest) return;
      }

      shownUrl = page;
      show({
        kind: "ready",
        isLoading: false,
        matches: routes.map(({ node, search, load }) => ({
          node,
          params,
          search,
          data: load?.state.kind === "loaded" ? load.state.data : undefined,
        })),
      });
    } catch (error) {
      if (current === latest) handleError(error);
    }
  }

  function follow(to: string) {
    const from = $url.get();
    redirectCount += 1;
    if (redirectCount <= MAX_REDIRECTS) $url.open(to, true);
    if ($url.get() !== from) return;
    show({
      kind: "error",
      error: new Error(`Guards keep redirecting, last to ${to}`),
    });
  }

  /** Reuses the route's last load if nothing it depends on has changed, even if it's unfinished. */
  function load(
    node: RouteNode,
    args: {
      params: Record<string, string>;
      search: unknown;
      context: unknown;
    },
  ): Load | undefined {
    if (!node.loader) return undefined;

    const ownParams = [...node.path.matchAll(/:(\w+)/g)].map(
      ([, name]) => args.params[name!],
    );
    const key = JSON.stringify([ownParams, args.search]);
    const previous = loads.find((load) => load.node === node);
    if (previous?.key === key) return previous;

    const controller = new AbortController();
    const result = node.loader({ ...args, signal: controller.signal });
    const load: Load = {
      node,
      key,
      controller,
      state: { kind: "loaded", data: result },
    };
    // Tracked from the start, so that it aborts if another loader throws.
    loads.push(load);
    if (result instanceof Promise) {
      const done = result.then((data: unknown) => {
        load.state = { kind: "loaded", data };
      });
      load.state = { kind: "loading", done };
    }
    return load;
  }

  function updateFromScratch() {
    keepLoads([]);
    void update();
  }

  async function refresh() {
    keepLoads([]);
    const view = $view.get();
    const isPageUp = view.kind === "ready" && shownUrl === $url.get();
    if (!isPageUp) return update();

    await update((error) => {
      keepLoads([]);
      show({ ...view, isLoading: false });
      throw error;
    });
  }

  onMount($view, () => {
    const stopListening = [
      $url.listen(() => void update()),
      $context.listen(updateFromScratch),
    ];
    void update();
    return () => {
      latest = {};
      keepLoads([]);
      for (const stop of stopListening) stop();
    };
  });

  return { $view, refresh };
}

function firstDecision(
  nodes: RouteNode[],
  args: { params: Record<string, string>; context: unknown },
): Decision {
  for (const node of nodes) {
    const decision = node.guard?.(args);
    if (decision) return decision;
  }
}

/** Nano Stores Router gives an optional param that's missing as an empty string. */
function withoutMissing(params: object): Record<string, string> {
  return Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== ""),
  );
}
