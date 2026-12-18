-- Players agree to how we play and the terms of use: the version they agreed
-- to and when, on the profile, set only by the player's own save, required on their first, and
-- readable by nobody but them.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- The record as the database owner reads it: the version and whether a time is there.
create or replace function tests.record_of(p_id uuid)
returns text language sql as $$
  select coalesce(p.terms_version::text, 'none') || ' at ' || coalesce(p.terms_agreed_at::text, 'no time')
    from public.profiles p where p.id = p_id;
$$;

-- Ana and Bo are new players who have not saved their profile yet; Cy too, for later. Olu organizes.
select tests.create_user('35000000-0000-4000-8000-000000000001', 'Ana');
select tests.create_user('35000000-0000-4000-8000-000000000002', 'Bo');
select tests.create_user('35000000-0000-4000-8000-000000000003', 'Cy');
select tests.create_user('35000000-0000-4000-8000-000000000011', 'Olu', 'organizer');

-- The columns and the version ------------------------------------------------------------------

select has_column('public', 'profiles', 'terms_version', 'profiles has a terms_version column');
select col_type_is('public', 'profiles', 'terms_version', 'integer', 'terms_version is a whole number');
select col_is_null('public', 'profiles', 'terms_version', 'terms_version is null until the player agrees');
select has_column('public', 'profiles', 'terms_agreed_at', 'profiles has a terms_agreed_at column');
select col_type_is('public', 'profiles', 'terms_agreed_at', 'timestamp with time zone', 'terms_agreed_at is a timestamp');
-- Which number it is, the web app's tests compare with TERMS_VERSION (apps/web/src/terms/terms.test.ts).
select ok(public.terms_version() >= 1, 'the version asked for now is a whole number from 1');
select is(tests.record_of('35000000-0000-4000-8000-000000000001'), 'none at no time', 'a new account has agreed to nothing');
-- What the seed's players have agreed to is not checked here: on a database brought up to date
-- from before this migration, as production is, they have agreed to nothing, as every player from
-- before has. The browser tests check the seed (sign-in.e2e.ts and terms.e2e.ts).

-- From here the version is 1, whatever it is in the migrations, so the numbers below read plainly.
-- It goes up to 2 near the end, as a later migration would raise it. Both roll back with the rest.
create or replace function public.terms_version()
returns integer
language sql
stable
set search_path = ''
as $$
  select 1;
$$;
select throws_ok(
  $$ update public.profiles set terms_version = 1 where id = '35000000-0000-4000-8000-000000000003' $$,
  '23514', null,
  'the version and the time go together'
);

-- Who can read and run what ---------------------------------------------------------------------

select ok(not has_column_privilege('authenticated', 'public.profiles', 'terms_version', 'select'), 'no member reads terms_version directly');
select ok(not has_column_privilege('authenticated', 'public.profiles', 'terms_agreed_at', 'select'), 'nor terms_agreed_at');
select ok(not has_column_privilege('anon', 'public.profiles', 'terms_version', 'select'), 'nor does an anonymous visitor');
select ok(has_column_privilege('authenticated', 'public.profiles', 'display_name', 'select'), 'a member still reads names');
select ok(has_column_privilege('authenticated', 'public.profiles', 'confirmed_at', 'select'), 'and confirmed_at, which the app reads');
select ok(has_column_privilege('authenticated', 'public.profiles', 'terms_version', 'update'), 'a player can still save their own agreement');
select is(
  (select count(*)::integer from information_schema.column_privileges
    where table_schema = 'public' and table_name = 'profiles' and column_name like 'terms_%' and grantee = 'anon'),
  0,
  'nothing on either column is granted to anon'
);
select ok(not has_function_privilege('anon', 'public.terms_version()', 'EXECUTE'), 'anon cannot run terms_version()');
select ok(not has_function_privilege('anon', 'public.my_terms_agreement()', 'EXECUTE'), 'anon cannot run my_terms_agreement()');
select ok(has_function_privilege('authenticated', 'public.my_terms_agreement()', 'EXECUTE'), 'a member can run my_terms_agreement()');
select ok(
  not has_function_privilege('anon', 'public.profiles_keep_terms_agreement()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.profiles_keep_terms_agreement()', 'EXECUTE'),
  'no API role can run the trigger function'
);
select is(
  (select prosecdef from pg_proc where oid = 'public.my_terms_agreement()'::regprocedure),
  true,
  'my_terms_agreement() reads the columns as definer, for the caller alone'
);

-- The first save -------------------------------------------------------------------------------

