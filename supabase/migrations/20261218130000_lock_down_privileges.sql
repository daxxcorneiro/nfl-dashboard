-- M0 hardening: grants are opt-in, so the app roles get exactly what they need and nothing more.
-- Supabase's defaults hand every new table, function and sequence in public to anon and
-- authenticated with full privileges, so one forgotten "enable row level security" in a
-- later migration would make that table world-writable through the Data API. Supabase
-- recommends this opt-out: https://supabase.com/docs/guides/api/securing-your-api
-- From here on, every migration that adds a table must grant its privileges explicitly
-- (see docs/security.md, "Adding a table").

-- ---------------------------------------------------------------- future objects
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke execute on functions from public, anon, authenticated;

-- ---------------------------------------------------------------- existing sports tables
-- Why: the app roles only read. REFERENCES and TRIGGER were left over from the defaults;
-- neither is reachable through the Data API today, but they have no use, so they go.
revoke all on public.teams, public.players, public.games from anon, authenticated;
grant select on public.teams, public.players, public.games to anon, authenticated;

-- Identity sequences for players/games: only the server jobs (service_role) insert.
revoke all on all sequences in schema public from anon, authenticated;

-- Why: set_updated_at is a trigger function. It fires regardless of who runs the update,
-- so nobody needs EXECUTE on it directly.
revoke execute on function public.set_updated_at() from public, anon, authenticated;
