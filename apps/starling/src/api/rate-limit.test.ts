import { expect, test } from "vite-plus/test";
import { createRateLimiter, toClientKey } from "./rate-limit";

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