select tests.login_as('35000000-0000-4000-8000-000000000001');
select throws_ok(
  $$ update public.profiles set display_name = 'Ana B' where id = '35000000-0000-4000-8000-000000000001' $$,
  'FST01', null,
  'a player''s first save of their profile without agreeing is refused'
);
select throws_ok(
  $$ update public.profiles set display_name = display_name where id = '35000000-0000-4000-8000-000000000001' $$,
  'FST01', null,
  'even a first save that changes nothing'
);
select throws_ok(
  $$ update public.profiles set display_name = 'Ana B', terms_version = 2 where id = '35000000-0000-4000-8000-000000000001' $$,
  'FST01', null,
  'and one that agrees to a version nobody is asked for'
);
select tests.logout();
select is(
  (select display_name || ', ' || coalesce(confirmed_at::text, 'not confirmed') from public.profiles where id = '35000000-0000-4000-8000-000000000001'),
  'Ana, not confirmed',
  'a refused first save changes nothing: not the name, and the profile is not confirmed'
);

select tests.login_as('35000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ update public.profiles set display_name = 'Ana B', terms_version = 1, terms_agreed_at = '2001-01-01T00:00:00Z'
      where id = '35000000-0000-4000-8000-000000000001' $$,
  'a first save that agrees to the version asked for now goes through'
);
select results_eq(
  $$ select version, agreed_at from public.my_terms_agreement() $$,
  $$ values (1, now()) $$,
  'the player reads what they agreed to, and when: the time of the save, not a time they sent'
);
select tests.logout();
select is(
  (select display_name || ', ' || (confirmed_at = now())::text from public.profiles where id = '35000000-0000-4000-8000-000000000001'),
  'Ana B, true',
  'the name is saved and the profile confirmed in the same save'
);

-- Only the player reads their own ----------------------------------------------------------------

select tests.login_as('35000000-0000-4000-8000-000000000002');
select results_eq(
  $$ select version, agreed_at from public.my_terms_agreement() $$,
  $$ values (null::integer, null::timestamptz) $$,
  'another player asking gets their own record, with nothing agreed, and never Ana''s'
);
select throws_ok(
  $$ select terms_version from public.profiles where id = '35000000-0000-4000-8000-000000000001' $$,
  '42501', null,
  'another player cannot read Ana''s version'
);
select throws_ok(
  $$ select terms_agreed_at from public.profiles where id = '35000000-0000-4000-8000-000000000001' $$,
  '42501', null,
  'or when she agreed'
);
select throws_ok(
  $$ select * from public.profiles where id = '35000000-0000-4000-8000-000000000001' $$,
  '42501', null,
  'not even by asking for every column'
);
select is(
  (select display_name from public.profiles where id = '35000000-0000-4000-8000-000000000001'),
  'Ana B',
  'while her name reads as before'
);
-- Row-level security already keeps a player out of someone else's row.
update public.profiles set terms_version = 1 where id = '35000000-0000-4000-8000-000000000003';
select tests.login_as('35000000-0000-4000-8000-000000000001');
select throws_ok(
  $$ select terms_version from public.profiles where id = '35000000-0000-4000-8000-000000000001' $$,
  '42501', null,
  'the player reads their own through my_terms_agreement(), not the column'
);
select tests.logout();
select is(tests.record_of('35000000-0000-4000-8000-000000000003'), 'none at no time', 'a player cannot agree for someone else');

select tests.login_anon();
select throws_ok($$ select terms_version from public.profiles $$, '42501', null, 'an anonymous visitor reads nobody''s record');
select throws_ok($$ select * from public.my_terms_agreement() $$, '42501', null, 'and cannot ask for one');
select throws_ok(
  $$ update public.profiles set terms_version = 1 where id = '35000000-0000-4000-8000-000000000002' $$,
  '42501', null,
  'or write one'
);
select tests.logout();
select is_empty($$ select * from public.my_terms_agreement() $$, 'with nobody signed in, my_terms_agreement() has no row');

-- Nobody changes the record for the player -----------------------------------------------------

-- An older time, so a change to it shows.
update public.profiles set terms_agreed_at = '2026-11-01T12:00:00Z' where id = '35000000-0000-4000-8000-000000000001';

