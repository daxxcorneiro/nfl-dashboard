-- M2c: when did scores last load? /api/health answers that, but the web app holds only the
-- publishable key and ingest_runs is closed to it (error codes and call counts are nobody's
-- business). So this one timestamp gets its own public table, kept current by a trigger.
create table public.ingest_status (
  job             text primary key check (job in ('games')),
  last_success_at timestamptz not null
);
comment on table public.ingest_status is 'Last successful ingest per job. Public: /api/health shows the same value.';
alter table public.ingest_status enable row level security;
-- Why: the time of the last score update is public information (it is on /api/health).
create policy "ingest status is readable by everyone" on public.ingest_status
  for select to anon, authenticated using (true);
grant select on public.ingest_status to anon, authenticated;

create or replace function public.record_ingest_success()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.ingest_status as s (job, last_success_at) values (new.job, new.started_at)
  on conflict (job) do update set last_success_at = greatest(s.last_success_at, excluded.last_success_at);
  return null; -- ignored for an "after" trigger
end;
$$;
revoke execute on function public.record_ingest_success() from public, anon, authenticated;
create trigger ingest_runs_record_success after insert on public.ingest_runs
  for each row when (new.status = 'ok') execute function public.record_ingest_success();

-- Runs from before this migration count too.
insert into public.ingest_status (job, last_success_at)
select job, max(started_at) from public.ingest_runs where status = 'ok' group by job;
