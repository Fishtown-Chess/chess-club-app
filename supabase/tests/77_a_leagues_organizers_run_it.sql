-- A league's listed organizers run it.
-- For every table and function that let the
-- organizer role run a season or a night, on a league other than the club's: an organizer listed for
-- the league can, an organizer who is not listed for it is refused, an admin can, and a player is
-- refused. Also: who runs what (runs_league(), runs_night(), runs_game() and the service role's
-- user_runs_*()); that only admins make a league, and an organizer who makes one is listed for it;
-- that the migration listed every organizer; and that a night in no league is any organizer's.
--
-- Its people, league, season and nights have ids of their own; it assumes only the club's league.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- Ids for this file's rows: tests.id('e001') is 77000000-0000-4000-8000-00000000e001.
create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('77000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

create or replace function tests.club()
returns uuid language sql stable as $$
  select id from public.leagues where slug = 'rookwood-chess-club';
$$;
grant execute on function tests.club() to anon, authenticated, service_role;

-- Every game of a night and its result, as the edge functions send them.
create or replace function tests.seen(p_event uuid)
returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_array(g.id, g.result)), '[]'::jsonb)
    from public.games g join public.rounds r on r.id = g.round_id
   where r.event_id = p_event;
$$;
grant execute on function tests.seen(uuid) to service_role;

create or replace function tests.boards(p_white uuid, p_black uuid)
returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('board', 1, 'white', p_white, 'black', p_black));
$$;
grant execute on function tests.boards(uuid, uuid) to service_role;

-- 1. The migration listed every organizer for the club's league --------------------------------------
select is(
  (select count(*) from public.roles r
    where r.role = 'organizer'
      and not exists (select 1 from public.league_organizers lo where lo.league_id = tests.club() and lo.user_id = r.user_id)),
  0::bigint,
  'every organizer is listed for the club''s league, so nobody lost a night they could run'
);

-- The people: an organizer who runs the kids' league, one who runs only the club's, an admin who is
-- listed for nothing, and a player. And players for the nights.
select tests.create_user(tests.id('11'), 'Listed Seventyseven', 'organizer', false);
select tests.create_user(tests.id('14'), 'Unlisted Seventyseven', 'organizer', false);
select tests.create_user(tests.id('12'), 'Admin Seventyseven', 'admin');
select tests.create_user(tests.id('13'), 'Player Seventyseven');
select tests.create_user(tests.id('01'), 'Ana Seventyseven');
select tests.create_user(tests.id('02'), 'Bo Seventyseven');
select tests.create_user(tests.id('03'), 'Cy Seventyseven');
select tests.create_user(tests.id('04'), 'Di Seventyseven');

insert into public.leagues (id, name) values (tests.id('1a'), 'Seventyseven kids');
insert into public.league_organizers (league_id, user_id) values (tests.id('1a'), tests.id('11')), (tests.club(), tests.id('14'));
insert into public.seasons (id, name, league_id, starts_on, ends_on)
values (tests.id('5a'), 'Seventyseven spring', tests.id('1a'), current_date - 30, current_date + 60);

