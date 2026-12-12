-- 003_lock_admin_impls.sql
-- Fixes the admin function grant regression introduced by 001_schema.sql.
--
-- 001 granted EXECUTE to `authenticated` on every function whose name matched
-- `admin_%`. That pattern also matched the internal `admin_*_impl` functions,
-- which do not perform the admin check themselves. Any signed-up customer
-- could therefore call them directly through PostgREST:
--
--   POST /rest/v1/rpc/admin_update_book_impl
--
-- and edit/delete books and posts, overwrite site_settings, or set a book
-- price to 0 (the checkout RPC treats a 0 total as already paid).
--
-- This migration:
--   1. revokes EXECUTE on every admin_*_impl from PUBLIC, anon and authenticated
--   2. re-grants only the public admin wrappers (explicit allowlist)
--   3. fails the transaction if any impl is still executable by a normal user
--
-- The regenerated 001_schema.sql also adds require_admin() inside each impl as
-- defense in depth; this migration is the live-database fix for databases that
-- were built from the previous snapshot. It is idempotent.
--
-- Apply after 001_schema.sql (and 002_fix_guest_fulfillment.sql):
--   Supabase SQL editor or psql as the schema owner.
--
-- Verify afterwards:
--   select p.proname,
--          has_function_privilege('anon', p.oid, 'execute')          as anon,
--          has_function_privilege('authenticated', p.oid, 'execute') as authenticated
--     from pg_proc p
--     join pg_namespace n on n.oid = p.pronamespace
--    where n.nspname = 'public'
--      and p.proname like 'admin\_%\_impl' escape '\'
--    order by 1;
-- Every row must show anon = false and authenticated = false.

-- 1) Internal impls: remove every normal-user grant.
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname like 'admin\_%\_impl' escape '\'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.sig);
  end loop;
end $$;

-- 2) Public wrappers: explicit allowlist (never a name pattern).
do $$
declare
  r record;
  allowed text[] := array[
    'admin_create_book',
    'admin_create_post',
    'admin_delete_book',
    'admin_delete_post',
    'admin_update_book',
    'admin_update_post',
    'admin_upsert_setting'
  ];
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname = any(allowed)
  loop
    execute format('grant execute on function %s to authenticated', r.sig);
  end loop;
end $$;

-- 3) Assert the fix actually applied; otherwise roll the migration back.
do $$
declare
  v_leaked int;
begin
  select count(*)::int into v_leaked
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname like 'admin\_%\_impl' escape '\'
     and (has_function_privilege('anon', p.oid, 'execute')
       or has_function_privilege('authenticated', p.oid, 'execute'));

  if v_leaked > 0 then
    raise exception 'admin impl functions are still executable by normal users: %', v_leaked;
  end if;
end $$;
