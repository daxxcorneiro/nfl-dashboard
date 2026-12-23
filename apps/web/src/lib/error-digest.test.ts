import { describe, expect, it } from "vitest";
import { digestOf } from "./error-digest";

describe("digestOf", () => {
  it("reads the digest Next.js attaches to server errors", () => {
    expect(digestOf(Object.assign(new Error("hidden"), { digest: "3412871094" }))).toBe("3412871094");
  });

  it.each([
    ["a plain Error", new Error("boom")],
    ["a non-string digest", Object.assign(new Error("x"), { digest: 42 })],
    ["a thrown string", "boom"],
    ["a plain object with a digest", { digest: "fake" }],
    ["null", null],
  ])("returns null for %s", (_label, error) => {
    expect(digestOf(error)).toBeNull();
  });
});
