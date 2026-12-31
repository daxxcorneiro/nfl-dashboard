import { beforeEach, describe, expect, it, vi } from "vitest";
import { log } from "@/lib/log";
import { contractProblems } from "../../../test-support/openapi";

// API1–API10 (DESIGN §24) on the real route handlers, with the database replaced by a fake that
// records the query. Real HTTP, caching and paging through a real database: e2e/api.spec.ts.

const cache = vi.hoisted(() => ({ cacheLife: vi.fn(), cacheTag: vi.fn(), revalidateTag: vi.fn(), io: async () => {} }));
vi.mock("next/cache", () => cache);

type Answer = { data: unknown; error: { code: string; message: string } | null };
const answers: Answer[] = [];
let calls: [string, ...unknown[]][] = [];
const builder: Record<string, unknown> = new Proxy({}, {
  get: (_t, key: string) => {
    if (key === "then") return (resolve: (value: Answer | undefined) => void) => resolve(answers.shift());
    return (...args: unknown[]) => { calls.push([key, ...args]); return builder; };
  },
});
vi.mock("@/lib/supabase/public-client", () => ({ getPublicSupabase: () => builder }));

const games = await import("./v1/games/route");
const game = await import("./v1/games/[id]/route");
const health = await import("./health/route");
const { POST: revalidate } = await import("./internal/revalidate/route");

const team = (id: string) => ({ id, city: "City", name: "Name", primary_color: "#112233" });
const row = (id: number, over: object = {}) => ({
  id, season: 2026, season_type: "regular", week: 3, kickoff_at: "2026-09-27T17:00:00+00:00", status: "scheduled", status_text: null,
  home_score: null, away_score: null, linescore: null, venue: null, updated_at: "2026-09-20T00:00:00.123456+00:00", home: team("KC"), away: team("DEN"), ...over,
});
const down: Answer = { data: null, error: { code: "", message: "TypeError: fetch failed at secret-host" } };

let ip = 0;
const send = (headers: Record<string, string> = {}) => ({ "x-forwarded-for": `10.0.0.${ip}`, "x-request-id": "rid-api-0000001", ...headers });
const list = (query = "", headers = {}) => games.GET(new Request(`http://test/api/v1/games${query}`, { headers: send(headers) }), { params: Promise.resolve({}) });
const one = (id: string, headers = {}, query = "") => game.GET(new Request(`http://test/api/v1/games/${id}${query}`, { headers: send(headers) }), { params: Promise.resolve({ id }) });

/** Reads the body and checks the response against the spec: every test goes through here (API9). */
async function read(path: string, response: Response) {
  const body = await response.text();
  expect(contractProblems(path, { status: response.status, contentType: response.headers.get("content-type"), body })).toEqual([]);
  expect(response.headers.get("x-request-id")).toBe("rid-api-0000001");
  expect(response.headers.get("access-control-allow-origin")).toBe("*");
  expect(body).not.toMatch(/"[a-z]+_[a-z_]+":|secret-host|\bat .*:\d+/); // API10
  return body === "" ? null : JSON.parse(body);
}
const LIST = "/api/v1/games";
const ONE = "/api/v1/games/{id}";

