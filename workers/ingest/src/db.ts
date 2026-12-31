import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import type { GameRow } from "./providers/types";
import type { GameSnapshot } from "./schedule";

// The worker's only database access. It uses the Supabase SECRET key, which bypasses RLS:
// that's why this key lives only in the worker (a Cloudflare secret), never in the web app.

export type IngestRun = {
  started_at: string;
  duration_ms: number;
  upstream_calls: number;
  rows_changed: number;
  status: "ok" | "failed" | "skipped";
  error_code: string | null;
};

export interface IngestDb {
  recentGames(now: Date): Promise<GameSnapshot[]>;
  seasonGameCount(season: number): Promise<number>;
  upsertGames(games: GameRow[]): Promise<number[]>;
  recordRun(run: IngestRun): Promise<void>;
}

export class DbError extends Error {
  constructor(
    readonly operation: string,
    readonly code: string,
    options?: { cause?: unknown },
  ) {
    super(`Database ${operation} failed (${code})`, options);
    this.name = "DbError";
  }
}

const HOUR = 3_600_000;

export class SupabaseIngestDb implements IngestDb {
  private readonly client: SupabaseClient<Database>;

  constructor(url: string, secretKey: string, fetchImpl: typeof fetch = fetch) {
    this.client = createClient<Database>(url, secretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (input, init) => fetchImpl(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(10_000) }) },
    });
  }

  async recentGames(now: Date): Promise<GameSnapshot[]> {
    const { data, error } = await this.client
      .from("games")
      .select("kickoff_at, status")
      .gte("kickoff_at", new Date(now.getTime() - 12 * HOUR).toISOString())
      .lte("kickoff_at", new Date(now.getTime() + 24 * HOUR).toISOString());
    if (error) throw new DbError("recent games read", error.code || "unknown", { cause: error });
    return data;
  }

  async seasonGameCount(season: number): Promise<number> {
    const { count, error } = await this.client.from("games").select("id", { count: "exact", head: true }).eq("season", season);
    if (error) throw new DbError("season count", error.code || "unknown", { cause: error });
    return count ?? 0;
  }

  async upsertGames(games: GameRow[]): Promise<number[]> {
    if (games.length === 0) return [];
    // One call for the whole batch; the function writes only rows whose values changed.
    const { data, error } = await this.client.rpc("ingest_upsert_games", { games: games as unknown as Database["public"]["Functions"]["ingest_upsert_games"]["Args"]["games"] });
    if (error) throw new DbError("games upsert", error.code || "unknown", { cause: error });
    return (data ?? []).map((row) => row.game_id);
  }

  async recordRun(run: IngestRun): Promise<void> {
    const { error } = await this.client.from("ingest_runs").insert({ job: "games", ...run });
    if (error) throw new DbError("ingest run insert", error.code || "unknown", { cause: error });
  }
}
