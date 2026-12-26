import type { Page } from "@nanostores/router";
import type { ComponentType, ReactNode } from "react";
import type { Decision } from "./decision";

type Simplify<T> = { [K in keyof T]: T[K] } & {};

/** `/teams/:teamId/:tab?` gives `{ teamId: string; tab?: string }`. */
export type PathParams<Path extends string> = Simplify<
  Page<{ page: Path }, "page">["params"]
>;

/** A child at `/` is its parent's index page. */
type JoinPath<Base extends string, Path extends string> = Path extends "/"
  ? Base extends ""
    ? "/"
    : Base
  : `${Base}${Path}`;

/** A route, with the types that its links need. */
export type RouteNode<
  Path extends string = string,
  Search = unknown,
  Children extends readonly unknown[] = readonly unknown[],
> = {
  /** The full path, parents included. */
  path: Path;
  /** Empty for a page. */
  children: Children;
  guard?: (args: any) => Decision;
  search?: (raw: Record<string, string>) => Search;
  loader?: (args: any) => unknown;
  component?: ComponentType<any>;
};

export type RouteOptions<
  Path extends string,
  Context,
  Search,
  Data,
  Children extends readonly object[],
> = {
  /**
   * Runs before any loader, parents first, and again whenever the context changes. It only decides
   * what to show: the server still has to check access.
   */
  guard?: (args: { params: PathParams<Path>; context: Context }) => Decision;
  /** Turns the query string into what this route receives as `search`. Without it, that's `{}`. */
  search?: (raw: Record<string, string>) => Search;
  /**
   * Runs again only when this route's own params or search change, or the context does. `signal`
   * aborts once its result is no longer wanted.
   */
  loader?: (args: {
    params: PathParams<Path>;
    search: Search;
    context: Context;
    signal: AbortSignal;
  }) => Data | Promise<Data>;
  /**
   * With `children`, it's their layout, and receives the current one as a prop. `params` then also
   * holds the current page's own, which a layout can declare as optional: `{ id?: string }`.
   */
  component?: ComponentType<{
    params: PathParams<Path>;
    search: Search;
    data: Data;
    /** The router's own `refresh`, so that pages needn't import the router that imports them. */
    refresh: () => Promise<void>;
    children?: ReactNode;
  }>;
  /**
   * Makes this route only a layout: its own page is the child at `/`. A function, so that
   * children's types can include this route's params.
   */
  children?: (route: Route<Path, Context>) => Children;
};

/**
 * Declares a route. The path is relative to the parent's. Leave it empty to give the children a
 * guard or a layout without adding to their URLs.
 *
 * `Children` is loosely constrained because TypeScript would otherwise infer from the constraint,
 * and lose the types of nested routes.
 */
export type Route<Base extends string, Context> = <
  const Path extends "" | `/${string}`,
  Search = {},
  Data = undefined,
  const Children extends readonly object[] = [],
>(
  path: Path,
  options: RouteOptions<
    JoinPath<Base, Path>,
    Context,
    Search,
    Data,
    Children
  >,
) => RouteNode<JoinPath<Base, Path>, Search, Children>;

export function routeUnder<Base extends string, Context>(
  base: Base,
): Route<Base, Context> {
  return ((path: string, options: RouteOptions<any, any, any, any, any>) => {
    const { children, ...node } = options;
    const fullPath = path === "/" ? base || "/" : base + path;
    return {
      ...node,
      path: fullPath,
      children: children ? children(routeUnder(fullPath)) : [],
    };
  }) as Route<Base, Context>;
}

/** Every page as `{ path, search }`, where search includes what its layouts read. */
type Pages<Node, ParentSearch = {}> =
  Node extends RouteNode<infer Path, infer Search, infer Children>
    ? Children extends readonly []
      ? { path: Path; search: ParentSearch & Search }
      : Pages<Children[number], ParentSearch & Search>
    : never;

export type PagePath<Node> = Pages<Node>["path"];

type LinkSearch<Search> = keyof Search extends never
  ? Record<string, never>
  : Partial<Search>;

/** Params can be left out when the path doesn't require any. */
export type LinkArgs<Node, Path extends string> =
  {} extends PathParams<Path>
    ? [params?: LinkParams<Path>, search?: SearchFor<Node, Path>]
    : [params: LinkParams<Path>, search?: SearchFor<Node, Path>];

type LinkParams<Path extends string> = {
  [K in keyof PathParams<Path>]: PathParams<Path>[K] | number;
};

type SearchFor<Node, Path> = LinkSearch<
  Extract<Pages<Node>, { path: Path }>["search"]
>;
