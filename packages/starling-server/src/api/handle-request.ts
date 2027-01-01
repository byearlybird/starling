/** Where `handle` is mounted: empty for the root, or a path without a trailing slash. */
export type BasePath = "" | `/${string}`;

export type HandleRequest = (
  req: Request,
  server: AddressSource,
) => Promise<Response>;

/** Bun's server is one, so `handle` can be a route of `Bun.serve` as it is. */
export type AddressSource = {
  /** The IP address the request came from, which is the proxy's if there is one. */
  requestIP: (req: Request) => { address: string } | null;
};
