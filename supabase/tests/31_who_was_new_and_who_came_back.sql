-- The came-back board: came_back_first_timers() and came_back_nights().
--
-- Every definition the board rests on, with made-up nights: what makes a night someone's first
-- (a check-in that stands or a game, on a night that is open or closed; not a draft, not a
-- cancelled night, not a check-in taken back before round one; and the first ever, not the first
-- in the season), what counts as coming back (a later night that starts within four weeks on the
-- club's clock, the last minute included and the next minute not, across both changes of the
-- clocks), a first-timer whose four weeks are not up (not known, unless they already came back),
-- a player who left early, a bye, a removed player under their placeholder, the night's headcount
-- at round one, and who may read any of it.
--
-- Everything is scoped to a season of this file's own, so rows left by the browser rehearsal or
-- another test do not change a count.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- A night of this file's season. Check-in opens an hour before it starts and closes at the start.
create or replace function tests.night(p_id uuid, p_name text, p_starts timestamptz, p_status public.event_status default 'closed', p_season uuid default '31000000-0000-4000-8000-00000000c001')
returns uuid language sql as $$
  insert into public.events (id, season_id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings)
  values (p_id, p_season, p_name, 'swiss', p_status, p_starts, p_starts - interval '1 hour', p_starts, '{"rounds": 3}')
  returning id;
$$;

-- A final game in round p_round of a night, making the round if it is not there yet. No Black is a bye.
create or replace function tests.game(p_event uuid, p_round smallint, p_board smallint, p_white uuid, p_black uuid)
returns void language plpgsql as $$
declare
  v_round uuid;
begin
  insert into public.rounds (event_id, number, status) values (p_event, p_round, 'complete')
  on conflict (event_id, section_id, number) do nothing;
  select id into v_round from public.rounds where event_id = p_event and number = p_round;
  insert into public.games (round_id, board, white_id, black_id, result, result_status)
  values (v_round, p_board, p_white, p_black, case when p_black is null then '+/-' else '1/2-1/2' end::public.game_result, 'final');
end $$;

create or replace function tests.checkin(p_event uuid, p_user uuid)
returns void language sql as $$
  insert into public.event_checkins (event_id, user_id) values (p_event, p_user);
$$;

-- The board's first-timers for the file's season, a line each, oldest night first:
-- "night: name, yes" (came back), "no", or "not known".
create or replace function tests.first_timers()
returns text[] language sql as $$
  select coalesce(array_agg(
           e.name || ': ' || t.display_name || ', ' || case t.came_back when true then 'yes' when false then 'no' else 'not known' end
           order by t.starts_at, t.display_name), '{}')
    from public.came_back_first_timers('31000000-0000-4000-8000-00000000c001') t
    join public.events e on e.id = t.event_id;
$$;

-- One night's row of came_back_nights(), as "round one, came, new, back, not back, not known".
create or replace function tests.counts(p_event uuid)
returns text language sql as $$
  select coalesce(n.at_round_one::text, '-') || ', ' || n.came || ', ' || n.new_players || ', ' || n.came_back || ', '
           || n.not_back || ', ' || n.not_known
    from public.came_back_nights('31000000-0000-4000-8000-00000000c001') n
   where n.event_id = p_event;
$$;

-- The people. Olu organizes, Mo is an admin, Pat is a player who is not on the board's side.
select tests.create_user('31000000-0000-4000-8000-000000000001', 'Ana Thirtyone');
select tests.create_user('31000000-0000-4000-8000-000000000002', 'Bo Thirtyone');
select tests.create_user('31000000-0000-4000-8000-000000000003', 'Cy Thirtyone');
select tests.create_user('31000000-0000-4000-8000-000000000004', 'Di Thirtyone');
select tests.create_user('31000000-0000-4000-8000-000000000005', 'Eve Thirtyone');
select tests.create_user('31000000-0000-4000-8000-000000000006', 'Fay Thirtyone');
select tests.create_user('31000000-0000-4000-8000-000000000007', 'Max Thirtyone');
select tests.create_user('31000000-0000-4000-8000-000000000008', 'Lou Thirtyone');
select tests.create_user('31000000-0000-4000-8000-000000000009', 'Gus Thirtyone');
select tests.create_user('31000000-0000-4000-8000-000000000010', 'Hal Thirtyone');
select tests.create_user('31000000-0000-4000-8000-000000000011', 'Jo Thirtyone');
select tests.create_user('31000000-0000-4000-8000-000000000012', 'Ivy Thirtyone');
select tests.create_user('31000000-0000-4000-8000-000000000013', 'Kit Thirtyone');
select tests.create_user('31000000-0000-4000-8000-000000000014', 'Kim Thirtyone');
select tests.create_user('31000000-0000-4000-8000-000000000021', 'Olu Thirtyone', 'organizer');
select tests.create_user('31000000-0000-4000-8000-000000000022', 'Mo Thirtyone', 'admin');
select tests.create_user('31000000-0000-4000-8000-000000000023', 'Pat Thirtyone');

