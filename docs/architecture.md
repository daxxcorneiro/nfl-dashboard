# Architecture

Living summary of the system design. Decisions with their reasoning are in [decisions/](decisions/); tradeoffs and the full test plan come from the original design and are kept current here as the app grows.

## 1. What we're building
| Feature | What the user sees |
|---|---|
| Auth | Sign up / sign in (email magic link + Google). Signed-out users can browse; picks need an account. |
| Live scores | This week's games, updating live without a page refresh. |
| Game page | Click a game → box score: team stats (yards, turnovers, 3rd down, possession…) and player stats per team. YouTube highlights below the box score. |
| Player page | Click a player → their season stats (and game log). |
| Standings | Dropdowns: Conference (AFC/NFC) and Division (East/North/South/West), or "whole conference". |
| Search | One bar in the header: type a player or team, get suggestions, jump to the page. |
| Picks | Pick a winner for each game before kickoff; picks lock at kickoff; scored when the game goes final; a leaderboard. Bragging rights only, no money. |

## 2. The stack (and why each piece)
All code is TypeScript (strict). Backend runs on Node.js.

| Area | Choice | Why |
|---|---|---|
| **FRONTEND** | | |
| Framework | Next.js 16 (App Router) + React 19 | Server components fetch data on the server and send ready HTML; client components handle clicks and live updates. |
| Routing | Next.js file routes (`app/games/[id]/page.tsx` …) | URL = folder; dropdown and week state live in the URL so back/share work. |
| Server data in pages | Server components reading Supabase with the user's session | No hand-written REST layer for reads; RLS guards everything. |
| Client data | TanStack Query v5 | Caches client fetches, retries, loading/error states. |
| Live updates | `@supabase/supabase-js` Realtime channels | Score and stat changes are pushed from Postgres to the page. |
| Forms | React 19 server actions + `useActionState`, Zod for validation | Picks and profile forms post to the server without an API route. |
| Auth in the browser | `@supabase/ssr` (cookie sessions) | Same session on server and client. |
| Client logging | Small `logger` wrapper (`localStorage.debug='dune'` for detail) | Request id on every failed call, per the playbook. |
| Frontend tests | Vitest + Testing Library (components), Playwright (end-to-end), `@axe-core/playwright` (accessibility) | Behavior tests by role and name; a11y checked on every page. |
| **UI KIT** | | |
| Styling | Tailwind CSS 4 | Utility classes, design tokens as CSS variables, dark mode. |
| Components | shadcn/ui (copied into `components/ui/`, built on Radix UI) | Accessible Select (standings dropdowns), Tabs (box score), Dialog, Command (Ctrl+K search), Table, Skeleton, Toast; we own the code, no lock-in. |
| Icons | lucide-react | Tree-shaken, only the icons used are bundled. |
| Charts (later) | Recharts, only if a stats chart is added | Not in v2.0 scope. |
| Theme | CSS variables in `globals.css`: neutral base + team-color badges checked for 4.5:1 contrast | One source of truth for colors; light/dark from the system. |
| Fonts | `next/font` (Inter or Geist) | Self-hosted, no layout shift. |
| Team identity | Abbreviation badges in team colors (no NFL logos) | Trademarks. |
| **BACKEND (Node.js)** | | |
| Runtime | Node.js 24 LTS locally and in CI; Cloudflare Workers with `nodejs_compat` in production | Same TypeScript code in all three places. |
| App server code | Next.js server actions and route handlers (`app/api/health`, `/auth/callback`) | Picks, profile updates, health check. |
| Database | Supabase Postgres 17 + Row Level Security | Tables, views (standings, leaderboard), RPC (`search`), pick lock in SQL. |
| Migrations | Supabase CLI (`supabase/migrations/*.sql`, `supabase db reset`) | Schema in git, replayable on any machine. |
| DB types | `supabase gen types typescript` → `packages/shared/db.ts` | Generated types; no hand-copied shapes. |
| Auth | Supabase Auth (email magic link + Google OAuth, PKCE) | Accounts and sessions without writing auth ourselves. |
| Live job | Cloudflare Worker + Cron Trigger (`workers/ingest`), every minute | BALLDONTLIE scores + YouTube highlights → Postgres. |
| Nightly job | Node.js script on a GitHub Actions schedule (`jobs/nflverse-import`) | nflverse box scores + season stats → Postgres. |
| Validation | Zod (shared package) | Every upstream response and every user input. |
| Logging | pino (JSON in prod, pretty in dev), redaction configured | Request id, events, durations, never secrets. |
| Backend tests | Vitest (units, adapters with fake HTTP), SQL tests for RLS (`supabase test db`, pgTAP) | Pick lock and privacy proven in the DB. |
| **PLATFORM** | | |
| Local dev | Docker Desktop + Supabase CLI (`supabase start`) | Full Supabase on your PC: Postgres, Auth, Realtime, Studio, Mailpit inbox. |
| Hosting | Cloudflare Workers via `@opennextjs/cloudflare`, deployed with Wrangler | Free plan if the bundle fits (R1). |
| Prod DB/Auth | Supabase Cloud (free) | Managed; Docker stays a dev tool. |
| Sports data | BALLDONTLIE free (live scores, teams, players) + nflverse (stats, next day) + fixture adapter | Free mode, §5. |
| Highlights | YouTube Data API v3 (`playlistItems.list`), embeds via `youtube-nocookie.com` | Official API, no scraping. |
| Repo + CI | Public GitHub repo, GitHub Actions (lint, typecheck, test, build, audit, CodeQL, axe), Dependabot | §13, §15. |
| Workspace | npm workspaces: `apps/web`, `workers/ingest`, `jobs/nflverse-import`, `packages/shared`, `supabase/` | One install, shared types. |
| Editor | VS Code + Claude Code (team files in the repo) | Same agents everywhere. |

