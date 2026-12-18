import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { contrastRatio, readableTextColor, relativeLuminance } from "./color";

describe("relativeLuminance", () => {
  it("is 0 for black and 1 for white", () => {
    expect(relativeLuminance("#000000")).toBe(0);
    expect(relativeLuminance("#FFFFFF")).toBeCloseTo(1, 10);
  });

  it.each(["red", "#FFF", "#GGGGGG", "000000", ""])("rejects %j", (bad) => {
    expect(() => relativeLuminance(bad)).toThrow(/#RRGGBB/);
  });
});

describe("contrastRatio", () => {
  it("is 21 for black on white, in either order", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrastRatio("#FFFFFF", "#000000")).toBeCloseTo(21, 5);
  });

  it("is 1 for a color against itself", () => {
    expect(contrastRatio("#E31837", "#E31837")).toBe(1);
  });
});

describe("readableTextColor", () => {
  it("uses black text on light colors and white text on dark ones", () => {
    expect(readableTextColor("#FFB612")).toBe("#000000"); // Steelers gold
    expect(readableTextColor("#0B162A")).toBe("#FFFFFF"); // Bears navy
  });

  // Ties the UI rule to the real data: every team color in the seed must pass WCAG AA (4.5:1).
  const seed = readFileSync(fileURLToPath(new URL("../../../../supabase/seed.sql", import.meta.url)), "utf8");
  const teamRows = [...seed.matchAll(/\('([A-Z]{2,3})',.*?'(#[0-9A-F]{6})', '#[0-9A-F]{6}'\)/g)];

  it("finds all 32 teams in seed.sql", () => {
    expect(teamRows).toHaveLength(32);
  });

  it.each(teamRows.map(([, id, color]) => [id, color]))("%s badge (%s) meets 4.5:1", (_id, color) => {
    expect(contrastRatio(color!, readableTextColor(color!))).toBeGreaterThanOrEqual(4.5);
  });
});