beforeEach(() => {
  ip += 1; // each test is its own visitor, so they don't share a rate limit
  answers.length = 0;
  calls = [];
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("GET /api/v1/games", () => {
  it("API1: filters, sorts by kickoff then id, and gives a cursor when there is more", async () => {
    answers.push({ data: [row(1), row(2), row(3)], error: null });
    const response = await list("?season=2026&week=3&team=KC&status=scheduled&limit=2");
    const body = await read(LIST, response);
    expect(body.data.map((g: { id: number }) => g.id)).toEqual([1, 2]);
    expect(body.meta).toEqual({ season: 2026, limit: 2, nextCursor: expect.any(String) });
    expect(calls).toEqual(expect.arrayContaining([["eq", "season", 2026], ["eq", "week", 3], ["eq", "status", "scheduled"], ["or", "home_team_id.eq.KC,away_team_id.eq.KC"], ["order", "kickoff_at"], ["order", "id"], ["limit", 3]]));

    calls = [];
    answers.push({ data: [row(3)], error: null });
    const last = await read(LIST, await list(`?season=2026&limit=2&cursor=${body.meta.nextCursor}`));
    expect(last.meta.nextCursor).toBeNull();
    expect(calls).toContainEqual(["or", 'kickoff_at.gt."2026-09-27T17:00:00+00:00",and(kickoff_at.eq."2026-09-27T17:00:00+00:00",id.gt.2)']);
  });

  it("uses the current season when none is given, and copes with an empty database", async () => {
    answers.push({ data: { season: 2026, week: 17 }, error: null }, { data: [], error: null });
    expect((await read(LIST, await list())).meta.season).toBe(2026);
    answers.push({ data: null, error: null }, { data: null, error: null });
    expect(await read(LIST, await list())).toEqual({ data: [], meta: { season: null, limit: 25, nextCursor: null } });
  });

  it.each([
    ["week=0", "week"], ["week=abc", "week"], ["week=", "week"], ["week=1e1", "week"], ["limit=101", "limit"], ["team=kc", "team"], ["status=live", "status"], ["foo=1", "foo"],
    ["week=1&week=2", "week"], ["cursor=zzz", "cursor"],
    // A made-up cursor must not be able to add its own database filter.
    [`cursor=${Buffer.from('["2026-01-01T00:00:00Z\\",id.gt.0",1]').toString("base64url")}`, "cursor"],
  ])("API3: ?%s is a 400 naming %s, and never reaches the database", async (query, field) => {
    const response = await list(`?${query}`);
    expect(response.status).toBe(400);
    expect((await read(LIST, response)).errors).toEqual([{ field, message: expect.any(String) }]);
    expect(calls).toEqual([]);
  });

  it("API5: the same answer again is a 304 without a body; a new score is a 200 with a new ETag", async () => {
    answers.push({ data: [row(1, { status: "in_progress", home_score: 7, away_score: 0 })], error: null });
    const first = await list("?season=2026");
    expect(first.headers.get("cache-control")).toBe("public, s-maxage=10, stale-while-revalidate=10");
    const etag = first.headers.get("etag")!;
    expect(etag).toMatch(/^W\/"/);
    await read(LIST, first);

    answers.push({ data: [row(1, { status: "in_progress", home_score: 7, away_score: 0 })], error: null });
    const again = await list("?season=2026", { "if-none-match": `"other", ${etag}` });
    expect(again.status).toBe(304);
    expect(again.headers.get("etag")).toBe(etag);
    expect(await read(LIST, again)).toBeNull();

    answers.push({ data: [row(1, { status: "in_progress", home_score: 14, away_score: 0 })], error: null });
    const changed = await list("?season=2026", { "if-none-match": etag });
    expect(changed.status).toBe(200);
    expect(changed.headers.get("etag")).not.toBe(etag);
  });

  it("API6: writing is a 405 that says what is allowed", async () => {
    const response = await games.POST(new Request("http://test/api/v1/games", { method: "POST", headers: send() }));
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, OPTIONS");
    await read(LIST, response);
  });

  it("API7: the 61st request in a minute is a 429 with Retry-After; other visitors are unaffected", async () => {
    for (let i = 0; i < 60; i += 1) expect((await list("?week=0")).status).toBe(400);
    const response = await list("?week=0");
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
    await read(LIST, response);
    ip += 1;
    expect((await list("?week=0")).status).toBe(400);
  });

  it("API8: a database outage is a 503, logged once with its cause and request id, and barely cached", async () => {
    const error = vi.spyOn(log, "error").mockImplementation(() => {});
    answers.push(down);
    const response = await list("?season=2026");
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await read(LIST, response);
    expect(error).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ event: "api.unavailable", requestId: "rid-api-0000001", route: LIST, cause: expect.stringContaining("fetch failed") }));
    expect(cache.cacheLife).toHaveBeenCalledExactlyOnceWith({ stale: 0, revalidate: 1, expire: 2 });
  });

  it("a bug on our side is a plain 500 and is logged once", async () => {
    const error = vi.spyOn(log, "error").mockImplementation(() => {});
    answers.push({ data: [{ id: 1 }], error: null }); // a row without teams makes the mapping throw
    const response = await list("?season=2026");
    expect(response.status).toBe(500);
    await read(LIST, response);
    expect(error).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ event: "api.unhandled", requestId: "rid-api-0000001" }));
  });
});

