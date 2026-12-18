-- An earlier round's game sent back to no result, and the write of the next round.
--
-- Through the API, a game goes back to no result only while no later round is paired on it
-- (tests/44); the owner and the service role can still send any round's
-- game back, so this file does it as the owner. The pairing is worked out from every round, so the
-- pair-round function refuses to pair while any round has an unsettled game (pairingReadiness() in
-- packages/rules, which names the round and the board).
-- write_paired_round() itself checks only the latest round's games under its lock, and that is
-- enough, because of two things this file pins:
--
--   1. a game has no result exactly while it is pending, whoever writes the row;
--   2. write_paired_round() refuses (FSC01) a pairing worked out before any game of the night, in
--      any round, changed its result: night_matches() compares them all.
--
-- A game with no result is the one kind the pairing rules cannot pair over. So if an earlier game
-- is sent back between the function's read and this write, a result has changed, the write is
-- refused, and the function reads the night again and gives the organizer the plain answer.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- Every game of a night, its result and its players, as the edge function sends them.
create or replace function tests.seen_players(p_event uuid)
returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_array(g.id, g.result, g.white_id, g.black_id)), '[]'::jsonb)
    from public.games g join public.rounds r on r.id = g.round_id
   where r.event_id = p_event;
$$;

create or replace function tests.board(p_board integer, p_white uuid, p_black uuid)
returns jsonb language sql as $$
  select jsonb_build_object('board', p_board, 'white', p_white, 'black', p_black);
$$;

-- One game of the night, by round and board.
create or replace function tests.game_at(p_event uuid, p_round integer, p_board integer)
returns uuid language sql as $$
  select g.id
    from public.games g join public.rounds r on r.id = g.round_id
   where r.event_id = p_event and r.number = p_round and g.board = p_board;
$$;
grant execute on function tests.game_at(uuid, integer, integer) to authenticated;

select tests.create_user('26000000-0000-4000-8000-000000000001', 'Ana');
select tests.create_user('26000000-0000-4000-8000-000000000002', 'Bo');
select tests.create_user('26000000-0000-4000-8000-000000000003', 'Cy');
select tests.create_user('26000000-0000-4000-8000-000000000004', 'Di');
select tests.create_user('26000000-0000-4000-8000-000000000011', 'Olu', 'organizer');

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  ('26000000-0000-4000-8000-00000000e001', 'A night with a game sent back', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 5}');

-- Rounds 1 and 2, played and settled. Round 2 is the latest ----------------------------------------
select is(
  public.write_paired_round('26000000-0000-4000-8000-00000000e001', 1,
    jsonb_build_array(
      tests.board(1, '26000000-0000-4000-8000-000000000001', '26000000-0000-4000-8000-000000000002'),
      tests.board(2, '26000000-0000-4000-8000-000000000003', '26000000-0000-4000-8000-000000000004')),
    '[]', '26000000-0000-4000-8000-000000000011') ->> 'created',
  'true',
  'round 1 is paired'
);
update public.games set result = '1-0', result_status = 'final'
 where id in (tests.game_at('26000000-0000-4000-8000-00000000e001', 1, 1), tests.game_at('26000000-0000-4000-8000-00000000e001', 1, 2));
select is(
  public.write_paired_round('26000000-0000-4000-8000-00000000e001', 2,
    jsonb_build_array(
      tests.board(1, '26000000-0000-4000-8000-000000000003', '26000000-0000-4000-8000-000000000001'),
      tests.board(2, '26000000-0000-4000-8000-000000000004', '26000000-0000-4000-8000-000000000002')),
    tests.seen_players('26000000-0000-4000-8000-00000000e001'), '26000000-0000-4000-8000-000000000011') ->> 'created',
  'true',
  'round 2 is paired'
);
update public.games set result = '1/2-1/2', result_status = 'final'
 where id in (tests.game_at('26000000-0000-4000-8000-00000000e001', 2, 1), tests.game_at('26000000-0000-4000-8000-00000000e001', 2, 2));

-- The night as pair-round reads it now: every game has a result, so it works out round 3.
create temporary table seen_before as
select tests.seen_players('26000000-0000-4000-8000-00000000e001') as games;

select ok(
  public.night_matches('26000000-0000-4000-8000-00000000e001', (select games from seen_before)),
  'the night matches what was read'
);

-- 1. No result exactly while pending ---------------------------------------------------------------

-- The owner sends round 1, board 1 back, as the results board writes it: only the status is written.
-- (An organizer is refused this once round 2 is paired: tests/44.)
update public.games set result_status = 'pending'
 where id = tests.game_at('26000000-0000-4000-8000-00000000e001', 1, 1);

select results_eq(
  $$ select result::text, result_status::text from public.games
      where id = tests.game_at('26000000-0000-4000-8000-00000000e001', 1, 1) $$,
  $$ values (null::text, 'pending') $$,
  'a game sent back to pending has no result, though only its status was written'
);
update public.games set result = '0-1', result_status = 'pending'
 where id = tests.game_at('26000000-0000-4000-8000-00000000e001', 1, 1);
select is(
  (select result from public.games where id = tests.game_at('26000000-0000-4000-8000-00000000e001', 1, 1)),
  null,
  'a pending game cannot be given a result, even by the database owner'
);
select throws_ok(
  $$ update public.games set result = null
      where id = tests.game_at('26000000-0000-4000-8000-00000000e001', 1, 2) $$,
  '23514', 'a final game needs a result',
  'and a game that is not pending cannot lose its result'
);

-- 2. The pairing worked out before the game was sent back is refused -------------------------------

select ok(
  not public.night_matches('26000000-0000-4000-8000-00000000e001', (select games from seen_before)),
  'an earlier round''s game sent back is a change of the night'
);
select throws_ok(
  $$ select public.write_paired_round('26000000-0000-4000-8000-00000000e001', 3,
       jsonb_build_array(
         tests.board(1, '26000000-0000-4000-8000-000000000001', '26000000-0000-4000-8000-000000000004'),
         tests.board(2, '26000000-0000-4000-8000-000000000002', '26000000-0000-4000-8000-000000000003')),
       (select games from seen_before), '26000000-0000-4000-8000-000000000011') $$,
  'FSC01', 'the night changed while the round was being paired',
  'round 3, worked out before round 1''s game was sent back, is refused'
);
select is(
  (select count(*) from public.rounds where event_id = '26000000-0000-4000-8000-00000000e001'),
  2::bigint,
  'and no round was written'
);

-- The way out: the organizer sets that result again. The same result, so the pairing worked out
-- from it stands, and round 3 is written.
select tests.login_as('26000000-0000-4000-8000-000000000011');
update public.games set result = '1-0', result_status = 'final'
 where id = tests.game_at('26000000-0000-4000-8000-00000000e001', 1, 1);
select tests.logout();
select is(
  public.write_paired_round('26000000-0000-4000-8000-00000000e001', 3,
    jsonb_build_array(
      tests.board(1, '26000000-0000-4000-8000-000000000001', '26000000-0000-4000-8000-000000000004'),
      tests.board(2, '26000000-0000-4000-8000-000000000002', '26000000-0000-4000-8000-000000000003')),
    (select games from seen_before), '26000000-0000-4000-8000-000000000011') ->> 'created',
  'true',
  'once the result is set again, round 3 is paired'
);

select * from finish();
rollback;