-- A night of the kids' league open now with check-in open, one a week away for sign-ups, a casual
-- night of the league in no season, and a full night.
insert into public.events (id, name, format, status, season_id, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  (tests.id('e010'), 'Kids tonight', 'swiss', 'open', tests.id('5a'), now(), now() - interval '1 hour', now() + interval '3 hours', '{"rounds": 3}'),
  (tests.id('e030'), 'Kids next week', 'swiss', 'open', tests.id('5a'), now() + interval '7 days', now() + interval '7 days' - interval '1 hour', now() + interval '7 days 3 hours', '{"rounds": 3}');
insert into public.events (id, name, format, status, league_id, starts_at, checkin_opens_at, checkin_closes_at) values
  (tests.id('e020'), 'Kids casual', 'casual', 'open', tests.id('1a'), now(), now() - interval '1 hour', now() + interval '3 hours');
insert into public.events (id, name, format, status, season_id, starts_at, checkin_opens_at, checkin_closes_at, settings, spaces) values
  (tests.id('e040'), 'Kids full night', 'swiss', 'open', tests.id('5a'), now(), now() - interval '1 hour', now() + interval '3 hours', '{"rounds": 3}', 1);
insert into public.event_checkins (event_id, user_id) values
  (tests.id('e010'), tests.id('01')), (tests.id('e010'), tests.id('02')), (tests.id('e010'), tests.id('03')), (tests.id('e010'), tests.id('04')),
  (tests.id('e020'), tests.id('01')), (tests.id('e020'), tests.id('02')),
  (tests.id('e040'), tests.id('01'));

-- 2. Who runs what ------------------------------------------------------------------------------------
select is(public.user_runs_league(tests.id('11'), tests.id('1a')), true, 'a listed organizer runs the league');
select is(public.user_runs_league(tests.id('14'), tests.id('1a')), false, 'an organizer listed for another league does not');
select is(public.user_runs_league(tests.id('14'), tests.club()), true, 'they run their own');
select is(public.user_runs_league(tests.id('12'), tests.id('1a')), true, 'an admin runs every league, listed or not');
select is(public.user_runs_league(tests.id('13'), tests.id('1a')), false, 'a player runs none');
select is(public.user_runs_league(tests.id('13'), null), false, 'not even a night in no league');
select is(public.user_runs_league(tests.id('14'), null), true, 'which any organizer runs');
select is(public.user_runs_league(tests.id('99'), tests.id('1a')), false, 'someone with no role runs nothing');
select is(public.user_runs_night(tests.id('11'), tests.id('e010')), true, 'a night of the league is its organizer''s');
select is(public.user_runs_night(tests.id('14'), tests.id('e010')), false, 'and not another league''s organizer''s');
select is(public.user_runs_night(tests.id('14'), tests.id('e999')), true, 'a night that is not there is left to the caller to report missing');

select tests.login_as(tests.id('11'));
select is(public.runs_league(tests.id('1a')), true, 'runs_league() answers for the signed-in caller');
select is(public.runs_night(tests.id('e010')), true, 'and runs_night()');
select tests.login_as(tests.id('14'));
select is(public.runs_league(tests.id('1a')), false, 'and says no to an unlisted organizer');
select is(public.runs_night(tests.id('e010')), false, 'for the league''s nights too');
select tests.logout();

select ok(not has_function_privilege('anon', 'public.runs_league(uuid)', 'EXECUTE')
      and not has_function_privilege('anon', 'public.runs_night(uuid)', 'EXECUTE')
      and not has_function_privilege('anon', 'public.runs_game(uuid)', 'EXECUTE'),
  'an anonymous visitor asks none of them');
select ok(has_function_privilege('authenticated', 'public.runs_league(uuid)', 'EXECUTE')
      and has_function_privilege('authenticated', 'public.runs_night(uuid)', 'EXECUTE')
      and has_function_privilege('authenticated', 'public.runs_game(uuid)', 'EXECUTE'),
  'a member asks about themselves');
select ok(not has_function_privilege('authenticated', 'public.user_runs_league(uuid, uuid)', 'EXECUTE')
      and not has_function_privilege('authenticated', 'public.user_runs_night(uuid, uuid)', 'EXECUTE')
      and not has_function_privilege('anon', 'public.user_runs_league(uuid, uuid)', 'EXECUTE'),
  'but not about anyone else');
select ok(has_function_privilege('service_role', 'public.user_runs_night(uuid, uuid)', 'EXECUTE'),
  'which the edge functions do with the service role');

-- 3. Leagues -----------------------------------------------------------------------------------------
select tests.login_as(tests.id('11'));
select throws_ok($$ insert into public.leagues (name) values ('Listed''s league') $$, '42501', null,
  'leagues: even a listed organizer does not make a league');
select lives_ok($$ update public.leagues set place = 'Rookwood' where id = tests.id('1a') $$, 'leagues: a listed organizer changes theirs');
select tests.login_as(tests.id('14'));
select throws_ok($$ insert into public.leagues (name) values ('Unlisted''s league') $$, '42501', null, 'leagues: nor does an unlisted one');
update public.leagues set place = 'Elsewhere' where id = tests.id('1a');
select tests.login_as(tests.id('13'));
select throws_ok($$ insert into public.leagues (name) values ('Player''s league') $$, '42501', null, 'leagues: nor a player');
update public.leagues set place = 'Elsewhere' where id = tests.id('1a');
select tests.logout();
select is((select place from public.leagues where id = tests.id('1a')), 'Rookwood', 'leagues: an unlisted organizer and a player change nothing');
select tests.login_as(tests.id('12'));
select lives_ok($$ insert into public.leagues (id, name) values (tests.id('1b'), 'Seventyseven blitz') $$, 'leagues: an admin makes one');
select lives_ok($$ update public.leagues set place = 'Main St, Rookwood' where id = tests.id('1a') $$, 'leagues: and changes any');
select tests.logout();
select is((select place from public.leagues where id = tests.id('1a')), 'Main St, Rookwood', 'leagues: the admin''s change is kept');
select is((select count(*) from public.league_organizers where league_id = tests.id('1b')), 0::bigint,
  'leagues: an admin who makes one is not listed for it, since they run it anyway');
-- Should organizers ever make leagues, whoever makes one is listed for it in the same statement.
insert into public.leagues (id, name, created_by) values (tests.id('1c'), 'Seventyseven made by an organizer', tests.id('14'));
select is((select count(*) from public.league_organizers where league_id = tests.id('1c') and user_id = tests.id('14')), 1::bigint,
  'leagues: an organizer who makes a league is listed for it');

-- 4. A league's list of organizers ----------------------------------------------------------------------
select tests.create_user(tests.id('15'), 'Another Seventyseven', 'organizer', false);
select tests.login_as(tests.id('11'));
select lives_ok($$ insert into public.league_organizers (league_id, user_id) values (tests.id('1a'), tests.id('15')) $$,
  'league_organizers: a listed organizer lists another');
select lives_ok($$ delete from public.league_organizers where league_id = tests.id('1a') and user_id = tests.id('15') $$,
  'league_organizers: and takes them off');
select tests.login_as(tests.id('14'));
select throws_ok($$ insert into public.league_organizers (league_id, user_id) values (tests.id('1a'), tests.id('14')) $$, '42501', null,
  'league_organizers: an unlisted organizer cannot list themselves');
delete from public.league_organizers where league_id = tests.id('1a') and user_id = tests.id('11');
select tests.login_as(tests.id('13'));
select throws_ok($$ insert into public.league_organizers (league_id, user_id) values (tests.id('1a'), tests.id('15')) $$, '42501', null,
  'league_organizers: nor can a player list anyone');
delete from public.league_organizers where league_id = tests.id('1a') and user_id = tests.id('11');
select tests.logout();
select is((select count(*) from public.league_organizers where league_id = tests.id('1a') and user_id = tests.id('11')), 1::bigint,
  'league_organizers: an unlisted organizer and a player take nobody off');
select tests.login_as(tests.id('12'));
select lives_ok($$ insert into public.league_organizers (league_id, user_id) values (tests.id('1a'), tests.id('15')) $$,
  'league_organizers: an admin lists anyone on staff');
select lives_ok($$ delete from public.league_organizers where league_id = tests.id('1a') and user_id = tests.id('15') $$,
  'league_organizers: and takes them off');
select tests.logout();
select is((select count(*) from public.league_organizers where league_id = tests.id('1a') and user_id = tests.id('15')), 0::bigint,
  'league_organizers: gone');

-- 5. Seasons -------------------------------------------------------------------------------------------
select tests.login_as(tests.id('11'));
select lives_ok($$ insert into public.seasons (id, name, league_id, starts_on, ends_on) values (tests.id('5b'), 'Seventyseven summer', tests.id('1a'), current_date + 100, current_date + 160) $$,
  'seasons: a listed organizer makes one in their league');
select lives_ok($$ update public.seasons set name = 'Seventyseven high summer' where id = tests.id('5b') $$, 'seasons: and changes it');
select throws_ok($$ insert into public.seasons (name, league_id, starts_on, ends_on) values ('Seventyseven club', tests.club(), current_date + 100, current_date + 160) $$,
  '42501', null, 'seasons: but not in a league they do not run');
select tests.login_as(tests.id('14'));
select throws_ok($$ insert into public.seasons (name, league_id, starts_on, ends_on) values ('Seventyseven autumn', tests.id('1a'), current_date + 200, current_date + 260) $$,
  '42501', null, 'seasons: an unlisted organizer makes none');
update public.seasons set name = 'Unlisted was here' where id = tests.id('5b');
select lives_ok($$ insert into public.seasons (id, name, league_id, starts_on, ends_on) values (tests.id('5c'), 'Seventyseven club season', tests.club(), current_date + 100, current_date + 160) $$,
  'seasons: though they make one in the league they run');
select tests.login_as(tests.id('13'));
select throws_ok($$ insert into public.seasons (name, league_id, starts_on, ends_on) values ('Seventyseven player', tests.id('1a'), current_date + 200, current_date + 260) $$,
  '42501', null, 'seasons: nor a player');
update public.seasons set name = 'Player was here' where id = tests.id('5b');
select tests.logout();
select is((select name from public.seasons where id = tests.id('5b')), 'Seventyseven high summer', 'seasons: an unlisted organizer and a player change none');
select tests.login_as(tests.id('12'));
select lives_ok($$ insert into public.seasons (id, name, league_id, starts_on, ends_on) values (tests.id('5d'), 'Seventyseven winter', tests.id('1a'), current_date + 300, current_date + 360) $$,
  'seasons: an admin makes one in any league');
select lives_ok($$ update public.seasons set name = 'Seventyseven deep winter' where id = tests.id('5d') $$, 'seasons: and changes it');
select tests.logout();
-- A season of the club's, with no nights: its organizer cannot move it into a league they don't run.
insert into public.seasons (id, name, league_id, starts_on, ends_on) values (tests.id('5e'), 'Seventyseven club autumn', tests.club(), current_date + 200, current_date + 260);
select tests.login_as(tests.id('14'));
select throws_ok($$ update public.seasons set league_id = tests.id('1a') where id = tests.id('5e') $$, '42501', null,
  'seasons: an organizer cannot move a season into a league they don''t run');
select tests.logout();

-- 6. Nights -----------------------------------------------------------------------------------------------
create or replace function tests.night(p_tail text, p_season uuid, p_league uuid default null)
returns void language plpgsql as $$
begin
  insert into public.events (id, name, status, season_id, league_id, starts_at, checkin_opens_at, checkin_closes_at)
  values (tests.id(p_tail), 'Night ' || p_tail, 'draft', p_season, p_league,
          now() + interval '3 days', now() + interval '3 days' - interval '1 hour', now() + interval '3 days 3 hours');
end $$;
grant execute on function tests.night(text, uuid, uuid) to authenticated;

select tests.login_as(tests.id('11'));
select lives_ok($$ select tests.night('e101', tests.id('5a')) $$, 'events: a listed organizer makes a night in their league''s season');
select lives_ok($$ select tests.night('e102', null, tests.id('1a')) $$, 'events: and one in their league and no season');
select lives_ok($$ update public.events set name = 'Kids draft' where id = tests.id('e101') $$, 'events: and changes it');
select lives_ok($$ update public.events set status = 'open' where id = tests.id('e102') $$, 'events: and opens it');
select lives_ok($$ delete from public.events where id = tests.id('e101') $$, 'events: and deletes a draft');
select is((select count(*) from public.events where id = tests.id('e101')), 0::bigint, 'events: gone');
select throws_ok($$ select tests.night('e103', null, tests.club()) $$, '42501', null, 'events: but makes no night in another league');
select tests.login_as(tests.id('14'));
select throws_ok($$ select tests.night('e104', tests.id('5a')) $$, '42501', null, 'events: an unlisted organizer makes none in the league''s season');
select throws_ok($$ select tests.night('e105', null, tests.id('1a')) $$, '42501', null, 'events: nor in the league with no season');
update public.events set name = 'Unlisted was here' where id = tests.id('e102');
update public.events set status = 'cancelled' where id = tests.id('e010');
delete from public.events where id = tests.id('e102');
select lives_ok($$ select tests.night('e106', null) $$, 'events: a night in no league at all is any organizer''s, as before');
select is((select league_id from public.events where id = tests.id('e106')), null, 'events: which, with three leagues, it is');
select tests.login_as(tests.id('13'));
select throws_ok($$ select tests.night('e107', tests.id('5a')) $$, '42501', null, 'events: a player makes no night');
select throws_ok($$ select tests.night('e108', null) $$, '42501', null, 'events: not even in no league');
update public.events set name = 'Player was here' where id = tests.id('e102');
select tests.logout();
select is((select (name, status)::text from public.events where id = tests.id('e102')), '("Night e102",open)',
  'events: an unlisted organizer and a player change, open and delete nothing');
select is((select status::text from public.events where id = tests.id('e010')), 'open', 'events: nor cancel a night');
select tests.login_as(tests.id('12'));
select lives_ok($$ select tests.night('e109', tests.id('5a')) $$, 'events: an admin makes a night in any league');
select lives_ok($$ update public.events set name = 'Admin''s kids draft' where id = tests.id('e109') $$, 'events: and changes it');
select lives_ok($$ delete from public.events where id = tests.id('e109') $$, 'events: and deletes it');
select tests.logout();
select is((select count(*) from public.events where id = tests.id('e109')), 0::bigint, 'events: the admin''s draft is gone');

-- 7. Sign-ups and check-ins for someone else ------------------------------------------------------------
select tests.login_as(tests.id('11'));
select lives_ok($$ insert into public.event_signups (event_id, user_id) values (tests.id('e030'), tests.id('03')) $$,
  'event_signups: a listed organizer signs someone up');
select lives_ok($$ delete from public.event_signups where event_id = tests.id('e030') and user_id = tests.id('03') $$,
  'event_signups: and takes them off');
select lives_ok($$ insert into public.event_checkins (event_id, user_id) values (tests.id('e010'), tests.id('13')) $$,
  'event_checkins: checks someone in');
select lives_ok($$ delete from public.event_checkins where event_id = tests.id('e010') and user_id = tests.id('13') $$,
  'event_checkins: and out');
select tests.login_as(tests.id('14'));
select throws_ok($$ insert into public.event_signups (event_id, user_id) values (tests.id('e030'), tests.id('03')) $$, '42501', null,
  'event_signups: an unlisted organizer signs nobody up');
select throws_ok($$ insert into public.event_checkins (event_id, user_id) values (tests.id('e010'), tests.id('13')) $$, '42501', null,
  'event_checkins: nor checks anyone in');
delete from public.event_checkins where event_id = tests.id('e010') and user_id = tests.id('01');
select tests.login_as(tests.id('13'));
select throws_ok($$ insert into public.event_signups (event_id, user_id) values (tests.id('e030'), tests.id('03')) $$, '42501', null,
  'event_signups: nor a player, for someone else');
select throws_ok($$ insert into public.event_checkins (event_id, user_id) values (tests.id('e010'), tests.id('14')) $$, '42501', null,
  'event_checkins: nor checks anyone else in');
delete from public.event_checkins where event_id = tests.id('e010') and user_id = tests.id('01');
select tests.logout();
select is((select count(*) from public.event_checkins where event_id = tests.id('e010') and user_id = tests.id('01')), 1::bigint,
  'event_checkins: an unlisted organizer and a player check nobody out');
select tests.login_as(tests.id('12'));
select lives_ok($$ insert into public.event_signups (event_id, user_id) values (tests.id('e030'), tests.id('04')) $$,
  'event_signups: an admin signs someone up');
select lives_ok($$ insert into public.event_checkins (event_id, user_id) values (tests.id('e010'), tests.id('13')) $$,
  'event_checkins: and checks someone in');
select lives_ok($$ delete from public.event_checkins where event_id = tests.id('e010') and user_id = tests.id('13') $$,
  'event_checkins: and out');
select tests.logout();

-- Over a full night's limit (event_checkins_need_a_space()): those who run it let themselves in; an
-- unlisted organizer checking themselves in is a player at this night.
select tests.login_as(tests.id('14'));
select throws_ok($$ insert into public.event_checkins (event_id, user_id) values (tests.id('e040'), tests.id('14')) $$, 'FSP01', null,
  'over the limit: an unlisted organizer does not get in');
select tests.login_as(tests.id('13'));
select throws_ok($$ insert into public.event_checkins (event_id, user_id) values (tests.id('e040'), tests.id('13')) $$, 'FSP01', null,
  'over the limit: nor a player');
select tests.login_as(tests.id('11'));
select lives_ok($$ insert into public.event_checkins (event_id, user_id) values (tests.id('e040'), tests.id('11')) $$,
  'over the limit: a listed organizer does');
select tests.login_as(tests.id('12'));
select lives_ok($$ insert into public.event_checkins (event_id, user_id) values (tests.id('e040'), tests.id('12')) $$,
  'over the limit: and an admin');
select tests.logout();

-- Moving a player up the waitlist (move_up()).
select tests.login_as(tests.id('11'));
select lives_ok($$ select public.move_up(tests.id('e030'), tests.id('04')) $$, 'move_up(): a listed organizer may');
select tests.login_as(tests.id('14'));
select throws_ok($$ select public.move_up(tests.id('e030'), tests.id('04')) $$, '42501', null, 'move_up(): an unlisted organizer may not');
select tests.login_as(tests.id('12'));
select lives_ok($$ select public.move_up(tests.id('e030'), tests.id('04')) $$, 'move_up(): an admin may');
select tests.login_as(tests.id('13'));
select throws_ok($$ select public.move_up(tests.id('e030'), tests.id('04')) $$, '42501', null, 'move_up(): a player may not');
select tests.logout();

-- Byes for someone else (request_bye(), withdraw_bye()).
select tests.login_as(tests.id('11'));
select is(public.request_bye(tests.id('e010'), 2, tests.id('01')) ->> 'created', 'true', 'request_bye(): a listed organizer asks for someone');
select is(public.withdraw_bye(tests.id('e010'), 2, tests.id('01')) ->> 'deleted', 'true', 'withdraw_bye(): and takes it back');
select tests.login_as(tests.id('14'));
select throws_ok($$ select public.request_bye(tests.id('e010'), 2, tests.id('01')) $$, '42501', null, 'request_bye(): an unlisted organizer cannot');
select throws_ok($$ select public.withdraw_bye(tests.id('e010'), 2, tests.id('01')) $$, '42501', null, 'withdraw_bye(): nor take one back');
select tests.login_as(tests.id('13'));
select throws_ok($$ select public.request_bye(tests.id('e010'), 2, tests.id('01')) $$, '42501', null, 'request_bye(): nor a player, for someone else');
select throws_ok($$ select public.withdraw_bye(tests.id('e010'), 2, tests.id('01')) $$, '42501', null, 'withdraw_bye(): nor take one back');
select tests.login_as(tests.id('12'));
select is(public.request_bye(tests.id('e010'), 2, tests.id('01')) ->> 'created', 'true', 'request_bye(): an admin asks for someone');
select is(public.withdraw_bye(tests.id('e010'), 2, tests.id('01')) ->> 'deleted', 'true', 'withdraw_bye(): and takes it back');
select tests.logout();

-- 8. Rounds and games by hand --------------------------------------------------------------------------
-- A night of the league with nobody pairing it: rounds and games written straight to the tables.
select tests.night('e050', tests.id('5a'));
update public.events set status = 'open' where id = tests.id('e050');

select tests.login_as(tests.id('14'));
select throws_ok($$ insert into public.rounds (id, event_id, number) values (tests.id('a01'), tests.id('e050'), 1) $$, '42501', null,
  'rounds: an unlisted organizer writes none');
select tests.login_as(tests.id('13'));
select throws_ok($$ insert into public.rounds (id, event_id, number) values (tests.id('a01'), tests.id('e050'), 1) $$, '42501', null,
  'rounds: nor a player');
select tests.login_as(tests.id('11'));
select lives_ok($$ insert into public.rounds (id, event_id, number) values (tests.id('a01'), tests.id('e050'), 1) $$,
  'rounds: a listed organizer writes one');
select lives_ok($$ insert into public.games (id, round_id, board, white_id, black_id) values (tests.id('b01'), tests.id('a01'), 1, tests.id('01'), tests.id('02')) $$,
  'games: and a game in it');
select tests.login_as(tests.id('14'));
select throws_ok($$ insert into public.games (round_id, board, white_id, black_id) values (tests.id('a01'), 2, tests.id('03'), tests.id('04')) $$, '42501', null,
  'games: an unlisted organizer writes none');
update public.games set result = '1-0', result_status = 'final' where id = tests.id('b01');
update public.rounds set status = 'complete' where id = tests.id('a01');
delete from public.games where id = tests.id('b01');
delete from public.rounds where id = tests.id('a01');
select tests.login_as(tests.id('13'));
select throws_ok($$ insert into public.games (round_id, board, white_id, black_id) values (tests.id('a01'), 2, tests.id('03'), tests.id('04')) $$, '42501', null,
  'games: nor a player');
update public.games set result = '1-0', result_status = 'final' where id = tests.id('b01');
delete from public.games where id = tests.id('b01');
select tests.logout();
select is((select (result is null, result_status)::text from public.games where id = tests.id('b01')), '(t,pending)',
  'games: an unlisted organizer and a player change no game');
select is((select (status)::text from public.rounds where id = tests.id('a01')), 'pending',
  'rounds: and no round, and delete neither');
select tests.login_as(tests.id('11'));
select lives_ok($$ update public.games set result = '1/2-1/2', result_status = 'final' where id = tests.id('b01') $$, 'games: a listed organizer changes one');
select lives_ok($$ update public.rounds set status = 'complete' where id = tests.id('a01') $$, 'rounds: and a round');
select tests.login_as(tests.id('12'));
select lives_ok($$ insert into public.rounds (id, event_id, number) values (tests.id('a02'), tests.id('e050'), 2) $$, 'rounds: an admin writes one');
select lives_ok($$ insert into public.games (id, round_id, board, white_id, black_id) values (tests.id('b02'), tests.id('a02'), 1, tests.id('01'), tests.id('03')) $$,
  'games: and a game');
select lives_ok($$ update public.games set result = '0-1', result_status = 'final' where id = tests.id('b02') $$, 'games: and changes it');
select lives_ok($$ delete from public.games where id = tests.id('b02') $$, 'games: and deletes it');
select lives_ok($$ delete from public.rounds where id = tests.id('a02') $$, 'rounds: and the round');
select tests.login_as(tests.id('11'));
select lives_ok($$ delete from public.games where id = tests.id('b01') $$, 'games: a listed organizer deletes one');
select lives_ok($$ delete from public.rounds where id = tests.id('a01') $$, 'rounds: and a round');
select tests.logout();
select is((select count(*) from public.rounds where event_id = tests.id('e050')), 0::bigint, 'rounds: all gone');

-- 9. Pairing and taking back, as the edge functions do (write_paired_round(), unpair_round()) ---------
select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round(tests.id('e010'), 1, tests.boards(tests.id('01'), tests.id('02')), tests.seen(tests.id('e010')), tests.id('14')) $$,
  '42501', 'only an admin, or an organizer listed for the night''s league, can do this',
  'write_paired_round(): not for an unlisted organizer'
);
select throws_ok(
  $$ select public.write_paired_round(tests.id('e010'), 1, tests.boards(tests.id('01'), tests.id('02')), tests.seen(tests.id('e010')), tests.id('13')) $$,
  '42501', 'only an organizer or an admin can pair a round',
  'write_paired_round(): nor for a player'
);
select is(
  public.write_paired_round(tests.id('e010'), 1, tests.boards(tests.id('01'), tests.id('02')), tests.seen(tests.id('e010')), tests.id('11')) ->> 'created',
  'true', 'write_paired_round(): a listed organizer pairs the night'
);
select throws_ok($$ select public.unpair_round(tests.id('e010'), 1, tests.id('14')) $$, '42501', null, 'unpair_round(): not for an unlisted organizer');
select throws_ok($$ select public.unpair_round(tests.id('e010'), 1, tests.id('13')) $$, '42501', null, 'unpair_round(): nor for a player');
select is(public.unpair_round(tests.id('e010'), 1, tests.id('12')) ->> 'deleted', 'true', 'unpair_round(): an admin takes it back');
select is(
  public.write_paired_round(tests.id('e010'), 1, tests.boards(tests.id('01'), tests.id('02')), tests.seen(tests.id('e010')), tests.id('12')) ->> 'created',
  'true', 'write_paired_round(): an admin pairs it'
);
select is(public.unpair_round(tests.id('e010'), 1, tests.id('11')) ->> 'deleted', 'true', 'unpair_round(): a listed organizer takes it back');
select tests.logout();

