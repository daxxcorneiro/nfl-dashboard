import { describe, expect, it, vi } from "vitest";
import week16 from "../../fixtures/balldontlie-games-2026-week16.json";
import { BalldontlieProvider, gamesUrl, mapGame, parseGames, type BdlGame } from "./balldontlie";
import { UpstreamError } from "./types";

const KEY = "test-key-not-real-0000";
const raw = week16.data as unknown as BdlGame[];
const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" }, ...init });

async function upstreamError(promise: Promise<unknown>): Promise<UpstreamError> {
  const error = await promise.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(UpstreamError);
  return error as UpstreamError;
}

describe("mapGame (A2: provider shape → our rows)", () => {
  it("maps a final game with quarter scores and our team ids", () => {
    expect(mapGame(raw[0]!)).toMatchObject({
      provider_id: "bdl:900001", season: 2026, week: 16, season_type: "regular", status: "final",
      home_team_id: "BUF", away_team_id: "NYJ", home_score: 27, away_score: 17,
      linescore: { home: [7, 10, 0, 10], away: [0, 7, 3, 7], home_ot: null, away_ot: null },
    });
  });

  it("keeps only played quarters for a live game and maps WSH to WAS", () => {
    expect(mapGame(raw[1]!)).toMatchObject({ status: "in_progress", linescore: { home: [7, 3, 7], away: [0, 14, 0] } });
    expect(mapGame(raw[2]!)).toMatchObject({ status: "halftime", away_team_id: "WAS" });
  });

  it("stores no score or linescore before kickoff", () => {
    expect(mapGame(raw[3]!)).toMatchObject({ status: "scheduled", home_score: null, away_score: null, linescore: null });
  });

  it("numbers playoff weeks 19–22 whether the provider sends 1–4 or 19–22", () => {
    expect(mapGame({ ...raw[0]!, postseason: true, week: 1 })).toMatchObject({ week: 19, season_type: "post" });
    expect(mapGame({ ...raw[0]!, postseason: true, week: 22 })).toMatchObject({ week: 22 });
  });

  it("skips instead of guessing: unknown team, status or week", () => {
    expect(mapGame({ ...raw[0]!, home_team: { abbreviation: "XYZ" } })).toEqual({ providerId: "bdl:900001", reason: "unknown_team" });
    expect(mapGame({ ...raw[0]!, status_state: "unknown" })).toMatchObject({ reason: "unknown_status" });
    expect(mapGame({ ...raw[0]!, week: 23 })).toMatchObject({ reason: "unknown_week" });
  });
});

describe("parseGames (zod at the boundary)", () => {
  it("rejects a game whose shape changed, naming the field", async () => {
    const broken = [{ ...raw[0]!, home_team_score: "27" }];
    const error = await upstreamError(Promise.resolve().then(() => parseGames(broken, 1)));
    expect(error.code).toBe("schema_mismatch");
    expect(error.message).toContain("home_team_score");
  });

  it("rejects an unreadable date as schema_mismatch, not as an unexpected crash", async () => {
    const error = await upstreamError(Promise.resolve().then(() => parseGames([{ ...raw[0]!, date: "TBD" }], 1)));
    expect(error).toMatchObject({ code: "schema_mismatch", message: expect.stringContaining("date") });
  });
});

describe("BalldontlieProvider (A5: upstream failures)", () => {
  it("calls the built-in fetch the way Cloudflare requires (not as a method of our object)", async () => {
    // Workers throw "Illegal invocation" when fetch's `this` is anything but the global; Node doesn't.
    vi.stubGlobal("fetch", async function (this: unknown) {
      if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
      return json({ data: [], meta: {} });
    });
    try {
      await expect(new BalldontlieProvider(KEY).fetchGames({ kind: "season", season: 2026 })).resolves.toMatchObject({ upstreamCalls: 1 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("leaves retryAfterSeconds empty when a 429 has no retry-after header", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => json({}, { status: 429 }));
    const error = await upstreamError(new BalldontlieProvider(KEY, fetchImpl).fetchGames({ kind: "season", season: 2026 }));
    expect(error.details.retryAfterSeconds).toBeUndefined();
  });

  it("sends the key as a bare Authorization header and asks for both live dates", async () => {
    const fetchImpl = vi.fn(async () => json({ data: raw, meta: { next_cursor: null } }));
    const result = await new BalldontlieProvider(KEY, fetchImpl).fetchGames({ kind: "dates", dates: ["2026-12-27", "2026-12-28"] });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(new URL(url).searchParams.getAll("dates[]")).toEqual(["2026-12-27", "2026-12-28"]);
    expect((init.headers as Record<string, string>).Authorization).toBe(KEY);
    expect(result).toMatchObject({ upstreamCalls: 1, skipped: [] });
    expect(result.games).toHaveLength(4);
  });

  it("follows the cursor but never makes more than 3 calls", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => json({ data: [], meta: { next_cursor: 42 } }));
    const result = await new BalldontlieProvider(KEY, fetchImpl).fetchGames({ kind: "season", season: 2026 });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(new URL(String(fetchImpl.mock.calls[1]![0])).searchParams.get("cursor")).toBe("42");
    expect(result.upstreamCalls).toBe(3);
  });

  it.each([
    [429, "rate_limited"],
    [401, "unauthorized"],
    [500, "http_error"],
  ])("turns HTTP %i into %s", async (status, code) => {
    const fetchImpl = vi.fn(async () => json({ error: "x" }, { status, headers: { "retry-after": "30" } }));
    const error = await upstreamError(new BalldontlieProvider(KEY, fetchImpl).fetchGames({ kind: "season", season: 2026 }));
    expect(error).toMatchObject({ code, details: { status, upstreamCalls: 1 } });
    if (status === 429) expect(error.details.retryAfterSeconds).toBe(30);
  });

  it("reports a timeout and a network failure separately, keeping the cause", async () => {
    const timeout = Object.assign(new Error("The operation timed out"), { name: "TimeoutError" });
    const slow = await upstreamError(new BalldontlieProvider(KEY, vi.fn(async () => { throw timeout; })).fetchGames({ kind: "season", season: 2026 }));
    expect(slow).toMatchObject({ code: "timeout", cause: timeout });
    const offline = await upstreamError(new BalldontlieProvider(KEY, vi.fn(async () => { throw new TypeError("fetch failed"); })).fetchGames({ kind: "season", season: 2026 }));
    expect(offline.code).toBe("network");
  });

  it("turns a non-JSON body into invalid_json and a wrong envelope into schema_mismatch", async () => {
    const html = vi.fn(async () => new Response("<html>oops</html>", { status: 200 }));
    expect((await upstreamError(new BalldontlieProvider(KEY, html).fetchGames({ kind: "season", season: 2026 }))).code).toBe("invalid_json");
    const wrong = vi.fn(async () => json({ games: [] }));
    expect((await upstreamError(new BalldontlieProvider(KEY, wrong).fetchGames({ kind: "season", season: 2026 }))).code).toBe("schema_mismatch");
  });

  it("builds season URLs with 100 per page", () => {
    const url = new URL(gamesUrl({ kind: "season", season: 2026 }));
    expect(url.pathname).toBe("/nfl/v1/games");
    expect(url.searchParams.get("per_page")).toBe("100");
    expect(url.searchParams.getAll("seasons[]")).toEqual(["2026"]);
  });
});
