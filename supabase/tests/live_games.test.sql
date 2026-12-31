-- M2a: live games, ingest_runs and the ingest upsert (A1, A4).
-- Run: npm run db:test. One transaction, rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

-- ---------------------------------------------------------------- A4: idempotent upsert (as the worker)
set local role service_role;
create temp table probe as select '[{"provider_id":"probe-1","season":2026,"week":16,"season_type":"regular",
  "kickoff_at":"2026-12-27T18:00:00Z","status":"in_progress","status_text":"In Progress","home_team_id":"KC",
  "away_team_id":"BUF","home_score":7,"away_score":3,"linescore":{"home":[7],"away":[3],"home_ot":null,"away_ot":null},
  "venue":"Arrowhead","provider_updated_at":"2026-12-27T18:30:00Z"}]'::jsonb as games;

select results_eq($$select count(*)::int from public.ingest_upsert_games((select games from probe))$$, array[1], 'a new game is inserted and reported as changed');
create temp table first_write as select updated_at from public.games where provider_id = 'probe-1';
select results_eq($$select count(*)::int from public.ingest_upsert_games((select games from probe))$$, array[0], 'the same payload again changes nothing (LS6)');
select results_eq($$select updated_at from public.games where provider_id = 'probe-1'$$, $$select updated_at from first_write$$, 'an unchanged game keeps its updated_at (no Realtime event)');
select results_eq(
  $$select count(*)::int from public.ingest_upsert_games(jsonb_set((select games from probe), '{0,home_score}', '14'))$$,
  array[1], 'a score change is written and reported');
select results_eq($$select home_score::int from public.games where provider_id = 'probe-1'$$, array[14], 'the new score is stored');
select results_eq(
  $$select count(*)::int from public.ingest_upsert_games(jsonb_set(jsonb_set((select games from probe), '{0,home_score}', '14'), '{0,provider_updated_at}', '"2026-12-27T18:31:00Z"'))$$,
  array[0], 'a new provider timestamp alone is not a change');

select throws_ok(
  $$select * from public.ingest_upsert_games(jsonb_set((select games from probe), '{0,status}', '"exploded"'))$$,
  '23514', null, 'an unknown status is rejected by the check constraint');
select throws_ok(
  $$select * from public.ingest_upsert_games(jsonb_set((select games from probe), '{0,linescore}', '[1,2]'))$$,
  '23514', null, 'a linescore that is not an object is rejected');

insert into public.ingest_runs (job, duration_ms, upstream_calls, rows_changed, status, error_code) values ('games', 120, 1, 2, 'failed', 'pgtap-probe');
select results_eq($$select count(*)::int from public.ingest_runs where error_code = 'pgtap-probe'$$, array[1], 'the worker can record a run');
reset role;

-- ---------------------------------------------------------------- A1: what browsers can't do
set local role anon;
select throws_ok($$select * from public.ingest_runs$$, '42501', null, 'anon cannot read ingest_runs');
select throws_ok($$select * from public.ingest_upsert_games('[]')$$, '42501', null, 'anon cannot call the ingest upsert');
select throws_ok($$update public.games set home_score = 99$$, '42501', null, 'anon cannot change scores');
select results_eq($$select count(*)::int from public.games where provider_id = 'probe-1'$$, array[1], 'anon can still read games');
reset role;

set local role authenticated;
select throws_ok($$select * from public.ingest_runs$$, '42501', null, 'a signed-in user cannot read ingest_runs');
select throws_ok($$select * from public.ingest_upsert_games('[]')$$, '42501', null, 'a signed-in user cannot call the ingest upsert');
reset role;

-- ---------------------------------------------------------------- Realtime
select results_eq(
  $$select count(*)::int from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'games'$$,
  array[1], 'games changes are published to Realtime');

select * from finish();
rollback;
