-- A player card anyone can open: player_game_history() and rating_is_provisional().
--
-- Whose games it lists and from whose side; the opponent's rating at the time, and that it is never
-- beside a hidden rating's name; the player's place and points that night; the pages; that a hidden
-- rating's own numbers are null for another member and there for the player and staff; and that
-- provisional is a yes or a no for whoever may read the rating, and nothing for anyone else.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- A player's games as the card reads them, a line a game, in the order the function gives:
-- "night, round N: colour v opponent, result". Runs as whoever calls it.
create or replace function tests.card(p_player uuid, p_limit integer default 50, p_offset integer default 0)
returns text[] language sql as $$
  select coalesce(array_agg(
           h.event_name || ', round ' || h.round || ': ' || h.colour || ' v ' || coalesce(h.opponent_name, 'nobody')
             || ', ' || h.result
           order by h.ordinality), '{}')
    from public.player_game_history(p_player, p_limit => p_limit, p_offset => p_offset) with ordinality h;
$$;

-- How many of a player's rows carry their own rating change, and how many the opponent's rating.
create or replace function tests.numbers(p_player uuid)
returns text language sql as $$
  select 'own ' || count(h.rating_before) || ', opponent ' || count(h.opponent_rating_before)
    from public.player_game_history(p_player) h;
$$;

-- Ana's card is the one under test. Bo, Cy and Di play her; Zed has never played; Olu organizes.
select tests.create_user('59000000-0000-4000-8000-000000000001', 'Ana');
select tests.create_user('59000000-0000-4000-8000-000000000002', 'Bo');
select tests.create_user('59000000-0000-4000-8000-000000000003', 'Cy');
select tests.create_user('59000000-0000-4000-8000-000000000004', 'Di');
select tests.create_user('59000000-0000-4000-8000-000000000006', 'Zed');
select tests.create_user('59000000-0000-4000-8000-000000000011', 'Olu', 'organizer');

insert into public.seasons (id, name, starts_on, ends_on) values
  ('59000000-0000-4000-8000-00000000c001', 'Autumn', '2026-09-01', '2026-12-31');
