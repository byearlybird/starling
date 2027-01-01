export type HandleRequest = (
  req: Request,
  connection: Connection,
) => Promise<Response>;

export type Connection = {
  /** The IP address at its other end, which is the proxy's if there is one. */
  remoteAddress: string | undefined;
};
