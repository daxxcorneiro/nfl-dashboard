-- Asserts the access rules in docs/security.md against a freshly migrated database.
-- Fails (non-zero exit with ON_ERROR_STOP) on the first broken rule.
-- Local: docker exec -i supabase_db_nfl-dashboard psql -U postgres -d postgres -v ON_ERROR_STOP=1 < .github/scripts/check-db-privileges.sql
-- Becomes pgTAP tests when supabase/tests lands.
\set QUIET on
do $$
declare
  r record;
  bad text := '';
begin
  -- 1. RLS is on for every table in public.
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity loop
    bad := bad || format(E'\n  RLS disabled on public.%I', r.relname);
  end loop;

  -- 2. anon/authenticated hold nothing but SELECT on public tables.
  for r in select grantee, table_name, privilege_type from information_schema.role_table_grants
           where table_schema = 'public' and grantee in ('anon', 'authenticated')
             and privilege_type <> 'SELECT' loop
    bad := bad || format(E'\n  %s has %s on public.%I', r.grantee, r.privilege_type, r.table_name);
  end loop;

  -- 3. anon/authenticated cannot execute public functions unless a migration grants it on purpose.
  for r in select p.proname, ro.rolname from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           cross join (values ('anon'), ('authenticated')) as ro(rolname)
           where n.nspname = 'public' and has_function_privilege(ro.rolname, p.oid, 'EXECUTE') loop
    bad := bad || format(E'\n  %s can execute public.%I()', r.rolname, r.proname);
  end loop;

  -- 4. Future objects created by postgres are not auto-granted to the app roles.
  for r in select distinct d.defaclobjtype, a.grantee::regrole::text as grantee
           from pg_default_acl d
           join pg_namespace n on n.oid = d.defaclnamespace
           cross join lateral aclexplode(d.defaclacl) a
           where n.nspname = 'public' and d.defaclrole = 'postgres'::regrole
             and a.grantee in ('anon'::regrole, 'authenticated'::regrole) loop
    bad := bad || format(E'\n  default privileges still grant %s on new objects of type %s', r.grantee, r.defaclobjtype);
  end loop;

  if bad <> '' then
    raise exception 'Database access rules broken:%', bad;
  end if;
  raise notice 'Database access rules OK';
end
$$;

-- 5. Behaviour, not just catalog: anon reads, but every write is refused.
begin;
set local role anon;
do $$
begin
  perform 1 from public.teams limit 1;
  if not found then raise exception 'anon cannot read public.teams (seed missing or SELECT revoked)'; end if;
  begin
    update public.games set home_score = 99;
    raise exception 'anon could update public.games';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.teams (id, city, name, conference, division, primary_color, secondary_color)
      values ('ZZ', 'x', 'x', 'AFC', 'East', '#000000', '#000000');
    raise exception 'anon could insert into public.teams';
  exception when insufficient_privilege then null;
  end;
  raise notice 'anon writes refused';
end
$$;
rollback;
