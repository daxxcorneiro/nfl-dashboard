// Triggers one run of the locally running worker (npm run dev:ingest must be up) and prints
// what happened.
//   npm run tick              → a normal minute: the schedule decides
//   npm run tick -- --force   → load the whole season now (up to 3 provider calls)
// wrangler's --test-scheduled mode exposes this route locally only; deployed Workers don't have it.
const BASE = "http://127.0.0.1:8788/cdn-cgi";
const force = process.argv.includes("--force");
const startedAt = Date.now();

try {
  const response = await fetch(`${BASE}/handler/scheduled?cron=${encodeURIComponent(force ? "force" : "* * * * *")}`, { signal: AbortSignal.timeout(45_000) });
  if (!response.ok) throw new Error(`the worker answered HTTP ${response.status}`);
} catch (error) {
  console.error(
    error.name === "TimeoutError"
      ? "The worker didn't answer within 45 s. Restart it: Ctrl+C in its terminal, then npm run dev:ingest."
      : `Couldn't trigger the worker. Is "npm run dev:ingest" running? (${error.cause?.code ?? error.message})`,
  );
  process.exit(1);
}

const events = await logLinesSince(startedAt);
for (const line of events) console.log(JSON.stringify(line));
const tick = events.find((line) => line.event === "ingest.tick");
if (tick?.status === "ok") {
  console.log(`\nOK: ${tick.upstream_calls} provider calls, ${tick.rows_changed} games changed.`);
} else if (tick?.status === "skipped") {
  console.log("\nSkipped: nothing to fetch this minute. Use --force to load the season now.");
} else {
  console.log(events.length > 0 ? "\nThe run FAILED. The lines above say why." : "\nTriggered. The result is in the worker's terminal.");
  if (events.length > 0) process.exitCode = 1;
}

/** The worker's own log lines, from wrangler's local log store. Empty if that isn't available. */
async function logLinesSince(since) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    try {
      const response = await fetch(`${BASE}/local/explorer/api/local/observability/query`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sql: `SELECT message FROM logs WHERE ts_ms >= ${since} AND message LIKE '%event%' ORDER BY ts_ms` }),
        signal: AbortSignal.timeout(5_000),
      });
      const { result } = await response.json();
      const lines = result.rows.map(([message]) => JSON.parse(JSON.parse(message)[0]));
      if (lines.some((line) => line.event === "ingest.tick" || line.event === "ingest.config_invalid")) return lines;
    } catch {
      return []; // an optional convenience: the worker's terminal always has the same lines
    }
  }
  return [];
}