-- The other functions the edge functions write through, on a night they refuse for its own reasons:
-- who may is asked first, so the listed organizer and the admin get the night's answer, not 42501.
create or replace function tests.refusal(p_call text)
returns text language plpgsql as $$
begin
  execute p_call;
  return 'none';
exception when others then
  return sqlstate;
end $$;
grant execute on function tests.refusal(text) to service_role;

select tests.login_service_role();
select is(tests.refusal(format('select public.%s', c.call)) = '42501', c.who = 'unlisted' or c.who = 'player',
          c.fn || ': ' || case c.who when 'listed' then 'a listed organizer gets past who may'
                                     when 'admin' then 'an admin gets past who may'
                                     when 'unlisted' then 'an unlisted organizer is refused'
                                     else 'a player is refused' end)
  from (
    select f.fn, w.who, replace(f.call, ':actor', quote_literal(w.id::text) || '::uuid') as call
      from (values
        -- A Swiss night that is open, not closed: closing it wants every game settled, and working
        -- its results out again wants it closed; seating and closing quads want a Ladder night.
        ('close_night()', format('close_night(%L, ''[]'', %L, :actor)', tests.id('e010'), tests.seen(tests.id('e010')))),
        ('rewrite_night_results()', format('rewrite_night_results(%L, ''[]'', %L, :actor)', tests.id('e010'), tests.seen(tests.id('e010')))),
        ('seat_quads()', format('seat_quads(%L, ''[]'', ''[]'', ''[]'', ''[]'', ''[]'', :actor)', tests.id('e010'))),
        ('unseat_quads()', format('unseat_quads(%L, :actor)', tests.id('e010'))),
        ('close_ladder_night()', format('close_ladder_night(%L, ''[]'', ''[]'', ''[]'', ''[]'', ''[]'', :actor)', tests.id('e010')))
      ) as f (fn, call)
      cross join (values ('listed', tests.id('11')), ('admin', tests.id('12')), ('unlisted', tests.id('14')), ('player', tests.id('13'))) as w (who, id)
  ) c;
