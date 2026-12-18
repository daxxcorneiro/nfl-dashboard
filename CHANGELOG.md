# Changelog

## Unreleased: M0 foundation
- Monorepo with npm workspaces; Next.js 16 app in `apps/web`.
- Local Supabase: `teams`, `players`, `games` with RLS (public read, no app writes); grants are opt-in for future tables; seed with the 32 teams and sample data.
- `/teams` page reading from Supabase; team badges with WCAG-checked text color.
- Vitest with 47 tests; CI (lint, typecheck, tests, build against local Supabase, database access check, gitleaks; weekly full run); Dependabot; PR and issue templates.
- Docs: README, architecture, security, accessibility, first decision record.
