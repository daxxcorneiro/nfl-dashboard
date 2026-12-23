-- public.profiles: sign-up trigger (A6) and access rules per role (A7).
-- Run: npm run db:test   (= supabase test db; needs the local stack running)
-- Everything runs in one transaction and is rolled back, so the database is left unchanged.
begin;
create extension if not exists pgtap with schema extensions;
select plan(23);

-- ---------------------------------------------------------------- A6: the trigger
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'owner@example.com'),
  ('22222222-2222-2222-2222-222222222222', 'other@example.com');

select results_eq(
  $$select count(*)::int from public.profiles where user_id = '11111111-1111-1111-1111-111111111111'$$,
  array[1],
  'sign-up creates exactly one profile'
);
select results_eq(
  $$select display_name from public.profiles where user_id = '11111111-1111-1111-1111-111111111111'$$,
  array['Fan 111111'],
  'the default display name is generic, not taken from the email'
);

-- A later sign-in updates auth.users; it must not add a second profile.
update auth.users set last_sign_in_at = now() where id = '11111111-1111-1111-1111-111111111111';
select results_eq(
  $$select count(*)::int from public.profiles where user_id = '11111111-1111-1111-1111-111111111111'$$,
  array[1],
  'signing in again creates no extra profile'
);

-- Sign-up metadata is attacker-controlled (any client can send options.data). The trigger must
-- ignore it, or one odd value would block that sign-up.
insert into auth.users (id, email, raw_user_meta_data) values (
  '33333333-3333-3333-3333-333333333333', 'odd@example.com',
  jsonb_build_object('full_name', repeat('x', 5000), 'display_name', E' \u202e<b>', 'name', jsonb_build_array(1, null))
);
select results_eq(
  $$select display_name from public.profiles where user_id = '33333333-3333-3333-3333-333333333333'$$,
  array['Fan 333333'],
  'a sign-up through Supabase Auth with odd metadata still gets its default profile'
);

select is(
  has_function_privilege('authenticated', 'public.handle_new_user()', 'EXECUTE'),
  false,
  'authenticated cannot call the trigger function directly'
);

-- ---------------------------------------------------------------- A7: anon
set local role anon;
select results_eq(
  $$select display_name from public.profiles where user_id = '22222222-2222-2222-2222-222222222222'$$,
  array['Fan 222222'],
  'anon can read display names'
);
select throws_ok(
  $$update public.profiles set display_name = 'Anon Hacker'$$,
  '42501', null, 'anon cannot update profiles'
);
select throws_ok(
  $$insert into public.profiles (user_id, display_name) values ('11111111-1111-1111-1111-111111111111', 'Anon')$$,
  '42501', null, 'anon cannot insert profiles'
);
select throws_ok(
  $$delete from public.profiles$$,
  '42501', null, 'anon cannot delete profiles'
);

-- ---------------------------------------------------------------- A7: the owner
set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select results_eq(
  $$update public.profiles set display_name = 'Mahomes Fan', favorite_team_id = 'KC'
    where user_id = '11111111-1111-1111-1111-111111111111' returning display_name$$,
  array['Mahomes Fan'],
  'the owner updates their own display name and team'
);
select throws_ok(
  $$update public.profiles set user_id = '33333333-3333-3333-3333-333333333333'
    where user_id = '11111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'the owner cannot change user_id'
);
select throws_ok(
  $$update public.profiles set created_at = now() - interval '1 year'
    where user_id = '11111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'the owner cannot backdate created_at'
);
select throws_ok(
  $$insert into public.profiles (user_id, display_name) values ('11111111-1111-1111-1111-111111111111', 'Second')$$,
  '42501', null, 'the owner cannot insert a profile'
);
select throws_ok(
  $$delete from public.profiles where user_id = '11111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'the owner cannot delete their profile through the API'
);

-- ---------------------------------------------------------------- A7: another signed-in user
set local request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select results_eq(
  $$select display_name from public.profiles where user_id = '11111111-1111-1111-1111-111111111111'$$,
  array['Mahomes Fan'],
  'a signed-in user can read another user''s display name'
);
select is_empty(
  $$update public.profiles set display_name = 'Stolen'
    where user_id = '11111111-1111-1111-1111-111111111111' returning 1$$,
  'another user updates nothing on the owner''s row'
);
select results_eq(
  $$select display_name from public.profiles where user_id = '11111111-1111-1111-1111-111111111111'$$,
  array['Mahomes Fan'],
  'the owner''s row is intact after the denied update'
);

-- ---------------------------------------------------------------- data rules (as the owner)
set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select throws_ok(
  $$update public.profiles set display_name = ' padded ' where user_id = '11111111-1111-1111-1111-111111111111'$$,
  '23514', null, 'display names must be trimmed'
);
select throws_ok(
  $$update public.profiles set display_name = 'x' where user_id = '11111111-1111-1111-1111-111111111111'$$,
  '23514', null, 'display names need at least 2 characters'
);
select throws_ok(
  $$update public.profiles set display_name = repeat('x', 31) where user_id = '11111111-1111-1111-1111-111111111111'$$,
  '23514', null, 'display names allow at most 30 characters'
);
select throws_ok(
  $$update public.profiles set display_name = 'Fan' || chr(7) || 'Name' where user_id = '11111111-1111-1111-1111-111111111111'$$,
  '23514', null, 'display names cannot contain control characters'
);
select throws_ok(
  $$update public.profiles set favorite_team_id = 'ZZZ' where user_id = '11111111-1111-1111-1111-111111111111'$$,
  '23503', null, 'the favourite team must be a real team'
);

-- ---------------------------------------------------------------- cascade
reset role;
delete from auth.users where id = '22222222-2222-2222-2222-222222222222';
select is_empty(
  $$select 1 from public.profiles where user_id = '22222222-2222-2222-2222-222222222222'$$,
  'deleting the auth user deletes their profile'
);

select * from finish();
rollback;
