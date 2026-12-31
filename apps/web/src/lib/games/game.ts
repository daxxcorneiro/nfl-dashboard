// What a game looks like to the app (camelCase), plus the pure rules for showing one. No server
// or library imports: the server page, the live client component and (M2c) the REST API share it.

export type GameTeam = { id: string; city: string; name: string; primaryColor: string };
export type Linescore = { home: number[]; away: number[]; homeOt: number | null; awayOt: number | null };

export type Game = {
  id: number;
  season: number;
  week: number;
  kickoffAt: string;
  status: string;
  statusText: string | null;
  home: GameTeam;
  away: GameTeam;
  homeScore: number | null;
  awayScore: number | null;
  linescore: Linescore | null;
  venue: string | null;
  updatedAt: string;
};

/** The columns of a games row that can change while a page is open (as Postgres names them). */
export type GameChange = {
  id: number;
  kickoff_at: string;
  status: string;
  status_text: string | null;
  home_score: number | null;
  away_score: number | null;
  linescore: unknown;
  updated_at: string;
};

const points = (value: unknown): number[] => (Array.isArray(value) ? value.filter((n): n is number => typeof n === "number") : []);
const maybePoints = (value: unknown): number | null => (typeof value === "number" ? value : null);

/** The database only guarantees that linescore is a JSON object, so each part is checked here. */
export function toLinescore(value: unknown): Linescore | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const line = { home: points(raw.home), away: points(raw.away), homeOt: maybePoints(raw.home_ot), awayOt: maybePoints(raw.away_ot) };
  return line.home.length > 0 || line.away.length > 0 ? line : null;
}

/** Applies a live change, unless the game we already have is newer (messages can arrive late). */
export function applyChange(game: Game, change: GameChange | undefined): Game {
  if (!change || Date.parse(change.updated_at) < Date.parse(game.updatedAt)) return game;
  return {
    ...game,
    kickoffAt: change.kickoff_at,
    status: change.status,
    statusText: change.status_text,
    homeScore: change.home_score,
    awayScore: change.away_score,
    linescore: toLinescore(change.linescore),
    updatedAt: change.updated_at,
  };
}

// ---------------------------------------------------------------- weeks
export const FIRST_WEEK = 1;
export const LAST_WEEK = 22;
const PLAYOFFS: Record<number, string> = { 19: "Wild Card", 20: "Divisional Round", 21: "Conference Championships", 22: "Super Bowl" };

export const weekName = (week: number): string => PLAYOFFS[week] ?? `Week ${week}`;
export const weekHref = (season: number, week: number): string => `/?season=${season}&week=${week}`;

// ---------------------------------------------------------------- status
/** Every status a game can have (the same list as the games table's check constraint). */
export const GAME_STATUSES = ["scheduled", "in_progress", "halftime", "final", "postponed", "canceled", "delayed", "suspended"] as const;

const STATUS_LABELS: Record<string, string> = {
  in_progress: "Live",
  halftime: "Halftime",
  final: "Final",
  postponed: "Postponed",
  canceled: "Canceled",
  delayed: "Delayed",
  suspended: "Suspended",
};

export const isLive = (game: Game): boolean => game.status === "in_progress" || game.status === "halftime";

/** Finished or called off: its score won't move again, so nobody needs a live connection for it. */
export const isSettled = (game: Game): boolean => game.status === "final" || game.status === "canceled";

/** Late-season games get a day before they get a time; the provider sends midnight Eastern as a placeholder. */
const isTimeUnknown = (game: Game): boolean => game.status === "scheduled" && game.statusText === "TBD";

export function statusLabel(game: Game, timeZone: string): string {
  if (isTimeUnknown(game)) return "Time TBD";
  if (game.status === "scheduled") return formatTime(game.kickoffAt, timeZone);
  if (game.status === "final" && (game.linescore?.homeOt != null || game.linescore?.awayOt != null)) return "Final/OT";
  return STATUS_LABELS[game.status] ?? game.statusText ?? game.status;
}

// ---------------------------------------------------------------- days and times
// The server can't know a visitor's time zone, so it renders Eastern Time (how the NFL publishes
// its schedule); the browser switches to local time once it takes over.
export const SERVER_TIME_ZONE = "America/New_York";

export const formatTime = (iso: string, timeZone: string): string =>
  new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(new Date(iso));

export const formatDay = (iso: string, timeZone: string): string =>
  new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", month: "long", day: "numeric" }).format(new Date(iso));

/** Games by calendar day in `timeZone`, in kickoff order. */
export function groupByDay(games: Game[], timeZone: string): { day: string; games: Game[] }[] {
  const days = new Map<string, Game[]>();
  const ordered = [...games].sort((a, b) => Date.parse(a.kickoffAt) - Date.parse(b.kickoffAt) || a.id - b.id);
  for (const game of ordered) {
    // A placeholder midnight is only the right day in Eastern Time (it's still Saturday in Denver).
    const day = formatDay(game.kickoffAt, isTimeUnknown(game) ? SERVER_TIME_ZONE : timeZone);
    days.set(day, [...(days.get(day) ?? []), game]);
  }
  return [...days].map(([day, dayGames]) => ({ day, games: dayGames }));
}
