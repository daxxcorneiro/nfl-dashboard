import { describe, expect, it } from "vitest";
import { safeNext } from "./safe-next";

// A2: after sign-in we only ever redirect within our own site.
describe("safeNext", () => {
  it.each([
    ["/picks", "/picks"],
    ["/picks?week=3", "/picks?week=3"],
    ["/players/42#season", "/players/42#season"],
    ["/teams/../picks", "/picks"], // normalised by the URL parser, still same-site
  ])("keeps same-site path %s", (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });

  it.each([
    ["absolute URL", "https://evil.example"],
    ["protocol-relative URL", "//evil.example"],
    ["backslash trick", "/\\evil.example"],
    ["encoded protocol-relative", "%2F%2Fevil.example"],
    ["encoded backslash", "/%5Cevil.example"],
    ["tab between slashes", "/\t/evil.example"],
    ["newline", "/picks\nSet-Cookie: x=1"],
    ["javascript: URL", "javascript:alert(1)"],
    ["relative path without slash", "picks"],
    ["malformed encoding", "/%E0%A4%A"],
    ["very long value", `/${"a".repeat(600)}`],
    // Dot segments that normalise into a protocol-relative URL.
    ["dot segment before //", "/.//evil.example"],
    ["dot-dot segment before //", "/teams/..//evil.example"],
    ["encoded dot segment before //", "/%2e//evil.example"],
    ["encoded dot-dot segment before //", "/x/%2E%2E//evil.example"],
  ])("rejects %s", (_label, input) => {
    expect(safeNext(input)).toBe("/");
  });

  it.each([null, undefined, ""])("falls back when next is %j", (input) => {
    expect(safeNext(input)).toBe("/");
  });

  it("uses a custom fallback", () => {
    expect(safeNext("//evil.example", "/account")).toBe("/account");
  });
});
