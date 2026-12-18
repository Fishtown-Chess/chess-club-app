-- The first-check-in gate has a switch.
--
-- club_settings holds one row and one switch. On, a new account reads nothing about another member
-- until its first check-in. Off, every signed-in login that is not banned
-- reads what members read. Production starts with it off; the seed turns it on, so this stack and
-- every other test see the gate as it was built. A ban still closes everything either way.
-- Nobody reads or writes the switch through the API: an admin turns it with one
-- statement (docs/runbook.md).
--
-- Every player here is this file's own.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_suffix text)
returns uuid language sql immutable as $$ select ('88000000-0000-4000-8000-' || lpad(encode(convert_to(p_suffix, 'UTF8'), 'hex'), 12, '0'))::uuid $$;

-- Ana is a member; Nia is a new account; Olu organizes and has never checked in; Zed is banned.
select tests.create_user(tests.id('1'), 'Ana Member');
select tests.create_user(tests.id('3'), 'Nia New');
select tests.create_user(tests.id('4'), 'Zed Banned');
select tests.create_user(tests.id('o1'), 'Olu Organizer', 'organizer');
select tests.create_user(tests.id('a1'), 'Mo Admin', 'admin');
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '88000000-%';
select tests.never_checked_in(tests.id('3'));
select tests.never_checked_in(tests.id('o1'));
select tests.login_as(tests.id('a1'));
insert into public.player_bans (player_id, reason) values (tests.id('4'), 'For the test.');
select tests.logout();

-- What was added -------------------------------------------------------------------------------------------

select has_table('public', 'club_settings', 'the club''s settings have a table');
select ok((select relrowsecurity from pg_class where oid = 'public.club_settings'::regclass), 'with row-level security on');
select ok(
  not has_table_privilege('anon', 'public.club_settings', 'SELECT')
  and not has_table_privilege('authenticated', 'public.club_settings', 'SELECT')
  and not has_table_privilege('authenticated', 'public.club_settings', 'INSERT')
  and not has_table_privilege('authenticated', 'public.club_settings', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.club_settings', 'DELETE'),
  'and nothing granted to an API role');
select is((select count(*) from public.club_settings), 1::bigint, 'it holds one row');
select throws_ok($$ insert into public.club_settings (first_checkin_gate) values (false) $$, '23505', null, 'and never a second');
select is((select column_default from information_schema.columns where table_schema = 'public' and table_name = 'club_settings' and column_name = 'first_checkin_gate'),
  'false', 'the gate is off unless someone turns it on: production runs no seed');
select ok((select first_checkin_gate from public.club_settings), 'the seed turns it on, so every other test sees the gate as built');

select tests.login_as_browser(tests.id('3'));
select throws_ok($$ select * from public.club_settings $$, '42501', null, 'a player cannot read the switch');
select throws_ok($$ update public.club_settings set first_checkin_gate = false where true $$, '42501', null, 'or turn it');
select tests.login_as_browser(tests.id('a1'));
select throws_ok($$ update public.club_settings set first_checkin_gate = false where true $$, '42501', null, 'and neither can an admin through the API');
select tests.logout();

-- On ----------------------------------------------------------------------------------------

select tests.login_as_browser(tests.id('3'));
select ok(not public.sees_members(), 'on: Nia, a new account, does not see members');
select is((select count(*) from public.profiles where id <> (select auth.uid()) and id::text like '88000000-%'), 0::bigint, 'and reads nobody else''s profile');
select tests.login_as_browser(tests.id('1'));
select ok(public.sees_members(), 'on: Ana, who has checked in, does');
select tests.logout();

-- Off: everyone signed in, as before ---------------------------------------------------------------------

update public.club_settings set first_checkin_gate = false where true;

select tests.login_as_browser(tests.id('3'));
select ok(public.sees_members(), 'off: Nia sees members without a check-in');
select is((select count(*) from public.profiles where id <> (select auth.uid()) and id::text like '88000000-%'), 4::bigint, 'and reads the others'' profiles');
select tests.login_as_browser(tests.id('1'));
select ok(public.sees_members(), 'off: Ana still does');
select tests.login_as_browser(tests.id('o1'));
select ok(public.sees_members(), 'off: and Olu, an organizer');
select tests.login_as_browser(tests.id('4'));
select ok(not public.sees_members(), 'off: Zed, banned, still sees nobody');
select tests.logout();
select ok(not public.sees_members(), 'off: with nobody signed in, nobody does');

-- And on again ------------------------------------------------------------------------------------------

update public.club_settings set first_checkin_gate = true where true;
select tests.login_as_browser(tests.id('3'));
select ok(not public.sees_members(), 'on again: Nia does not see members');
select tests.logout();

select * from finish();
rollback;