insert into public.seasons (id, name, starts_on, ends_on) values
  ('31000000-0000-4000-8000-00000000c001', 'Came-back test season', '2025-10-01', '2027-12-31');

-- The nights. Tuesdays at 7 PM in Rookwood unless they say otherwise. The clocks went back on
-- 2 November 2025 and forward on 8 March 2026.
select tests.night('31000000-0000-4000-8000-00000000e000', 'Before the season', '2025-09-02 23:00+00', 'closed', null);
select tests.night('31000000-0000-4000-8000-00000000e0d0', 'Draft night', '2025-10-01 23:00+00', 'draft');
select tests.night('31000000-0000-4000-8000-00000000e0c0', 'Cancelled night', '2025-10-07 23:00+00', 'cancelled');
select tests.night('31000000-0000-4000-8000-00000000e001', 'Night 1', '2025-10-14 23:00+00');            -- 7 PM EDT
select tests.night('31000000-0000-4000-8000-00000000e002', 'Night 2', '2025-10-21 23:00+00');
select tests.night('31000000-0000-4000-8000-00000000e003', 'Night 3', '2025-10-28 23:00+00');
select tests.night('31000000-0000-4000-8000-00000000e005', 'Four weeks on', '2025-11-12 00:00+00');      -- 7 PM EST, 11 Nov
select tests.night('31000000-0000-4000-8000-00000000e006', 'A minute late', '2025-11-12 00:01+00');      -- 7:01 PM EST
select tests.night('31000000-0000-4000-8000-00000000e011', 'Winter night', '2026-02-18 00:00+00');       -- 7 PM EST, 17 Feb
select tests.night('31000000-0000-4000-8000-00000000e012', 'Spring forward', '2026-03-17 23:00+00');     -- 7 PM EDT, 17 Mar
select tests.night('31000000-0000-4000-8000-00000000e013', 'A minute after', '2026-03-17 23:01+00');     -- 7:01 PM EDT
select tests.night('31000000-0000-4000-8000-00000000e020', 'Twenty-nine days ago', now() - interval '29 days');
select tests.night('31000000-0000-4000-8000-00000000e021', 'Ten days ago', now() - interval '10 days');
select tests.night('31000000-0000-4000-8000-00000000e022', 'Three days ago', now() - interval '3 days');
-- Never closed: an organizer forgot. People still came.
select tests.night('31000000-0000-4000-8000-00000000e023', 'Last night', now() - interval '1 day', 'open');

-- Who came.
-- Max came before the season began, so Night 1 is not his first night.
select tests.checkin('31000000-0000-4000-8000-00000000e000', '31000000-0000-4000-8000-000000000007');
-- Eve was checked in to a draft and to a night that was cancelled. Neither happened.
select tests.checkin('31000000-0000-4000-8000-00000000e0d0', '31000000-0000-4000-8000-000000000005');
select tests.checkin('31000000-0000-4000-8000-00000000e0c0', '31000000-0000-4000-8000-000000000005');
-- Night 1: Ana, Bo, Cy and Max check in; Di checks in too.
select tests.checkin('31000000-0000-4000-8000-00000000e001', id) from unnest(array[
  '31000000-0000-4000-8000-000000000001', '31000000-0000-4000-8000-000000000002', '31000000-0000-4000-8000-000000000003',
  '31000000-0000-4000-8000-000000000007', '31000000-0000-4000-8000-000000000004']::uuid[]) id;
