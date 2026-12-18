-- Every security definer function in public sets its own search_path.
--
-- A security definer function runs with its owner's rights. Without `set search_path` it looks
-- names up on the caller's search_path, so a caller who can create a table or function that
-- shadows one it uses could have it run their code as the owner. Every one sets
-- `search_path = ''` today and names everything with its schema; this catches the next one.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- Every security definer function in public with no search_path of its own.
create temporary view definers_without_search_path as
select p.proname::text as function_name
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.prosecdef
   and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) as c(setting) where c.setting like 'search_path=%');

-- The check itself finds what it is meant to find.
create function public.tests_definer_without() returns void language sql security definer as $$ select $$;
create function public.tests_definer_with() returns void language sql security definer set search_path = '' as $$ select $$;
create function public.tests_invoker() returns void language sql as $$ select $$;
select is(
  (select array_agg(function_name order by function_name) from definers_without_search_path where function_name like 'tests\_%'),
  array['tests_definer_without'],
  'the check finds a security definer function with no search_path, and passes one that sets it and one that is not a definer'
);
drop function public.tests_definer_without();
drop function public.tests_definer_with();
drop function public.tests_invoker();

select ok(
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef) > 0,
  'there are security definer functions in public to check'
);
select is(
  (select coalesce(array_agg(function_name order by function_name), '{}') from definers_without_search_path),
  '{}'::text[],
  'every security definer function in public sets search_path'
);

select * from finish();
rollback;