select tests.logout();

-- 10. A casual night (pair_casual_night(), close_casual_night()) ------------------------------------------
-- Through the casual-night function: written as the person, so each
-- still checks who runs the night. The unlisted organizer and the player are refused by that check.
select tests.logout();
select throws_ok($$ select public.pair_casual_night_as(tests.id('14'), tests.id('e020')) $$, '42501', 'only an organizer or an admin pairs a night', 'pair_casual_night(): an unlisted organizer cannot');
select throws_ok($$ select public.pair_casual_night_as(tests.id('13'), tests.id('e020')) $$, '42501', 'only an organizer or an admin pairs a night', 'pair_casual_night(): nor a player');
select is(public.pair_casual_night_as(tests.id('11'), tests.id('e020')) ->> 'paired', 'true', 'pair_casual_night(): a listed organizer pairs it');
select is(public.pair_casual_night_as(tests.id('12'), tests.id('e020')) ->> 'paired', 'false', 'pair_casual_night(): an admin may too, and finds it paired');
select throws_ok($$ select public.close_casual_night_as(tests.id('14'), tests.id('e020')) $$, '42501', 'only an organizer or an admin closes a night', 'close_casual_night(): an unlisted organizer cannot');
select throws_ok($$ select public.close_casual_night_as(tests.id('13'), tests.id('e020')) $$, '42501', 'only an organizer or an admin closes a night', 'close_casual_night(): nor a player');
select is(public.close_casual_night_as(tests.id('11'), tests.id('e020')) ->> 'closed', 'true', 'close_casual_night(): a listed organizer closes it');
select is(public.close_casual_night_as(tests.id('12'), tests.id('e020')) ->> 'closed', 'false', 'close_casual_night(): an admin may too, and finds it closed');
select tests.logout();

