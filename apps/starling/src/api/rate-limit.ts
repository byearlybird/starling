/** Returns how long to wait before trying again, or 0 if the request may go ahead. */
export type RateLimiter = (clientKey: string, nowMs: number) => number;

/**
 * Counts live in memory. Cloudflare clears them when it restarts Starling, such as when nobody has
 * used it for a while, but not under a stream of attempts.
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
}): RateLimiter {
  const requestCounts = new Map<string, number>();
  let windowEndsAtMs = 0;

  return (clientKey, nowMs) => {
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

/** Cloudflare sets this header itself, so a client can't claim another address. */
export function readClientKey(headers: Headers): string {
  return toClientKey(headers.get("cf-connecting-ip") ?? "unknown");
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
