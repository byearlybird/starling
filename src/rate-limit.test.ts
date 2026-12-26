import { expect, test } from "bun:test";
import { createRateLimiter, rateLimited, toClientKey } from "./rate-limit";

test("each client gets its own allowance until the window resets", () => {
  const takeSlot = createRateLimiter({ maxRequests: 2, windowMs: 1000 });
  expect(takeSlot("a", 0)).toBe(0);
  expect(takeSlot("a", 100)).toBe(0);
  expect(takeSlot("a", 400)).toBe(600);
  expect(takeSlot("b", 400)).toBe(0);
  expect(takeSlot("a", 1000)).toBe(0);
});

test("IPv6 clients are grouped by /64, and IPv4 ones aren't grouped", () => {
  expect(toClientKey("2001:db8:1:2:aaaa::1")).toBe("2001:db8:1:2");
  expect(toClientKey("2001:db8:1:2::ffff")).toBe("2001:db8:1:2");
  expect(toClientKey("2001:db8::5:6:7:8")).toBe("2001:db8:0:0");
  expect(toClientKey("2001:db8::4:5:6:7:8")).toBe("2001:db8:0:4");
  expect(toClientKey("203.0.113.7")).toBe("203.0.113.7");
  expect(toClientKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
});

async function statusesFor(
  trustProxy: boolean,
  forwardedFor: string[],
): Promise<number[]> {
  const handler = rateLimited(
    { maxRequests: 1, windowMs: 60_000, trustProxy },
    () => new Response(),
  );
  const connection = { requestIP: () => ({ address: "10.0.0.1" }) };
  const statuses: number[] = [];
  for (const value of forwardedFor) {
    const req = new Request("http://localhost", {
      headers: { "x-forwarded-for": value },
    });
    statuses.push((await handler(req, connection)).status);
  }
  return statuses;
}

test("without a proxy, X-Forwarded-For can't be used to dodge the limit", async () => {
  expect(await statusesFor(false, ["1.1.1.1", "2.2.2.2"])).toEqual([200, 429]);
});

test("behind a proxy, clients are told apart by the address it appended", async () => {
  expect(await statusesFor(true, ["1.1.1.1", "2.2.2.2"])).toEqual([200, 200]);
  expect(
    await statusesFor(true, ["6.6.6.6, 1.1.1.1", "7.7.7.7, 1.1.1.1"]),
  ).toEqual([200, 429]);
});