describe("GET /api/v1/games/{id}", () => {
  it("returns the game, tags its cached copy, and lets a CDN keep a final for a day", async () => {
    answers.push({ data: row(5, { status: "final", home_score: 20, away_score: 17, linescore: { home: [7, 3, 0, 7], away: [0, 10, 7, 0], home_ot: 3, away_ot: 0 } }), error: null });
    const response = await one("5");
    expect((await read(ONE, response)).data.linescore).toEqual({ home: [7, 3, 0, 7], away: [0, 10, 7, 0], homeOt: 3, awayOt: 0 });
    expect(response.headers.get("cache-control")).toContain("s-maxage=86400");
    expect(cache.cacheTag).toHaveBeenCalledWith("game:5");
  });

  it("API4: 404 for a game that doesn't exist, 400 for an id that isn't a number", async () => {
    answers.push({ data: null, error: null });
    const missing = await one("999999");
    expect(missing.status).toBe(404);
    expect((await read(ONE, missing)).requestId).toBe("rid-api-0000001");
    for (const response of [await one("abc"), await one("0"), await one("5", {}, "?week=1")]) {
      expect(response.status).toBe(400);
      await read(ONE, response);
    }
  });
});

describe("GET /api/health", () => {
  const ask = () => health.GET(new Request("http://test/api/health", { headers: send() }), { params: Promise.resolve({}) });
  const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

  it.each([
    ["ok: fresh scores during a game", 2, [{ kickoff_at: minutesAgo(60), status: "in_progress" }], "ok"],
    ["degraded: stale scores during a game", 11, [{ kickoff_at: minutesAgo(60), status: "in_progress" }], "degraded"],
    ["degraded: kickoff has passed and nobody told us", 45, [{ kickoff_at: minutesAgo(20), status: "scheduled" }], "degraded"],
    ["ok: stale but nothing is on", 600, [{ kickoff_at: minutesAgo(200), status: "final" }], "ok"],
  ])("A14 %s", async (_name, age, recent, status) => {
    vi.spyOn(log, "warn").mockImplementation(() => {});
    answers.push({ data: { last_success_at: minutesAgo(age) }, error: null }, { data: recent, error: null });
    const response = await ask();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await read("/api/health", response)).toMatchObject({ status, database: "ok" });
  });

  it("A14 down: a database outage is a 503, logged once with its cause", async () => {
    const error = vi.spyOn(log, "error").mockImplementation(() => {});
    answers.push(down, down);
    const response = await ask();
    expect(response.status).toBe(503);
    expect(await read("/api/health", response)).toMatchObject({ status: "down", database: "unreachable", lastIngestAt: null });
    expect(error).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ event: "health.database_unreachable", requestId: "rid-api-0000001" }));
  });
});

describe("POST /api/internal/revalidate (A16)", () => {
  const SECRET = "test-".repeat(8);
  const tell = (body: unknown, authorization?: string) =>
    revalidate(new Request("http://test/api/internal/revalidate", { method: "POST", headers: authorization ? { authorization } : {}, body: JSON.stringify(body) }));

  it("expires exactly the games it was given, at once", async () => {
    vi.stubEnv("REVALIDATE_SECRET", SECRET);
    expect((await tell({ gameIds: [5, 9] }, `Bearer ${SECRET}`)).status).toBe(204);
    expect(cache.revalidateTag.mock.calls).toEqual([["game:5", { expire: 0 }], ["game:9", { expire: 0 }]]);
  });

  it("refuses a missing or wrong secret, and a body that isn't a list of ids", async () => {
    vi.stubEnv("REVALIDATE_SECRET", SECRET);
    expect((await tell({ gameIds: [5] })).status).toBe(401);
    expect((await tell({ gameIds: [5] }, `Bearer ${SECRET}x`)).status).toBe(401);
    for (const body of [null, {}, { gameIds: [] }, { gameIds: ["5"] }, { gameIds: Array(501).fill(1) }]) expect((await tell(body, `Bearer ${SECRET}`)).status).toBe(400);
    expect(cache.revalidateTag).not.toHaveBeenCalled();
  });

  it("is off, and says so in the log once, when the secret is missing or short", async () => {
    const error = vi.spyOn(log, "error").mockImplementation(() => {});
    vi.stubEnv("REVALIDATE_SECRET", "short");
    expect((await tell({ gameIds: [5] }, "Bearer short")).status).toBe(503);
    expect(error).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ event: "revalidate.not_configured" }), expect.any(String));
  });
});