select tests.login_as('35000000-0000-4000-8000-000000000011');
select lives_ok(
  $$ update public.profiles set display_name = 'Ana Bell' where id = '35000000-0000-4000-8000-000000000001' $$,
  'an organizer still corrects a player''s name'
);
select throws_ok(
  $$ update public.profiles set terms_version = null, terms_agreed_at = null where id = '35000000-0000-4000-8000-000000000001' $$,
  '42501', null,
  'an organizer cannot take a player''s agreement away'
);
select throws_ok(
  $$ update public.profiles set terms_agreed_at = now() where id = '35000000-0000-4000-8000-000000000001' $$,
  '42501', null,
  'or move its time'
);
select throws_ok(
  $$ update public.profiles set terms_version = 1, terms_agreed_at = now() where id = '35000000-0000-4000-8000-000000000002' $$,
  '42501', null,
  'or agree for a player who has not'
);
select tests.logout();
select is(tests.record_of('35000000-0000-4000-8000-000000000001'), '1 at 2026-11-01 12:00:00+00', 'Ana''s record is as she left it');
select is(tests.record_of('35000000-0000-4000-8000-000000000002'), 'none at no time', 'and Bo has still agreed to nothing');

select tests.login_as('35000000-0000-4000-8000-000000000001');
select throws_ok(
  $$ update public.profiles set terms_version = null where id = '35000000-0000-4000-8000-000000000001' $$,
  'FST01', null,
  'a player cannot take their agreement back'
);
select throws_ok(
  $$ update public.profiles set terms_version = 2 where id = '35000000-0000-4000-8000-000000000001' $$,
  'FST01', null,
  'or agree to a version nobody is asked for'
);
update public.profiles set terms_agreed_at = now() where id = '35000000-0000-4000-8000-000000000001';
update public.profiles set display_name = 'Ana Bell', terms_version = 1 where id = '35000000-0000-4000-8000-000000000001';
select tests.logout();
select is(
  tests.record_of('35000000-0000-4000-8000-000000000001'),
  '1 at 2026-11-01 12:00:00+00',
  'sending a time, or the same version again, does not move when they agreed'
);

-- A self-inserted profile has agreed to nothing.
select tests.create_user('35000000-0000-4000-8000-000000000004', 'Ira');
delete from public.profiles where id = '35000000-0000-4000-8000-000000000004';
select tests.login_as('35000000-0000-4000-8000-000000000004');
insert into public.profiles (id, display_name, terms_version, terms_agreed_at)
values ('35000000-0000-4000-8000-000000000004', 'Ira', 1, '2001-01-01T00:00:00Z');
select tests.logout();
select is(tests.record_of('35000000-0000-4000-8000-000000000004'), 'none at no time', 'a profile a player inserts for themselves is never born agreed');

-- The service role and the database owner may set it, as the seed does.
select tests.login_service_role();
update public.profiles set terms_version = 1, terms_agreed_at = '2026-11-02T12:00:00Z' where id = '35000000-0000-4000-8000-000000000004';
select tests.logout();
select is(tests.record_of('35000000-0000-4000-8000-000000000004'), '1 at 2026-11-02 12:00:00+00', 'the service role can set it');

-- When the version goes up ----------------------------------------------------------------------

-- As a later migration would. Rolled back with the rest.
create or replace function public.terms_version()
returns integer
language sql
stable
set search_path = ''
as $$
  select 2;
$$;

select tests.login_as('35000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ update public.profiles set display_name = 'Ana B' where id = '35000000-0000-4000-8000-000000000001' $$,
  'a player who agreed to the old version can still save their profile: asking again is the app''s'
);
select results_eq(
  $$ select version from public.my_terms_agreement() $$,
  $$ values (1) $$,
  'and the app can see their agreement is older than the version asked for now'
);
select lives_ok(
  $$ update public.profiles set terms_version = 2 where id = '35000000-0000-4000-8000-000000000001' $$,
  'agreeing to the new version goes through'
);
select results_eq(
  $$ select version, agreed_at from public.my_terms_agreement() $$,
  $$ values (2, now()) $$,
  'and it is kept, with the time they agreed again'
);
select throws_ok(
  $$ update public.profiles set terms_version = 1 where id = '35000000-0000-4000-8000-000000000001' $$,
  'FST01', null,
  'nobody goes back to the old version'
);

select tests.login_as('35000000-0000-4000-8000-000000000002');
select throws_ok(
  $$ update public.profiles set display_name = 'Bo C', terms_version = 1 where id = '35000000-0000-4000-8000-000000000002' $$,
  'FST01', null,
  'a new player''s first save agreeing to the old version, from a page opened before the change, is refused'
);
select lives_ok(
  $$ update public.profiles set display_name = 'Bo C', terms_version = 2 where id = '35000000-0000-4000-8000-000000000002' $$,
  'and agreeing to the new one goes through'
);
select tests.logout();
select is(tests.record_of('35000000-0000-4000-8000-000000000002'), '2 at ' || now()::text, 'Bo agreed to version 2, at the time of his save');

select * from finish();
rollback;
