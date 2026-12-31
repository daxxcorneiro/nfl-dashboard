# NFL Dashboard

Live NFL scores, box scores, player and team stats, standings, search, a pick'em game and game highlights. Built with Next.js, Supabase and Cloudflare, on free tiers.

> Status: **M2 live scores** in progress (done: foundation, sign-in, score worker, live scoreboard, REST API). See the roadmap in [docs/architecture.md](docs/architecture.md).

## Stack
Next.js 16 + React 19 + TypeScript · Tailwind CSS 4 · Supabase (Postgres with Row Level Security, Auth, Realtime) · Docker for local Supabase · Cloudflare Workers (hosting and the live-data job) · GitHub Actions (CI and the nightly stats import) · Vitest and Playwright.

## Quick start (local)
You need **Node.js 24**, **Docker Desktop** (running) and git.

```bash
npm install
npx supabase start          # starts Postgres, Auth, Realtime, Studio... in Docker; applies migrations and seed
```

Create `apps/web/.env.local` from the template and fill in the two values printed by `npx supabase status` (API URL and Publishable key):
```bash
cp apps/web/.env.example apps/web/.env.local
```

```bash
npm run dev                 # http://localhost:3000  (teams page: /teams)
```

Windows PowerShell: use `npx.cmd` / `npm.cmd` if script execution is disabled, and `Copy-Item` instead of `cp`.

| Command | Does |
|---|---|
| `npm run dev` | Web app with hot reload |
| `npm test` | Unit tests (Vitest) in every workspace |
| `npm run lint` / `npm run typecheck` / `npm run build` | Checks CI also runs (`build` prerenders `/teams`, so local Supabase must be running) |
| `npm run db:reset` | Rebuild the local database from `supabase/migrations` + `supabase/seed.sql` |
| `npm run db:status` | Local Supabase URLs (Studio: http://127.0.0.1:54323) |
| `npm run db:stop` | Stop local Supabase (data is kept) |

## Project layout
```
apps/web/            Next.js app (pages in src/app, helpers in src/lib)
workers/ingest/      Cloudflare Worker: copies live scores into Postgres every minute (see its README)
supabase/            config.toml, migrations/, seed.sql, tests/ (pgTAP)
docs/                architecture, security, accessibility, decisions
.github/             CI workflow, Dependabot, PR and issue templates
```
More workspaces arrive with later milestones: `jobs/nflverse-import` (nightly stats), `packages/shared` (schemas and types).

Live data locally: `npm run dev:ingest` starts the worker, and `npm run tick -- --force` runs it once (details in [workers/ingest/README.md](workers/ingest/README.md)).

## Troubleshooting live scores
Scores travel worker → Postgres → Supabase Realtime → open page. Check in that order:
1. Worker: its last `ingest.tick` line or the newest `ingest_runs` row (see [workers/ingest/README.md](workers/ingest/README.md)).
2. Page loads but shows an error: search the server log for `games.load_failed` (it has the cause and request id).
3. "Live updates paused": the browser console has `scores.live_paused` with the reason, then `scores.live_resumed`. Reproduce it with DevTools → Network → Offline.
4. Loads fine but never updates: the `games` table must be in the `supabase_realtime` publication (`npm run db:test` checks it).

## API
A public read-only JSON API: games, scores and a health check. [docs/api.md](docs/api.md) explains it, with examples and troubleshooting.

## Security
Secrets never go in git: `.env.local` is ignored, and CI runs a secret scan on every pull request. Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## Data and credits
Live scores: BALLDONTLIE. Stats: [nflverse](https://github.com/nflverse) (CC-BY 4.0). Highlights: YouTube's official embeds. Not affiliated with or endorsed by the NFL; team names and colors are used for identification only.