select tests.game('31000000-0000-4000-8000-00000000e001', 1::smallint, 1::smallint, '31000000-0000-4000-8000-000000000001', '31000000-0000-4000-8000-000000000002');
select tests.game('31000000-0000-4000-8000-00000000e001', 1::smallint, 2::smallint, '31000000-0000-4000-8000-000000000003', '31000000-0000-4000-8000-000000000007');
-- Di leaves before round one is paired, which takes her check-in back. Cy leaves
-- after round one: his game says he came.
delete from public.event_checkins
 where event_id = '31000000-0000-4000-8000-00000000e001'
   and user_id in ('31000000-0000-4000-8000-000000000004', '31000000-0000-4000-8000-000000000003');
-- Night 2: Di, Eve and Fay are all new. Fay plays Eve; Di checks in after the last round.
select tests.checkin('31000000-0000-4000-8000-00000000e002', id) from unnest(array[
  '31000000-0000-4000-8000-000000000004', '31000000-0000-4000-8000-000000000005', '31000000-0000-4000-8000-000000000006']::uuid[]) id;
select tests.game('31000000-0000-4000-8000-00000000e002', 1::smallint, 1::smallint, '31000000-0000-4000-8000-000000000006', '31000000-0000-4000-8000-000000000005');
-- Night 3: Fay plays Di, who never checked in that week; Lou, never checked in either, has the bye.
select tests.game('31000000-0000-4000-8000-00000000e003', 1::smallint, 1::smallint, '31000000-0000-4000-8000-000000000006', '31000000-0000-4000-8000-000000000004');
select tests.game('31000000-0000-4000-8000-00000000e003', 1::smallint, 2::smallint, '31000000-0000-4000-8000-000000000008', null);
-- Four weeks after Night 1, to the minute, across the clocks going back: Ana has a bye.
select tests.game('31000000-0000-4000-8000-00000000e005', 1::smallint, 1::smallint, '31000000-0000-4000-8000-000000000001', null);
-- A minute after that: Bo checks in after the last round is paired and plays nothing.
select tests.checkin('31000000-0000-4000-8000-00000000e006', '31000000-0000-4000-8000-000000000002');
-- Across the clocks going forward: Gus comes back at four weeks to the minute, Hal a minute after.
select tests.checkin('31000000-0000-4000-8000-00000000e011', '31000000-0000-4000-8000-000000000009');
select tests.checkin('31000000-0000-4000-8000-00000000e011', '31000000-0000-4000-8000-000000000010');
select tests.checkin('31000000-0000-4000-8000-00000000e012', '31000000-0000-4000-8000-000000000009');
select tests.checkin('31000000-0000-4000-8000-00000000e013', '31000000-0000-4000-8000-000000000010');
-- Lately: Kit came 29 days ago and not since. Jo and Kim came ten days ago, and Jo came back three
-- days ago. Ivy came last night.
select tests.checkin('31000000-0000-4000-8000-00000000e020', '31000000-0000-4000-8000-000000000013');
select tests.checkin('31000000-0000-4000-8000-00000000e021', '31000000-0000-4000-8000-000000000011');
select tests.checkin('31000000-0000-4000-8000-00000000e021', '31000000-0000-4000-8000-000000000014');
select tests.checkin('31000000-0000-4000-8000-00000000e022', '31000000-0000-4000-8000-000000000011');
select tests.checkin('31000000-0000-4000-8000-00000000e023', '31000000-0000-4000-8000-000000000012');

-- How they heard about the club: each player answers for themselves, once ------------------------

select tests.login_as('31000000-0000-4000-8000-000000000001');
select lives_ok($$ insert into public.how_they_heard (user_id, source) values ('31000000-0000-4000-8000-000000000001', 'instagram') $$,
  'a player says how they heard about the club');
select throws_ok($$ insert into public.how_they_heard (user_id, source) values ('31000000-0000-4000-8000-000000000001', 'reddit') $$,
  '23505', null, 'once: a second answer is refused');
select throws_ok($$ insert into public.how_they_heard (user_id, source) values ('31000000-0000-4000-8000-000000000002', 'reddit') $$,
  '42501', null, 'a player cannot answer for somebody else');
select throws_ok($$ insert into public.how_they_heard (user_id, source, answered_at) values ('31000000-0000-4000-8000-000000000001', 'reddit', now() - interval '1 year') $$,
  '42501', null, 'nor say when they answered: that is the database''s');
select throws_ok($$ update public.how_they_heard set source = 'reddit' where user_id = '31000000-0000-4000-8000-000000000001' $$,
  '42501', null, 'a player cannot change their answer');