## 3. Architecture
```
                       ┌──────────────────────────── Cloudflare ────────────────────────────┐
 Browser ──HTTPS──────▶│ web Worker (Next.js via OpenNext)                                  │
   │                   │   server components / server actions ──read/write (RLS)──┐         │
   │                   │                                                          │         │
   │                   │ ingest Worker (cron, every 1 min)                        │         │
   │                   │   ├─ BALLDONTLIE: games, live stats, players ──┐         │         │
   │                   │   └─ YouTube Data API: NFL uploads playlist ───┤         │         │
   │                   └────────────────────────────────────────────────┼─────────┼─────────┘
   │                                                  upsert (service key)        ▼
   │                                              ┌──────────────── Supabase ─────────────────┐
   └──── Realtime websocket (scores, stats) ◀─────│ Postgres (+RLS) · Auth · Realtime         │
                                                  └───────────────────────────────────────────┘
```
Plus, outside Cloudflare: **GitHub Actions, nightly 09:00 UTC** → download nflverse player/team stats for the season → upsert `team_game_stats`, `player_game_stats`, `player_season_stats` (service key from a GitHub Actions secret) → log a row in `ingest_runs`.

Key idea: **only the ingest worker talks to the NFL API.** Users never trigger an upstream call, so 1 viewer or 10,000 viewers cost the same API budget, and the 5 req/min free limit can't be blown by traffic.

Flow of a touchdown: BALLDONTLIE updates → ingest worker's next tick (≤ 60 s) upserts `games` and `player_game_stats` → Postgres emits a change → Realtime pushes it → the open scoreboard and box score re-render. Typical lag 30–90 s [inference].

## 4. Data model (Postgres, `public` schema)
Sports data (public read, written only by the ingest worker with the service key):
- `teams` (id text PK `'KC'`, name, city, conference, division, primary_color, secondary_color)
- `players` (id, provider_id, team_id → teams, first_name, last_name, position, jersey, `search` tsvector + trigram index)
- `games` (id, provider_id, season, week, season_type, kickoff_at timestamptz, status, home_team_id, away_team_id, home_score, away_score, period, clock, venue, updated_at)
- `team_game_stats` (game_id, team_id, total_yards, pass_yards, rush_yards, turnovers, first_downs, third_down_att/made, penalties, penalty_yards, possession_seconds) PK (game_id, team_id)
- `player_game_stats` (game_id, player_id, team_id, passing/rushing/receiving/defense/kicking columns) PK (game_id, player_id)
- `player_season_stats` (season, player_id, team_id, same stat columns, games_played) PK (season, player_id)
- `highlights` (id, game_id, youtube_video_id UNIQUE, title, channel, published_at, thumbnail_url)
- `ingest_runs` (id, job, started_at, duration_ms, upstream_calls, status, error) — diagnostics for the worker
- **view** `standings` — computed from final `games` (W-L-T, pct, division/conference record, points for/against, streak). One source of truth, and it needs no paid API tier.

User data:
- `profiles` (user_id PK → auth.users, display_name, favorite_team_id, created_at), created by a trigger on sign-up
- `picks` (user_id, game_id, picked_team_id, created_at, updated_at, result `'pending'|'won'|'lost'|'push'`) PK (user_id, game_id)
- **view** `leaderboard` (season, week or all, user, wins, losses, pct)

RLS rules:
- Sports tables and views: `select` for everyone; no insert/update/delete from the app (service key only).
- `profiles`: everyone can read display_name; a user updates only their own row.
- `picks`: a user reads and writes only their own rows; insert/update allowed **only while `games.kickoff_at > now()`** and `picked_team_id` is one of that game's two teams. The database enforces the lock, so a modified client can't pick late.
- Scoring: when the worker writes a game as `final`, a SQL function sets `picks.result` for that game (idempotent).

