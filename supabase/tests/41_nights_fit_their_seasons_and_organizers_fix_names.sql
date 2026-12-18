-- What the night form checks, held in the database for a request made by hand through the API:
-- a night is inside its season's days, a season's days
-- still hold its nights, and two seasons do not share a name. The owner and the service role are let
-- through, as the guardrails let them through. A date in the past is the form's to refuse, not the
-- database's, and this shows the database leaving it be. And an organizer fixing a player's name at
-- the table: a member's and an unsaved account's, audited, held to one member a name, which an
-- unsaved account's given name now is too; an admin likewise; a player and an anonymous visitor not.
--
-- It does not assume empty tables: its people, seasons and nights have ids and names of their own,
-- its days are counted from today, and every count is of its own rows.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- Test helpers, rolled back with the test.

-- Ids for this file's rows: tests.id('e001') is 41000000-0000-4000-8000-00000000e001.
create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('41000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

-- Noon on the club's clock, so many days from today: a night's start that is on that day whatever
-- the hour the suite runs at.
create or replace function tests.noon(p_days integer)
returns timestamptz language sql stable as $$
  select ((public.club_day(now()) + p_days) + time '12:00') at time zone 'America/New_York';
$$;
grant execute on function tests.noon(integer) to anon, authenticated, service_role;

-- A night insert as the API makes one, on the day given and in the season given.
create or replace function tests.insert_night(p_tail text, p_days integer, p_season uuid)
returns void language sql as $$
  insert into public.events (id, name, status, season_id, starts_at, checkin_opens_at, checkin_closes_at)
  values (tests.id(p_tail), 'Night ' || p_tail, 'draft', p_season,
          tests.noon(p_days), tests.noon(p_days) - interval '1 hour', tests.noon(p_days) + interval '3 hours');
$$;
grant execute on function tests.insert_night(text, integer, uuid) to anon, authenticated, service_role;

select tests.create_user(tests.id('11'), 'Org Fortyone', 'organizer');
select tests.create_user(tests.id('12'), 'Adm Fortyone', 'admin');
select tests.create_user(tests.id('13'), 'Pla Fortyone');

-- The club's day ----------------------------------------------------------------------------------
select is(public.club_day('2026-11-16 03:00:00+00'), date '2026-11-15',
  'club_day: 10 PM in Rookwood in November is still that day (EST)');
select is(public.club_day('2026-07-01 03:30:00+00'), date '2026-06-30',
  'club_day: and 11:30 PM in summer is too (EDT)');
select is(public.day_in_words(date '2026-11-30'), 'November 30, 2026', 'day_in_words says a day as the refusals do');

-- Seasons this file owns: "Forty-one spring" from 10 to 40 days on, "Forty-one autumn" from 60 to 90.
insert into public.seasons (id, name, starts_on, ends_on) values
  (tests.id('5a'), 'Forty-one spring', public.club_day(now()) + 10, public.club_day(now()) + 40),
  (tests.id('5b'), 'Forty-one autumn', public.club_day(now()) + 60, public.club_day(now()) + 90);

-- 1. A date in the past is the form's to refuse ---------------------------------------------------------
-- A night is moved to an earlier day through the API on purpose (an admin putting right a night saved
-- on the wrong day; an organizer moving one with no rated game), so a rule on new
-- nights alone would hold nothing. The database leaves it be, as tests/04 needs.
select tests.login_as(tests.id('11'));
select lives_ok($$ select tests.insert_night('e001', -7, null) $$, 'an organizer makes a night last week, as tests/04 does');
select lives_ok($$ select tests.insert_night('e002', 0, null) $$, 'and one today');
select tests.login_as(tests.id('12'));
select lives_ok($$ update public.events set starts_at = starts_at - interval '3 days', checkin_opens_at = checkin_opens_at - interval '3 days',
                     checkin_closes_at = checkin_closes_at - interval '3 days' where id = tests.id('e002') $$,
  'an admin moves a night to an earlier day, for a mistake put right');
select tests.logout();
select lives_ok($$ select tests.insert_night('e005', -365, null) $$, 'the owner makes a past night (a restore, a fixture)');
select tests.login_service_role();
select lives_ok($$ select tests.insert_night('e006', -400, tests.id('5a')) $$,
  'and so does the service role, in a season whose days it is outside');
select tests.logout();

-- 2. A night is inside its season's days -------------------------------------------------------------
select tests.login_as(tests.id('11'));
select lives_ok($$ select tests.insert_night('e011', 20, tests.id('5a')) $$, 'an organizer puts a night inside its season');
select lives_ok($$ select tests.insert_night('e012', 10, tests.id('5a')) $$, 'on its first day');
select lives_ok($$ select tests.insert_night('e013', 40, tests.id('5a')) $$, 'and on its last');
select throws_ok($$ select tests.insert_night('e014', 50, tests.id('5a')) $$, 'FSN01', null,
  'but not after it');
select throws_matching($$ select tests.insert_night('e014', 5, tests.id('5a')) $$,
  '^Forty-one spring runs from \w+ \d+, \d{4} to \w+ \d+, \d{4}, and this night is on \w+ \d+, \d{4}\. Put the night in the season it falls in, or in no season\.$',
  'nor before it, and the refusal says the season''s days and the night''s');
select throws_ok($$ update public.events set starts_at = tests.noon(55), checkin_opens_at = tests.noon(55) - interval '1 hour',
                     checkin_closes_at = tests.noon(55) + interval '1 hour' where id = tests.id('e011') $$,
  'FSN01', null, 'a night in a season cannot be moved outside its days');
select lives_ok($$ update public.events set starts_at = tests.noon(30), checkin_opens_at = tests.noon(30) - interval '1 hour',
                     checkin_closes_at = tests.noon(30) + interval '1 hour' where id = tests.id('e011') $$,
  'and can be moved to another of its days');
select throws_ok($$ update public.events set season_id = tests.id('5b') where id = tests.id('e011') $$, 'FSN01', null,
  'nor put in a season whose days it is outside');
select lives_ok($$ update public.events set season_id = null where id = tests.id('e011') $$, 'it can go in no season');
select lives_ok($$ update public.events set season_id = tests.id('5a') where id = tests.id('e011') $$, 'and back in its own');
select lives_ok($$ select tests.insert_night('e015', 70, tests.id('5b')) $$, 'a night goes in the other season on its days');
-- The service role's night e006 is outside its season. Saving it again unchanged, as the form does
-- with every save, is not refused: only a change of its day or its season is asked about.
select lives_ok($$ update public.events set name = 'Night e006, renamed', starts_at = starts_at, season_id = season_id where id = tests.id('e006') $$,
  'a night already outside its season is still saved when its day and season stay as they are');
select tests.logout();

-- 2. A season's days still hold its nights ------------------------------------------------------------
select tests.login_as(tests.id('11'));
-- The spring now has nights on days 10, 30 and 40, and e006 from long ago, which the service role put in it.
select lives_ok($$ update public.events set season_id = null where id = tests.id('e006') $$, 'the old night is taken out of the season');
select throws_ok($$ update public.seasons set ends_on = public.club_day(now()) + 35 where id = tests.id('5a') $$,
  'FSN01', 'Night e013, on ' || public.day_in_words(public.club_day(now()) + 40) || ', is in this season. Keep the season''s days around it, or move the night to another season first.',
  'an organizer cannot end a season before one of its nights, and is told which');
select throws_matching($$ update public.seasons set starts_on = public.club_day(now()) + 11 where id = tests.id('5a') $$,
  '^Night e012, on ', 'nor start it after one');
select lives_ok($$ update public.seasons set starts_on = public.club_day(now()) + 5, ends_on = public.club_day(now()) + 45 where id = tests.id('5a') $$,
  'but can widen it');
select lives_ok($$ update public.seasons set ends_on = public.club_day(now()) + 40 where id = tests.id('5a') $$,
  'or bring it in as far as its last night');
select tests.logout();

-- 3. Two seasons do not share a name -----------------------------------------------------------------
select tests.login_as(tests.id('11'));
select throws_ok($$ insert into public.seasons (id, name, starts_on, ends_on) values (tests.id('5c'), '  forty-one   SPRING ', current_date, current_date + 30) $$,
  'FSN01', 'There is already a season called Forty-one spring. Give this one a name of its own.',
  'an organizer cannot make a second season on a name, whatever the capitals and spaces');
select lives_ok($$ insert into public.seasons (id, name, starts_on, ends_on) values (tests.id('5c'), 'Forty-one winter', current_date, current_date + 30) $$,
  'a season of its own name is made');
select throws_ok($$ update public.seasons set name = 'Forty-one Autumn' where id = tests.id('5c') $$, 'FSN01', null,
  'nor rename one to another''s name');
select lives_ok($$ update public.seasons set name = 'FORTY-ONE WINTER' where id = tests.id('5c') $$,
  'but can change the capitals of its own');
select lives_ok($$ update public.seasons set ends_on = ends_on + 1 where id = tests.id('5c') $$,
  'and its days, with its name as it is');
select tests.login_as(tests.id('12'));
select throws_ok($$ insert into public.seasons (name, starts_on, ends_on) values ('Forty-one winter', current_date, current_date) $$, 'FSN01', null,
  'an admin is held to it too');
select tests.logout();
select lives_ok($$ insert into public.seasons (id, name, starts_on, ends_on) values (tests.id('5d'), 'Forty-one winter', current_date, current_date) $$,
  'the owner is not (a restore, the SQL editor)');
select tests.login_as(tests.id('11'));
select lives_ok($$ update public.seasons set ends_on = ends_on + 2 where id = tests.id('5d') $$,
  'and a pair already on one name is still saved while the name stays as it is');
select tests.logout();

-- 3. An organizer fixes a name at the table ------------------------------------------------------
-- Members: Ada and Bo have saved their profiles. Cy's account has not, so it is on the made-up name,
-- "Player 41000000", as one is that signs in by email. A removed player's placeholder too.
select tests.create_user(tests.id('14'), 'Ada Fortyone');
select tests.create_user(tests.id('15'), 'Bo Fortyone');
select tests.create_user(tests.id('16'), '');
update public.profiles set confirmed_at = now() - interval '1 day' where id in (tests.id('11'), tests.id('12'), tests.id('13'), tests.id('14'), tests.id('15'));
insert into public.profiles (id, display_name, removed_at, confirmed_at) values (tests.id('17'), 'Former player Fortyone', now(), now());
select is((select display_name from public.profiles where id = tests.id('16')), 'Player 41000000',
  'an account nobody has named is on the made-up name');

select tests.login_as(tests.id('11'));
select lives_ok($$ update public.profiles set display_name = 'Ada Fortyone-Lee' where id = tests.id('14') $$,
  'an organizer renames a member who saved their own name');
select is((select display_name from public.profiles where id = tests.id('14')), 'Ada Fortyone-Lee', 'and the name is changed');
select tests.logout();
select isnt((select confirmed_at from public.profiles where id = tests.id('14')), null::timestamptz, 'she is a member still');
select results_eq(
  $$ select actor_id, actor_role::text, old_value ->> 'display_name', new_value ->> 'display_name'
       from public.audit_log where table_name = 'profiles' and row_id = tests.id('14')::text and action = 'UPDATE' $$,
  $$ values (tests.id('11'), 'organizer', 'Ada Fortyone', 'Ada Fortyone-Lee') $$,
  'the audit log says who renamed her, from what, to what'
);

select tests.login_as(tests.id('11'));
select throws_ok($$ update public.profiles set display_name = 'BO fortyone' where id = tests.id('16') $$,
  '23505', 'Someone else here already goes by that name.',
  'an organizer cannot give an account nobody has saved a name a member goes by');
select throws_ok($$ update public.profiles set display_name = 'Bo Fortyone' where id = tests.id('14') $$,
  '23505', null, 'nor rename a member onto another member''s name');
select lives_ok($$ update public.profiles set display_name = 'Cy Fortyone' where id = tests.id('16') $$,
  'an organizer names the account nobody has saved');
select lives_ok($$ update public.profiles set display_name = 'CY FORTYONE' where id = tests.id('16') $$,
  'and changes its capitals');
select throws_ok($$ update public.profiles set display_name = '   ' where id = tests.id('15') $$,
  '23514', null, 'a name has to show something');
select throws_ok($$ update public.profiles set display_name = repeat('x', 61) where id = tests.id('15') $$,
  '23514', null, 'and fit the length the database allows');
select throws_ok($$ update public.profiles set display_name = 'Fortyone Ghost' where id = tests.id('17') $$,
  '42501', 'a former player''s profile cannot be changed', 'a removed player''s placeholder cannot be renamed');
select tests.logout();
select is((select confirmed_at from public.profiles where id = tests.id('16')), null::timestamptz,
  'the organizer''s name does not save the profile for its owner, who is still asked to');
select is((select terms_version from public.profiles where id = tests.id('16')), null::integer,
  'nor agree to the rules and terms for them');
select is(
  (select count(*) from public.audit_log where table_name = 'profiles' and row_id = tests.id('16')::text and action = 'UPDATE' and actor_id = tests.id('11')),
  2::bigint, 'both names given to the account are in the audit log'
);

-- The owner's first save takes the name the organizer gave, and from then on it is a member's.
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id = tests.id('16');
select tests.login_as(tests.id('16'));
select lives_ok($$ update public.profiles set display_name = 'Cy Fortyone' where id = tests.id('16') $$,
  'Cy saves the name the organizer gave, as their own');
select tests.login_as(tests.id('13'));
select throws_ok($$ update public.profiles set display_name = 'cy fortyone' where id = tests.id('13') $$, '23505', null,
  'and nobody else can take it');

-- An admin renames too; a player and an anonymous visitor cannot rename anyone.
select tests.login_as(tests.id('12'));
select lives_ok($$ update public.profiles set display_name = 'Bo Fortyone Jr' where id = tests.id('15') $$, 'an admin renames a member');
select results_eq(
  $$ select actor_role::text, new_value ->> 'display_name' from public.audit_log
      where table_name = 'profiles' and row_id = tests.id('15')::text and action = 'UPDATE' $$,
  $$ values ('admin', 'Bo Fortyone Jr') $$, 'audited as the admin''s');
select tests.login_as(tests.id('13'));
select results_eq(
  $$ with renamed as (update public.profiles set display_name = 'Taken by Pla' where id = tests.id('15') returning 1) select count(*) from renamed $$,
  $$ values (0::bigint) $$, 'a player renames nobody else: the policies change no row');
select tests.logout();
select tests.login_anon();
select throws_ok($$ update public.profiles set display_name = 'Taken by anon' where id = tests.id('15') $$, '42501', null,
  'and an anonymous visitor is refused outright');
select tests.logout();
select is((select display_name from public.profiles where id = tests.id('15')), 'Bo Fortyone Jr', 'Bo''s name is the admin''s still');
select ok(
  (select p.prosecdef from pg_proc p where p.oid = 'public.profiles_one_member_to_a_name()'::regprocedure)
  and not has_function_privilege('authenticated', 'public.profiles_one_member_to_a_name()', 'EXECUTE'),
  'the name rule still runs as its owner, and no API role can call it'
);

-- A player and an anonymous visitor: the policies already keep both out --------------------------------
select tests.login_as(tests.id('13'));
select throws_ok($$ insert into public.seasons (name, starts_on, ends_on) values ('Forty-one player season', current_date, current_date) $$, '42501', null,
  'a player cannot make a season');
select throws_ok($$ select tests.insert_night('e021', 3, null) $$, '42501', null, 'nor a night');
select tests.logout();
select tests.login_anon();
select throws_ok($$ insert into public.events (id, name, status, starts_at, checkin_opens_at, checkin_closes_at)
                   values (tests.id('e022'), 'Night e022', 'draft', now() + interval '3 days', now() + interval '3 days' - interval '1 hour', now() + interval '3 days') $$,
  '42501', null, 'nor can an anonymous visitor');
select tests.logout();

select is((select count(*) from public.events where id in (tests.id('e014'), tests.id('e021'), tests.id('e022'))),
  0::bigint, 'nothing refused was written');

select ok(
  has_function_privilege('authenticated', 'public.club_day(timestamptz)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.club_day(timestamptz)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.day_in_words(date)', 'EXECUTE'),
  'the two helpers are for signed-in members, whose writes run them, and not for an anonymous visitor'
);
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p
    where p.proname in ('events_fit_the_calendar', 'seasons_hold_their_nights_and_names') and p.prosecdef),
  null::text[],
  'the triggers look at who is asking, so they run as the caller'
);

