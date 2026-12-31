-- M2c: ingest_status, the public "last successful ingest" (A14).
-- Run: npm run db:test. One transaction, rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

set local role service_role;
insert into public.ingest_runs (job, started_at, duration_ms, status) values ('games', '2099-01-01T00:00:00Z', 5, 'ok');
select results_eq($$select last_success_at from public.ingest_status where job = 'games'$$, array['2099-01-01T00:00:00Z'::timestamptz], 'a good run moves the timestamp');
insert into public.ingest_runs (job, started_at, duration_ms, status, error_code) values ('games', '2099-01-02T00:00:00Z', 5, 'failed', 'network');
select results_eq($$select last_success_at from public.ingest_status where job = 'games'$$, array['2099-01-01T00:00:00Z'::timestamptz], 'a failed run does not');
insert into public.ingest_runs (job, started_at, duration_ms, status) values ('games', '2098-01-01T00:00:00Z', 5, 'ok');
select results_eq($$select last_success_at from public.ingest_status where job = 'games'$$, array['2099-01-01T00:00:00Z'::timestamptz], 'a late-arriving older run never moves it back');
reset role;

set local role anon;
select results_eq($$select count(*)::int from public.ingest_status$$, array[1], 'anyone can read it');
select throws_ok($$update public.ingest_status set last_success_at = now()$$, '42501', null, 'nobody can fake it');
select throws_ok($$select * from public.ingest_runs$$, '42501', null, 'the run details stay private');
reset role;

select * from finish();
rollback;
