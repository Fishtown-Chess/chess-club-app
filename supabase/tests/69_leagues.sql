-- Leagues: the club's own league and what the
-- migration filled in; who may read, add, change and delete a league and its list of organizers;
-- a season saved without a league while there is one, and not once there are two; a night in a
-- season is in its league, follows its season and is refused another; a casual night keeps its
-- league; a season with nights keeps its league; season names are a league's own; a season's
-- standings are its own whatever league the others are in; the audit log; and a removed account
-- comes off every list (remove_player()).
--
-- It does not assume empty tables beyond the club's league, which the migration makes: its people,
-- leagues, seasons and nights have ids and names of their own.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- Ids for this file's rows: tests.id('e001') is 69000000-0000-4000-8000-00000000e001.
create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('69000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

-- The club's league.
create or replace function tests.club()
returns uuid language sql stable as $$
  select id from public.leagues where slug = 'rookwood-chess-club';
$$;
grant execute on function tests.club() to anon, authenticated, service_role;

-- A draft night on the day given, in the season given, and in the league given or, with none, saved
-- without one, as the API saves a night that names no league.
create or replace function tests.insert_night(p_tail text, p_days integer, p_season uuid, p_league uuid default null)
returns void language plpgsql as $$
begin
  insert into public.events (id, name, status, season_id, starts_at, checkin_opens_at, checkin_closes_at)
  values (tests.id(p_tail), 'Night ' || p_tail, 'draft', p_season,
          now() + make_interval(days => p_days), now() + make_interval(days => p_days) - interval '1 hour',
          now() + make_interval(days => p_days) + interval '3 hours');
  if p_league is not null then
    update public.events set league_id = p_league where id = tests.id(p_tail);
  end if;
end $$;
grant execute on function tests.insert_night(text, integer, uuid, uuid) to anon, authenticated, service_role;

select tests.create_user(tests.id('11'), 'Org Sixtynine', 'organizer');
select tests.create_user(tests.id('12'), 'Adm Sixtynine', 'admin');
select tests.create_user(tests.id('13'), 'Pla Sixtynine');
select tests.create_user(tests.id('14'), 'Org Two Sixtynine', 'organizer');

-- 1. What the migration made ------------------------------------------------------------------------
select has_table('public', 'leagues', 'leagues exists');
select has_table('public', 'league_organizers', 'league_organizers exists');
select is((select count(*) from public.leagues), 1::bigint, 'one league to begin with');
select is((select name from public.leagues where id = tests.club()), 'Rookwood Chess Club', 'the club''s own, by its name');
select is(public.league_slug('Rookwood Chess Club'), 'rookwood-chess-club', 'its slug is made from the name');
select is(public.league_slug('  Kids'' League: Sundays!  '), 'kids-league-sundays', 'a slug joins the words with hyphens, and drops the rest');
select is(public.league_slug('!!!'), 'league', 'a name with no letter or digit gives "league"');
select col_not_null('public', 'seasons', 'league_id', 'every season is in a league');
select col_is_null('public', 'events', 'league_id', 'a night may be in none');
select col_default_is('public', 'seasons', 'league_id', 'only_league()', 'a season saved without a league is in only_league()');
select col_default_is('public', 'events', 'league_id', 'only_league()', 'and so is a night');
select is(public.only_league(), tests.club(), 'which is the club''s while it is the only one');
select ok(not has_function_privilege('anon', 'public.only_league()', 'EXECUTE'), 'an anonymous visitor cannot ask it');
select is((select count(*) from public.seasons where league_id is distinct from tests.club()), 0::bigint,
  'every season so far is the club''s');
select is((select count(*) from public.events where league_id is null), 0::bigint, 'and every night so far has a league');
select is(
  (select count(*) from public.events e join public.seasons s on s.id = e.season_id where e.league_id <> s.league_id),
  0::bigint, 'each its season''s');

-- 2. Nothing for anon ------------------------------------------------------------------------------
select tests.login_anon();
select throws_ok($$ select count(*) from public.leagues $$, '42501', null, 'an anonymous visitor reads no league');
select throws_ok($$ select count(*) from public.league_organizers $$, '42501', null, 'nor who organizes one');
select tests.logout();

-- 3. A season or night saved with no league, while there is one -------------------------------------
select tests.login_as(tests.id('11'));
select lives_ok($$ insert into public.seasons (id, name, starts_on, ends_on) values (tests.id('5a'), 'Sixty-nine spring', current_date - 10, current_date + 60) $$,
  'an organizer saves a season without naming a league');
select is((select league_id from public.seasons where id = tests.id('5a')), tests.club(), 'and it is in the only league');
select lives_ok($$ select tests.insert_night('e001', 1, null) $$, 'a night in no season saved without a league');
select is((select league_id from public.events where id = tests.id('e001')), tests.club(), 'is in the only league too');
select lives_ok($$ select tests.insert_night('e002', 2, tests.id('5a')) $$, 'a night in a season');
select is((select league_id from public.events where id = tests.id('e002')), tests.club(), 'is in the season''s league');
select tests.logout();

-- 4. Who may add, read and change a league ----------------------------------------------------------
select tests.login_as(tests.id('13'));
select is((select count(*) from public.leagues where id = tests.club()), 1::bigint, 'a player reads the leagues');
select throws_ok($$ insert into public.leagues (name) values ('A player''s league') $$, '42501', null, 'but cannot add one');
update public.leagues set description = 'A player was here.' where id = tests.club();
select tests.logout();
select is((select description from public.leagues where id = tests.club()), null, 'nor change one');

-- Only an admin adds a league (tests/77 has the rest).
select tests.login_as(tests.id('11'));
select throws_ok($$ insert into public.leagues (name) values ('An organizer''s league') $$, '42501', null, 'nor can an organizer');
select tests.logout();

select tests.login_as(tests.id('12'));
select lives_ok($$ insert into public.leagues (id, name, place, description) values (tests.id('1a'), 'Kids League', 'Rookwood', 'Saturday mornings.') $$,
  'an admin adds a league');
select is(public.only_league(), null, 'and once there are two, there is no only league');
select is((select slug from public.leagues where id = tests.id('1a')), 'kids-league', 'which takes its slug from its name');
select is((select created_by from public.leagues where id = tests.id('1a')), tests.id('12'), 'and says who made it');
select throws_ok($$ insert into public.leagues (name) values ('  kids   LEAGUE ') $$, 'FSN01',
  'There is already a league called Kids League. Give this one a name of its own.',
  'no two leagues share a name, whatever the capitals and spaces');
select lives_ok($$ insert into public.leagues (id, name) values (tests.id('1b'), 'Kids league!') $$, 'a name of its own whose slug is taken');
select is((select slug from public.leagues where id = tests.id('1b')), 'kids-league-2', 'is numbered');
select throws_ok($$ insert into public.leagues (name, slug) values ('Bad slug', 'Not A Slug') $$, '23514', null, 'a slug given is lower case and hyphens');
select throws_ok($$ insert into public.leagues (name, slug) values ('Another kids league', 'kids-league') $$, '23505', null, 'and is no other league''s');
-- The kids' league is Org Sixtynine's to run from here.
insert into public.league_organizers (league_id, user_id) values (tests.id('1a'), tests.id('11'));
select tests.logout();

select tests.login_as(tests.id('11'));
select lives_ok($$ update public.leagues set place = 'Main St, Rookwood' where id = tests.id('1a') $$, 'an organizer changes a league they run');
select throws_ok($$ update public.leagues set name = 'Kids league!' where id = tests.id('1a') $$, 'FSN01', null, 'but not to another''s name');
select lives_ok($$ update public.leagues set name = 'Kids league on Saturdays' where id = tests.id('1a') $$, 'renames it');
select is((select slug from public.leagues where id = tests.id('1a')), 'kids-league', 'and its address stays');
delete from public.leagues where id = tests.id('1b');
select is((select count(*) from public.leagues where id = tests.id('1b')), 1::bigint, 'an organizer cannot delete a league');
select tests.logout();

select is(
  (select count(*) from public.audit_log where table_name = 'leagues' and row_id = tests.id('1a')::text and actor_id = tests.id('12')),
  1::bigint, 'an admin''s new league is in the audit log');
select is(
  (select count(*) from public.audit_log where table_name = 'leagues' and row_id = tests.id('1a')::text and actor_id = tests.id('11')),
  2::bigint, 'and both of its organizer''s changes to it');

-- 5. Once there are two leagues ----------------------------------------------------------------------
select tests.login_as(tests.id('11'));
select throws_ok($$ insert into public.seasons (name, starts_on, ends_on) values ('Sixty-nine no league', current_date, current_date + 30) $$,
  '23502', null, 'a season must say which league it is in');
select lives_ok($$ insert into public.seasons (id, name, league_id, starts_on, ends_on) values (tests.id('5b'), 'Sixty-nine spring', tests.id('1a'), current_date - 10, current_date + 60) $$,
  'two leagues may each have a season of one name');
select throws_ok($$ insert into public.seasons (name, league_id, starts_on, ends_on) values ('sixty-nine SPRING', tests.id('1a'), current_date, current_date + 30) $$,
  'FSN01', 'There is already a season called Sixty-nine spring. Give this one a name of its own.',
  'but one league has one season of a name');
select lives_ok($$ select tests.insert_night('e003', 3, null) $$, 'a night in no season saved without a league');
select is((select league_id from public.events where id = tests.id('e003')), null, 'is in none, once there are two');
select lives_ok($$ select tests.insert_night('e004', 4, null, tests.id('1a')) $$, 'a casual night in no season');
select is((select league_id from public.events where id = tests.id('e004')), tests.id('1a'), 'keeps the league it was made in');
select lives_ok($$ select tests.insert_night('e005', 5, tests.id('5b')) $$, 'a night in the kids'' season');
select is((select league_id from public.events where id = tests.id('e005')), tests.id('1a'), 'is a kids'' league night');
select throws_ok($$ select tests.insert_night('e006', 6, tests.id('5b'), tests.club()) $$, 'FSN01',
  'Sixty-nine spring is a season of Kids league on Saturdays, so a night in it is too. Pick a season of this night''s league, or No season.',
  'a night is never in one league and a season of another');
select throws_ok($$ update public.events set league_id = tests.club() where id = tests.id('e005') $$, 'FSN01', null,
  'nor moved to another league while it is in a season');
select lives_ok($$ update public.events set season_id = tests.id('5a') where id = tests.id('e005') $$, 'moved to the club''s season');
select is((select league_id from public.events where id = tests.id('e005')), tests.club(), 'it follows the season to its league');
select lives_ok($$ update public.events set season_id = null where id = tests.id('e005') $$, 'taken out of any season');
select is((select league_id from public.events where id = tests.id('e005')), tests.club(), 'it keeps its league');
select lives_ok($$ update public.events set league_id = tests.id('1a') where id = tests.id('e005') $$, 'and can then change league');
select throws_ok($$ update public.seasons set league_id = tests.id('1a') where id = tests.id('5a') $$, 'FSN01',
  'Sixty-nine spring has nights already, so it stays in its league. Make a new season in the other league instead.',
  'a season with nights keeps its league');
select lives_ok($$ insert into public.seasons (id, name, league_id, starts_on, ends_on) values (tests.id('5c'), 'Sixty-nine summer', tests.club(), current_date + 100, current_date + 160) $$,
  'a season with no nights');
select lives_ok($$ update public.seasons set league_id = tests.id('1a') where id = tests.id('5c') $$, 'can move league');
select throws_ok($$ update public.seasons set league_id = tests.id('1a'), name = 'Sixty-nine spring' where id = tests.id('5c') $$, 'FSN01', null,
  'but not onto the name of a season already there');
select tests.logout();

-- 6. A season's table is its own -------------------------------------------------------------------
-- Two closed nights, one in each league's "Sixty-nine spring", with a result each for the same player:
-- each season's standings count their own night only.
insert into public.events (id, name, status, season_id, starts_at, checkin_opens_at, checkin_closes_at)
values (tests.id('e010'), 'Closed club night', 'closed', tests.id('5a'), now() - interval '2 days', now() - interval '2 days 1 hour', now() - interval '2 days'),
       (tests.id('e011'), 'Closed kids night', 'closed', tests.id('5b'), now() - interval '1 day', now() - interval '1 day 1 hour', now() - interval '1 day');
insert into public.event_results (event_id, user_id, place, games_played, game_points, season_points, wins, draws, losses, byes, forfeit_wins, forfeit_losses)
values (tests.id('e010'), tests.id('13'), 1, 1, 1, 10, 1, 0, 0, 0, 0, 0),
       (tests.id('e011'), tests.id('13'), 1, 1, 0.5, 6, 0, 1, 0, 0, 0, 0);
select public.rebuild_season_standings(tests.id('5a'));
select public.rebuild_season_standings(tests.id('5b'));
select is((select points from public.season_standings where season_id = tests.id('5a') and user_id = tests.id('13')), 10::numeric,
  'the club''s season counts its own night');
select is((select points from public.season_standings where season_id = tests.id('5b') and user_id = tests.id('13')), 6::numeric,
  'and the kids'' season its own, for the same player');

-- 7. Deleting a league -------------------------------------------------------------------------------
select tests.login_as(tests.id('12'));
delete from public.leagues where id = tests.id('1a');
select is((select count(*) from public.leagues where id = tests.id('1a')), 1::bigint, 'an admin cannot delete a league with seasons or nights');
delete from public.leagues where id = tests.id('1b');
select is((select count(*) from public.leagues where id = tests.id('1b')), 0::bigint, 'but deletes an empty one');
select tests.logout();
-- A league with a night in no season and no season: still not empty.
insert into public.leagues (id, name) values (tests.id('1c'), 'Sixty-nine meetup');
insert into public.events (id, name, status, league_id, starts_at, checkin_opens_at, checkin_closes_at)
values (tests.id('e020'), 'Meetup night', 'draft', tests.id('1c'), now() + interval '9 days', now() + interval '9 days' - interval '1 hour', now() + interval '9 days 3 hours');
select tests.login_as(tests.id('12'));
delete from public.leagues where id = tests.id('1c');
select is((select count(*) from public.leagues where id = tests.id('1c')), 1::bigint, 'nor one with a night and no season');
select tests.logout();
select throws_ok($$ delete from public.leagues where id = tests.id('1c') $$, '23503', null, 'and the foreign key holds it for the owner too');

-- 8. Who organizes a league --------------------------------------------------------------------------
select tests.login_as(tests.id('11'));
select lives_ok($$ insert into public.league_organizers (league_id, user_id) values (tests.id('1a'), tests.id('14')) $$,
  'an organizer lists another organizer as running a league');
select lives_ok($$ insert into public.league_organizers (league_id, user_id) values (tests.id('1a'), tests.id('12')) $$, 'and an admin');
select is((select added_by from public.league_organizers where league_id = tests.id('1a') and user_id = tests.id('14')), tests.id('11'),
  'and the row says who listed them');
select throws_ok($$ insert into public.league_organizers (league_id, user_id) values (tests.id('1a'), tests.id('13')) $$, '42501', null,
  'but not a player');
select tests.logout();

select tests.login_as(tests.id('13'));
select is((select count(*) from public.league_organizers where league_id = tests.id('1a')), 3::bigint, 'a player reads who runs a league');
select throws_ok($$ insert into public.league_organizers (league_id, user_id) values (tests.id('1a'), tests.id('11')) $$, '42501', null,
  'but lists nobody');
delete from public.league_organizers where league_id = tests.id('1a');
select tests.logout();
select is((select count(*) from public.league_organizers where league_id = tests.id('1a')), 3::bigint, 'and takes nobody off');

select tests.login_as(tests.id('12'));
select lives_ok($$ update public.roles set role = 'player' where user_id = tests.id('14') $$, 'an admin makes an organizer a player again');
select tests.logout();
select is((select count(*) from public.league_organizers where user_id = tests.id('14')), 0::bigint, 'who comes off every league''s list');

select tests.login_as(tests.id('11'));
delete from public.league_organizers where league_id = tests.id('1a') and user_id = tests.id('12');
select tests.logout();
select is((select count(*) from public.league_organizers where league_id = tests.id('1a') and user_id <> tests.id('11')), 0::bigint, 'an organizer takes someone off');
select is(
  (select count(*) from public.audit_log where table_name = 'league_organizers' and actor_id = tests.id('11')),
  3::bigint, 'listing and taking off are in the audit log');

-- 9. A removed account runs no league ------------------------------------------------------------------
-- remove_player() deletes the profile, and the list's row goes with it by the
-- foreign key: the placeholder is not listed in its place, and the audit log no longer names them.
select tests.create_user(tests.id('15'), 'Org Three Sixtynine', 'organizer', false);
select tests.login_as(tests.id('11'));
insert into public.league_organizers (league_id, user_id) values (tests.id('1a'), tests.id('15'));
select tests.logout();
select tests.login_as(tests.id('12'));
create temp table removed_organizer as
  select (public.remove_player(tests.id('15'), 'Org Three Sixtynine') ->> 'placeholderId')::uuid as id;
select tests.logout();
select is((select count(*) from public.league_organizers where user_id = tests.id('15')), 0::bigint,
  'removing an organizer''s account takes them off every league''s list');
select is((select count(*) from public.league_organizers where user_id = (select id from removed_organizer)), 0::bigint,
  'and lists no placeholder in their place');
select is_empty(
  $$ select 1 from public.audit_log where table_name = 'league_organizers' and (row_id like '%' || tests.id('15')::text || '%'
       or old_value::text like '%' || tests.id('15')::text || '%' or new_value::text like '%' || tests.id('15')::text || '%') $$,
  'and the audit log of the lists no longer names them');

select * from finish();
rollback;
