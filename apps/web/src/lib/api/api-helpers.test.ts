import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { readCached } from "./loaded";
import { isApiPath, passApiRequest } from "./proxy";
import { createRateLimiter } from "./rate-limit";
import { etagMatches } from "./route";

describe("rate limiter", () => {
  it("counts per IP, says how long to wait, and starts over after a minute", () => {
    const limiter = createRateLimiter(2);
    expect([limiter("a", 0), limiter("a", 10)]).toEqual([{ allowed: true }, { allowed: true }]);
    expect(limiter("a", 15_000)).toEqual({ allowed: false, retryAfterSeconds: 45 });
    expect(limiter("b", 15_000)).toEqual({ allowed: true });
    expect(limiter("a", 60_000)).toEqual({ allowed: true });
  });

  it("forgets the oldest IP instead of growing forever", () => {
    const limiter = createRateLimiter(1, 2);
    for (const ip of ["a", "b", "c"]) limiter(ip, 0);
    expect(limiter("c", 1).allowed).toBe(false); // still remembered
    expect(limiter("a", 1).allowed).toBe(true); // made room for c
  });
});

describe("API requests in the proxy", () => {
  it("covers /api only", () => {
    expect(["/api", "/api/health", "/apiary", "/"].map(isApiPath)).toEqual([true, true, false, false]);
  });

  it("passes on a request id but no cookies, and never sets one", () => {
    const response = passApiRequest(new NextRequest("http://localhost/api/v1/games", { headers: { cookie: "sb-auth=token" } }));
    expect(response.headers.get("x-middleware-request-x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.headers.get("x-middleware-request-cookie")).toBeNull();
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});

it("If-None-Match compares weakly and accepts lists and *", () => {
  expect(etagMatches('W/"a"', 'W/"a"')).toBe(true);
  expect(etagMatches('"x", "a"', 'W/"a"')).toBe(true);
  expect(etagMatches("*", 'W/"a"')).toBe(true);
  expect(etagMatches('"b"', 'W/"a"')).toBe(false);
  expect(etagMatches(null, 'W/"a"')).toBe(false);
});

it("the log says miss for a slow fresh read, and hit for a copy loaded earlier", async () => {
  const slow = async () => { await new Promise((done) => setTimeout(done, 15)); return { ok: true as const, value: 1, loadedAt: Date.now() }; };
  expect(await readCached(slow)).toEqual({ value: 1, cache: "miss" });
  const copy = { ok: true as const, value: 1, loadedAt: Date.now() - 1000 };
  expect(await readCached(async () => copy)).toEqual({ value: 1, cache: "hit" });
});
