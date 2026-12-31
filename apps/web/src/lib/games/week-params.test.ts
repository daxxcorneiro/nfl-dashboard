import { describe, expect, it } from "vitest";
import { parseWeekParams } from "./week-params";

describe("parseWeekParams", () => {
  it("returns null when no week is asked for, and numbers when one is", () => {
    expect(parseWeekParams({})).toBeNull();
    expect(parseWeekParams({ utm_source: "x" })).toBeNull();
    expect(parseWeekParams({ season: "2026", week: "19" })).toEqual({ season: 2026, week: 19 });
  });

  it.each([
    { season: "2026", week: "23" },
    { season: "2026", week: "0" },
    { season: "2026", week: "abc" },
    { season: "2026", week: "1.5" },
    { season: "2026", week: "" },
    { season: "1999", week: "1" },
    { week: "3" },
    { season: "2026", week: ["1", "2"] },
    { season: "2026", week: ["5"] },
  ])("calls %j invalid", (params) => {
    expect(parseWeekParams(params)).toBe("invalid");
  });
});
