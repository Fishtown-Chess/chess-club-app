-- A player's own game history, a page at a time: my_game_history().
--
-- What it lists and in what order, byes, forfeits and unrated games included; the season and date
-- filters; the pages, and that they hold the same games after the ratings are replayed; whose
-- history it is; and that it opens nothing a player could not already read.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- The caller's history as the screen reads it, a line a game, in the order the function gives:
-- "night, round N: colour v opponent, result, kind". Runs as whoever calls it.
create or replace function tests.history(
  p_season uuid default null, p_from timestamptz default null, p_before timestamptz default null,
  p_limit integer default 20, p_offset integer default 0
) returns text[] language sql as $$
  select coalesce(array_agg(
           h.event_name || ', round ' || h.round || ': ' || h.colour || ' v ' || coalesce(h.opponent_name, 'nobody')
             || ', ' || h.result || ', ' || h.kind
           order by h.ordinality), '{}')
    from public.my_game_history(p_season, p_from, p_before, p_limit, p_offset) with ordinality h;
$$;

-- Ana's history is the one under test. Bo, Cy, Di and Eve play her; Zed has never played; Olu
-- organizes; Mo is an admin.
select tests.create_user('15000000-0000-4000-8000-000000000001', 'Ana');
select tests.create_user('15000000-0000-4000-8000-000000000002', 'Bo');
select tests.create_user('15000000-0000-4000-8000-000000000003', 'Cy');
select tests.create_user('15000000-0000-4000-8000-000000000004', 'Di');
select tests.create_user('15000000-0000-4000-8000-000000000005', 'Eve');
select tests.create_user('15000000-0000-4000-8000-000000000006', 'Zed');
select tests.create_user('15000000-0000-4000-8000-000000000011', 'Olu', 'organizer');
select tests.create_user('15000000-0000-4000-8000-000000000021', 'Mo', 'admin');

-- Two seasons with nights, one with none, and a night in no season between them.
insert into public.seasons (id, name, starts_on, ends_on) values
  ('15000000-0000-4000-8000-00000000c001', 'Spring', '2026-03-01', '2026-06-30'),
  ('15000000-0000-4000-8000-00000000c002', 'Autumn', '2026-09-01', '2026-12-31'),
  ('15000000-0000-4000-8000-00000000c003', 'Empty season', '2027-01-01', '2027-03-31');
