import { describe, expect, it } from "vitest";
import { parseEnv } from "./env";
import worker from "./index";
import { FixtureProvider, shiftToToday } from "./providers/fixture";
import { TEAM_IDS, toTeamId } from "./teams";

describe("toTeamId (R-M2-2)", () => {
  it("knows all 32 of our ids and the common alternate spellings", () => {
    expect(TEAM_IDS).toHaveLength(32);
    for (const id of TEAM_IDS) expect(toTeamId(id)).toBe(id);
    expect(toTeamId("wsh")).toBe("WAS");
    expect(toTeamId("JAC")).toBe("JAX");
    expect(toTeamId("LA")).toBe("LAR");
    expect(toTeamId("XYZ")).toBeNull();
  });
});

describe("parseEnv", () => {
  const base = { SUPABASE_URL: "http://127.0.0.1:54321", SUPABASE_SECRET_KEY: "x".repeat(40) };

  it("defaults to the fixture provider", () => {
    expect(parseEnv(base).SPORTS_PROVIDER).toBe("fixture");
  });

  it("requires a key for the real provider and never echoes values", () => {
    expect(() => parseEnv({ ...base, SPORTS_PROVIDER: "balldontlie" })).toThrow(/BALLDONTLIE_API_KEY is required/);
    expect(() => parseEnv({ ...base, SUPABASE_SECRET_KEY: "short-secret" })).toThrow(expect.objectContaining({ message: expect.not.stringContaining("short-secret") }));
  });
});

describe("worker fetch (A6)", () => {
  it("answers 404: there is no HTTP trigger", async () => {
    expect((await worker.fetch()).status).toBe(404);
  });
});

describe("shiftToToday", () => {
  it("moves the games onto today, keeping their kickoff times", () => {
    const now = new Date("2027-01-10T07:45:00Z");
    const shifted = shiftToToday([{ date: "2026-12-20T18:00:00Z" }, { date: "2026-12-20T23:20:00Z" }], now);
    expect(shifted.map((g) => g.date)).toEqual(["2027-01-10T18:00:00.000Z", "2027-01-10T23:20:00.000Z"]);
  });

  it("returns identical games on every run of the same day (A4: no change, no Realtime event)", async () => {
    const morning = await new FixtureProvider(() => new Date("2027-01-10T08:00:00Z")).fetchGames();
    const evening = await new FixtureProvider(() => new Date("2027-01-10T22:59:00Z")).fetchGames();
    expect(evening.games).toEqual(morning.games);
  });
});
