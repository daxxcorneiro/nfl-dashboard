-- M1: one public profile per signed-up user.
-- Profiles are readable by everyone (picks leaderboards will show display names), so nothing
-- personal goes in here: the default display name is "Fan" plus 6 hex characters, never the
-- email or the Google full name. Users pick their own name on /account.

create table public.profiles (
  user_id          uuid primary key references auth.users (id) on delete cascade,
  display_name     text not null
                   check (char_length(display_name) between 2 and 30)
                   check (display_name = btrim(display_name))
                   check (display_name !~ '[[:cntrl:]]'),
  favorite_team_id text references public.teams (id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
comment on table public.profiles is 'Public profile per auth user. Created by trigger on sign-up; users edit display_name and favorite_team_id.';
create index profiles_favorite_team_idx on public.profiles (favorite_team_id);
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- creation on sign-up
-- security definer: the trigger runs as the auth service's role, which has no rights on
-- public.profiles, so the function runs with its owner's (postgres) rights instead.
-- search_path = '' and fully qualified names stop a caller from swapping in their own objects.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (user_id, display_name)
  values (new.id, 'Fan ' || left(replace(new.id::text, '-', ''), 6))
  on conflict (user_id) do nothing;
  return new;
end;
$$;
-- Why: only the trigger calls it. Nobody should be able to run it through the Data API.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- access
alter table public.profiles enable row level security;

create policy "profiles are readable by everyone" on public.profiles
  for select to anon, authenticated using (true);

-- (select auth.uid()) runs once per statement instead of once per row.
create policy "users update their own profile" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Grants are opt-in (see 20261218130000_lock_down_privileges.sql). Column-level UPDATE means
-- a user can never change user_id, created_at or updated_at, even on their own row.
-- No INSERT (the trigger creates rows) and no DELETE (the row goes when the auth user goes).
grant select on public.profiles to anon, authenticated;
grant update (display_name, favorite_team_id) on public.profiles to authenticated;
