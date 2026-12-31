import { z } from "zod";
import { toTeamId } from "../teams";
import { UpstreamError, type FetchResult, type GameRow, type GameStatus, type GamesQuery, type Provider, type SkippedGame } from "./types";

// BALLDONTLIE NFL API (free tier: 5 requests/min). Docs read 2026-12-23: nfl.balldontlie.io.
// Every response is checked with zod here, at the trust boundary: a changed field shape becomes
// a logged `schema_mismatch` and the old data stays, instead of bad rows in the database.

export const BALLDONTLIE_BASE_URL = "https://api.balldontlie.io/nfl/v1";
export const REQUEST_TIMEOUT_MS = 10_000;
const MAX_PAGES = 3; // a whole season is ~285 games = 3 pages of 100; never more calls than that

const Team = z.object({ abbreviation: z.string() });
const DateText = z.string().refine((text) => !Number.isNaN(Date.parse(text)), { error: "not a date" });
const Score = z.number().int().min(0).nullable().optional();

export const BdlGame = z.object({
  id: z.number().int(),
  date: DateText,
  season: z.number().int(),
  week: z.number().int(),
  postseason: z.boolean(),
  status: z.string().nullable().optional(),
  status_state: z.string().nullable().optional(),
  venue: z.string().nullable().optional(),
  updated_at: DateText.nullable().optional(),
  home_team: Team,
  visitor_team: Team,
  home_team_score: Score,
  visitor_team_score: Score,
  home_team_q1: Score,
  home_team_q2: Score,
  home_team_q3: Score,
  home_team_q4: Score,
  home_team_ot: Score,
  visitor_team_q1: Score,
  visitor_team_q2: Score,
  visitor_team_q3: Score,
  visitor_team_q4: Score,
  visitor_team_ot: Score,
});
export type BdlGame = z.infer<typeof BdlGame>;

export const BdlGamesPage = z.object({
  data: z.array(z.unknown()),
  meta: z.object({ next_cursor: z.number().int().nullable().optional(), per_page: z.number().int().optional() }).optional(),
});

const STATES: Record<string, GameStatus> = {
  scheduled: "scheduled",
  in_progress: "in_progress",
  final: "final",
  postponed: "postponed",
  canceled: "canceled",
  abandoned: "canceled",
  delayed: "delayed",
  suspended: "suspended",
};

function toStatus(game: BdlGame): GameStatus | null {
  const state = STATES[game.status_state ?? ""];
  if (state === "in_progress" && /half/i.test(game.status ?? "")) return "halftime";
  return state ?? null;
}

// Our weeks: 1–18 regular season, 19–22 playoffs (wild card, divisional, conference, Super Bowl).
// [inference until checked against real playoff data] the provider may number playoff weeks
// either 1–4 or 19–22; both map, anything else is skipped and logged.
function toWeek(game: BdlGame): number | null {
  if (!game.postseason) return game.week >= 1 && game.week <= 18 ? game.week : null;
  if (game.week >= 1 && game.week <= 4) return game.week + 18;
  if (game.week >= 19 && game.week <= 22) return game.week;
  return null;
}

const quarters = (values: (number | null | undefined)[]) => {
  const played = values.map((v) => v ?? null);
  // Trailing nulls are quarters not played yet; keep only up to the last known one.
  while (played.length > 0 && played[played.length - 1] === null) played.pop();
  return played.map((v) => v ?? 0);
};

export function mapGame(game: BdlGame): GameRow | SkippedGame {
  const providerId = `bdl:${game.id}`;
  const home = toTeamId(game.home_team.abbreviation);
  const away = toTeamId(game.visitor_team.abbreviation);
  if (!home || !away) return { providerId, reason: "unknown_team" };
  const status = toStatus(game);
  if (!status) return { providerId, reason: "unknown_status" };
  const week = toWeek(game);
  if (week === null) return { providerId, reason: "unknown_week" };

  const home_q = quarters([game.home_team_q1, game.home_team_q2, game.home_team_q3, game.home_team_q4]);
  const away_q = quarters([game.visitor_team_q1, game.visitor_team_q2, game.visitor_team_q3, game.visitor_team_q4]);
  const hasLinescore = home_q.length > 0 || away_q.length > 0;

  return {
    provider_id: providerId,
    season: game.season,
    week,
    season_type: game.postseason ? "post" : "regular",
    kickoff_at: new Date(game.date).toISOString(),
    status,
    status_text: game.status?.slice(0, 40) ?? null,
    home_team_id: home,
    away_team_id: away,
    home_score: status === "scheduled" ? null : (game.home_team_score ?? null),
    away_score: status === "scheduled" ? null : (game.visitor_team_score ?? null),
    linescore: hasLinescore ? { home: home_q, away: away_q, home_ot: game.home_team_ot ?? null, away_ot: game.visitor_team_ot ?? null } : null,
    venue: game.venue ?? null,
    provider_updated_at: game.updated_at ? new Date(game.updated_at).toISOString() : null,
  };
}

