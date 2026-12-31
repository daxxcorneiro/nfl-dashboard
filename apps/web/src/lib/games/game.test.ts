import { describe, expect, it } from "vitest";
import { applyChange, formatTime, groupByDay, statusLabel, toLinescore, weekName, type Game, type GameChange } from "./game";

const team = (id: string) => ({ id, city: id, name: id, primaryColor: "#000000" });
const game = (over: Partial<Game> = {}): Game => ({
  id: 1, season: 2026, week: 17, kickoffAt: "2027-01-03T18:00:00+00:00", status: "in_progress", statusText: null,
  home: team("KC"), away: team("DEN"), homeScore: 7, awayScore: 3, linescore: null, venue: null, updatedAt: "2027-01-03T18:30:00.100000+00:00", ...over,
});
const change = (over: Partial<GameChange> = {}): GameChange => ({
  id: 1, kickoff_at: "2027-01-03T18:00:00+00:00", status: "in_progress", status_text: null, home_score: 14, away_score: 3, linescore: null,
  updated_at: "2027-01-03T18:31:00.100000+00:00", ...over,
});

describe("applyChange", () => {
  it("takes a newer change and keeps the teams", () => {
    expect(applyChange(game(), change())).toMatchObject({ homeScore: 14, home: { id: "KC" } });
  });

  it("ignores a change older than what a refetch already loaded", () => {
    const fresh = game({ homeScore: 21, updatedAt: "2027-01-03T18:40:00+00:00" });
    expect(applyChange(fresh, change())).toBe(fresh);
  });
});

describe("toLinescore", () => {
  it("reads the database's shape", () => {
    expect(toLinescore({ home: [7, 3], away: [0, 14], home_ot: 3, away_ot: null })).toEqual({ home: [7, 3], away: [0, 14], homeOt: 3, awayOt: null });
  });

  it.each([null, "x", [1], {}, { home: "7", away: null }])("returns null for %j instead of crashing the page", (value) => {
    expect(toLinescore(value)).toBeNull();
  });
});

describe("statusLabel", () => {
  it("shows the kickoff time before the game and the state after", () => {
    expect(statusLabel(game({ status: "scheduled" }), "America/New_York")).toBe("1:00 PM EST");
    expect(statusLabel(game(), "America/New_York")).toBe("Live");
    expect(statusLabel(game({ status: "final", linescore: { home: [0], away: [0], homeOt: 3, awayOt: 0 } }), "UTC")).toBe("Final/OT");
  });
});

describe("a game with a day but no time yet", () => {
  const tbd = game({ status: "scheduled", statusText: "TBD", kickoffAt: "2027-01-10T05:00:00+00:00" });

  it("says so instead of showing the placeholder midnight, on the right day everywhere", () => {
    expect(statusLabel(tbd, "America/New_York")).toBe("Time TBD");
    expect(groupByDay([tbd], "America/Los_Angeles").map((d) => d.day)).toEqual(["Sunday, January 10"]);
  });
});

describe("days and weeks", () => {
  it("groups by the viewer's calendar day, so a late game moves with the time zone", () => {
    const late = game({ id: 2, kickoffAt: "2027-01-04T01:20:00+00:00" });
    expect(groupByDay([late, game()], "America/New_York").map((d) => [d.day, d.games.map((g) => g.id)])).toEqual([["Sunday, January 3", [1, 2]]]);
    expect(groupByDay([late, game()], "Europe/London").map((d) => d.day)).toEqual(["Sunday, January 3", "Monday, January 4"]);
  });

  it("formats in the zone it's given and names playoff rounds", () => {
    expect(formatTime("2027-01-03T18:00:00Z", "America/Los_Angeles")).toBe("10:00 AM PST");
    expect([weekName(18), weekName(19), weekName(22)]).toEqual(["Week 18", "Wild Card", "Super Bowl"]);
  });
});
