import { expect, test } from "bun:test";
import {
  createRateLimiter,
  readClientKey,
  toClientKey,
  type TrustProxy,
} from "./rate-limit";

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

function clientKeyFor(
  trustProxy: TrustProxy,
  headers: Record<string, string>,
): string {
  const req = new Request("http://localhost", { headers });
  const connection = { requestIP: () => ({ address: "10.0.0.1" }) };
  return readClientKey(req, connection, trustProxy);
}

test("without a proxy, headers can't be used to dodge the limit", () => {
  const headers = { "x-forwarded-for": "1.1.1.1", "x-real-ip": "1.1.1.1" };
  expect(clientKeyFor(null, headers)).toBe("10.0.0.1");
});

test("behind a proxy, clients are told apart by the address it appended", () => {
  expect(
    clientKeyFor("x-forwarded-for", { "x-forwarded-for": "1.1.1.1" }),
  ).toBe("1.1.1.1");
  const spoofed = {
    "x-forwarded-for": "6.6.6.6, 1.1.1.1",
    "x-real-ip": "6.6.6.6",
  };
  expect(clientKeyFor("x-forwarded-for", spoofed)).toBe("1.1.1.1");
});

test("behind a proxy that sets its own header, only that one counts", () => {
  const headers = { "fly-client-ip": "1.1.1.1", "x-forwarded-for": "6.6.6.6" };
  expect(clientKeyFor("Fly-Client-IP", headers)).toBe("1.1.1.1");
});