select throws_ok($$ delete from public.how_they_heard where user_id = '31000000-0000-4000-8000-000000000001' $$,
  '42501', null, 'nor delete it');
select results_eq($$ select source::text from public.how_they_heard $$, $$ values ('instagram') $$,
  'a player reads their own answer, and nobody else''s');
-- The others answer for themselves too. Cy says nothing, as he may.
select tests.login_as('31000000-0000-4000-8000-000000000002');
insert into public.how_they_heard (user_id, source) values ('31000000-0000-4000-8000-000000000002', 'friend');
select is((select count(*)::integer from public.how_they_heard), 1, 'Bo reads only his own answer, not Ana''s');
select tests.login_as('31000000-0000-4000-8000-000000000004');
insert into public.how_they_heard (user_id, source) values ('31000000-0000-4000-8000-000000000004', 'walked_by');
select tests.login_as('31000000-0000-4000-8000-000000000006');
insert into public.how_they_heard (user_id, source) values ('31000000-0000-4000-8000-000000000006', 'friend');
select tests.login_as('31000000-0000-4000-8000-000000000005');
insert into public.how_they_heard (user_id, source) values ('31000000-0000-4000-8000-000000000005', 'other');

select tests.login_as('31000000-0000-4000-8000-000000000021');
select throws_ok($$ update public.how_they_heard set source = 'reddit' where user_id = '31000000-0000-4000-8000-000000000002' $$,
  '42501', null, 'an organizer cannot change an answer');
select throws_ok($$ delete from public.how_they_heard where user_id = '31000000-0000-4000-8000-000000000002' $$,
  '42501', null, 'nor delete one');
select throws_ok($$ insert into public.how_they_heard (user_id, source) values ('31000000-0000-4000-8000-000000000003', 'reddit') $$,
  '42501', null, 'nor answer for a player');
select is((select count(*)::integer from public.how_they_heard where user_id::text like '31000000-%'), 5,
  'an organizer reads every answer');
select tests.login_as('31000000-0000-4000-8000-000000000022');
select is((select count(*)::integer from public.how_they_heard where user_id::text like '31000000-%'), 5,
  'so does an admin');
select tests.login_anon();
select throws_ok($$ select * from public.how_they_heard $$, '42501', null, 'an anonymous visitor reads no answer');
select throws_ok($$ insert into public.how_they_heard (user_id, source) values ('31000000-0000-4000-8000-000000000003', 'reddit') $$,
  '42501', null, 'and writes none');
select tests.logout();
select ok(not exists (select 1 from information_schema.role_table_grants where table_name = 'how_they_heard' and grantee = 'anon'),
  'anon has no grant on how_they_heard');

-- Who may call it ---------------------------------------------------------------------------------

select ok(not has_function_privilege('anon', 'public.came_back_first_timers(uuid, timestamptz, timestamptz)', 'EXECUTE'),
  'anon has no grant on came_back_first_timers()');
select ok(not has_function_privilege('anon', 'public.came_back_nights(uuid, timestamptz, timestamptz)', 'EXECUTE'),
  'anon has no grant on came_back_nights()');
select is(
  (select array_agg(prosecdef order by proname) from pg_proc
    where oid in ('public.came_back_first_timers(uuid, timestamptz, timestamptz)'::regprocedure,
                  'public.came_back_nights(uuid, timestamptz, timestamptz)'::regprocedure)),
  array[false, false],
  'both are security invoker: they read under the caller''s own row-level security, and open nothing');

select tests.login_anon();
select throws_ok($$ select * from public.came_back_first_timers() $$, '42501', null, 'an anonymous visitor cannot read the first-timers');
select throws_ok($$ select * from public.came_back_nights() $$, '42501', null, 'an anonymous visitor cannot read the nights');
select tests.login_as('31000000-0000-4000-8000-000000000023');
select throws_ok($$ select * from public.came_back_first_timers() $$, '42501',
  'only an organizer or an admin can see who was new and who came back', 'a player cannot read the first-timers');
select throws_ok($$ select * from public.came_back_nights() $$, '42501',
  'only an organizer or an admin can see who was new and who came back', 'a player cannot read the nights');
select throws_ok($$ select * from public.came_back_first_timers() $$, '42501', null,
  'a player cannot read their own line on it either');
