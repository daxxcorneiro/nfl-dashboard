import { cacheLife, cacheTag, io } from "next/cache";
import type { GameCursor } from "@/lib/api/cursor";
import { isSettled, toLinescore, type Game, type GameTeam } from "@/lib/games/game";
import type { Week } from "@/lib/games/week-params";
import { log } from "@/lib/log";
import { getRequestId } from "@/lib/request-id";
import { getPublicSupabase } from "@/lib/supabase/public-client";

// Reads of public.games, shared by the scoreboard and the REST API. The scoreboard's reads aren't
// cached: Realtime tells browsers to refetch at the moment a cached copy would still be old. The
// API's are, tagged game:{id}, and the ingest worker expires the tags of the games it changed.

const TEAM = "id, city, name, primary_color";
const GAME = `id, season, season_type, week, kickoff_at, status, status_text, home_score, away_score, linescore, venue, updated_at,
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

const selectGames = () => getPublicSupabase().from("games").select(GAME);
type GameRow = NonNullable<Awaited<ReturnType<typeof selectGames>>["data"]>[number];

const toGame = (row: GameRow): Game => ({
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
});

export async function getWeekGames({ season, week }: Week): Promise<Game[]> {
  // Next.js prerenders linked weeks to prefetch them and aborts any fetch still running when it
  // stops. That would be logged as a failed read, so keep this query out of prerenders.
  await io();
  const { data, error } = await selectGames().eq("season", season).eq("week", week).order("kickoff_at").order("id");
  if (error) return fail("week", error);
  return data.map(toGame);
}

const DAY_MS = 86_400_000;

/**
 * The week to show by default: the one with the next game, counting games that kicked off in the
 * last 24 h (so Monday night's scores stay up on Tuesday). After the season it's the last week
 * played. null when there are no games at all.
 */
export async function getCurrentWeek(): Promise<Week | null> {
  await io(); // reads the clock, so keep it out of prerenders
  const { data, error, query } = await findCurrentWeek();
  return error ? fail(query, error) : data;
}

async function findCurrentWeek() {
  const since = new Date(Date.now() - DAY_MS).toISOString();
  const games = getPublicSupabase().from("games");
  const next = await games.select("season, week").gte("kickoff_at", since).not("status", "in", "(postponed,canceled)").order("kickoff_at").limit(1).maybeSingle();
  if (next.error || next.data) return { ...next, query: "current_week" };
  const last = await getPublicSupabase().from("games").select("season, week").order("kickoff_at", { ascending: false }).limit(1).maybeSingle();
  return { ...last, query: "last_week" };
}

// ---------------------------------------------------------------- cached reads for the REST API
export type ApiGame = Game & { seasonType: string };
export type GameFilter = { season: number; week?: number; team?: string; status?: string; limit: number; after?: GameCursor };

/**
 * What a cached read gives back. A failure is a value, not an exception: in production Next.js
 * replaces the message and cause of an error thrown inside "use cache", and our log needs both.
 */
export type Loaded<T> = { ok: true; value: T; loadedAt: number } | { ok: false; code: string; detail: string };

const toApiGame = (row: GameRow): ApiGame => ({ ...toGame(row), seasonType: row.season_type });
const UNDERWAY = ["in_progress", "halftime", "delayed", "suspended"];
const isUnderway = (game: Game) => UNDERWAY.includes(game.status);

const loaded = <T,>(value: T): Loaded<T> => ({ ok: true, value, loadedAt: Date.now() });

function loadFailed(error: { code: string; message: string }): { ok: false; code: string; detail: string } {
  cacheLife({ stale: 0, revalidate: 1, expire: 2 }); // the next visitor after a blip gets a fresh try
  return { ok: false, code: error.code || "no_code", detail: error.message };
}

// How long a copy may live if the worker's "this changed" call never arrives.
const keepFor = (seconds: number) => cacheLife({ stale: 0, revalidate: seconds, expire: seconds * 2 });

/** The season people mean when they don't name one. null when there are no games at all. */
export async function loadCurrentSeason(): Promise<Loaded<number | null>> {
  "use cache";
  const { data, error } = await findCurrentWeek();
  if (error) return loadFailed(error);
  keepFor(300);
  return loaded(data?.season ?? null);
}

export async function loadGames({ season, week, team, status, limit, after }: GameFilter): Promise<Loaded<{ games: ApiGame[]; next: GameCursor | null }>> {
  "use cache";
  let query = selectGames().eq("season", season);
  if (week !== undefined) query = query.eq("week", week);
  if (status !== undefined) query = query.eq("status", status);
  // team and after are checked before they get here (letters only; a real timestamp and number).
  if (team !== undefined) query = query.or(`home_team_id.eq.${team},away_team_id.eq.${team}`);
  if (after) query = query.or(`kickoff_at.gt."${after.kickoffAt}",and(kickoff_at.eq."${after.kickoffAt}",id.gt.${after.id})`);
  // One row more than asked for: if it exists, there's another page.
  const { data, error } = await query.order("kickoff_at").order("id").limit(limit + 1);
  if (error) return loadFailed(error);

  const games = data.slice(0, limit).map(toApiGame);
  if (games.length > 0) cacheTag(...games.map((game) => gameTag(game.id)));
  keepFor(games.some(isUnderway) ? 30 : 60);
  const last = games.at(-1);
  return loaded({ games, next: data.length > limit && last ? { kickoffAt: last.kickoffAt, id: last.id } : null });
}

export async function loadGame(id: number): Promise<Loaded<ApiGame | null>> {
  "use cache";
  cacheTag(gameTag(id));
  const { data, error } = await selectGames().eq("id", id).maybeSingle();
  if (error) return loadFailed(error);
  const game = data && toApiGame(data);
  keepFor(game && isSettled(game) ? 300 : game && isUnderway(game) ? 30 : 60);
  return loaded(game);
}

export const gameTag = (id: number): string => `game:${id}`;

/** Seconds a CDN may keep an answer with these games (DESIGN §24). */
export function sharedMaxAge(games: Game[], single = false): number {
  if (games.some(isUnderway)) return 10;
  return single && games.every(isSettled) ? 86_400 : 60;
}
