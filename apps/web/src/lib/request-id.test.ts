import { describe, expect, it } from "vitest";
import { resolveRequestId } from "./request-id";

describe("resolveRequestId", () => {
  const makeId = () => "generated-id-0001";

  it("keeps a well-formed incoming id", () => {
    expect(resolveRequestId("3f2a9c1e-7b4d-4e8a-9f00-123456789abc", makeId)).toBe("3f2a9c1e-7b4d-4e8a-9f00-123456789abc");
  });

  it.each([
    ["missing", null],
    ["empty", ""],
    ["too short", "abc"],
    ["too long", "a".repeat(65)],
    ["log injection", 'abc12345\n{"level":"error"}'],
    ["spaces", "abc 12345"],
  ])("replaces a %s id", (_label, incoming) => {
    expect(resolveRequestId(incoming, makeId)).toBe("generated-id-0001");
  });

  it("generates UUIDs by default", () => {
    expect(resolveRequestId(null)).toMatch(/^[0-9a-f-]{36}$/);
  });
});
