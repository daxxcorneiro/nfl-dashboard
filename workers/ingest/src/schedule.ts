// When should this minute's run call the provider? The cron fires every minute, but the free
// tier allows 5 requests/min and most minutes of the week have no football. This pure function
// decides; tests drive it with a fake clock.

export type GameSnapshot = { kickoff_at: string; status: string };

export type Decision =
  | { action: "live"; reason: "game_live" | "kickoff_soon" | "game_day" | "hourly" }
  | { action: "sync"; reason: "no_games" | "every_6h" | "forced" }
  | { action: "skip"; reason: "quiet_minute" };

const MINUTE = 60_000;
const ACTIVE = new Set(["in_progress", "halftime", "delayed", "suspended"]);
const DONE = new Set(["final", "postponed", "canceled"]);

/** The NFL season a date belongs to: Jan–Feb games are the previous year's playoffs. */
export function seasonFor(now: Date): number {
  return now.getUTCMonth() < 2 ? now.getUTCFullYear() - 1 : now.getUTCFullYear();
}

/** UTC dates to ask about while polling live: today, plus yesterday for games past midnight UTC. */
export function liveDates(now: Date): string[] {
  const today = now.toISOString().slice(0, 10);
  const yesterday = new Date(now.getTime() - 24 * 60 * MINUTE).toISOString().slice(0, 10);
  return [yesterday, today];
}

/**
 * @param recent games kicking off between 12 h ago and 24 h from now
 * @param seasonGameCount how many games of the current season we already store
 */
export function decide(now: Date, recent: GameSnapshot[], seasonGameCount: number): Decision {
  const minute = now.getUTCMinutes();
  const t = now.getTime();

  // Nothing stored yet: load the season, but only try 4 times an hour. From March until the
  // schedule is published the provider has no games for the new season, for weeks on end.
  if (seasonGameCount === 0) {
    return minute % 15 === 0 ? { action: "sync", reason: "no_games" } : { action: "skip", reason: "quiet_minute" };
  }

  // Every minute while anything is (or might be) on the field.
  if (recent.some((game) => ACTIVE.has(game.status))) return { action: "live", reason: "game_live" };
  const startedOrSoon = recent.some((game) => {
    const kickoff = Date.parse(game.kickoff_at);
    // Kicks off within 30 min, or should have started but the provider hasn't said so yet.
    return !DONE.has(game.status) && kickoff - t <= 30 * MINUTE && t - kickoff <= 5 * 60 * MINUTE;
  });
  if (startedOrSoon) return { action: "live", reason: "kickoff_soon" };

  // The schedule (times, flexed games) can change during the week: refresh it 4 times a day.
  if (now.getUTCHours() % 6 === 0 && minute === 5) return { action: "sync", reason: "every_6h" };

  const gameToday = recent.some((game) => Math.abs(Date.parse(game.kickoff_at) - t) <= 12 * 60 * MINUTE);
  if (gameToday && minute % 15 === 0) return { action: "live", reason: "game_day" };
  if (minute === 0) return { action: "live", reason: "hourly" };
  return { action: "skip", reason: "quiet_minute" };
}