/** Parses raw pages (from the API or a recording) into rows. Shared by the real and fixture providers. */
export function parseGames(rawGames: unknown[], upstreamCalls: number): FetchResult {
  const games: GameRow[] = [];
  const skipped: SkippedGame[] = [];
  for (const raw of rawGames) {
    const parsed = BdlGame.safeParse(raw);
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path.join(".") ?? "?";
      throw new UpstreamError("schema_mismatch", `A game didn't match the expected shape (field: ${field})`, { upstreamCalls });
    }
    const mapped = mapGame(parsed.data);
    if ("reason" in mapped) skipped.push(mapped);
    else games.push(mapped);
  }
  return { games, skipped, upstreamCalls };
}

export function gamesUrl(query: GamesQuery, cursor?: number): string {
  const url = new URL(`${BALLDONTLIE_BASE_URL}/games`);
  url.searchParams.set("per_page", "100");
  if (query.kind === "dates") for (const date of query.dates) url.searchParams.append("dates[]", date);
  else url.searchParams.append("seasons[]", String(query.season));
  if (cursor !== undefined) url.searchParams.set("cursor", String(cursor));
  return url.toString();
}

export class BalldontlieProvider implements Provider {
  readonly name = "balldontlie" as const;

  constructor(
    private readonly apiKey: string,
    // Wrapped, not passed as is: this.fetchImpl(...) would call the built-in fetch as a method of
    // this object, which Cloudflare rejects with "Illegal invocation" (Node allows it).
    private readonly fetchImpl: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  async fetchGames(query: GamesQuery): Promise<FetchResult> {
    const rawGames: unknown[] = [];
    let cursor: number | undefined;
    let calls = 0;
    do {
      const page = await this.getPage(gamesUrl(query, cursor), ++calls);
      rawGames.push(...page.data);
      cursor = page.meta?.next_cursor ?? undefined;
    } while (cursor !== undefined && calls < MAX_PAGES);
    return parseGames(rawGames, calls);
  }

  private async getPage(url: string, upstreamCalls: number): Promise<z.infer<typeof BdlGamesPage>> {
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        headers: { Authorization: this.apiKey, Accept: "application/json" },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      // By name, not instanceof DOMException: Node and workerd don't throw the same class.
      const name = error instanceof Error ? error.name : "";
      const timedOut = name === "TimeoutError" || name === "AbortError";
      throw new UpstreamError(timedOut ? "timeout" : "network", timedOut ? "The provider didn't answer within 10 s" : "Couldn't reach the provider", { upstreamCalls }, { cause: error });
    }

    if (response.status === 429) {
      const retryAfter = Number.parseInt(response.headers.get("retry-after") ?? "", 10); // NaN when absent
      throw new UpstreamError("rate_limited", "The provider's rate limit was hit", {
        status: 429,
        retryAfterSeconds: Number.isFinite(retryAfter) ? retryAfter : undefined,
        upstreamCalls,
      });
    }
    if (response.status === 401 || response.status === 403) {
      throw new UpstreamError("unauthorized", "The provider rejected the API key (check BALLDONTLIE_API_KEY)", { status: response.status, upstreamCalls });
    }
    if (!response.ok) {
      throw new UpstreamError("http_error", `The provider answered ${response.status}`, { status: response.status, upstreamCalls });
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch (error) {
      throw new UpstreamError("invalid_json", "The provider's answer wasn't valid JSON", { status: response.status, upstreamCalls }, { cause: error });
    }
    const page = BdlGamesPage.safeParse(body);
    if (!page.success) throw new UpstreamError("schema_mismatch", "The provider's page didn't have data/meta", { upstreamCalls });
    return page.data;
  }
}