insert into public.events (id, season_id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  ('59000000-0000-4000-8000-00000000e001', '59000000-0000-4000-8000-00000000c001', 'Night A', 'swiss', 'closed', '2026-09-10 23:00+00', '2026-09-10 22:00+00', '2026-09-10 23:00+00', '{"rounds": 2}'),
  ('59000000-0000-4000-8000-00000000e002', '59000000-0000-4000-8000-00000000c001', 'Night B', 'swiss', 'closed', '2026-09-17 23:00+00', '2026-09-17 22:00+00', '2026-09-17 23:00+00', '{"rounds": 2}'),
  -- A draft, which a member cannot read.
  ('59000000-0000-4000-8000-00000000e003', '59000000-0000-4000-8000-00000000c001', 'Draft night', 'swiss', 'draft', '2026-12-01 23:00+00', '2026-12-01 22:00+00', '2026-12-01 23:00+00', '{"rounds": 1}');
insert into public.rounds (id, event_id, number, status) values
  ('59000000-0000-4000-8000-0000000000a1', '59000000-0000-4000-8000-00000000e001', 1, 'complete'),
  ('59000000-0000-4000-8000-0000000000a2', '59000000-0000-4000-8000-00000000e001', 2, 'complete'),
  ('59000000-0000-4000-8000-0000000000b1', '59000000-0000-4000-8000-00000000e002', 1, 'complete'),
  ('59000000-0000-4000-8000-0000000000b2', '59000000-0000-4000-8000-00000000e002', 2, 'complete'),
  ('59000000-0000-4000-8000-0000000000d1', '59000000-0000-4000-8000-00000000e003', 1, 'complete');

insert into public.games (id, round_id, board, white_id, black_id, result, result_status, kind) values
  -- Night A: a win with White, a draw with Black, and a game she was not in.
  ('59000000-0000-4000-8000-000000000101', '59000000-0000-4000-8000-0000000000a1', 1, '59000000-0000-4000-8000-000000000001', '59000000-0000-4000-8000-000000000002', '1-0', 'final', 'regular'),
  ('59000000-0000-4000-8000-000000000102', '59000000-0000-4000-8000-0000000000a2', 1, '59000000-0000-4000-8000-000000000003', '59000000-0000-4000-8000-000000000001', '1/2-1/2', 'final', 'regular'),
  ('59000000-0000-4000-8000-000000000103', '59000000-0000-4000-8000-0000000000a2', 2, '59000000-0000-4000-8000-000000000002', '59000000-0000-4000-8000-000000000004', '0-1', 'final', 'regular'),
  -- Night B: the bye, then a win with Black.
  ('59000000-0000-4000-8000-000000000104', '59000000-0000-4000-8000-0000000000b1', 1, '59000000-0000-4000-8000-000000000001', null, '+/-', 'final', 'regular'),
  ('59000000-0000-4000-8000-000000000105', '59000000-0000-4000-8000-0000000000b2', 1, '59000000-0000-4000-8000-000000000004', '59000000-0000-4000-8000-000000000001', '0-1', 'final', 'regular'),
  -- A final game on the draft night.
  ('59000000-0000-4000-8000-000000000106', '59000000-0000-4000-8000-0000000000d1', 1, '59000000-0000-4000-8000-000000000001', '59000000-0000-4000-8000-000000000003', '1-0', 'final', 'regular');

-- Night A is closed and its table written; Night B's is not, so it has no place yet.
insert into public.event_results (event_id, user_id, place, games_played, game_points) values
  ('59000000-0000-4000-8000-00000000e001', '59000000-0000-4000-8000-000000000001', 1, 2, 1.5),
  ('59000000-0000-4000-8000-00000000e001', '59000000-0000-4000-8000-000000000003', 2, 1, 0.5);

-- Who may call them ---------------------------------------------------------------------------------

select ok(not has_function_privilege('anon', 'public.player_game_history(uuid, uuid, timestamptz, timestamptz, integer, integer)', 'EXECUTE'),
  'anon has no grant on player_game_history()');
select ok(has_function_privilege('authenticated', 'public.player_game_history(uuid, uuid, timestamptz, timestamptz, integer, integer)', 'EXECUTE'),
  'a signed-in member can call player_game_history()');
select is(
  (select prosecdef from pg_proc where oid = 'public.player_game_history(uuid, uuid, timestamptz, timestamptz, integer, integer)'::regprocedure),
  false,
  'player_game_history() is security invoker: it reads under the caller''s row-level security, and opens nothing');
select is(
  (select array_agg(a.name order by a.ordinality)
     from pg_proc p, unnest(p.proargnames, p.proargmodes) with ordinality as a(name, mode, ordinality)
    where p.oid = 'public.player_game_history(uuid, uuid, timestamptz, timestamptz, integer, integer)'::regprocedure and a.mode = 'i'),
  array['p_player', 'p_season', 'p_from', 'p_before', 'p_limit', 'p_offset'],
  'it takes the player, then a season, a date range and a page, as my_game_history() does');
select ok(not has_function_privilege('anon', 'public.rating_is_provisional(uuid)', 'EXECUTE'),
  'anon has no grant on rating_is_provisional()');
select ok(has_function_privilege('authenticated', 'public.rating_is_provisional(uuid)', 'EXECUTE'),
  'a signed-in member can call rating_is_provisional()');

select tests.login_anon();
select throws_ok($$ select * from public.player_game_history('59000000-0000-4000-8000-000000000001') $$, '42501', null,
  'an anonymous visitor cannot read a player''s games');
select throws_ok($$ select public.rating_is_provisional('59000000-0000-4000-8000-000000000001') $$, '42501', null,
  'nor whether their rating is provisional');
select tests.logout();

-- What it lists -------------------------------------------------------------------------------------

select tests.login_as('59000000-0000-4000-8000-000000000002');
select is(
  tests.card('59000000-0000-4000-8000-000000000001'),
  array[
    'Night B, round 2: black v Di, 0-1',
    'Night B, round 1: white v nobody, +/-',
    'Night A, round 2: black v Cy, 1/2-1/2',
    'Night A, round 1: white v Bo, 1-0'
  ],
  'Bo reads Ana''s final games, newest first, from her side of the board: the bye too, and nobody else''s');
select is((select array_agg(distinct total) from public.player_game_history('59000000-0000-4000-8000-000000000001')), array[4::bigint],
  'every row carries how many games she has');
select is(
  tests.card('59000000-0000-4000-8000-000000000004'),
  array[
    'Night B, round 2: white v Ana, 0-1',
    'Night A, round 2: black v Bo, 0-1'
  ],
  'and Di''s card is Di''s games, from Di''s side');
select is(tests.card('59000000-0000-4000-8000-000000000006'), '{}'::text[], 'a member who has never played has no games');
select is(tests.card('59000000-0000-4000-8000-0000000000ff'), '{}'::text[], 'and nobody at all has none either');
select is(tests.card(null), '{}'::text[], 'nor does no player');

-- The numbers beside each game.
select results_eq(
  $$ select p.game_id, p.rating_before, p.rating_after from public.player_game_history('59000000-0000-4000-8000-000000000001') p order by p.game_id $$,
  $$ select g.id, h.rating_before, h.rating_after
       from public.games g
       left join public.rating_history h on h.game_id = g.id and h.user_id = '59000000-0000-4000-8000-000000000001'
      where g.id in ('59000000-0000-4000-8000-000000000101', '59000000-0000-4000-8000-000000000102',
                     '59000000-0000-4000-8000-000000000104', '59000000-0000-4000-8000-000000000105')
      order by g.id $$,
  'each game carries Ana''s rating before and after it, as rating_history has them');
select results_eq(
  $$ select p.game_id, p.opponent_rating_before from public.player_game_history('59000000-0000-4000-8000-000000000001') p
      where p.opponent_id is not null order by p.game_id $$,
  $$ select g.id, h.rating_before
       from public.games g
       join public.rating_history h on h.game_id = g.id and h.user_id <> '59000000-0000-4000-8000-000000000001'
      where g.id in ('59000000-0000-4000-8000-000000000101', '59000000-0000-4000-8000-000000000102', '59000000-0000-4000-8000-000000000105')
      order by g.id $$,
  'and the opponent''s rating before the same game, from the opponent''s own line');
select is(
  (select opponent_rating_before from public.player_game_history('59000000-0000-4000-8000-000000000001') where opponent_id is null),
  null::integer,
  'the bye has no opponent and no opponent''s rating');
select is(
  (select rating_before from public.player_game_history('59000000-0000-4000-8000-000000000001') where opponent_id is null),
  null::integer,
  'and moved no rating');

-- Her place and points that night, on every row of the night.
select results_eq(
  $$ select distinct event_name, night_place, night_points from public.player_game_history('59000000-0000-4000-8000-000000000001') order by event_name $$,
  $$ values ('Night A', 1::smallint, 1.5::numeric), ('Night B', null::smallint, null::numeric) $$,
  'each night carries her place and points from its table, and nothing for a night whose table is not written');
select tests.logout();

-- A draft night, which only staff read.
select tests.login_as('59000000-0000-4000-8000-000000000011');
select is(cardinality(tests.card('59000000-0000-4000-8000-000000000001')), 5,
  'an organizer, who can read a draft night, sees her game on it too');
select tests.logout();

-- A page at a time --------------------------------------------------------------------------------

select tests.login_as('59000000-0000-4000-8000-000000000002');
select is(
  tests.card('59000000-0000-4000-8000-000000000001', 2),
  array['Night B, round 2: black v Di, 0-1', 'Night B, round 1: white v nobody, +/-'],
  'the first page of two is the newest two');
select is(
  tests.card('59000000-0000-4000-8000-000000000001', 2, 2),
  array['Night A, round 2: black v Cy, 1/2-1/2', 'Night A, round 1: white v Bo, 1-0'],
  'the next page carries on where the first stopped');
select is(tests.card('59000000-0000-4000-8000-000000000001', 2, 4), '{}'::text[], 'a page past the end is empty');
select is((select array_agg(distinct total) from public.player_game_history('59000000-0000-4000-8000-000000000001', p_limit => 1, p_offset => 3)),
  array[4::bigint], 'a page says how many games there are in all');
select is(cardinality(tests.card('59000000-0000-4000-8000-000000000001', 0)), 1, 'a page is at least one game');
select is(cardinality(tests.card('59000000-0000-4000-8000-000000000001', null)), 4, 'no size asked for is the usual fifty');
select is(
  tests.card('59000000-0000-4000-8000-000000000001', 1, 0) || tests.card('59000000-0000-4000-8000-000000000001', 1, 1)
    || tests.card('59000000-0000-4000-8000-000000000001', 1, 2) || tests.card('59000000-0000-4000-8000-000000000001', 1, 3),
  tests.card('59000000-0000-4000-8000-000000000001'),
  'the pages together are the whole list: no game twice, none missed');
select is(
  (select array_agg(event_name order by ordinality) from public.player_game_history('59000000-0000-4000-8000-000000000001',
     p_season => '59000000-0000-4000-8000-00000000c001', p_from => '2026-09-15 00:00+00') with ordinality),
  array['Night B', 'Night B'],
  'a season and a date range narrow it, as on my_game_history()');
select tests.logout();

-- Provisional -------------------------------------------------------------------------------------

-- Ana's rating is still settling; Di's has settled.
update public.ratings set deviation = 300 where user_id = '59000000-0000-4000-8000-000000000001';
update public.ratings set deviation = 60 where user_id = '59000000-0000-4000-8000-000000000004';

select tests.login_as('59000000-0000-4000-8000-000000000002');
select is(public.rating_is_provisional('59000000-0000-4000-8000-000000000001'), true,
  'Bo reads that Ana''s rating is provisional');
select is(public.rating_is_provisional('59000000-0000-4000-8000-000000000004'), false,
  'and that Di''s is not');
select is(public.rating_is_provisional('59000000-0000-4000-8000-000000000006'), true,
  'a member who has never played starts provisional');
select is(public.rating_is_provisional('59000000-0000-4000-8000-0000000000ff'), null::boolean,
  'nobody at all has no answer');
select throws_ok($$ select deviation from public.ratings $$, '42501', null,
  'the deviation itself is still not Bo''s to read');
select tests.logout();

-- A hidden rating ---------------------------------------------------------------------------------

-- A first save of a profile agrees to the rules and terms: agreed here, as test 54 does.
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '59000000-%';
select tests.login_as('59000000-0000-4000-8000-000000000001');
update public.profiles set rating_hidden = true where id = '59000000-0000-4000-8000-000000000001';
select is(tests.numbers('59000000-0000-4000-8000-000000000001'), 'own 3, opponent 3',
  'Ana, who hid her rating, still reads her own changes on her card, and her opponents'' ratings');
select is(public.rating_is_provisional('59000000-0000-4000-8000-000000000001'), true,
  'and that her rating is provisional');
select tests.logout();

select tests.login_as('59000000-0000-4000-8000-000000000002');
select is(tests.numbers('59000000-0000-4000-8000-000000000001'), 'own 0, opponent 3',
  'Bo reads her games but none of her rating changes, and still her opponents'' ratings');
select is(cardinality(tests.card('59000000-0000-4000-8000-000000000001')), 4, 'and every one of her games');
select is(public.rating_is_provisional('59000000-0000-4000-8000-000000000001'), null::boolean,
  'nor whether her rating is provisional');
-- Ana is Di's opponent: her rating is not beside her name on Di's card either.
select is(
  (select opponent_rating_before from public.player_game_history('59000000-0000-4000-8000-000000000004') where opponent_name = 'Ana'),
  null::integer,
  'on another player''s card, the hidden rating is not beside her name');
select is(
  (select count(opponent_rating_before)::integer from public.player_game_history('59000000-0000-4000-8000-000000000004')),
  1,
  'while Di''s other opponent''s rating is');
select tests.logout();

select tests.login_as('59000000-0000-4000-8000-000000000011');
-- Staff read drafts too, so the draft night's game is on the card they see: four, not three.
select is(tests.numbers('59000000-0000-4000-8000-000000000001'), 'own 4, opponent 4',
  'an organizer reads her rating changes, as staff read every rating, the draft night''s game included');
select is(public.rating_is_provisional('59000000-0000-4000-8000-000000000001'), true,
  'and whether it is provisional');
select is(
  (select opponent_rating_before from public.player_game_history('59000000-0000-4000-8000-000000000004') where opponent_name = 'Ana'),
  null::integer,
  'but not beside her name on another card, as on the boards');
select tests.logout();

select tests.login_as('59000000-0000-4000-8000-000000000001');
select is(
  (select opponent_rating_before from public.player_game_history('59000000-0000-4000-8000-000000000004') where opponent_name = 'Ana'),
  null::integer,
  'nor for Ana herself: what she sees beside her name is what everyone sees');
select tests.logout();

select * from finish();
rollback;
