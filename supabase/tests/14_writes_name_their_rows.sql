-- Every UPDATE and DELETE inside a function names the rows it touches.
--
-- Supabase loads the `safeupdate` extension for every request that comes through the API
-- (`session_preload_libraries` on the authenticator role), and it refuses an UPDATE or DELETE with
-- no WHERE clause, even inside a trigger or a security definer function. These tests run as the
-- database owner, which does not have it, so a function that writes a whole table passes here and
-- fails for every organizer. That happened: recompute_ratings() emptied rating_history with a bare
-- DELETE, so correcting a final result through the app failed. The real path is tested in
-- supabase/functions/tests/ratings-through-the-api.test.ts; this file catches the next one early.
--
-- A statement that means every row says so with `where true`.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- Every UPDATE or DELETE statement in a function in public that has no WHERE. Comments and quoted
-- strings are taken out first, so `tg_op = 'UPDATE'` is not mistaken for a statement, and
-- `on conflict ... do update` is left alone.
create temporary view writes_without_where as
select p.proname::text as function_name,
       regexp_replace(btrim(s.stmt), '\s+', ' ', 'g') as statement
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  cross join lateral regexp_split_to_table(
    regexp_replace(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '''[^'']*''', '', 'g'),
    ';'
  ) as s(stmt)
 where n.nspname = 'public'
   and s.stmt ~* '\m(update|delete\s+from)\s+[a-z_.]+'
   and s.stmt !~* '\mdo\s+update\M'
   and s.stmt !~* '\mwhere\M';

-- The check itself finds what it is meant to find.
create function public.tests_bare_delete() returns void language plpgsql as $$
begin
  delete from public.rating_history;
end $$;
create function public.tests_named_delete() returns void language plpgsql as $$
begin
  -- delete from public.rating_history;  (a comment, not a statement)
  if tg_op = 'UPDATE' then null; end if;
  delete from public.rating_history where true;
end $$;
select is(
  (select array_agg(function_name order by function_name) from writes_without_where where function_name like 'tests\_%'),
  array['tests_bare_delete'],
  'the check finds a bare DELETE and passes one that says where true'
);
drop function public.tests_bare_delete();
drop function public.tests_named_delete();

select is(
  (select coalesce(array_agg(function_name || ': ' || statement order by function_name), '{}') from writes_without_where),
  '{}'::text[],
  'no function in public updates or deletes without a WHERE clause'
);

select * from finish();
rollback;
