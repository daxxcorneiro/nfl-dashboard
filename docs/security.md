# Security

## Roles and what they may do
| Role | Who | Sports tables (teams, players, games) | User tables (from M1) |
|---|---|---|---|
| `anon` | Signed-out visitors, via the publishable key | read | none |
| `authenticated` | Signed-in users | read | own rows only |
| `service_role` | Server jobs only (ingest worker, nightly import) | read and write (bypasses RLS) | as needed by jobs |

Enforced in the database: RLS is enabled on every table, the only policies on sports tables are `select`, and `anon` and `authenticated` hold only the `SELECT` privilege on them (see `supabase/migrations/20261218055024_core_tables.sql` and `20261218130000_lock_down_privileges.sql`).

## Adding a table or function
Grants are opt-in: new tables, sequences and functions in `public` give `anon` and `authenticated` nothing until a migration says so (Supabase's recommended setting, <https://supabase.com/docs/guides/api/securing-your-api>). In the same migration that creates a table:
1. `alter table ... enable row level security;` and write its policies.
2. Grant only what the app needs, e.g. `grant select on public.x to anon, authenticated;` or `grant select, insert, update, delete on public.x to authenticated;`.
3. Run `npm run db:reset`, then the access check: `docker exec -i supabase_db_nfl-dashboard psql -U postgres -d postgres -v ON_ERROR_STOP=1 < .github/scripts/check-db-privileges.sql`. CI runs it too. Extend it when a table legitimately needs more than `SELECT`.

A PostgREST error `42501 permission denied` with a `GRANT ...` hint means step 2 is missing.

## Keys
| Key | Where it lives | Safe in the browser? |
|---|---|---|
| Publishable (`sb_publishable_…`) | `apps/web/.env.local` (local), Cloudflare env (prod) | Yes: it can only do what RLS allows |
| Secret / service_role | Cloudflare secrets for the worker, GitHub Actions secrets for the nightly job | **Never** |
| BALLDONTLIE, YouTube API keys | Server-side secrets only | Never |
| `REVALIDATE_SECRET` | The web app's and the worker's server settings (same value) | Never |
`.env*` files are git-ignored except `.env.example`, which holds names only.

## Public API
`/api/v1` and `/api/health` are open to everyone and read-only. They skip the sign-in step and ignore cookies, so a shared cache can never hold someone's session. Input is checked before it reaches a query; errors never include SQL, stack traces or the input. The rate limit (60 a minute per IP) counts in one server's memory and trusts `X-Forwarded-For`, which a caller can fake: before launch (M7) it needs a Cloudflare rule. `ingest_status` is public on purpose (one timestamp); `ingest_runs` stays private.

## Automated checks
On every pull request and push to main (`.github/workflows/ci.yml`): gitleaks secret scan of the new commits (the whole history on the weekly schedule and on a manual run); the database access check above; a build check that no server-only key name, secret-key prefix, JWT or the runner's actual secret values reach the browser bundle; lint, typecheck, tests, build. Run the workflow manually once right after the first push so the initial history gets a full scan. Dependabot opens weekly update PRs. Planned: CodeQL, GitHub secret scanning with push protection, Supabase Splinter audit and pgTAP RLS tests (see the audit checklist in the design).

## Local development
The local stack uses Supabase's well-known development keys and the `postgres`/`postgres` database login. They protect nothing and must never be reused outside your machine. Docker publishes the stack's ports (API 54321, database 54322, Studio 54323, Mailpit 54324) on every network interface, and Studio has no login. On a network you don't trust (café, hackathon or conference Wi-Fi), bind the stack to your machine only, as Supabase recommends (<https://supabase.com/docs/guides/local-development>):

```sh
npx supabase stop
docker network create -o "com.docker.network.bridge.host_binding_ipv4=127.0.0.1" local-network   # once
npx supabase start --network-id local-network
```

`supabase/config.toml` configures only the local stack; the hosted project keeps its own settings (auth, password rules, rate limits) unless someone runs `supabase config push`. Its local auth values (6-character passwords, no email confirmation) are development defaults and get reviewed when auth arrives in M1.
