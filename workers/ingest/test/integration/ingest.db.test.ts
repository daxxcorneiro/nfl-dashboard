import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { SupabaseIngestDb } from "../../src/db";
import { runTick } from "../../src/ingest";
import { createLogger } from "../../src/log";
import { FixtureProvider } from "../../src/providers/fixture";

// A4 against the real local database, through the same client the worker uses.
// Run with `npm run test:db -w @nfl/ingest` (fills in the local Supabase settings).
// Skipped in a plain `npm test`, which has no database settings.
const url = process.env.SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;
const FIXTURE_IDS = ["bdl:900001", "bdl:900002", "bdl:900003", "bdl:900004"];

describe.skipIf(!url || !secretKey)("ingest against local Supabase (A4, LS6)", () => {
  it("writes the fixture week once, then changes nothing on the next run", async () => {
    const admin = createClient(url!, secretKey!, { auth: { persistSession: false } });
    const { error: cleanup } = await admin.from("games").delete().in("provider_id", FIXTURE_IDS);
    expect(cleanup).toBeNull();

    const db = new SupabaseIngestDb(url!, secretKey!);
    const deps = { provider: new FixtureProvider(), db, log: createLogger("error"), force: true };
    const first = await runTick({ ...deps, now: new Date() });
    const second = await runTick({ ...deps, now: new Date() });

    expect(first.run).toMatchObject({ status: "ok", rows_changed: 4 });
    expect(second.run).toMatchObject({ status: "ok", rows_changed: 0 });

    const { data: games } = await admin.from("games").select("provider_id, home_team_id, away_team_id, status").in("provider_id", FIXTURE_IDS).order("provider_id");
    expect(games).toEqual([
      { provider_id: "bdl:900001", home_team_id: "BUF", away_team_id: "NYJ", status: "final" },
      { provider_id: "bdl:900002", home_team_id: "KC", away_team_id: "DEN", status: "in_progress" },
      { provider_id: "bdl:900003", home_team_id: "PHI", away_team_id: "WAS", status: "halftime" },
      { provider_id: "bdl:900004", home_team_id: "GB", away_team_id: "CHI", status: "scheduled" },
    ]);

    const { data: runs } = await admin.from("ingest_runs").select("status, rows_changed").order("id", { ascending: false }).limit(2);
    expect(runs).toEqual([{ status: "ok", rows_changed: 0 }, { status: "ok", rows_changed: 4 }]);
  });
});