Search: one RPC `search(q text)` → top 8 teams + players using `websearch_to_tsquery` + `pg_trgm` similarity (handles typos like "mahomez"). One query per keystroke, debounced 200 ms.

## 5. Data sources and limits

Background research behind the decision:
BALLDONTLIE tiers [read] nfl.balldontlie.io, 2026-11-16:
| Tier | Price | Rate | Includes |
|---|---|---|---|
| Free | $0 | 5 req/min | games, teams, players (search) |
| ALL-STAR | $9.99/mo | 60 req/min | + per-game player stats (updated live), season stats, team stats, standings |

So with the free tier we get live scores, teams and players, but **not box scores, player season stats or team game stats**. Options:
1. **ALL-STAR $9.99/mo** during the season (recommended once box scores are built). Every feature works live. Budget: 1 call for the week's games + ~1 per live game per minute ≈ 2–8/min on a Sunday, well under 60.
2. **Free + nflverse**: live scores live; box scores and season stats come from nflverse's public data files, updated after games (next day), CC-BY, not live.
3. **Free only**: build everything against the fixture adapter and real games, flip to ALL-STAR later. Costs $0 until M3.
Standings are computed from games either way (free).

YouTube highlights: the ingest worker reads the **NFL channel's uploads playlist** with `playlistItems.list` (1 quota unit per call) every 10 min while games are live and for 3 h after, then matches titles like "Chiefs vs. Bills Game Highlights | Week 11" or in-game clips to a game by team names, week and publish time. `search.list` is avoided (it has a ~100 calls/day cap). Estimated use: < 300 units/day of the 10,000 default [inference]. Honest limit: the NFL posts full-game highlights after the final whistle and some in-game clips during it, so "live" highlights will be sparse until late in each game.

## 12. Scope
In scope (v2.0): the seven features in §1, NFL regular season + playoffs, desktop and mobile web, English.
Non-goals (v2.0): other sports, betting odds or real-money anything, push notifications, native apps, comments/social, play-by-play, fantasy scoring, NFL logos or footage outside the official YouTube embed (trademarks: teams show as abbreviation badges in team colors), self-hosting Supabase in production.
Change rule: a new feature goes into a later M run as a one-line request to me; I size it and add it to the roadmap. Nothing gets added mid-run.

## 19. Tradeoffs (what we chose, what we gave up)
| Decision | We gain | We give up | Revisit when |
|---|---|---|---|
| Supabase (Auth + Postgres + Realtime) over separate services | One platform, RLS security in the DB, live push for free | Vendor coupling; free project pauses after 7 idle days | We outgrow the free tier or need custom auth flows |
| Docker locally, Supabase Cloud in prod (not self-hosted) | Same stack on your PC; no servers to run in prod | Local and cloud versions can drift (pin CLI version) | Never for v2 |
| Next.js server components read the DB directly (no REST API layer) | Less code, no API to keep in sync, RLS still applies | Harder to reuse from a mobile app later | A native app is planned (then add a typed API) |
| Cloudflare Workers via OpenNext over Vercel | Free tier, global edge, Cron Triggers in the same place | Adapter lags Next.js features; 3 MB free size cap; 10 ms CPU | M0 bundle check fails, or a Next feature we need isn't supported |
| One ingest worker polls; browsers never call the NFL API | API cost fixed regardless of traffic; 5 req/min safe | Up to ~60 s extra delay vs direct polling | Never: this is the core scaling idea |
| Free mode: BALLDONTLIE free + nflverse | $0 | No live box scores, no game clock; stats next day | You want live box scores ($9.99/mo ALL-STAR, one setting) |
| Nightly import in GitHub Actions, not a Worker | Unlimited CPU/minutes on a public repo | Two runtimes to operate; depends on GitHub scheduler (can lag minutes) | Stats go live (then the Worker does it) |
| Standings computed from games (SQL view) | One source of truth, free | We own tiebreaker logic (NFL tiebreakers are complex; v2 shows W-L-T order + simple tiebreaks) | Playoff-seeding accuracy matters |
| YouTube API on the NFL uploads playlist, not search | 1 unit/call, inside ToS | Only NFL-channel videos; title matching can miss | Matcher misses > 10% (we log unmatched) |
| Realtime Postgres changes over polling | Instant UI, fewer requests | 200 concurrent connections on free; reconnect logic needed | > 150 concurrent viewers |
| shadcn/ui (copied code) over a component library package | Full control, accessible Radix base, small bundle | We maintain the copied components | — |
| npm workspaces monorepo | Shared types/schemas, one install, one PR | More config than a single app | — |
| Public repo from day one | Free CodeQL, secret scanning, branch protection; portfolio | Code visible while unfinished; zero tolerance for committed secrets | — |