select tests.login_as('31000000-0000-4000-8000-000000000005');
select throws_ok($$ select * from public.came_back_nights('31000000-0000-4000-8000-00000000c001') $$, '42501', null,
  'a player who is on the board cannot read it');
select tests.logout();

-- What it says ------------------------------------------------------------------------------------

select tests.login_as('31000000-0000-4000-8000-000000000021');

select is(
  tests.first_timers(),
  array[
    'Night 1: Ana Thirtyone, yes',
    'Night 1: Bo Thirtyone, no',
    'Night 1: Cy Thirtyone, no',
    'Night 2: Di Thirtyone, yes',
    'Night 2: Eve Thirtyone, no',
    'Night 2: Fay Thirtyone, yes',
    'Night 3: Lou Thirtyone, no',
    'Winter night: Gus Thirtyone, yes',
    'Winter night: Hal Thirtyone, no',
    'Twenty-nine days ago: Kit Thirtyone, no',
    'Ten days ago: Jo Thirtyone, yes',
    'Ten days ago: Kim Thirtyone, not known',
    'Last night: Ivy Thirtyone, not known'
  ],
  'an organizer reads every first-timer of the season, on their first night, and whether they came back');

-- One definition at a time.
select ok(not exists (select 1 from public.came_back_first_timers('31000000-0000-4000-8000-00000000c001') where player_id = '31000000-0000-4000-8000-000000000007'),
  'a first night is the first ever: Max came before the season, so he is nobody''s first-timer in it');
select is(
  (select e.name from public.came_back_first_timers() t join public.events e on e.id = t.event_id where t.player_id = '31000000-0000-4000-8000-000000000007'),
  'Before the season',
  'with no season given, Max''s first night is the one before the season');
select is(
  (select e.name from public.came_back_first_timers() t join public.events e on e.id = t.event_id where t.player_id = '31000000-0000-4000-8000-000000000005'),
  'Night 2',
  'a draft and a cancelled night are nobody''s first night: Eve was checked in to both, and her first is Night 2');
select is(
  (select e.name from public.came_back_first_timers() t join public.events e on e.id = t.event_id where t.player_id = '31000000-0000-4000-8000-000000000004'),
  'Night 2',
  'a check-in taken back before round one leaves no trace: Di''s first night is Night 2, not Night 1');
select is(
  (select e.name from public.came_back_first_timers() t join public.events e on e.id = t.event_id where t.player_id = '31000000-0000-4000-8000-000000000003'),
  'Night 1',
  'a player who left after round one came: Cy''s game on Night 1 makes it his first night');
select is(
  (select e.name from public.came_back_first_timers() t join public.events e on e.id = t.event_id where t.player_id = '31000000-0000-4000-8000-000000000008'),
  'Night 3',
  'a bye is a game: Lou, with a bye and no check-in, came to Night 3');
select is(
  (select e.name from public.came_back_first_timers() t join public.events e on e.id = t.event_id where t.player_id = '31000000-0000-4000-8000-000000000004' and t.came_back),
  'Night 2',
  'and Di came back to Night 3 by a game alone, with no check-in that week');

-- The four weeks, on the club's clock.
select results_eq(
  $$ select t.came_back, b.name, t.known_by from public.came_back_first_timers() t left join public.events b on b.id = t.back_event_id
      where t.player_id = '31000000-0000-4000-8000-000000000001' $$,
  $$ values (true, 'Four weeks on'::text, '2025-11-12 00:00+00'::timestamptz) $$,
  'after the clocks go back, a night four weeks on to the minute (7 PM to 7 PM, 673 hours) is coming back');
select is(
  (select came_back from public.came_back_first_timers() where player_id = '31000000-0000-4000-8000-000000000002'),
  false,
  'and a night a minute later is not, even with a check-in that stands: Bo did not come back');
select results_eq(
  $$ select t.came_back, b.name, t.known_by from public.came_back_first_timers() t left join public.events b on b.id = t.back_event_id
      where t.player_id = '31000000-0000-4000-8000-000000000009' $$,
  $$ values (true, 'Spring forward'::text, '2026-03-17 23:00+00'::timestamptz) $$,
  'after the clocks go forward, four weeks on to the minute (671 hours) is coming back');
select is(
  (select came_back from public.came_back_first_timers() where player_id = '31000000-0000-4000-8000-000000000010'),
  false,
  'and a minute later is not, though it is inside 672 hours: Hal did not come back');

