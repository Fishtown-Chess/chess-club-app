-- Who reads members' data.
--
-- A new account, one that has never checked in to a night, reads its own rows and the nights, and
-- nothing about another member: no name, rating, sign-up, check-in, game, result or standing. A
-- night's numbers it does read (night_counts(), night_spaces()), with who is waiting hidden but its
-- own place in the line kept. Its first check-in opens all of it, at once and for good, whoever
-- makes it, and a check-in taken back later does not close it again. An organizer sees members
-- without one. A banned login reads its own profile and that it is banned, and nothing about anyone
-- else, until the ban ends or is lifted. Nobody reads or writes first_checkins through the API.
--
-- Every night, season and player here is this file's own.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_suffix text)
returns uuid language sql immutable as $$ select ('86000000-0000-4000-8000-' || lpad(encode(convert_to(p_suffix, 'UTF8'), 'hex'), 12, '0'))::uuid $$;

-- How many rows of a table about someone else the caller reads.
create or replace function tests.others(p_table text, p_column text default 'user_id')
returns bigint language plpgsql as $$
declare v bigint;
begin
  execute format('select count(*) from public.%I where %I <> (select auth.uid()) and %I::text like ''86000000-%%''', p_table, p_column, p_column) into v;
  return v;
end $$;

-- Ana and Bo are members; Nia is a new account; Olu organizes; Mo is an admin; Zed will be banned.
select tests.create_user(tests.id('1'), 'Ana Member');
select tests.create_user(tests.id('2'), 'Bo Member');
select tests.create_user(tests.id('3'), 'Nia New');
select tests.create_user(tests.id('4'), 'Zed Banned');
select tests.create_user(tests.id('5'), 'Pat Waiting');
select tests.create_user(tests.id('o1'), 'Olu Organizer', 'organizer');
select tests.create_user(tests.id('a1'), 'Mo Admin', 'admin');
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '86000000-%';
update public.profiles set external_rating = 1500, external_rating_source = 'uscf' where id = tests.id('1');
select tests.never_checked_in(tests.id('3'));
select tests.never_checked_in(tests.id('o1'));

