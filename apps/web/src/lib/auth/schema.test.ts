import { describe, expect, it } from "vitest";
import { EmailInput, ProfileInput } from "./schema";

describe("EmailInput", () => {
  it("trims a valid email", () => {
    expect(EmailInput.parse({ email: "  fan@example.com " })).toEqual({ email: "fan@example.com" });
  });

  it.each(["", "fan", "fan@", "@example.com", `${"a".repeat(250)}@example.com`])("rejects %j", (email) => {
    expect(EmailInput.safeParse({ email }).success).toBe(false);
  });

  it("rejects a missing field (FormData.get returns null)", () => {
    expect(EmailInput.safeParse({ email: null }).success).toBe(false);
  });
});

// A8: the same limits as the database's CHECK constraints.
describe("ProfileInput", () => {
  const valid = { displayName: "Mahomes Fan", favoriteTeamId: "KC" };

  it.each([
    ["2 characters", "Al", "Al"],
    ["30 characters", "x".repeat(30), "x".repeat(30)],
    ["surrounding spaces trimmed", "  Bills Mafia  ", "Bills Mafia"],
    ["emoji and accents", "Zoë 🏈", "Zoë 🏈"],
    ["30 emoji (60 UTF-16 units, 30 characters for Postgres)", "🏈".repeat(30), "🏈".repeat(30)],
  ])("accepts a display name with %s", (_label, displayName, expected) => {
    expect(ProfileInput.parse({ ...valid, displayName }).displayName).toBe(expected);
  });

  it.each([
    ["1 character", "x", "at least 2"],
    ["31 characters", "x".repeat(31), "at most 30"],
    ["one emoji (2 UTF-16 units, 1 character for Postgres)", "🏈", "at least 2"],
    ["31 emoji", "🏈".repeat(31), "at most 30"],
    ["only spaces", "    ", "at least 2"],
    ["a control character", "Fan\u0007Name", "control"],
  ])("rejects a display name with %s", (_label, displayName, message) => {
    const result = ProfileInput.safeParse({ ...valid, displayName });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["displayName"]);
    expect(result.error?.issues[0]?.message).toContain(message);
  });

  it("turns an empty team into null", () => {
    expect(ProfileInput.parse({ ...valid, favoriteTeamId: "" }).favoriteTeamId).toBeNull();
  });

  it.each(["kc", "KANS", "K", "K C", "1KC"])("rejects team id %j", (favoriteTeamId) => {
    const result = ProfileInput.safeParse({ ...valid, favoriteTeamId });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["favoriteTeamId"]);
  });
});
