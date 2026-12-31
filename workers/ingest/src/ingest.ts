import { DbError, type IngestDb, type IngestRun } from "./db";
import type { Logger } from "./log";
import { UpstreamError, type Provider } from "./providers/types";
import { decide, liveDates, seasonFor, type Decision } from "./schedule";

// One cron run: decide → fetch → write changed games → record the run. Every outcome ends in
// exactly one `ingest.tick` log line and one ingest_runs row, so "why are scores stuck?" is
// answered by the last few rows of either.

/** The cron value scripts/tick.mjs sends locally. Never configured in wrangler.jsonc. */
export const FORCE_CRON = "force";

export type TickResult = { decision: Decision; run: IngestRun; changedIds: number[] };

export async function runTick(deps: { now: Date; provider: Provider; db: IngestDb; log: Logger; force?: boolean; revalidate?: (gameIds: number[]) => Promise<void> }): Promise<TickResult> {
  const { now, provider, db, log } = deps;
  const started = Date.now();
  let decision: Decision = { action: "skip", reason: "quiet_minute" };
  let upstreamCalls = 0;
  let changedIds: number[] = [];

  const finish = async (status: IngestRun["status"], errorCode: string | null): Promise<TickResult> => {
    const run: IngestRun = {
      started_at: now.toISOString(),
      duration_ms: Date.now() - started,
      upstream_calls: upstreamCalls,
      rows_changed: changedIds.length,
      status,
      error_code: errorCode,
    };
    // Quiet minutes leave no row (1,400 empty rows a day would bury the useful ones).
    if (status !== "skipped") {
      try {
        await db.recordRun(run);
      } catch (error) {
        log.error({ event: "ingest.run_record_failed", cause: error instanceof DbError ? error.code : "unknown", err: error });
      }
    }
    const level = status === "failed" ? "warn" : decision.action === "skip" ? "debug" : "info";
    log[level]({ event: "ingest.tick", provider: provider.name, decision: decision.action, reason: decision.reason, status, error_code: errorCode, upstream_calls: upstreamCalls, rows_changed: changedIds.length, duration_ms: run.duration_ms });
    return { decision, run, changedIds };
  };

  try {
    const season = seasonFor(now);
    const [recent, seasonCount] = await Promise.all([db.recentGames(now), db.seasonGameCount(season)]);
    decision = decide(now, recent, seasonCount);
    // Local testing only (npm run tick -- --force): load the whole season now. Asking only for
    // today would return nothing on a day without football.
    if (deps.force) decision = { action: "sync", reason: "forced" };
    if (decision.action === "skip") return await finish("skipped", null);

    const result = await provider.fetchGames(decision.action === "sync" ? { kind: "season", season } : { kind: "dates", dates: liveDates(now) });
    upstreamCalls = result.upstreamCalls;
    for (const skipped of result.skipped) {
      log.warn({ event: "provider.game_skipped", provider: provider.name, provider_id: skipped.providerId, reason: skipped.reason });
    }

    changedIds = await db.upsertGames(result.games);
    if (changedIds.length > 0 && deps.revalidate) {
      // The scores are safely stored, so a failure here only means the API is briefly behind.
      try {
        await deps.revalidate(changedIds);
      } catch (error) {
        log.warn({ event: "revalidate.failed", games: changedIds.length, err: error });
      }
    }
    return await finish("ok", null);
  } catch (error) {
    if (error instanceof UpstreamError) {
      upstreamCalls = error.details.upstreamCalls;
      log.warn({ event: "upstream.error", provider: provider.name, cause: error.code, status: error.details.status, retry_after_s: error.details.retryAfterSeconds, err: error });
      return await finish("failed", error.code);
    }
    const code = error instanceof DbError ? `db_${error.code}` : "unexpected";
    log.error({ event: "ingest.failed", cause: code, err: error });
    return await finish("failed", code.slice(0, 64));
  }
}
