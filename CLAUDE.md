# Project instructions

This project is built by the Dune dev team: Leto (manager and main builder), Stilgar (backend helper), Jessica (frontend helper), Thufir and Duncan (review). Their shared rules load from this line:

@.claude/team/PLAYBOOK.md

## Project facts
- Stack: Next.js 16 (App Router) + React 19 + TypeScript strict, Tailwind CSS 4, Supabase (Postgres 17 + RLS, Auth, Realtime) via Docker locally, Cloudflare Workers (OpenNext) for hosting, npm workspaces (apps/*, packages/*, workers/*, jobs/*).
- Install: `npm install` (root)
- Run (dev): `npx supabase start`, then `npm run dev` → http://localhost:3000
- Test: `npm test` (Vitest, all workspaces)
- Lint: `npm run lint`
- Typecheck: `npm run typecheck`
- Build: `npm run build` (needs local Supabase running and apps/web/.env.local)
- DB: `npm run db:reset` rebuilds from supabase/migrations + supabase/seed.sql; Studio http://127.0.0.1:54323
- Notes: Windows dev machine. In PowerShell use `npx.cmd`/`npm.cmd` (script execution is disabled). Smart App Control is on: run Python tools as `python -m <tool>`. Other local Supabase projects use the same default ports; stop them before `supabase start` here (`docker ps` names show which project is running). Never print `supabase status` keys; use `supabase status -o env` filtered to names.