-- 11. A game's no-show claims, disputes and reports, and swapping boards ---------------------------------
-- Round 1 of tonight, two boards, paired by the listed organizer.
select tests.login_service_role();
select public.write_paired_round(tests.id('e010'), 1,
  jsonb_build_array(jsonb_build_object('board', 1, 'white', tests.id('01'), 'black', tests.id('02')),
                    jsonb_build_object('board', 2, 'white', tests.id('03'), 'black', tests.id('04'))),
  tests.seen(tests.id('e010')), tests.id('11'));
select tests.logout();
create temp table board_games as
  select g.board, g.id from public.games g join public.rounds r on r.id = g.round_id where r.event_id = tests.id('e010');
grant select on board_games to authenticated;
create or replace function tests.game(p_board integer)
returns uuid language sql stable as $$ select id from board_games where board = p_board $$;
grant execute on function tests.game(integer) to authenticated;

select tests.login_as(tests.id('14'));
select is(public.runs_game(tests.game(1)), false, 'runs_game(): an unlisted organizer does not run the game');
select throws_ok($$ insert into public.no_show_claims (game_id, claimed_by, absent_user_id) values (tests.game(1), tests.id('14'), tests.id('02')) $$, '42501', null,
  'no_show_claims: an unlisted organizer claims nothing');