-- 4. A player and an organizer at the same instant ---------------------------------------------------
-- Seeing the circle needs two connections, which pgTAP cannot hold:
-- supabase/races/a-player-and-an-organizer-at-the-same-instant.sh runs all four schedules. Here, in
-- one connection: that each of the four takes the night and then the player's row, and how
-- (pgrowlocks reads the row locks this transaction holds), and that each skips a player's row a
-- delete holds rather than wait for it, holding the night.
create extension if not exists pgrowlocks with schema extensions;
select tests.create_user(tests.id('51'), 'Una Fortyone');
select tests.create_user(tests.id('52'), 'Vic Fortyone');
select tests.create_user(tests.id('53'), 'Wyn Fortyone');
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings, spaces)
values (tests.id('e051'), 'Night e051', 'swiss', 'open', now() + interval '2 hours', now() - interval '1 hour', now() + interval '3 hours', '{"rounds": 3}', 2);
insert into public.event_signups (event_id, user_id) values (tests.id('e051'), tests.id('51'));
insert into public.event_signups (event_id, user_id) values (tests.id('e051'), tests.id('52'));
insert into public.event_signups (event_id, user_id) values (tests.id('e051'), tests.id('53'));
insert into public.event_checkins (event_id, user_id) values (tests.id('e051'), tests.id('51'));
select is((select place::text from public.event_signups where event_id = tests.id('e051') and user_id = tests.id('53')), 'waiting',
  'the night is full, and Wyn waits');

