import { io } from "next/cache";
import { toLinescore, type Game, type GameTeam } from "@/lib/games/game";
import type { Week } from "@/lib/games/week-params";
import { log } from "@/lib/log";
import { getRequestId } from "@/lib/request-id";
import { getPublicSupabase } from "@/lib/supabase/public-client";

// Reads of public.games, shared by the scoreboard and (M2c) the REST API. Not cached yet: a
// scoreboard must be fresh, and caching arrives in M2c with tags the ingest worker can expire.

const TEAM = "id, city, name, primary_color";
const GAME = `id, season, week, kickoff_at, status, status_text, home_score, away_score, linescore, venue, updated_at,
  home:teams!games_home_team_id_fkey(${TEAM}), away:teams!games_away_team_id_fkey(${TEAM})` as const;

async function fail(query: string, error: { code: string; message: string }): Promise<never> {
  log.error({ event: "games.load_failed", requestId: await getRequestId(), query, cause: error.code || "no_code", detail: error.message });
  throw new Error(`Loading games failed (${query})`, { cause: error });
}

const toTeam = (team: { id: string; city: string; name: string; primary_color: string }): GameTeam => ({
  id: team.id,
  city: team.city,
  name: team.name,
  primaryColor: team.primary_color,
});

export async function getWeekGames({ season, week }: Week): Promise<Game[]> {
  // Next.js prerenders linked weeks to prefetch them and aborts any fetch still running when it
  // stops. That would be logged as a failed read, so keep this query out of prerenders.
  await io();
  const { data, error } = await getPublicSupabase().from("games").select(GAME).eq("season", season).eq("week", week).order("kickoff_at").order("id");
  if (error) return fail("week", error);
  return data.map((row) => ({
    id: row.id,
    season: row.season,
    week: row.week,
    kickoffAt: row.kickoff_at,
    status: row.status,
    statusText: row.status_text,
    home: toTeam(row.home),
    away: toTeam(row.away),
    homeScore: row.home_score,
    awayScore: row.away_score,
    linescore: toLinescore(row.linescore),
    venue: row.venue,
    updatedAt: row.updated_at,
  }));
}

const DAY_MS = 86_400_000;

/**
 * The week to show by default: the one with the next game, counting games that kicked off in the
 * last 24 h (so Monday night's scores stay up on Tuesday). After the season it's the last week
 * played. null when there are no games at all.
 */
export async function getCurrentWeek(): Promise<Week | null> {
  await io(); // reads the clock, so keep it out of prerenders
  const since = new Date(Date.now() - DAY_MS).toISOString();
  const games = getPublicSupabase().from("games");
  const next = await games.select("season, week").gte("kickoff_at", since).not("status", "in", "(postponed,canceled)").order("kickoff_at").limit(1).maybeSingle();
  if (next.error) return fail("current_week", next.error);
  if (next.data) return next.data;
  const last = await getPublicSupabase().from("games").select("season, week").order("kickoff_at", { ascending: false }).limit(1).maybeSingle();
  if (last.error) return fail("last_week", last.error);
  return last.data;
}