-- Not known yet.
select is(
  (select came_back from public.came_back_first_timers() where player_id = '31000000-0000-4000-8000-000000000012'),
  null,
  'a first night on a night that was never closed counts, and with four weeks to go Ivy is not known either way');
select is(
  (select came_back from public.came_back_first_timers() where player_id = '31000000-0000-4000-8000-000000000014'),
  null,
  'ten days on, not back yet, is not known: not a no');
select is(
  (select came_back from public.came_back_first_timers() where player_id = '31000000-0000-4000-8000-000000000011'),
  true,
  'ten days on and already back is a yes, before the four weeks are up');
select is(
  (select came_back from public.came_back_first_timers() where player_id = '31000000-0000-4000-8000-000000000013'),
  false,
  'twenty-nine days on and not back is a no');
select ok(
  (select known_by > now() from public.came_back_first_timers() where player_id = '31000000-0000-4000-8000-000000000014')
  and (select known_by < now() from public.came_back_first_timers() where player_id = '31000000-0000-4000-8000-000000000013'),
  'known_by says when the four weeks are up');

-- The nights.
select is(tests.counts('31000000-0000-4000-8000-00000000e001'), '4, 4, 3, 1, 2, 0',
  'Night 1: four at round one, four came (Max too, and Cy, who left), three new, one back, two not');
select is(tests.counts('31000000-0000-4000-8000-00000000e002'), '2, 3, 3, 2, 1, 0',
  'Night 2: two at round one, three came (Di after the last round), three new, two back, one not');
select is(tests.counts('31000000-0000-4000-8000-00000000e003'), '3, 3, 1, 0, 1, 0',
  'Night 3: the bye counts at round one, and Lou is its one first-timer');
select is(tests.counts('31000000-0000-4000-8000-00000000e006'), '-, 1, 0, 0, 0, 0',
  'a night with no round paired has no headcount at round one, and still counts who came');
select is(tests.counts('31000000-0000-4000-8000-00000000e021'), '-, 2, 2, 1, 0, 1',
  'ten days ago: two new, one back and one not known yet');
select is(tests.counts('31000000-0000-4000-8000-00000000e023'), '-, 1, 1, 0, 0, 1',
  'a night still open is on the board with its first-timer');
select is(
  (select array_agg(name order by starts_at) from public.came_back_nights('31000000-0000-4000-8000-00000000c001')),
  array['Night 1', 'Night 2', 'Night 3', 'Four weeks on', 'A minute late', 'Winter night', 'Spring forward', 'A minute after',
        'Twenty-nine days ago', 'Ten days ago', 'Three days ago', 'Last night'],
  'a row for every open and closed night of the season, with no first-timers or with some, and none for the draft or the cancelled night');
select is(
  (select array_agg(name order by ordinality) from public.came_back_nights('31000000-0000-4000-8000-00000000c001') with ordinality),
  (select array_agg(name order by starts_at desc) from public.came_back_nights('31000000-0000-4000-8000-00000000c001')),
  'newest first');
select is(
  (select sum(new_players)::integer from public.came_back_nights('31000000-0000-4000-8000-00000000c001')),
  (select count(*)::integer from public.came_back_first_timers('31000000-0000-4000-8000-00000000c001')),
  'the nights'' counts of first-timers add up to the list of them');
select results_eq(
  $$ select season_name, status from public.came_back_nights('31000000-0000-4000-8000-00000000c001') where name in ('Night 1', 'Last night') order by starts_at $$,
  $$ values ('Came-back test season'::text, 'closed'::public.event_status), ('Came-back test season', 'open') $$,
  'each night carries its season and whether it is closed');

select is(
  (select known_by from public.came_back_nights('31000000-0000-4000-8000-00000000c001') where event_id = '31000000-0000-4000-8000-00000000e001'),
  '2025-11-12 00:00+00'::timestamptz,
  'each night says when its four weeks are up, on the club''s clock');

-- How they heard, per night and per first-timer.
select results_eq(
  $$ select heard_instagram, heard_reddit, heard_friend, heard_walked_by, heard_other
       from public.came_back_nights('31000000-0000-4000-8000-00000000c001') where event_id = '31000000-0000-4000-8000-00000000e001' $$,
  $$ values (1, 0, 1, 0, 0) $$,
  'Night 1: of its three first-timers, one heard on Instagram, one from a friend, and Cy did not say');