insert into public.events (id, season_id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  ('15000000-0000-4000-8000-00000000e001', '15000000-0000-4000-8000-00000000c001', 'Spring night 1', 'swiss', 'closed', '2026-03-05 23:00+00', '2026-03-05 22:00+00', '2026-03-05 23:00+00', '{"rounds": 3}'),
  ('15000000-0000-4000-8000-00000000e002', '15000000-0000-4000-8000-00000000c001', 'Spring night 2', 'swiss', 'closed', '2026-03-12 23:00+00', '2026-03-12 22:00+00', '2026-03-12 23:00+00', '{"rounds": 2}'),
  ('15000000-0000-4000-8000-00000000e005', null, 'Friendly night', 'swiss', 'closed', '2026-07-15 23:00+00', '2026-07-15 22:00+00', '2026-07-15 23:00+00', '{"rounds": 1}'),
  -- Two nights that start at the same instant: the order between them must be the same every time.
  ('15000000-0000-4000-8000-00000000e003', '15000000-0000-4000-8000-00000000c002', 'Autumn night 1', 'swiss', 'closed', '2026-09-10 23:00+00', '2026-09-10 22:00+00', '2026-09-10 23:00+00', '{"rounds": 2}'),
  ('15000000-0000-4000-8000-00000000e004', '15000000-0000-4000-8000-00000000c002', 'Autumn night 1b', 'swiss', 'closed', '2026-09-10 23:00+00', '2026-09-10 22:00+00', '2026-09-10 23:00+00', '{"rounds": 1}'),
  -- A draft, which a player cannot read, and tonight's open night, whose games are not final.
  ('15000000-0000-4000-8000-00000000e006', '15000000-0000-4000-8000-00000000c002', 'Draft night', 'swiss', 'draft', '2026-12-01 23:00+00', '2026-12-01 22:00+00', '2026-12-01 23:00+00', '{"rounds": 1}'),
  ('15000000-0000-4000-8000-00000000e007', '15000000-0000-4000-8000-00000000c002', 'Tonight', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 2}');
insert into public.rounds (id, event_id, number, status) values
  ('15000000-0000-4000-8000-0000000000a1', '15000000-0000-4000-8000-00000000e001', 1, 'complete'),
  ('15000000-0000-4000-8000-0000000000a2', '15000000-0000-4000-8000-00000000e001', 2, 'complete'),
  ('15000000-0000-4000-8000-0000000000a3', '15000000-0000-4000-8000-00000000e001', 3, 'complete'),
  ('15000000-0000-4000-8000-0000000000b1', '15000000-0000-4000-8000-00000000e002', 1, 'complete'),
  ('15000000-0000-4000-8000-0000000000b2', '15000000-0000-4000-8000-00000000e002', 2, 'complete'),
  ('15000000-0000-4000-8000-0000000000f1', '15000000-0000-4000-8000-00000000e005', 1, 'complete'),
  ('15000000-0000-4000-8000-0000000000c1', '15000000-0000-4000-8000-00000000e003', 1, 'complete'),
  ('15000000-0000-4000-8000-0000000000c2', '15000000-0000-4000-8000-00000000e003', 2, 'complete'),
  ('15000000-0000-4000-8000-0000000000d1', '15000000-0000-4000-8000-00000000e004', 1, 'complete'),
  ('15000000-0000-4000-8000-0000000000e1', '15000000-0000-4000-8000-00000000e006', 1, 'complete'),
  ('15000000-0000-4000-8000-000000000071', '15000000-0000-4000-8000-00000000e007', 1, 'complete'),
  ('15000000-0000-4000-8000-000000000072', '15000000-0000-4000-8000-00000000e007', 2, 'pending');

-- The games, in the order the club played them. Ana's, and three she was not in.
insert into public.games (id, round_id, board, white_id, black_id, result, result_status, kind) values
  -- Spring night 1: a win, a draw, and the bye.
  ('15000000-0000-4000-8000-000000000101', '15000000-0000-4000-8000-0000000000a1', 1, '15000000-0000-4000-8000-000000000001', '15000000-0000-4000-8000-000000000002', '1-0', 'final', 'regular'),
  ('15000000-0000-4000-8000-000000000102', '15000000-0000-4000-8000-0000000000a1', 2, '15000000-0000-4000-8000-000000000003', '15000000-0000-4000-8000-000000000004', '1-0', 'final', 'regular'),
  ('15000000-0000-4000-8000-000000000103', '15000000-0000-4000-8000-0000000000a2', 1, '15000000-0000-4000-8000-000000000003', '15000000-0000-4000-8000-000000000001', '1/2-1/2', 'final', 'regular'),
  ('15000000-0000-4000-8000-000000000104', '15000000-0000-4000-8000-0000000000a2', 2, '15000000-0000-4000-8000-000000000002', '15000000-0000-4000-8000-000000000004', '0-1', 'final', 'regular'),
  ('15000000-0000-4000-8000-000000000105', '15000000-0000-4000-8000-0000000000a3', 1, '15000000-0000-4000-8000-000000000001', null, '+/-', 'final', 'regular'),
  -- Spring night 2: a forfeit lost (she was Black and did not come) and a forfeit won.
  ('15000000-0000-4000-8000-000000000106', '15000000-0000-4000-8000-0000000000b1', 1, '15000000-0000-4000-8000-000000000004', '15000000-0000-4000-8000-000000000001', '+/-', 'final', 'regular'),
  ('15000000-0000-4000-8000-000000000107', '15000000-0000-4000-8000-0000000000b2', 1, '15000000-0000-4000-8000-000000000001', '15000000-0000-4000-8000-000000000005', '+/-', 'final', 'regular'),
  -- The night in no season.
  ('15000000-0000-4000-8000-000000000108', '15000000-0000-4000-8000-0000000000f1', 1, '15000000-0000-4000-8000-000000000001', '15000000-0000-4000-8000-000000000003', '1-0', 'final', 'regular'),
  -- Autumn night 1: a win with Black, then two games in round 2, neither of them rated.
  ('15000000-0000-4000-8000-000000000109', '15000000-0000-4000-8000-0000000000c1', 1, '15000000-0000-4000-8000-000000000002', '15000000-0000-4000-8000-000000000001', '0-1', 'final', 'regular'),
  ('15000000-0000-4000-8000-000000000110', '15000000-0000-4000-8000-0000000000c1', 2, '15000000-0000-4000-8000-000000000003', '15000000-0000-4000-8000-000000000004', '1/2-1/2', 'final', 'regular'),
  ('15000000-0000-4000-8000-000000000111', '15000000-0000-4000-8000-0000000000c2', 1, '15000000-0000-4000-8000-000000000001', '15000000-0000-4000-8000-000000000003', '1-0', 'final', 'casual'),
  ('15000000-0000-4000-8000-000000000112', '15000000-0000-4000-8000-0000000000c2', 2, '15000000-0000-4000-8000-000000000004', '15000000-0000-4000-8000-000000000001', '1/2-1/2', 'final', 'tiebreak'),
  -- The night that starts at the same instant.
  ('15000000-0000-4000-8000-000000000113', '15000000-0000-4000-8000-0000000000d1', 1, '15000000-0000-4000-8000-000000000001', '15000000-0000-4000-8000-000000000005', '0-1', 'final', 'regular'),
  -- A final game on the draft night.
  ('15000000-0000-4000-8000-000000000114', '15000000-0000-4000-8000-0000000000e1', 1, '15000000-0000-4000-8000-000000000001', '15000000-0000-4000-8000-000000000003', '1-0', 'final', 'regular');
-- Tonight: one game reported and not yet final, one not reported.
insert into public.games (id, round_id, board, white_id, black_id, result, result_status) values
  ('15000000-0000-4000-8000-000000000115', '15000000-0000-4000-8000-000000000071', 1, '15000000-0000-4000-8000-000000000005', '15000000-0000-4000-8000-000000000001', '1-0', 'submitted'),
  ('15000000-0000-4000-8000-000000000116', '15000000-0000-4000-8000-000000000072', 1, '15000000-0000-4000-8000-000000000001', '15000000-0000-4000-8000-000000000004', null, 'pending');

-- Who may call it ---------------------------------------------------------------------------------

select ok(not has_function_privilege('anon', 'public.my_game_history(uuid, timestamptz, timestamptz, integer, integer)', 'EXECUTE'),
  'anon has no grant on my_game_history()');
select ok(has_function_privilege('authenticated', 'public.my_game_history(uuid, timestamptz, timestamptz, integer, integer)', 'EXECUTE'),
  'a signed-in member can call my_game_history()');
select is(
  (select prosecdef from pg_proc where oid = 'public.my_game_history(uuid, timestamptz, timestamptz, integer, integer)'::regprocedure),
  false,
  'my_game_history() is security invoker: it reads under the caller''s row-level security, and opens nothing');
select is(
  (select array_agg(a.name order by a.ordinality)
     from pg_proc p, unnest(p.proargnames, p.proargmodes) with ordinality as a(name, mode, ordinality)
    where p.oid = 'public.my_game_history(uuid, timestamptz, timestamptz, integer, integer)'::regprocedure and a.mode = 'i'),
  array['p_season', 'p_from', 'p_before', 'p_limit', 'p_offset'],
  'it takes a season, a date range and a page, and no player: the history is the caller''s');

select tests.login_anon();
select throws_ok($$ select * from public.my_game_history() $$, '42501', null, 'an anonymous visitor cannot call it');
select tests.logout();

-- What it lists -----------------------------------------------------------------------------------

select tests.login_as('15000000-0000-4000-8000-000000000001');

select is(
  tests.history(),
  array[
    'Autumn night 1b, round 1: white v Eve, 0-1, regular',
    'Autumn night 1, round 2: black v Di, 1/2-1/2, tiebreak',
    'Autumn night 1, round 2: white v Cy, 1-0, casual',
    'Autumn night 1, round 1: black v Bo, 0-1, regular',
    'Friendly night, round 1: white v Cy, 1-0, regular',
    'Spring night 2, round 2: white v Eve, +/-, regular',
    'Spring night 2, round 1: black v Di, +/-, regular',
    'Spring night 1, round 3: white v nobody, +/-, regular',
    'Spring night 1, round 2: black v Cy, 1/2-1/2, regular',
    'Spring night 1, round 1: white v Bo, 1-0, regular'
  ],
  'Ana reads every final game she had, newest first by night, round and board: byes, forfeits and unrated games too, and nobody else''s');

select is((select array_agg(distinct total) from public.my_game_history()), array[10::bigint],
  'every row carries how many games match');

select results_eq(
  $$ select event_name, season_name, starts_at, event_id, season_id from public.my_game_history() where round = 1 and event_name in ('Autumn night 1', 'Friendly night') $$,
  $$ values ('Autumn night 1', 'Autumn', '2026-09-10 23:00+00'::timestamptz, '15000000-0000-4000-8000-00000000e003'::uuid, '15000000-0000-4000-8000-00000000c002'::uuid),
            ('Friendly night', null, '2026-07-15 23:00+00'::timestamptz, '15000000-0000-4000-8000-00000000e005'::uuid, null::uuid) $$,
  'each game carries its night, when it started, and its season, which is empty for a night in none');

select results_eq(
  $$ select opponent_id from public.my_game_history() where event_name = 'Spring night 1' order by round $$,
  $$ values ('15000000-0000-4000-8000-000000000002'::uuid), ('15000000-0000-4000-8000-000000000003'::uuid), (null::uuid) $$,
  'the opponent is the other player, whichever colour Ana had, and nobody for the bye');

-- The rating change is rating_history's, as it stands; a game that moved no rating has none.
select results_eq(
  $$ select m.game_id, m.rating_before, m.rating_after from public.my_game_history() m order by m.game_id $$,
  $$ select g.id, h.rating_before, h.rating_after
       from public.games g
       left join public.rating_history h on h.game_id = g.id and h.user_id = '15000000-0000-4000-8000-000000000001'
      where g.id::text between '15000000-0000-4000-8000-000000000101' and '15000000-0000-4000-8000-000000000113'
        and '15000000-0000-4000-8000-000000000001' in (g.white_id, g.black_id)
      order by g.id $$,
  'each game carries Ana''s rating before and after it, as rating_history has them');
select is(
  (select array_agg(event_name || ' ' || round || ' ' || kind order by starts_at, round, kind) from public.my_game_history() where rating_before is null),
  array['Spring night 1 3 regular', 'Spring night 2 1 regular', 'Spring night 2 2 regular', 'Autumn night 1 2 tiebreak', 'Autumn night 1 2 casual'],
  'the bye, the two forfeits, the casual game and the tiebreak game have no rating change');
select is((select count(*)::integer from public.my_game_history() where rating_before is not null and rating_after is not null), 5,
  'the five games played to a result and rated have one');
select ok(
  (select rating_after > rating_before from public.my_game_history() where game_id = '15000000-0000-4000-8000-000000000101'),
  'a win moved her rating up');

-- Not history: tonight's games that are not final, and a night she cannot read.
select is((select count(*)::integer from public.my_game_history() where event_name = 'Tonight'), 0,
  'a game reported and not yet final, and a game nobody has reported, are not history yet');
select is((select count(*)::integer from public.my_game_history() where event_name = 'Draft night'), 0,
  'a game on a draft night, which a player cannot read, is not shown to her');
select tests.logout();
select is(
  (select count(*)::integer from public.games g
    where '15000000-0000-4000-8000-000000000001' in (g.white_id, g.black_id) and g.result_status = 'final'),
  11,
  'the draft night''s game is there and final: it is her own row-level security that leaves it out');
-- An organizer can read a draft, so the same function shows an organizer their game on one.
update public.games set white_id = '15000000-0000-4000-8000-000000000011' where id = '15000000-0000-4000-8000-000000000114';
select tests.login_as('15000000-0000-4000-8000-000000000011');
select is(tests.history(), array['Draft night, round 1: white v Cy, 1-0, regular'],
  'an organizer, who can read a draft night, sees their own game on it');
select tests.logout();
update public.games set white_id = '15000000-0000-4000-8000-000000000001' where id = '15000000-0000-4000-8000-000000000114';

-- Whose history it is -----------------------------------------------------------------------------

select tests.login_as('15000000-0000-4000-8000-000000000002');
select is(
  tests.history(),
  array[
    'Autumn night 1, round 1: white v Ana, 0-1, regular',
    'Spring night 1, round 2: white v Di, 0-1, regular',
    'Spring night 1, round 1: black v Ana, 1-0, regular'
  ],
  'Bo reads his own three games, from his side of the board, and none of Ana''s others');
select tests.logout();

select tests.login_as('15000000-0000-4000-8000-000000000006');
select is(tests.history(), '{}'::text[], 'a member who has never played reads nothing');
select tests.logout();

select tests.login_service_role();
select is((select count(*)::integer from public.my_game_history()), 0,
  'the service role has no player behind it, so there is no history to give it');
select tests.logout();

-- A page at a time --------------------------------------------------------------------------------

select tests.login_as('15000000-0000-4000-8000-000000000001');

select is(
  tests.history(p_limit => 4),
  array[
    'Autumn night 1b, round 1: white v Eve, 0-1, regular',
    'Autumn night 1, round 2: black v Di, 1/2-1/2, tiebreak',
    'Autumn night 1, round 2: white v Cy, 1-0, casual',
    'Autumn night 1, round 1: black v Bo, 0-1, regular'
  ],
  'the first page of four is the newest four');
select is(
  tests.history(p_limit => 4, p_offset => 4),
  array[
    'Friendly night, round 1: white v Cy, 1-0, regular',
    'Spring night 2, round 2: white v Eve, +/-, regular',
    'Spring night 2, round 1: black v Di, +/-, regular',
    'Spring night 1, round 3: white v nobody, +/-, regular'
  ],
  'the second page carries on where the first stopped');
select is(
  tests.history(p_limit => 4, p_offset => 8),
  array[
    'Spring night 1, round 2: black v Cy, 1/2-1/2, regular',
    'Spring night 1, round 1: white v Bo, 1-0, regular'
  ],
  'the last page holds what is left, down to her oldest game');
select is(tests.history(p_limit => 4, p_offset => 12), '{}'::text[], 'a page past the end is empty');
select is((select array_agg(distinct total) from public.my_game_history(p_limit => 4, p_offset => 8)), array[10::bigint],
  'a page says how many games there are in all, not how many are on it');
select is(
  (select tests.history(p_limit => 4) || tests.history(p_limit => 4, p_offset => 4) || tests.history(p_limit => 4, p_offset => 8)),
  tests.history(),
  'the pages together are the whole history: no game twice, none missed');

-- The order is settled before the page is cut, not after: a page of one is the right one.
select is(tests.history(p_limit => 1), array['Autumn night 1b, round 1: white v Eve, 0-1, regular'],
  'of two nights that start at the same instant, the same one comes first on every page');
select is(tests.history(p_limit => 1, p_offset => 1), array['Autumn night 1, round 2: black v Di, 1/2-1/2, tiebreak'],
  'of two games in one round, the higher board comes first');
select is(tests.history(p_limit => 1, p_offset => 2), array['Autumn night 1, round 2: white v Cy, 1-0, casual'],
  'and the lower board is on the next page');

select is(cardinality(tests.history(p_limit => 0)), 1, 'a page is at least one game');
select is(cardinality(tests.history(p_limit => -3)), 1, 'whatever is asked for');
select is(cardinality(tests.history(p_limit => 100000)), 10, 'and at most a hundred');
select is(cardinality(tests.history(p_limit => null)), 10, 'no size asked for is the usual twenty');
select is(tests.history(p_limit => 2, p_offset => -5), tests.history(p_limit => 2), 'a page before the start is the first page');
select is(tests.history(p_limit => 2, p_offset => null), tests.history(p_limit => 2), 'and so is no page asked for');

-- By season ---------------------------------------------------------------------------------------

select is(
  tests.history(p_season => '15000000-0000-4000-8000-00000000c001'),
  array[
    'Spring night 2, round 2: white v Eve, +/-, regular',
    'Spring night 2, round 1: black v Di, +/-, regular',
    'Spring night 1, round 3: white v nobody, +/-, regular',
    'Spring night 1, round 2: black v Cy, 1/2-1/2, regular',
    'Spring night 1, round 1: white v Bo, 1-0, regular'
  ],
  'a season narrows it to that season''s nights');
select is((select array_agg(distinct total) from public.my_game_history(p_season => '15000000-0000-4000-8000-00000000c001')), array[5::bigint],
  'and the count is of that season''s games');
select is(
  tests.history(p_season => '15000000-0000-4000-8000-00000000c002'),
  array[
    'Autumn night 1b, round 1: white v Eve, 0-1, regular',
    'Autumn night 1, round 2: black v Di, 1/2-1/2, tiebreak',
    'Autumn night 1, round 2: white v Cy, 1-0, casual',
    'Autumn night 1, round 1: black v Bo, 0-1, regular'
  ],
  'the other season has the other nights, and not the night in no season');
select is(tests.history(p_season => '15000000-0000-4000-8000-00000000c003'), '{}'::text[], 'a season she did not play in is empty');
select is(tests.history(p_season => '15000000-0000-4000-8000-0000000000ff'), '{}'::text[], 'and so is a season that does not exist');
select is(
  tests.history(p_season => '15000000-0000-4000-8000-00000000c001', p_limit => 2, p_offset => 2),
  array[
    'Spring night 1, round 3: white v nobody, +/-, regular',
    'Spring night 1, round 2: black v Cy, 1/2-1/2, regular'
  ],
  'the pages are of what the season leaves');

-- By date -----------------------------------------------------------------------------------------

select is(
  tests.history(p_from => '2026-03-12 23:00+00', p_before => '2026-09-10 23:00+00'),
  array[
    'Friendly night, round 1: white v Cy, 1-0, regular',
    'Spring night 2, round 2: white v Eve, +/-, regular',
    'Spring night 2, round 1: black v Di, +/-, regular'
  ],
  'a date range takes the nights that start at or after its beginning and before its end');
select is(
  tests.history(p_from => '2026-03-12 23:00:01+00'),
  array[
    'Autumn night 1b, round 1: white v Eve, 0-1, regular',
    'Autumn night 1, round 2: black v Di, 1/2-1/2, tiebreak',
    'Autumn night 1, round 2: white v Cy, 1-0, casual',
    'Autumn night 1, round 1: black v Bo, 0-1, regular',
    'Friendly night, round 1: white v Cy, 1-0, regular'
  ],
  'a beginning alone leaves out a night that started a second earlier');
select is(
  tests.history(p_before => '2026-03-12 23:00+00'),
  array[
    'Spring night 1, round 3: white v nobody, +/-, regular',
    'Spring night 1, round 2: black v Cy, 1/2-1/2, regular',
    'Spring night 1, round 1: white v Bo, 1-0, regular'
  ],
  'an end alone leaves out a night that starts at that instant');
select is(
  tests.history(p_from => '2026-03-12 19:00-04', p_before => '2026-03-13 00:00-04'),
  array[
    'Spring night 2, round 2: white v Eve, +/-, regular',
    'Spring night 2, round 1: black v Di, +/-, regular'
  ],
  'the range is of instants, whatever time zone they are written in');
select is(tests.history(p_from => '2027-01-01 00:00+00'), '{}'::text[], 'a range with no night in it is empty');
select is(
  tests.history(p_season => '15000000-0000-4000-8000-00000000c001', p_from => '2026-03-10 00:00+00', p_before => '2026-12-31 00:00+00'),
  array[
    'Spring night 2, round 2: white v Eve, +/-, regular',
    'Spring night 2, round 1: black v Di, +/-, regular'
  ],
  'a season and a date range together take what is in both');
select is((select array_agg(distinct total) from public.my_game_history(p_from => '2026-03-12 23:00+00', p_before => '2026-09-10 23:00+00', p_limit => 1)),
  array[3::bigint], 'and the count is of what the range leaves');

select tests.logout();

-- After the ratings are replayed --------------------------------------------------------------------

-- A replay empties rating_history and writes it again, so every row is a new one.
select set_config('tests.last_history_id', (select max(id)::text from public.rating_history), true);
select public.recompute_ratings();
select ok(
  (select min(id) from public.rating_history) > current_setting('tests.last_history_id')::bigint,
  'a replay rewrites rating_history: no row keeps its id');

select tests.login_as('15000000-0000-4000-8000-000000000001');
select is(
  tests.history(p_limit => 4, p_offset => 4),
  array[
    'Friendly night, round 1: white v Cy, 1-0, regular',
    'Spring night 2, round 2: white v Eve, +/-, regular',
    'Spring night 2, round 1: black v Di, +/-, regular',
    'Spring night 1, round 3: white v nobody, +/-, regular'
  ],
  'after a replay the second page holds the same games in the same order');
select is((select count(*)::integer from public.my_game_history() where rating_before is not null), 5,
  'and each rated game still has its change, from the rows the replay wrote');
select tests.logout();

-- An organizer corrects Ana's oldest game: she lost it. That replays everything after it.
select set_config('tests.won_change',
  (select (rating_after - rating_before)::text from public.rating_history
    where game_id = '15000000-0000-4000-8000-000000000101' and user_id = '15000000-0000-4000-8000-000000000001'), true);
select tests.login_as('15000000-0000-4000-8000-000000000011');
update public.games set result = '0-1' where id = '15000000-0000-4000-8000-000000000101';
select tests.logout();

select tests.login_as('15000000-0000-4000-8000-000000000001');
select is(
  tests.history(p_limit => 4, p_offset => 8),
  array[
    'Spring night 1, round 2: black v Cy, 1/2-1/2, regular',
    'Spring night 1, round 1: white v Bo, 0-1, regular'
  ],
  'after a correction the game is where it was, with the corrected result');
select ok(
  (select rating_after < rating_before from public.my_game_history() where game_id = '15000000-0000-4000-8000-000000000101')
    and current_setting('tests.won_change')::integer > 0,
  'and its rating change is the replayed one: down, where it had been up');
select results_eq(
  $$ select m.game_id, m.rating_before, m.rating_after from public.my_game_history() m where m.rating_before is not null order by m.game_id $$,
  $$ select h.game_id, h.rating_before, h.rating_after from public.rating_history h
      where h.user_id = '15000000-0000-4000-8000-000000000001' and h.game_id <> '15000000-0000-4000-8000-000000000114' order by h.game_id $$,
  'every change shown is rating_history''s as it stands after the replay');
select tests.logout();

-- A removed opponent --------------------------------------------------------------------------------

-- Bo asks to leave. His games stay, under a placeholder.
select public.remove_player('15000000-0000-4000-8000-000000000002', 'Bo', '15000000-0000-4000-8000-000000000021');

select tests.login_as('15000000-0000-4000-8000-000000000001');
select is(cardinality(tests.history()), 10, 'Ana still has all ten games after an opponent is removed');
select is(
  (select array_agg(distinct opponent_name) from public.my_game_history() where event_name || ' ' || round in ('Autumn night 1 1', 'Spring night 1 1')),
  array[(select display_name from public.profiles where removed_at is not null and id in (
    select white_id from public.games where id = '15000000-0000-4000-8000-000000000109'))],
  'the two games against him are against his placeholder');
select matches(
  (select opponent_name from public.my_game_history() where game_id = '15000000-0000-4000-8000-000000000101'),
  '^Former player \d+$',
  'which is named "Former player" and a number, and not Bo');
select is(
  (select opponent_id from public.my_game_history() where game_id = '15000000-0000-4000-8000-000000000101'),
  (select black_id from public.games where id = '15000000-0000-4000-8000-000000000101'),
  'and whose id is the placeholder''s');
select tests.logout();

select * from finish();
rollback;
