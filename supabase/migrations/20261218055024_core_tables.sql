-- M0: core sports tables (teams, players, games).
-- Sports data is public to read and written only by our server jobs, which use the
-- service_role key. service_role bypasses RLS, so the app roles get no write path at all.

-- Keeps updated_at honest without trusting callers to set it.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------- teams
create table public.teams (
  id              text primary key check (id ~ '^[A-Z]{2,3}$'),  -- canonical abbreviation, e.g. 'KC'
  city            text not null,
  name            text not null,                                   -- nickname, e.g. 'Chiefs'
  conference      text not null check (conference in ('AFC', 'NFC')),
  division        text not null check (division in ('East', 'North', 'South', 'West')),
  primary_color   text not null check (primary_color ~ '^#[0-9A-F]{6}$'),
  secondary_color text not null check (secondary_color ~ '^#[0-9A-F]{6}$'),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
comment on table public.teams is 'The 32 NFL teams. Seeded; changes only when a team relocates or rebrands.';
create index teams_conference_division_idx on public.teams (conference, division);
create trigger teams_set_updated_at before update on public.teams
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- players
create table public.players (
  id          bigint generated always as identity primary key,
  provider_id text not null unique,                 -- id in the upstream source (BALLDONTLIE)
  team_id     text references public.teams (id),    -- null for free agents
  first_name  text not null,
  last_name   text not null,
  position    text,
  jersey      smallint check (jersey between 0 and 99),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on table public.players is 'Players from the upstream provider, upserted by provider_id.';
create index players_team_id_idx on public.players (team_id);
create trigger players_set_updated_at before update on public.players
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- games
create table public.games (
  id           bigint generated always as identity primary key,
  provider_id  text not null unique,
  season       smallint not null check (season between 2000 and 2100),
  week         smallint not null check (week between 1 and 22),   -- 1-18 regular, 19-22 playoffs
  season_type  text not null check (season_type in ('regular', 'post')),
  kickoff_at   timestamptz not null,
  status       text not null default 'scheduled'
               check (status in ('scheduled', 'in_progress', 'halftime', 'final', 'postponed', 'canceled')),
  home_team_id text not null references public.teams (id),
  away_team_id text not null references public.teams (id),
  home_score   smallint check (home_score >= 0),
  away_score   smallint check (away_score >= 0),
  period       smallint check (period between 1 and 5),           -- 5 = overtime; null when unknown
  clock        text,                                               -- display text, e.g. '12:34'
  venue        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint games_different_teams check (home_team_id <> away_team_id)
);
comment on table public.games is 'One row per game. The ingest worker upserts by provider_id; Realtime streams changes to clients.';
-- The scoreboard reads one week at a time; the worker looks for games near kickoff.
create index games_season_week_idx on public.games (season, week);
create index games_kickoff_at_idx on public.games (kickoff_at);
create index games_home_team_idx on public.games (home_team_id);
create index games_away_team_idx on public.games (away_team_id);
create trigger games_set_updated_at before update on public.games
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- access rules
-- Row Level Security is deny-by-default: with RLS on, a role sees nothing until a policy allows it.
alter table public.teams   enable row level security;
alter table public.players enable row level security;
alter table public.games   enable row level security;

-- Why: sports data is public information, so signed-out (anon) and signed-in users may read every row.
create policy "teams are readable by everyone" on public.teams
  for select to anon, authenticated using (true);
create policy "players are readable by everyone" on public.players
  for select to anon, authenticated using (true);
create policy "games are readable by everyone" on public.games
  for select to anon, authenticated using (true);

-- Why: there are deliberately no insert/update/delete policies, so RLS already blocks app writes.
-- Revoking the table privileges as well is defense in depth: if someone later adds a careless
-- "for all" policy, the app roles still cannot write.
revoke insert, update, delete, truncate on public.teams, public.players, public.games from anon, authenticated;
