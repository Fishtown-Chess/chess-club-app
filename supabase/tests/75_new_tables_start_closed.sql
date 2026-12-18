-- New tables start closed: a table or
-- sequence the database owner makes in public gives anon and authenticated nothing until something
-- grants it; the service role still gets its usual privileges; and no table in public gives anon
-- anything, nor either API role TRUNCATE, which row-level security does not stop.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- As a migration or the dashboard would: the owner makes a table, with a sequence behind it.
create table public.made_after_the_change (id serial primary key, note text);

select is(
  (select coalesce(string_agg(grantee || ':' || privilege_type, ', '), 'none')
     from information_schema.role_table_grants
    where table_schema = 'public' and table_name = 'made_after_the_change' and grantee in ('anon', 'authenticated')),
  'none',
  'a new table gives anon and authenticated no privilege'
);
select ok(
  not has_sequence_privilege('anon', 'public.made_after_the_change_id_seq', 'USAGE')
    and not has_sequence_privilege('authenticated', 'public.made_after_the_change_id_seq', 'USAGE'),
  'nor its sequence'
);
select ok(has_table_privilege('service_role', 'public.made_after_the_change', 'SELECT'), 'the service role still reads it, as the edge functions need');

select tests.login_as('a0000000-0000-4000-8000-000000000003');
select throws_ok($$ select count(*) from public.made_after_the_change $$, '42501', null, 'so a signed-in member cannot read it');
select tests.login_anon();
select throws_ok($$ insert into public.made_after_the_change (note) values ('x') $$, '42501', null, 'and a visitor cannot write to it');
select tests.logout();

-- Every table there is, whoever made it.
select is(
  (select coalesce(string_agg(distinct table_name, ', '), 'none')
     from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'anon'),
  'none',
  'no table in public gives anon any privilege'
);
select is(
  (select coalesce(string_agg(distinct table_name, ', '), 'none')
     from information_schema.role_table_grants
    where table_schema = 'public' and grantee in ('anon', 'authenticated') and privilege_type = 'TRUNCATE'),
  'none',
  'and none gives an API role TRUNCATE'
);

select * from finish();
rollback;