select throws_ok($$ select public.settle_dispute(tests.game(1)) $$, '42501', null, 'settle_dispute(): nor settles a dispute');
select throws_ok($$ select public.restore_report(tests.game(1), '1-0') $$, '42501', null, 'restore_report(): nor puts a report back');
select throws_ok($$ select public.swap_players(tests.game(1), tests.id('02'), tests.game(2), tests.id('04')) $$, '42501', null,
  'swap_players(): nor swaps boards');
select tests.login_as(tests.id('13'));
select throws_ok($$ insert into public.no_show_claims (game_id, claimed_by, absent_user_id) values (tests.game(1), tests.id('13'), tests.id('02')) $$, '42501', null,
  'no_show_claims: a player claims nothing on a game they are not in');
select throws_ok($$ select public.settle_dispute(tests.game(1)) $$, '42501', null, 'settle_dispute(): nor settles one');
select throws_ok($$ select public.restore_report(tests.game(1), '1-0') $$, '42501', null, 'restore_report(): nor puts one back');
select throws_ok($$ select public.swap_players(tests.game(1), tests.id('02'), tests.game(2), tests.id('04')) $$, '42501', null,
  'swap_players(): nor swaps boards');
-- Swapping first, while neither board has started.
select tests.login_as(tests.id('11'));
select lives_ok($$ select public.swap_players(tests.game(1), tests.id('02'), tests.game(2), tests.id('04')) $$, 'swap_players(): a listed organizer swaps two boards');
select tests.login_as(tests.id('12'));
select lives_ok($$ select public.swap_players(tests.game(1), tests.id('04'), tests.game(2), tests.id('02')) $$, 'swap_players(): and an admin swaps them back');
select tests.login_as(tests.id('11'));
select is(public.runs_game(tests.game(1)), true, 'runs_game(): a listed organizer runs it');
select lives_ok($$ insert into public.no_show_claims (id, game_id, claimed_by, absent_user_id) values (tests.id('c1'), tests.game(1), tests.id('01'), tests.id('02')) $$,
  'no_show_claims: a listed organizer makes a claim for a player');
