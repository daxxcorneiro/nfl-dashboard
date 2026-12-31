-- M2a: live games. The ingest worker (service_role) writes games once a minute during games;
-- browsers receive the changes through Realtime. Everything stays read-only for the app roles.

-- ---------------------------------------------------------------- games: provider details
-- The provider's own states (BALLDONTLIE status_state), mapped to these in the worker.
alter table public.games drop constraint games_status_check;
alter table public.games add constraint games_status_check
  check (status in ('scheduled', 'in_progress', 'halftime', 'final', 'postponed', 'canceled', 'delayed', 'suspended'));

alter table public.games
  add column status_text text check (char_length(status_text) <= 40),       -- display text, e.g. 'Final/OT'
  add column linescore jsonb check (linescore is null or jsonb_typeof(linescore) = 'object'),
  add column provider_updated_at timestamptz;                                -- when the provider last changed it
comment on column public.games.linescore is 'Points per quarter: {"home":[7,3,0,14],"away":[0,10,7,3],"home_ot":null,"away_ot":null}';

-- The scoreboard asks "games in season S, week W, by kickoff", and the worker asks "what's live
-- or about to start": both served by indexes on (season, week) and kickoff_at from M0.

-- ---------------------------------------------------------------- ingest_runs: one row per worker run
-- Diagnostics only. No policy and no grant for anon/authenticated, so the Data API returns
-- nothing to them; service_role (the worker, /api/health on the server) bypasses RLS.
create table public.ingest_runs (
  id             bigint generated always as identity primary key,
  job            text not null check (job in ('games')),
  started_at     timestamptz not null default now(),
  duration_ms    integer not null check (duration_ms >= 0),
  upstream_calls smallint not null default 0 check (upstream_calls between 0 and 10),
  rows_changed   integer not null default 0 check (rows_changed >= 0),
  status         text not null check (status in ('ok', 'failed', 'skipped')),
  error_code     text check (char_length(error_code) <= 64)
);
comment on table public.ingest_runs is 'One row per ingest worker run. Read by /api/health; never exposed to browsers.';
create index ingest_runs_job_started_idx on public.ingest_runs (job, started_at desc);
alter table public.ingest_runs enable row level security;
revoke all on public.ingest_runs from anon, authenticated;

-- ---------------------------------------------------------------- upsert that only writes real changes
-- A plain upsert rewrites every row every minute: updated_at moves and Realtime sends an event
-- to every open browser even when nothing changed. Here the UPDATE runs only when a value
-- differs, and the function returns just the ids that really changed (the worker logs the count
-- and, in M2c, revalidates exactly those games' caches).
create or replace function public.ingest_upsert_games(games jsonb)
returns table (game_id bigint)
language sql
security invoker
set search_path = ''
as $$
  insert into public.games as g (
    provider_id, season, week, season_type, kickoff_at, status, status_text,
    home_team_id, away_team_id, home_score, away_score, linescore, venue, provider_updated_at
  )
  select
    x.provider_id, x.season, x.week, x.season_type, x.kickoff_at, x.status, x.status_text,
    x.home_team_id, x.away_team_id, x.home_score, x.away_score, x.linescore, x.venue, x.provider_updated_at
  from jsonb_to_recordset(games) as x (
    provider_id text, season smallint, week smallint, season_type text, kickoff_at timestamptz,
    status text, status_text text, home_team_id text, away_team_id text,
    home_score smallint, away_score smallint, linescore jsonb, venue text, provider_updated_at timestamptz
  )
  on conflict (provider_id) do update set
    season = excluded.season, week = excluded.week, season_type = excluded.season_type,
    kickoff_at = excluded.kickoff_at, status = excluded.status, status_text = excluded.status_text,
    home_team_id = excluded.home_team_id, away_team_id = excluded.away_team_id,
    home_score = excluded.home_score, away_score = excluded.away_score,
    linescore = excluded.linescore, venue = excluded.venue, provider_updated_at = excluded.provider_updated_at
  where (g.season, g.week, g.season_type, g.kickoff_at, g.status, g.status_text, g.home_team_id,
         g.away_team_id, g.home_score, g.away_score, g.linescore, g.venue)
        is distinct from
        (excluded.season, excluded.week, excluded.season_type, excluded.kickoff_at, excluded.status,
         excluded.status_text, excluded.home_team_id, excluded.away_team_id, excluded.home_score,
         excluded.away_score, excluded.linescore, excluded.venue)
  returning g.id;
$$;
comment on function public.ingest_upsert_games(jsonb) is 'Ingest worker only: insert new games, update changed ones, return changed ids.';
-- Why: only the worker (service_role) may write games. The function is security invoker, so
-- even if someone could call it, RLS and the missing write grants would still stop them.
revoke execute on function public.ingest_upsert_games(jsonb) from public, anon, authenticated;
grant execute on function public.ingest_upsert_games(jsonb) to service_role;

-- ---------------------------------------------------------------- Realtime
-- Browsers subscribe to changes on games. Realtime applies the same RLS select policy as the
-- Data API ("games are readable by everyone"), so it sends nothing a visitor couldn't read.
alter publication supabase_realtime add table public.games;
