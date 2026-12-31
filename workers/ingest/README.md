# Ingest worker (`@nfl/ingest`)

A Cloudflare Worker that runs every minute and copies NFL games from the score provider into Postgres. Browsers never call the provider; they read Postgres and get live changes through Supabase Realtime.

```
cron (every minute) → decide (schedule.ts) → provider.fetchGames → ingest_upsert_games() → ingest_runs row + one log line
```

## How it decides when to call the provider
The free BALLDONTLIE tier allows 5 requests a minute, so most minutes make **no** call (`src/schedule.ts`):

| Situation | Calls |
|---|---|
| A game is live, or kicks off within 30 min | every minute (1 call) |
| Game day, nothing live | every 15 min |
| No games stored for the season (off-season) | every 15 min |
| Any other time | hourly, plus a full-season schedule sync every 6 h (≤ 3 calls) |

Only rows whose values changed are written (`ingest_upsert_games` in the migration), so an unchanged minute sends no Realtime event to browsers.

## Run it locally
Local Supabase must be running (`npm run db:start`).

1. Copy `.dev.vars.example` to `.dev.vars` (git-ignored) and fill in `SUPABASE_SECRET_KEY` from `npx supabase status` (the "Secret" key; it never goes in the web app).
2. `npm run dev:ingest` starts the worker on http://127.0.0.1:8788 in wrangler's test mode.
3. In a second terminal: `npm run tick -- --force` loads the whole season now (up to 3 calls, so wait a minute between forced runs with the real provider). It prints the result; the worker's terminal has the same lines.

Settings are read when the worker starts, so restart it after editing `.dev.vars`.

The default provider is `fixture` (a recorded week in `fixtures/`, re-dated onto today). For real data, add `BALLDONTLIE_API_KEY` to `.dev.vars` and set `SPORTS_PROVIDER=balldontlie`.

## Tests
- `npm test -w @nfl/ingest`: unit tests with a fake clock and fake network.
- `npm run test:db -w @nfl/ingest`: runs the worker against local Supabase twice (first run writes 4 games, second writes 0).

## Troubleshooting
Every run logs exactly one `ingest.tick` line (`decision`, `reason`, `status`, `upstream_calls`, `rows_changed`, `duration_ms`), and every non-quiet run adds a row to `public.ingest_runs` (Studio → Table editor; it's hidden from browsers).

| You see | Meaning |
|---|---|
| `upstream.error` with `cause: rate_limited` | Over 5 requests/min. The next minute retries; check nothing else uses the key. |
| `cause: unauthorized` | Wrong or missing `BALLDONTLIE_API_KEY`. |
| `cause: schema_mismatch` | The provider changed its JSON. The message names the field; nothing was written. |
| `provider.game_skipped` with `reason: unknown_team` | An abbreviation missing from `src/teams.ts`. |
| `ingest.failed` with `cause: db_…` | A Postgres error code (e.g. `db_23514` = a check constraint). |
| `revalidate.failed` | Scores were stored, but the web app didn't take the "these games changed" call. Check `WEB_URL`, that the site is running, and that `REVALIDATE_SECRET` matches. |
| `ingest.config_invalid` | A setting is missing; the message names it (never its value). |

Set `LOG_LEVEL=debug` in `.dev.vars` to also see quiet-minute decisions.
