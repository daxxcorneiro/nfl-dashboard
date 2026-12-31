import { getPublicSupabase } from "@/lib/supabase/public-client";
import pkg from "../../../package.json";

// "Scores look stuck": is it the database, the worker, or just a quiet day? (DESIGN §9, DX3)

export type Health = { status: "ok" | "degraded" | "down"; version: string; database: "ok" | "unreachable"; lastIngestAt: string | null };

const MINUTE = 60_000;
const STALE_AFTER = 10 * MINUTE;
const ACTIVE = ["in_progress", "halftime", "delayed", "suspended"];
const DONE = ["final", "postponed", "canceled"];

/** Is a game on right now, or should one have started that we haven't heard about? */
export function isLiveWindow(games: { kickoff_at: string; status: string }[], now: number): boolean {
  return games.some((game) => {
    const sinceKickoff = now - Date.parse(game.kickoff_at);
    return ACTIVE.includes(game.status) || (!DONE.includes(game.status) && sinceKickoff >= 0 && sinceKickoff <= 5 * 60 * MINUTE);
  });
}

export async function readHealth(now: number): Promise<{ health: Health; error: { code: string; message: string } | null }> {
  const supabase = getPublicSupabase();
  const [ingest, recent] = await Promise.all([
    supabase.from("ingest_status").select("last_success_at").eq("job", "games").maybeSingle(),
    supabase.from("games").select("kickoff_at, status").gte("kickoff_at", new Date(now - 12 * 60 * MINUTE).toISOString()).lte("kickoff_at", new Date(now).toISOString()),
  ]);
  const error = ingest.error ?? recent.error;
  if (error) return { health: { status: "down", version: pkg.version, database: "unreachable", lastIngestAt: null }, error };

  const lastIngestAt = ingest.data?.last_success_at ?? null;
  const stale = lastIngestAt === null || now - Date.parse(lastIngestAt) > STALE_AFTER;
  const status = stale && isLiveWindow(recent.data ?? [], now) ? "degraded" : "ok";
  return { health: { status, version: pkg.version, database: "ok", lastIngestAt }, error: null };
}