select lives_ok($$ update public.no_show_claims set status = 'rejected', resolved_by = tests.id('11'), resolved_at = now() where id = tests.id('c1') $$,
  'no_show_claims: and settles it');
select is(public.settle_dispute(tests.game(1)) ->> 'settled', 'false', 'settle_dispute(): and may settle a dispute, here none');
select is(public.restore_report(tests.game(1), '1-0'), false, 'restore_report(): and put a report back, here none');
select tests.login_as(tests.id('14'));
update public.no_show_claims set status = 'pending', resolved_by = null, resolved_at = null where id = tests.id('c1');
select tests.login_as(tests.id('13'));
update public.no_show_claims set status = 'pending', resolved_by = null, resolved_at = null where id = tests.id('c1');
select tests.logout();
select is((select status::text from public.no_show_claims where id = tests.id('c1')), 'rejected',
  'no_show_claims: an unlisted organizer and a player settle nothing');
select tests.login_as(tests.id('12'));
select lives_ok($$ insert into public.no_show_claims (id, game_id, claimed_by, absent_user_id) values (tests.id('c2'), tests.game(2), tests.id('03'), tests.id('04')) $$,
  'no_show_claims: an admin makes a claim');
select lives_ok($$ update public.no_show_claims set status = 'rejected', resolved_by = tests.id('12'), resolved_at = now() where id = tests.id('c2') $$,
  'no_show_claims: and settles it');
select is(public.settle_dispute(tests.game(2)) ->> 'settled', 'false', 'settle_dispute(): an admin may');
select is(public.restore_report(tests.game(2), '1-0'), false, 'restore_report(): and so may an admin');
select tests.logout();

-- 12. Reading is unchanged ------------------------------------------------------------------------------
select tests.login_as(tests.id('14'));
select is((select count(*) from public.events where id = tests.id('e102')), 1::bigint, 'an unlisted organizer still reads the league''s nights');
select tests.logout();

select * from finish();
rollback;
