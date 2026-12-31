import type { TeamId } from "../teams";

// The provider boundary. Providers return games in OUR shape (a row for public.games), so the
// rest of the worker never sees BALLDONTLIE's field names, and a provider swap touches one file.

export type GameStatus = "scheduled" | "in_progress" | "halftime" | "final" | "postponed" | "canceled" | "delayed" | "suspended";

export type Linescore = { home: number[]; away: number[]; home_ot: number | null; away_ot: number | null };

/** One row for public.ingest_upsert_games (snake_case, matching the columns). */
export type GameRow = {
  provider_id: string;
  season: number;
  week: number;
  season_type: "regular" | "post";
  kickoff_at: string;
  status: GameStatus;
  status_text: string | null;
  home_team_id: TeamId;
  away_team_id: TeamId;
  home_score: number | null;
  away_score: number | null;
  linescore: Linescore | null;
  venue: string | null;
  provider_updated_at: string | null;
};

/** A game the provider returned that we couldn't map; logged and skipped, never guessed. */
export type SkippedGame = { providerId: string; reason: "unknown_team" | "unknown_status" | "unknown_week" };

export type GamesQuery = { kind: "dates"; dates: string[] } | { kind: "season"; season: number };

export type FetchResult = { games: GameRow[]; skipped: SkippedGame[]; upstreamCalls: number };

export interface Provider {
  readonly name: "fixture" | "balldontlie";
  fetchGames(query: GamesQuery): Promise<FetchResult>;
}

export type UpstreamErrorCode = "rate_limited" | "unauthorized" | "http_error" | "timeout" | "network" | "invalid_json" | "schema_mismatch";

/** Anything that went wrong talking to the provider. The run fails and writes nothing. */
export class UpstreamError extends Error {
  constructor(
    readonly code: UpstreamErrorCode,
    message: string,
    readonly details: { status?: number; retryAfterSeconds?: number; upstreamCalls: number },
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "UpstreamError";
  }
}
