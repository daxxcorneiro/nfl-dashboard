import { describe, expect, it } from "vitest";
import type { IngestDb } from "./db";
import { parseEnv } from "./env";
import { runTick } from "./ingest";
import { createLogger } from "./log";
import { FixtureProvider } from "./providers/fixture";
import { createRevalidator } from "./revalidate";

const SECRET = "test-".repeat(8);

describe("createRevalidator", () => {
  it("posts the changed ids with the secret, at most 500 at a time", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const revalidate = createRevalidator("http://web.test", SECRET, async (url, init) => { calls.push({ url: String(url), init: init! }); return new Response(null, { status: 204 }); });
    await revalidate(Array.from({ length: 501 }, (_, i) => i + 1));
    expect(calls.map((c) => JSON.parse(c.init.body as string).gameIds.length)).toEqual([500, 1]);
    expect(calls[0]!.url).toBe("http://web.test/api/internal/revalidate");
    expect(new Headers(calls[0]!.init.headers).get("authorization")).toBe(`Bearer ${SECRET}`);
  });
});

describe("runTick and the web app's cache", () => {
  const db = (changed: number[]): IngestDb => ({ recentGames: async () => [], seasonGameCount: async () => 272, upsertGames: async () => changed, recordRun: async () => {} });
  const tick = async (changed: number[], revalidate: (ids: number[]) => Promise<void>) => {
    const lines: Record<string, unknown>[] = [];
    const result = await runTick({ now: new Date("2026-12-27T19:00:00Z"), provider: new FixtureProvider(), db: db(changed), log: createLogger("debug", (line) => lines.push(JSON.parse(line))), force: true, revalidate });
    return { result, lines };
  };

  it("reports exactly the changed games, and nothing on a quiet run", async () => {
    const told: number[][] = [];
    await tick([3, 8], async (ids) => { told.push(ids); });
    await tick([], async (ids) => { told.push(ids); });
    expect(told).toEqual([[3, 8]]);
  });

  it("still counts as a good run when the web app is down, and logs that once without the secret", async () => {
    const { result, lines } = await tick([3], createRevalidator("http://web.test", SECRET, async () => new Response(null, { status: 503 })));
    expect(result.run).toMatchObject({ status: "ok", rows_changed: 1 });
    expect(lines.filter((l) => l.event === "revalidate.failed")).toEqual([expect.objectContaining({ level: "warn", games: 1, err: expect.objectContaining({ message: "The web app answered HTTP 503" }) })]);
    expect(JSON.stringify(lines)).not.toContain(SECRET);
  });
});

it("empty settings count as not set, so a half-filled .dev.vars doesn't stop the scores", () => {
  const env = parseEnv({ SUPABASE_URL: "http://127.0.0.1:54321", SUPABASE_SECRET_KEY: "x".repeat(20), WEB_URL: "http://localhost:3000", REVALIDATE_SECRET: "" });
  expect(env.REVALIDATE_SECRET).toBeUndefined();
});