-- The lock modes this transaction holds on one row, by the row's own table and key.
create or replace function tests.held(p_table regclass, p_where text)
returns text[] language plpgsql as $$
declare
  v_modes text[];
begin
  execute format('select p.modes from extensions.pgrowlocks(%L) p join %s t on t.ctid = p.locked_row where %s', p_table::text, p_table, p_where)
    into v_modes;
  return v_modes;
end $$;

-- An organizer checks in Vic, who has a space: the check-in holds the night, then Vic's sign-up.
select tests.login_as(tests.id('11'));
insert into public.event_checkins (event_id, user_id) values (tests.id('e051'), tests.id('52'));
select tests.logout();
select ok('For No Key Update' = any(tests.held('public.events', format('t.id = %L', tests.id('e051')))),
  'a check-in on a night with a limit holds the night');
select ok('For Update' = any(tests.held('public.event_signups', format('t.event_id = %L and t.user_id = %L', tests.id('e051'), tests.id('52')))),
  'and the player''s sign-up, which it may move in');

-- An organizer asks for a bye for Una: the night, for update, then her check-in, key share.
select tests.login_as(tests.id('11'));
select is(public.request_bye(tests.id('e051'), 2, tests.id('51')), '{"created": true}'::jsonb, 'an organizer asks for a bye for Una');
select tests.logout();
select ok('For Update' = any(tests.held('public.events', format('t.id = %L', tests.id('e051')))),
  'asking holds the night as pairing does');