-- A season with a table, a closed night with a game and a result, and an open night with one space.
insert into public.seasons (id, name, starts_on, ends_on) values (tests.id('s1'), 'Season 86', current_date - 30, current_date + 30);
insert into public.season_standings (season_id, user_id, points, nights_played)
values (tests.id('s1'), tests.id('1'), 3, 1), (tests.id('s1'), tests.id('2'), 1, 1);
insert into public.events (id, season_id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
values (tests.id('e0'), tests.id('s1'), 'Last week 86', 'swiss', 'closed', now() - interval '7 days', now() - interval '7 days', now() - interval '6 days');
insert into public.rounds (id, event_id, number, status) values (tests.id('r0'), tests.id('e0'), 1, 'complete');
insert into public.games (id, round_id, board, white_id, black_id, result, result_status)
values (tests.id('g0'), tests.id('r0'), 1, tests.id('1'), tests.id('2'), '1-0', 'final');
insert into public.event_results (event_id, user_id, section, place, games_played, game_points, season_points)
values (tests.id('e0'), tests.id('1'), 1, 1, 1, 1, 3), (tests.id('e0'), tests.id('2'), 1, 2, 1, 0, 1);
insert into public.events (id, season_id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings, spaces)
values (tests.id('e1'), tests.id('s1'), 'Tonight 86', 'swiss', 'open', now() + interval '20 minutes', now() - interval '10 minutes', now() + interval '80 minutes', '{"rounds": 4}', 2);
insert into public.event_signups (event_id, user_id) values (tests.id('e1'), tests.id('1'));
insert into public.event_signups (event_id, user_id) values (tests.id('e1'), tests.id('2'));
insert into public.event_signups (event_id, user_id) values (tests.id('e1'), tests.id('5'));
insert into public.event_signups (event_id, user_id) values (tests.id('e1'), tests.id('3'));
-- Pat signed up a minute before Nia, so he is ahead of her in the line.
update public.event_signups set created_at = created_at - interval '1 minute' where event_id = tests.id('e1') and user_id = tests.id('5');
insert into public.event_checkins (event_id, user_id) values (tests.id('e1'), tests.id('1'));

-- What was added -------------------------------------------------------------------------------------------

select has_table('public', 'first_checkins', 'first check-ins have a table');
select ok((select relrowsecurity from pg_class where oid = 'public.first_checkins'::regclass), 'with row-level security on');
select ok(
  not has_table_privilege('anon', 'public.first_checkins', 'SELECT')
  and not has_table_privilege('authenticated', 'public.first_checkins', 'SELECT')
  and not has_table_privilege('authenticated', 'public.first_checkins', 'INSERT')
  and not has_table_privilege('authenticated', 'public.first_checkins', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.first_checkins', 'DELETE'),
  'and nothing granted to an API role');
select tests.login_as_browser(tests.id('3'));
select throws_ok($$ select * from public.first_checkins $$, '42501', null, 'a player cannot read it');
select throws_ok($$ insert into public.first_checkins (user_id) values (tests.id('3')) $$, '42501', null, 'or write themselves into it');
select tests.logout();
select ok(
  not has_function_privilege('anon', 'public.sees_members()', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.sees_members()', 'EXECUTE'),
  'sees_members() is a signed-in login''s to ask, not a visitor''s');
select ok(
  not has_function_privilege('anon', 'public.night_counts(uuid)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.night_counts(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.night_spaces(uuid)', 'EXECUTE'),
  'a night''s numbers are a signed-in login''s too');
select ok(
  not has_function_privilege('anon', 'public.event_checkins_note_the_first()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.event_checkins_note_the_first()', 'EXECUTE'),
  'nobody calls the trigger''s function through the API');

-- Who sees members -----------------------------------------------------------------------------------------

select tests.login_as_browser(tests.id('1'));
select ok(public.sees_members(), 'Ana, who has checked in, sees members');
select tests.login_as_browser(tests.id('3'));
select ok(not public.sees_members(), 'Nia, a new account, does not');
select tests.login_as_browser(tests.id('o1'));
select ok(public.sees_members(), 'Olu, an organizer who has never checked in, does');
select tests.logout();
select ok(not public.sees_members(), 'with nobody signed in, nobody does');

-- A new account ---------------------------------------------------------------------------------------------

select tests.login_as_browser(tests.id('3'));
select is((select count(*) from public.profiles where id::text like '86000000-%'), 1::bigint, 'Nia reads one profile: her own');
select is((select display_name from public.profiles where id::text like '86000000-%'), 'Nia New', 'and it is hers');
select is(tests.others('ratings'), 0::bigint, 'no other member''s rating');
select is(tests.others('rating_history'), 0::bigint, 'or how it moved');
select is(tests.others('event_signups'), 0::bigint, 'nobody else''s sign-up');
select is((select place::text from public.event_signups where event_id = tests.id('e1')), 'waiting', 'her own sign-up she reads: she is waiting');
select is(tests.others('event_checkins'), 0::bigint, 'nobody''s check-in');
select is(tests.others('event_results'), 0::bigint, 'nobody''s result');
select is(tests.others('season_standings'), 0::bigint, 'no row of the season''s table');
select is(tests.others('season_signups'), 0::bigint, 'nobody''s season sign-up');
select is(tests.others('league_organizers'), 0::bigint, 'not who runs a league');
select is((select count(*) from public.games where id = tests.id('g0')), 0::bigint, 'and no game between two other players');
select is((select count(*) from public.outside_rating(tests.id('1'))), 0::bigint, 'outside_rating() answers nothing about Ana');
select is((select public.rating_is_provisional(tests.id('1'))), null, 'nor does rating_is_provisional()');
select is((select count(*) from public.events where id in (tests.id('e0'), tests.id('e1'))), 2::bigint, 'the nights themselves she reads');
select is((select count(*) from public.seasons where id = tests.id('s1')), 1::bigint, 'and the season');
select results_eq(
  $$ select coming, here, waiting from public.night_counts(tests.id('e1')) $$,
  $$ values (2, 1, 2) $$,
  'night_counts() tells her two are coming, one is here and two wait, as numbers');
select results_eq(
  $$ select spaces, taken, waiting, waitlist from public.night_spaces(tests.id('e1')) $$,
  $$ values (2, 2, 2, array[null, tests.id('3')]::uuid[]) $$,
  'night_spaces() counts everyone, and shows her the line with only herself named: second of two');

-- A member reads as before ---------------------------------------------------------------------------------

select tests.login_as_browser(tests.id('2'));
select is((select count(*) from public.profiles where id::text like '86000000-%'), 7::bigint, 'Bo, a member, reads every profile');
select is(tests.others('event_signups'), 3::bigint, 'everyone''s sign-up');
select is(tests.others('season_standings'), 1::bigint, 'the season''s table');
select is((select rating from public.outside_rating(tests.id('1'))), 1500, 'Ana''s outside rating');
select results_eq(
  $$ select waitlist from public.night_spaces(tests.id('e1')) $$,
  $$ values (array[tests.id('5'), tests.id('3')]) $$,
  'and who is waiting, by name');

-- The first check-in opens it ----------------------------------------------------------------------------------

-- Through the functions, as an organizer's check-in for a player is written (pgTAP 95).
select tests.login_as(tests.id('o1'));
select lives_ok($$ insert into public.event_checkins (event_id, user_id) values (tests.id('e1'), tests.id('3')) $$,
  'the organizer checks Nia in at the door');
select tests.login_as_browser(tests.id('3'));
select ok(public.sees_members(), 'and from that moment she sees members');
select is((select count(*) from public.profiles where id::text like '86000000-%'), 7::bigint, 'every profile');
select is(tests.others('event_signups'), 3::bigint, 'who is coming');
select is((select count(*) from public.games where id = tests.id('g0')), 1::bigint, 'and last week''s game');
select tests.login_as(tests.id('o1'));
delete from public.event_checkins where event_id = tests.id('e1') and user_id = tests.id('3');
select tests.login_as_browser(tests.id('3'));
select ok(public.sees_members(), 'marked as left again, she still sees members: the first check-in is kept');
select tests.logout();
select is((select count(*) from public.first_checkins where user_id = tests.id('3')), 1::bigint, 'it is noted once');

-- A banned login ---------------------------------------------------------------------------------------------

select tests.login_as_browser(tests.id('4'));
select is((select count(*) from public.profiles where id::text like '86000000-%'), 7::bigint, 'Zed, a member, reads every profile before his ban');
select tests.login_as(tests.id('a1'));
select lives_ok($$ insert into public.player_bans (player_id, reason, ends_at) values (tests.id('4'), 'No', now() + interval '30 days') $$,
  'an admin bans him');
select tests.login_as_browser(tests.id('4'));
select ok(not public.sees_members(), 'banned, he does not see members');
select is((select count(*) from public.profiles where id::text like '86000000-%'), 1::bigint, 'he reads his own profile and no other');
select is(tests.others('event_signups'), 0::bigint, 'nobody''s sign-up');
select is(tests.others('event_checkins'), 0::bigint, 'nobody''s check-in');
select is(tests.others('ratings'), 0::bigint, 'nobody''s rating');
select is(tests.others('season_standings'), 0::bigint, 'no row of the table');
select is((select count(*) from public.games where id = tests.id('g0')), 0::bigint, 'and no game');
select is((select count(*) from public.my_ban()), 1::bigint, 'that he is banned, and until when, he still reads');
select tests.login_as(tests.id('a1'));
update public.player_bans set lifted_at = now() where player_id = tests.id('4');
select tests.login_as_browser(tests.id('4'));
select ok(public.sees_members(), 'the ban lifted, he sees members again');
select is((select count(*) from public.profiles where id::text like '86000000-%'), 7::bigint, 'with nothing to undo');

-- What a game's players wrote about it -------------------------------------------------------------------------

select tests.logout();
insert into public.rounds (id, event_id, number, status) values (tests.id('r1'), tests.id('e1'), 1, 'in_progress');
insert into public.games (id, round_id, board, white_id, black_id) values (tests.id('g1'), tests.id('r1'), 1, tests.id('1'), tests.id('4'));
insert into public.result_submissions (game_id, submitted_by, result) values (tests.id('g1'), tests.id('1'), '1-0');
select tests.login_as_browser(tests.id('4'));
select is((select count(*) from public.result_submissions where game_id = tests.id('g1')), 1::bigint, 'a game''s player reads his opponent''s report');
select tests.login_as(tests.id('a1'));
insert into public.player_bans (player_id, reason) values (tests.id('4'), 'Again');
select tests.login_as_browser(tests.id('4'));
select is((select count(*) from public.result_submissions where game_id = tests.id('g1')), 0::bigint, 'and banned, he does not');

select * from finish();
rollback;
