# Changelog

## Unreleased: M2 live scores
- Public REST API: `/api/v1/games`, `/api/v1/games/{id}` and `/api/health`, with an OpenAPI spec checked against real responses, cursor paging, ETags, a rate limit, and caching the score worker refreshes.
- Score worker (`workers/ingest`): a Cloudflare Worker that copies games from BALLDONTLIE (or a recorded week) into Postgres, writing only what changed; each run is recorded in `ingest_runs`.
- Live scoreboard on `/`: games by day in the visitor's time zone, quarter scores, a week picker driven by the URL, and live updates through Supabase Realtime with a "paused" notice when the connection drops.

## Unreleased: M1 sign-in
- Email magic links (Google optional), public profiles, `/account`, protected `/picks`; request ids and JSON logs; security headers; browser tests in CI.

## Unreleased: M0 foundation
- Monorepo with npm workspaces; Next.js 16 app in `apps/web`.
- Local Supabase: `teams`, `players`, `games` with RLS (public read, no app writes); grants are opt-in for future tables; seed with the 32 teams and sample data.
- `/teams` page reading from Supabase; team badges with WCAG-checked text color.
- Vitest with 47 tests; CI (lint, typecheck, tests, build against local Supabase, database access check, gitleaks; weekly full run); Dependabot; PR and issue templates.
- Docs: README, architecture, security, accessibility, first decision record.