select ok('For Key Share' = any(tests.held('public.event_checkins', format('t.event_id = %L and t.user_id = %L', tests.id('e051'), tests.id('51')))),
  'and the check-in the bye belongs to, before the bye is written');
select tests.login_as(tests.id('11'));
select is(public.withdraw_bye(tests.id('e051'), 2, tests.id('51')), '{"deleted": true}'::jsonb, 'and takes it back');
-- Wyn is moved up: not a row anyone else holds, so it is moved as before.
select results_eq($$ select moved from public.move_up(tests.id('e051'), tests.id('53')) $$, $$ values (true) $$, 'and moves Wyn up');
select tests.logout();

-- Each skips a player's row held by another rather than wait for it holding the night. A held row
-- cannot be made in one connection, so this reads the four functions' own words.
select ok(pg_get_functiondef('public.move_up(uuid, uuid)'::regprocedure) ~ 'p_player for update skip locked;',
  'move_up() skips a waiting row a player giving up their place holds');
select ok(pg_get_functiondef('public.event_checkins_need_a_space()'::regprocedure) ~ 'for update skip locked;',
  'a check-in skips a sign-up a player giving up their place holds');
select ok(pg_get_functiondef('public.request_bye(uuid, integer, uuid)'::regprocedure) ~ 'for key share skip locked;',
  'request_bye() skips a check-in a player leaving holds');
select ok(pg_get_functiondef('public.withdraw_bye(uuid, integer, uuid)'::regprocedure) ~ 'for key share skip locked;',
  'withdraw_bye() skips a check-in a player leaving holds');

select * from finish();
rollback;
