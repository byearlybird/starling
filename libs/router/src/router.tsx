import { useStore } from "@nanostores/react";
import { createRouter as createUrlRouter, getPagePath } from "@nanostores/router";
import { atom, type ReadableAtom } from "nanostores";
import type { ComponentType, ReactNode } from "react";
import {
  routeUnder,
  type LinkArgs,
  type PagePath,
  type Route,
  type RouteNode,
} from "./route";
import { createView, type Match, type View } from "./view";

type LinkFunction<Node, Result> = <Path extends PagePath<Node>>(
  path: Path,
  ...args: LinkArgs<Node, Path>
) => Result;

export type Router<Node> = {
  /** Renders the current page inside its layouts. */
  Routes: ComponentType;
  /** For an `<a>`. The router handles clicks on it without loading the page again. */
  href: LinkFunction<Node, string>;
  push: LinkFunction<Node, void>;
  /** Like `push`, but takes the place of the current history entry. */
  replace: LinkFunction<Node, void>;
  /**
   * Runs the current page's guards and loaders again, and keeps it up meanwhile. If that fails, the
   * page stays as it was and this rejects, so that the page can say so.
   */
  refresh(): Promise<void>;
  $view: ReadableAtom<View>;
};

/** When several routes match a URL, the first wins: put `/users/new` before `/users/:id`. */
export function createRouter<
  const Nodes extends readonly object[],
  Context = undefined,
>(options: {
  /** Passed to every guard and loader. All of them run again when it changes. */
  context?: ReadableAtom<Context>;
  routes: (route: Route<"", Context>) => Nodes;
  notFound: ComponentType;
  /** Replaces the whole page, layouts included, when a guard or loader throws as it opens. */
  error: ComponentType<{ error: unknown; retry: () => void }>;
  /** Shown until the first page is ready. Nothing by default. */
  pending?: ComponentType;
}): Router<Nodes[number]> {
  const pages = collectPages(
    options.routes(routeUnder("")) as readonly RouteNode[],
  );
  const paths: Record<string, string> = Object.fromEntries(
    [...pages.keys()].map((path) => [path, path]),
  );
  const $url = createUrlRouter(paths);
  const { $view, refresh } = createView(
    $url,
    options.context ?? atom(undefined),
    pages,
  );

  const { notFound: NotFound, error: Failed, pending: Pending } = options;

  function Routes(): ReactNode {
    const view = useStore($view);
    switch (view.kind) {
      case "pending":
        return Pending ? <Pending /> : null;
      case "not-found":
        return <NotFound />;
      case "error":
        return <Failed error={view.error} retry={refresh} />;
      case "ready":
        return nest(view.matches, refresh);
      default:
        return view satisfies never;
    }
  }

  function href(path: string, params?: object, search: object = {}): string {
    const given = Object.entries(search).filter(
      ([, value]) => value !== undefined,
    );
    return getPagePath(
      $url,
      path,
      params as {},
      Object.fromEntries(given),
    );
  }

  return {
    Routes,
    href,
    push: (path: string, params?: object, search?: object) =>
      $url.open(href(path, params, search)),
    replace: (path: string, params?: object, search?: object) =>
      $url.open(href(path, params, search), true),
    refresh,
    $view,
  } as Router<Nodes[number]>;
}

/** Puts the page inside its layouts, from the innermost out. */
function nest(matches: Match[], refresh: () => Promise<void>): ReactNode {
  let content: ReactNode = null;
  for (const { node, params, search, data } of matches.toReversed()) {
    const Component = node.component;
    if (!Component) continue;
    content = (
      <Component
        params={params}
        search={search}
        data={data}
        refresh={refresh}
      >
        {content}
      </Component>
    );
  }
  return content;
}

function collectPages(
  nodes: readonly RouteNode[],
  parents: RouteNode[] = [],
  pages = new Map<string, RouteNode[]>(),
): Map<string, RouteNode[]> {
  for (const node of nodes) {
    const chain = [...parents, node];
    if (node.children.length > 0) {
      collectPages(node.children as readonly RouteNode[], chain, pages);
    } else if (pages.has(node.path)) {
      throw new Error(`Two routes have the path ${node.path}`);
    } else {
      pages.set(node.path, chain);
    }
  }
  return pages;
}
