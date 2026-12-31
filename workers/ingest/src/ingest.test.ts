import { describe, expect, it } from "vitest";
import type { IngestDb, IngestRun } from "./db";
import { DbError } from "./db";
import { runTick } from "./ingest";
import { createLogger } from "./log";
import { FixtureProvider } from "./providers/fixture";
import { UpstreamError, type FetchResult, type GameRow, type Provider } from "./providers/types";
import type { GameSnapshot } from "./schedule";

class FakeDb implements IngestDb {
  runs: IngestRun[] = [];
  upserts: GameRow[][] = [];
  constructor(
    private recent: GameSnapshot[] = [],
    private count = 272,
    private changed: number[] = [1, 2],
  ) {}
  async recentGames() { return this.recent; }
  async seasonGameCount() { return this.count; }
  async upsertGames(games: GameRow[]) { this.upserts.push(games); return this.changed; }
  async recordRun(run: IngestRun) { this.runs.push(run); }
}

function capture() {
  const lines: Record<string, unknown>[] = [];
  return { lines, log: createLogger("debug", (line) => lines.push(JSON.parse(line))) };
}

const failing = (error: Error): Provider => ({ name: "balldontlie", fetchGames: async (): Promise<FetchResult> => { throw error; } });
const LIVE = [{ kickoff_at: "2026-12-27T18:00:00Z", status: "in_progress" }];
const now = new Date("2026-12-27T19:00:00Z");

describe("runTick", () => {
  it("writes the fixture games and records one ok run", async () => {
    const db = new FakeDb(LIVE);
    const { lines, log } = capture();
    const result = await runTick({ now, provider: new FixtureProvider(() => now), db, log });
    expect(result.decision).toEqual({ action: "live", reason: "game_live" });
    expect(db.upserts[0]).toHaveLength(4);
    expect(db.runs).toEqual([expect.objectContaining({ status: "ok", rows_changed: 2, upstream_calls: 0, error_code: null })]);
    expect(lines.filter((l) => l.event === "ingest.tick")).toEqual([expect.objectContaining({ level: "info", status: "ok", rows_changed: 2 })]);
  });

  it("leaves no run row on a quiet minute and logs at debug only", async () => {
    const db = new FakeDb([], 272);
    const { lines, log } = capture();
    await runTick({ now: new Date("2026-12-23T10:17:00Z"), provider: new FixtureProvider(), db, log });
    expect(db.runs).toEqual([]);
    expect(db.upserts).toEqual([]);
    expect(lines).toEqual([expect.objectContaining({ level: "debug", event: "ingest.tick", status: "skipped" })]);
  });

  it("A5/LS2: on a 429 it writes no games, records a failed run, and logs the cause once", async () => {
    const db = new FakeDb(LIVE);
    const { lines, log } = capture();
    const error = new UpstreamError("rate_limited", "The provider's rate limit was hit", { status: 429, retryAfterSeconds: 30, upstreamCalls: 1 });
    await runTick({ now, provider: failing(error), db, log });
    expect(db.upserts).toEqual([]);
    expect(db.runs).toEqual([expect.objectContaining({ status: "failed", error_code: "rate_limited", upstream_calls: 1, rows_changed: 0 })]);
    expect(lines.filter((l) => l.event === "upstream.error")).toEqual([expect.objectContaining({ level: "warn", cause: "rate_limited", status: 429, retry_after_s: 30 })]);
  });

  it("logs a database failure as an error with its code and still records the run", async () => {
    const db = new FakeDb(LIVE);
    db.upsertGames = async () => { throw new DbError("games upsert", "23503"); };
    const { lines, log } = capture();
    await runTick({ now, provider: new FixtureProvider(() => now), db, log });
    expect(db.runs).toEqual([expect.objectContaining({ status: "failed", error_code: "db_23503" })]);
    expect(lines.filter((l) => l.event === "ingest.failed")).toEqual([expect.objectContaining({ level: "error", cause: "db_23503" })]);
  });

  it("logs skipped games so a team-mapping gap is visible", async () => {
    const provider: Provider = { name: "balldontlie", fetchGames: async () => ({ games: [], skipped: [{ providerId: "bdl:7", reason: "unknown_team" }], upstreamCalls: 1 }) };
    const { lines, log } = capture();
    await runTick({ now, provider, db: new FakeDb(LIVE, 272, []), log });
    expect(lines).toContainEqual(expect.objectContaining({ level: "warn", event: "provider.game_skipped", provider_id: "bdl:7", reason: "unknown_team" }));
  });

  it("logs the original error behind a failed call, so the log alone explains it", async () => {
    const { lines, log } = capture();
    const error = new UpstreamError("network", "Couldn't reach the provider", { upstreamCalls: 1 }, { cause: new TypeError("Illegal invocation") });
    await runTick({ now, provider: failing(error), db: new FakeDb(LIVE), log });
    expect(lines).toContainEqual(expect.objectContaining({ event: "upstream.error", err: expect.objectContaining({ cause: expect.objectContaining({ message: "Illegal invocation" }) }) }));
  });

  it("never logs the API key, even inside an error's fields", async () => {
    const { lines, log } = capture();
    log.warn({ event: "x", headers: { Authorization: "secret-key-123" }, apiKey: "secret-key-123" });
    log.warn({ event: "x", err: new Error("outer", { cause: { request: { headers: { authorization: "secret-key-123" } } } }) });
    expect(JSON.stringify(lines)).not.toContain("secret-key-123");
  });
});

describe("runTick force (local trigger)", () => {
  it("loads the season on a quiet minute when forced, and says why", async () => {
    const db = new FakeDb([], 272);
    const { lines, log } = capture();
    const result = await runTick({ now: new Date("2026-12-23T10:17:00Z"), provider: new FixtureProvider(), db, log, force: true });
    expect(result.decision).toEqual({ action: "sync", reason: "forced" });
    expect(db.upserts).toHaveLength(1);
    expect(lines).toContainEqual(expect.objectContaining({ event: "ingest.tick", reason: "forced", status: "ok" }));
  });
});
