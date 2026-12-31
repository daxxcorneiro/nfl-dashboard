import week16 from "../../fixtures/balldontlie-games-2026-week16.json";
import { parseGames } from "./balldontlie";
import type { FetchResult, Provider } from "./types";

// Recorded BALLDONTLIE pages, run through the same parser as the real API. The default locally
// and in CI: no key, no network, the same games every time. The games are re-dated onto TODAY
// (UTC) so the schedule and the scoreboard always have a current week to show. The date moves
// only once a day: re-dating on every run would change every kickoff_at every minute, and each
// "change" would push a Realtime event to every open browser.

type RawGame = { date: string } & Record<string, unknown>;
const DAY_MS = 86_400_000;

/** Moves the recording onto the UTC day of `now`, keeping each game's time of day. */
export function shiftToToday(games: RawGame[], now: Date): RawGame[] {
  const first = Math.min(...games.map((game) => Date.parse(game.date)));
  const offset = Math.floor(now.getTime() / DAY_MS) * DAY_MS - Math.floor(first / DAY_MS) * DAY_MS;
  return games.map((game) => ({ ...game, date: new Date(Date.parse(game.date) + offset).toISOString() }));
}

export class FixtureProvider implements Provider {
  readonly name = "fixture" as const;

  constructor(private readonly now: () => Date = () => new Date()) {}

  // The recording is one week, so the query doesn't narrow it (TypeScript allows dropping the parameter).
  async fetchGames(): Promise<FetchResult> {
    const games = shiftToToday(week16.data as RawGame[], this.now());
    return parseGames(games, 0); // no upstream calls: nothing leaves the machine
  }
}
