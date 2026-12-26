import { errorResponse } from "./http";

/** The part of Bun's server that says who is connecting. */
type ConnectionInfo = {
  requestIP(req: Request): { address: string } | null;
};

/**
 * How to find the client's address when a reverse proxy sits in front, since
 * connections then all come from the proxy.
 *
 * - `false`: there is no proxy. Any header is whatever the client claims, and
 *   trusting it would let them dodge the limit.
 * - `true`: the proxy appends the address to X-Forwarded-For.
 * - `"x-real-ip"`: the proxy sets X-Real-IP, as Railway's does.
 */
export type TrustProxy = boolean | "x-real-ip";

type RateLimitOptions = {
  maxRequests: number;
  windowMs: number;
  trustProxy: TrustProxy;
};

/** Counts live in memory: a restart clears them, and each process has its own. */
export function rateLimited<Req extends Request>(
  { maxRequests, windowMs, trustProxy }: RateLimitOptions,
  handler: (req: Req) => Response | Promise<Response>,
) {
  const takeSlot = createRateLimiter({ maxRequests, windowMs });

  return (req: Req, server: ConnectionInfo): Response | Promise<Response> => {
    const waitMs = takeSlot(readClientKey(req, server, trustProxy), Date.now());
    if (waitMs === 0) return handler(req);

    const response = errorResponse(429, "Too many attempts. Try again later.");
    response.headers.set("Retry-After", String(Math.ceil(waitMs / 1000)));
    return response;
  };
}

/**
 * Returns how long to wait before trying again, or 0 if the request may go ahead.
 *
 * All clients share one window, so clearing it is all the cleanup needed. The
 * cost is that a client can fit two windows' worth around the moment it resets.
 */
export function createRateLimiter({
  maxRequests,
  windowMs,
}: {
  maxRequests: number;
  windowMs: number;
}) {
  const requestCounts = new Map<string, number>();
  let windowEndsAtMs = 0;

  return (clientKey: string, nowMs: number): number => {
    if (nowMs >= windowEndsAtMs) {
      requestCounts.clear();
      windowEndsAtMs = nowMs + windowMs;
    }

    const requestCount = requestCounts.get(clientKey) ?? 0;
    if (requestCount >= maxRequests) return windowEndsAtMs - nowMs;
    requestCounts.set(clientKey, requestCount + 1);
    return 0;
  };
}

function readClientKey(
  req: Request,
  server: ConnectionInfo,
  trustProxy: TrustProxy,
): string {
  const address =
    readProxiedAddress(req, trustProxy) || server.requestIP(req)?.address;
  return address ? toClientKey(address) : "unknown";
}

function readProxiedAddress(
  req: Request,
  trustProxy: TrustProxy,
): string | undefined {
  if (!trustProxy) return undefined;
  if (trustProxy === "x-real-ip") return req.headers.get("x-real-ip")?.trim();
  // The proxy appends the address it saw, so only the last entry is trustworthy.
  return req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
}

/** Groups IPv6 by /64, since one customer usually gets that whole range to pick addresses from. */
export function toClientKey(address: string): string {
  const mappedIpv4 = address.match(/^::ffff:([\d.]+)$/i)?.[1];
  if (mappedIpv4) return mappedIpv4;
  if (!address.includes(":")) return address;

  const [start = "", end = ""] = address.split("::");
  const startGroups = start.split(":").filter(Boolean);
  const endGroups = end.split(":").filter(Boolean);
  const omittedCount = Math.max(0, 8 - startGroups.length - endGroups.length);
  const omittedGroups = Array<string>(omittedCount).fill("0");
  return [...startGroups, ...omittedGroups, ...endGroups].slice(0, 4).join(":");
}
