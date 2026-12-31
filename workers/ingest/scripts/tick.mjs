// Triggers one run of the locally running worker (npm run dev -w @nfl/ingest must be up).
//   npm run tick -w @nfl/ingest            → a normal minute: the schedule decides
//   npm run tick -w @nfl/ingest -- --force → load the whole season now (up to 3 provider calls)
// wrangler's --test-scheduled mode exposes this route locally only; deployed Workers don't have it.
const force = process.argv.includes("--force");
const cron = force ? "force" : "* * * * *";
const url = `http://127.0.0.1:8788/cdn-cgi/handler/scheduled?cron=${encodeURIComponent(cron)}`;

try {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  console.log(`${force ? "forced" : "scheduled"} run triggered: HTTP ${response.status}. The result is the "ingest.tick" line in the worker's terminal.`);
  if (!response.ok) process.exitCode = 1;
} catch (error) {
  console.error(`Couldn't reach the worker at ${url}. Is "npm run dev -w @nfl/ingest" running? (${error.cause?.code ?? error.message})`);
  process.exitCode = 1;
}
