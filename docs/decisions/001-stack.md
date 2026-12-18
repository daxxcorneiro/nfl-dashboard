# 001: Stack and free-tier data

Date: 2026-11-16 · Status: accepted

## Context
A portfolio NFL app with sign-in, live scores, stats, standings, search, picks and highlights, on a $0/month budget, built and maintained by one person while learning the tools.

## Decision
- Next.js + TypeScript everywhere; Supabase for Postgres, Auth and Realtime; Docker for local Supabase; Cloudflare Workers for hosting and the live-data job; GitHub Actions for CI and the nightly import.
- Free data: BALLDONTLIE free tier for live scores; nflverse for box scores and season stats (updated after games, not live).
- Only server jobs call external data APIs; browsers read our database and get live changes through Realtime.

## Consequences
- $0/month if the app fits Cloudflare's free Worker size limit (checked during M0), otherwise $5/month or a free alternative host.
- No live box scores; the game page says when stats will arrive. Switching to a paid data tier later is a configuration change behind provider adapters.
- Upstream API usage is fixed regardless of traffic.