select results_eq(
  $$ select heard_instagram, heard_reddit, heard_friend, heard_walked_by, heard_other
       from public.came_back_nights('31000000-0000-4000-8000-00000000c001') where event_id = '31000000-0000-4000-8000-00000000e002' $$,
  $$ values (0, 0, 1, 1, 1) $$,
  'Night 2: a friend, walked by, and something else');
select results_eq(
  $$ select heard::text from public.came_back_first_timers() where player_id in ('31000000-0000-4000-8000-000000000001', '31000000-0000-4000-8000-000000000003') order by display_name $$,
  $$ values ('instagram'), (null) $$,
  'each first-timer carries their answer, or none');

-- A range.
select is(
  (select array_agg(name order by starts_at) from public.came_back_nights('31000000-0000-4000-8000-00000000c001', '2025-10-21 23:00+00', '2025-11-12 00:00+00')),
  array['Night 2', 'Night 3'],
  'a range takes nights that start at or after its first instant and before its last');
select is(
  (select array_agg(display_name order by display_name) from public.came_back_first_timers(null, '2025-10-21 23:00+00', '2025-10-28 23:00+00')),
  array['Di Thirtyone', 'Eve Thirtyone', 'Fay Thirtyone'],
  'and the first-timers of a range are those whose first night is in it');
select is(
  (select came_back from public.came_back_first_timers(null, '2025-10-14 23:00+00', '2025-10-15 00:00+00') where player_id = '31000000-0000-4000-8000-000000000001'),
  true,
  'coming back is worked out from every night, not only the nights in the range');

-- An admin reads it too.
select tests.login_as('31000000-0000-4000-8000-000000000022');
select is(tests.counts('31000000-0000-4000-8000-00000000e001'), '4, 4, 3, 1, 2, 0', 'an admin reads the nights');
select is(cardinality(tests.first_timers()), 13, 'and the first-timers');

-- A removed player ----------------------------------------------------------------------------------

select tests.logout();
select is(
  (select public.remove_player('31000000-0000-4000-8000-000000000006', 'Fay Thirtyone', '31000000-0000-4000-8000-000000000022') is not null),
  true,
  'Fay asks to be removed, and an admin removes her');

select tests.login_as('31000000-0000-4000-8000-000000000021');
select is(tests.counts('31000000-0000-4000-8000-00000000e002'), '2, 3, 3, 2, 1, 0',
  'Night 2''s numbers are as they were: a night''s count does not change when somebody leaves the club');
select is(tests.counts('31000000-0000-4000-8000-00000000e003'), '3, 3, 1, 0, 1, 0', 'nor do Night 3''s');
select results_eq(
  $$ select former, display_name like 'Former player %', came_back from public.came_back_first_timers('31000000-0000-4000-8000-00000000c001')
      where event_id = '31000000-0000-4000-8000-00000000e002' and player_id not in ('31000000-0000-4000-8000-000000000004', '31000000-0000-4000-8000-000000000005') $$,
  $$ values (true, true, true) $$,
  'she is still Night 2''s first-timer who came back, under her placeholder, which names nobody');
select ok(not exists (select 1 from public.came_back_first_timers() where display_name = 'Fay Thirtyone' or player_id = '31000000-0000-4000-8000-000000000006'),
  'her name and her id are on the board nowhere');
select results_eq(
  $$ select heard_friend, heard_walked_by, heard_other from public.came_back_nights('31000000-0000-4000-8000-00000000c001') where event_id = '31000000-0000-4000-8000-00000000e002' $$,
  $$ values (0, 1, 1) $$,
  'her answer went with her account: Night 2 counts her as not saying');
select is((select count(*)::integer from public.how_they_heard h join public.profiles p on p.id = h.user_id where p.removed_at is not null), 0,
  'and her placeholder has no answer');
select tests.logout();
select ok(not exists (select 1 from public.how_they_heard where user_id = '31000000-0000-4000-8000-000000000006'),
  'no answer of hers is left behind, read as the database owner');
select tests.login_as('31000000-0000-4000-8000-000000000021');
select is(
  (select count(*)::integer from public.came_back_first_timers('31000000-0000-4000-8000-00000000c001') where former),
  1,
  'everyone else is a member, not a former one');

select tests.logout();

select * from finish();
rollback;
