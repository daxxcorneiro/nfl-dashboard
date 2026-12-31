import { describe, expect, it } from "vitest";
import { decide, liveDates, seasonFor } from "./schedule";

const at = (iso: string) => new Date(iso);
const game = (kickoff_at: string, status = "scheduled") => ({ kickoff_at, status });

describe("decide (A3: liveness schedule)", () => {
  it("loads the season when we have no games yet, trying every 15 min and not every minute", () => {
    expect(decide(at("2027-03-23T10:15:00Z"), [], 0)).toEqual({ action: "sync", reason: "no_games" });
    expect(decide(at("2027-03-23T10:17:00Z"), [], 0)).toEqual({ action: "skip", reason: "quiet_minute" });
  });

  it("polls every minute while a game is live, whatever the minute", () => {
    const now = at("2026-12-27T19:43:00Z");
    expect(decide(now, [game("2026-12-27T18:00:00Z", "in_progress")], 272).action).toBe("live");
    expect(decide(now, [game("2026-12-27T18:00:00Z", "halftime")], 272).reason).toBe("game_live");
  });

  it("polls every minute from 30 min before kickoff", () => {
    const games = [game("2026-12-27T18:00:00Z")];
    expect(decide(at("2026-12-27T17:29:00Z"), games, 272).action).toBe("skip");
    expect(decide(at("2026-12-27T17:31:00Z"), games, 272)).toEqual({ action: "live", reason: "kickoff_soon" });
  });

  it("keeps polling a game that should have started but the provider still calls scheduled", () => {
    expect(decide(at("2026-12-27T18:20:00Z"), [game("2026-12-27T18:00:00Z")], 272).reason).toBe("kickoff_soon");
  });

  it("stops minute polling once every game is final", () => {
    const now = at("2026-12-27T22:07:00Z");
    expect(decide(now, [game("2026-12-27T18:00:00Z", "final")], 272)).toEqual({ action: "skip", reason: "quiet_minute" });
  });

  it("polls every 15 min on a game day and hourly otherwise", () => {
    const later = [game("2026-12-27T23:00:00Z")];
    expect(decide(at("2026-12-27T14:15:00Z"), later, 272)).toEqual({ action: "live", reason: "game_day" });
    expect(decide(at("2026-12-27T14:16:00Z"), later, 272).action).toBe("skip");
    expect(decide(at("2026-12-23T14:00:00Z"), [], 272)).toEqual({ action: "live", reason: "hourly" });
    expect(decide(at("2026-12-23T14:01:00Z"), [], 272).action).toBe("skip");
  });

  it("re-syncs the schedule every 6 hours", () => {
    expect(decide(at("2026-12-23T12:05:00Z"), [], 272)).toEqual({ action: "sync", reason: "every_6h" });
    expect(decide(at("2026-12-23T13:05:00Z"), [], 272).action).toBe("skip");
  });

  it("fetches 28 times on a day without games (budget check)", () => {
    let calls = 0;
    for (let m = 0; m < 24 * 60; m += 1) {
      const now = new Date(Date.UTC(2026, 11, 23, 0, m));
      if (decide(now, [], 272).action !== "skip") calls += 1;
    }
    expect(calls).toBe(24 + 4); // hourly + four schedule syncs
  });
});

describe("seasonFor and liveDates", () => {
  it("puts January and February in the previous season (playoffs)", () => {
    expect(seasonFor(at("2027-01-17T20:00:00Z"))).toBe(2026);
    expect(seasonFor(at("2027-02-14T23:30:00Z"))).toBe(2026);
    expect(seasonFor(at("2026-09-10T00:20:00Z"))).toBe(2026);
  });

  it("asks for yesterday and today so late games past midnight UTC stay covered", () => {
    expect(liveDates(at("2026-12-28T01:30:00Z"))).toEqual(["2026-12-27", "2026-12-28"]);
  });
});
