-- A social meetup with a board count keeps finding games.
--
-- The switch is events.boards. Without it a casual night runs as before: paired once, late arrivals
-- seated, nothing here in its way. With it the night has a room, which is not kept in the
-- database: the meetup rooms' Worker holds it and follows packages/rules/src/casual-room.ts, which
-- has the rule's own tests. What is the database's is tested here:
--
-- - the board count, and one unfinished game a board at a casual night;
-- - the start pairs as many as there are boards, the first to check in;
-- - a check-in saved or taken back seats nobody and takes no board back;
-- - the three functions the Worker asks, who may call each, and that the games it writes are
--   written whole, and the same when sent twice;
-- - closing ends every game, and an evening that has been played is not taken back.
--
-- Every night and player here is this file's own.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('90000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

-- The games that are on, a line a board.
create or replace function tests.room(p_event uuid)
returns text[] language sql security definer set search_path = '' as $$
  select coalesce(array_agg(format('%s: %s v %s', g.board, right(g.white_id::text, 1), right(g.black_id::text, 1)) order by g.board), '{}')
    from public.games g join public.rounds r on r.id = g.round_id
   where r.event_id = p_event and g.finalized_at is null;
$$;
grant execute on function tests.room(uuid) to authenticated, service_role;

create or replace function tests.game_at(p_event uuid, p_board integer)
returns uuid language sql security definer set search_path = '' as $$
  select g.id from public.games g join public.rounds r on r.id = g.round_id
   where r.event_id = p_event and g.finalized_at is null and g.board = p_board;
$$;
grant execute on function tests.game_at(uuid, integer) to authenticated, service_role;

-- What the Worker asks, as the Worker: with a member's sign-in and its own key. Social 1 is the
-- member; whose sign-in it is makes no difference to the answer.
create or replace function tests.worker(p_call text, p_as uuid default tests.id('1'))
returns jsonb language plpgsql as $$
declare
  v_answer jsonb;
begin
  perform tests.login_as_browser(p_as);
  begin
    execute 'select ' || p_call into v_answer;
  exception when others then
    perform tests.logout();
    raise;
  end;
  perform tests.logout();
  return v_answer;
end $$;

create or replace function tests.state(p_event uuid, p_key text default 'the key of test 92')
returns jsonb language sql as $$
  select tests.worker(format('public.casual_room_state(%L, %L)', p_event, p_key));
$$;

create or replace function tests.writes(p_event uuid, p_games jsonb, p_key text default 'the key of test 92')
returns jsonb language sql as $$
  select tests.worker(format('public.casual_room_write(%L, %L, %L)', p_event, p_games, p_key));
$$;

-- A game as the Worker sends it.
create or replace function tests.game(p_id uuid, p_board integer, p_white text, p_black text, p_ended timestamptz default null, p_by text default null, p_gone boolean default false)
returns jsonb language sql as $$
  select jsonb_build_object(
    'id', p_id, 'board', p_board, 'white', tests.id(p_white), 'black', tests.id(p_black),
    'createdAt', '2026-12-17T21:00:00Z'::timestamptz, 'endedAt', p_ended,
    'endedBy', case when p_by is null then null else tests.id(p_by) end, 'gone', p_gone);
$$;

-- Who is calling, as the Worker asks with a member's own sign-in.
create or replace function tests.me(p_player uuid, p_event uuid)
returns jsonb language plpgsql as $$
declare
  v_answer jsonb;
begin
  perform tests.login_as_browser(p_player);
  v_answer := public.casual_room_me(p_event);
  perform tests.logout();
  return v_answer;
end $$;

-- Nine players on the ratings of test 53, so the start pairs them the same way. Olu organizes, and
-- Ada is the admin who bans.
select tests.create_user(tests.id(n::text), 'Social ' || n) from generate_series(1, 9) n;
select tests.create_user(tests.id('99'), 'Olu Ninety', 'organizer');
select tests.create_user(tests.id('a1'), 'Ada Ninety', 'admin');
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '90000000-%';
update public.ratings r set rating = x.rating
  from (values (1, 1500), (2, 1200), (3, 1200), (4, 900), (5, 800), (6, 700), (7, 400), (8, 400)) as x(n, rating)
 where r.user_id = tests.id(x.n::text);

-- e1 is the evening on three boards, e2 has no board count, e3 is five people on three boards.
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, boards) values
  (tests.id('e1'), 'Social 92', 'casual', 'open', now(), now() - interval '1 hour', now() + interval '3 hours', 3),
  (tests.id('e2'), 'Social 92 as before', 'casual', 'open', now(), now() - interval '1 hour', now() + interval '3 hours', null),
  (tests.id('e3'), 'Social 92 of five', 'casual', 'open', now(), now() - interval '1 hour', now() + interval '3 hours', 3);
insert into public.event_checkins (event_id, user_id, checked_in_at)
select e.id, tests.id(n::text), now() - interval '30 minutes' + make_interval(mins => n)
  from (values (tests.id('e1'), 8), (tests.id('e2'), 8), (tests.id('e3'), 5)) as e(id, players)
 cross join lateral generate_series(1, e.players) n;

-- What was added, and who may call it -----------------------------------------------------------------------

select has_column('public', 'events', 'boards', 'a night has a board count');
select hasnt_column('public', 'games', 'ended_at', 'a game has no ended time of its own: its finalized time says when it was over');
select hasnt_table('public', tbl, format('the room is not kept in the database: there is no %s', tbl))
  from unnest(array['casual_waits', 'casual_boards_in_use', 'casual_taps']) as tbl;

select throws_ok(format('update public.events set boards = 0 where id = %L', tests.id('e2')), '23514', null, 'a board count is at least 1');
select throws_ok(
  $$ insert into public.events (name, format, status, starts_at, checkin_opens_at, checkin_closes_at, boards)
     values ('Swiss 90', 'swiss', 'draft', now(), now(), now() + interval '1 hour', 12) $$,
  '23514', null, 'and only a casual night has one');
select ok(exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'games_one_unfinished_game_a_board'), 'one game a board is an index that knows a casual game from any other');

select ok(
  has_function_privilege('authenticated', 'public.casual_room_me(uuid)', 'EXECUTE') and not has_function_privilege('anon', 'public.casual_room_me(uuid)', 'EXECUTE'),
  'a signed-in member is told who they are; nobody signed out is');
select ok(
  has_function_privilege('authenticated', sig, 'EXECUTE') and not has_function_privilege('anon', sig, 'EXECUTE'),
  format('nobody signed out calls %s', sig))
  from unnest(array['public.casual_room_state(uuid, text)', 'public.casual_room_write(uuid, jsonb, text)']) as sig;
select ok(
  not has_function_privilege('authenticated', 'public.meetup_room_key_is(text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.meetup_room_key_is(text)', 'EXECUTE'),
  'no API role asks whether a key is the Worker''s');
select hasnt_table('public', 'meetup_room_key', 'the key''s hash has no table of its own: it is a Vault secret');
select ok(
  not has_schema_privilege(r, 'vault', 'USAGE') and not has_table_privilege(r, 'vault.decrypted_secrets', 'SELECT')
  and not has_table_privilege(r, 'vault.secrets', 'SELECT'),
  format('%s reads nothing in Vault', r))
  from unnest(array['anon', 'authenticated']) as r;

-- The Worker's key ------------------------------------------------------------------------------------------

-- With no key set, nobody is the Worker.
delete from vault.secrets where name = 'meetup_room_key_hash';
select throws_ok(format('select tests.state(%L)', tests.id('e1')), '42501', null, 'with no key set, a member''s sign-in reads no night''s state');
select throws_ok(format('select tests.state(%L, %L)', tests.id('e1'), ''), '42501', null, 'not with an empty key either');

-- Another secret in Vault is not the Worker's key, whatever it holds.
select vault.create_secret(encode(sha256(convert_to('a key under another name', 'UTF8')), 'hex'), 'another_secret_of_test_92');
select throws_ok(
  format('select tests.state(%L, %L)', tests.id('e1'), 'a key under another name'),
  '42501', null, 'a hash kept under another name opens nothing');

select vault.create_secret(encode(sha256(convert_to('the key of test 92', 'UTF8')), 'hex'), 'meetup_room_key_hash');
-- What is kept is the hash: the key itself, sent as its own hash would be, is not it.
select throws_ok(
  format('select tests.state(%L, %L)', tests.id('e1'), encode(sha256(convert_to('the key of test 92', 'UTF8')), 'hex')),
  '42501', null, 'the hash is not the key: whoever read it could not use it');

select throws_ok(format('select tests.state(%L, %L)', tests.id('e1'), 'another key'), '42501', null, 'a member with the wrong key reads no state');
select throws_ok(
  format('select tests.writes(%L, %L, %L)', tests.id('e1'), '[]'::jsonb, 'another key'),
  '42501', null, 'and writes no games');
select throws_ok(
  format('select public.casual_room_state(%L, %L)', tests.id('e1'), 'the key of test 92'),
  '42501', null, 'the key without a member''s sign-in opens nothing');
select throws_ok(
  format('select public.casual_room_write(%L, %L, %L)', tests.id('e1'), '[]'::jsonb, 'the key of test 92'),
  '42501', null, 'for reading or for writing');
select is(
  tests.worker(format('public.casual_room_state(%L, %L)', tests.id('e1'), 'the key of test 92'), tests.id('8')) ->> 'boards', '3',
  'with the key, any member''s sign-in will do: the Worker uses the sign-in of whoever tapped');

select ok(
  not has_function_privilege('authenticated', 'public.rounds_a_played_evening_stays()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.rounds_a_played_evening_stays()', 'EXECUTE'),
  'no API role calls the trigger that keeps a played evening');

-- The start -------------------------------------------------------------------------------------------------

select is(tests.state(tests.id('e1')) ->> 'finding', 'false', 'before the start a night with a board count is not finding games');
select throws_ok(
  format('select tests.writes(%L, %L)', tests.id('e1'), jsonb_build_array(tests.game(tests.id('f1'), 1, '1', '2'))),
  'FSK03', null, 'and takes no games from the room');

select is(
  public.pair_casual_night(tests.id('e1')) - 'round',
  '{"paired": true, "boards": 3, "waiting": null}'::jsonb,
  'the start pairs as many as there are boards');
select is(tests.room(tests.id('e1')), array['1: 2 v 1', '2: 4 v 3', '3: 6 v 5'], 'the first to check in, by rating as every casual night is; the last two are the room''s to put in line');

select is((public.pair_casual_night(tests.id('e2')) ->> 'boards')::integer, 4, 'a night with no board count pairs everyone, as before');
select is(tests.room(tests.id('e2')), array['1: 2 v 1', '2: 4 v 3', '3: 6 v 5', '4: 8 v 7'], 'on as many boards as it takes');

select is((public.pair_casual_night(tests.id('e3')) ->> 'boards')::integer, 2, 'five on three boards: two games');
select is(tests.room(tests.id('e3')), array['1: 2 v 1', '2: 4 v 3'], 'and the fifth, the odd one out, has none');

-- Who is calling --------------------------------------------------------------------------------------------

select is(
  tests.me(tests.id('1'), tests.id('e1')),
  jsonb_build_object('user', tests.id('1'), 'runs', false, 'sees', true),
  'a player is told who they are, that they do not run the night, and that they see members');
select is(tests.me(tests.id('99'), tests.id('e1')) ->> 'runs', 'true', 'an organizer runs it');

-- The night as it stands --------------------------------------------------------------------------------------

select is(
  tests.state(tests.id('e1')) - 'games' - 'here' - 'round',
  '{"finding": true, "boards": 3}'::jsonb,
  'once paired, an open night with a board count is finding games');
select is(
  (select array_agg(right(h ->> 'id', 1) order by n) from jsonb_array_elements(tests.state(tests.id('e1')) -> 'here') with ordinality as x(h, n)),
  array['1', '2', '3', '4', '5', '6', '7', '8'],
  'everyone checked in, the first to arrive first');
select is(jsonb_array_length(tests.state(tests.id('e1')) -> 'games'), 3, 'and its games');
select is(tests.state(tests.id('e2')) ->> 'finding', 'false', 'a night with no board count is not finding games');
select is(tests.state(tests.id('ee')), null, 'and there is nothing to say of a night that is not there');

-- A ban set for later lets its player stay checked in, and then begins.
insert into public.player_bans (player_id, reason, starts_at, banned_by) values (tests.id('8'), 'Testing who is here', now() + interval '1 hour', tests.id('a1'));
alter table public.player_bans disable trigger user;
update public.player_bans set starts_at = now() - interval '1 minute' where player_id = tests.id('8') and lifted_at is null;
select is(
  (select count(*)::integer from jsonb_array_elements(tests.state(tests.id('e1')) -> 'here') h where h ->> 'id' = tests.id('8')::text),
  0, 'someone a ban is in force on is not here, so the room takes them out of the line');
delete from public.player_bans where player_id = tests.id('8');
alter table public.player_bans enable trigger user;

-- The games the room writes -----------------------------------------------------------------------------------

-- Player 1 asked for their next game: the game on board 1 ends and the first in line is sent to them there.
select is(
  tests.writes(tests.id('e1'), jsonb_build_array(
    (select tests.game(g.id, 1, '2', '1', '2026-12-17T21:20:00Z', '1') from public.games g where g.id = tests.game_at(tests.id('e1'), 1)),
    tests.game(tests.id('f1'), 1, '7', '1'))),
  '{"written": 2}'::jsonb,
  'a game ended and the next one on its board are written together');
select is(tests.room(tests.id('e1')), array['1: 7 v 1', '2: 4 v 3', '3: 6 v 5'], 'the board has its next game');
select is(
  (select array[g.finalized_at::text, g.finalized_by::text] from public.games g join public.rounds r on r.id = g.round_id
    where r.event_id = tests.id('e1') and g.white_id = tests.id('2') and g.black_id = tests.id('1')),
  array['2026-12-17 21:20:00+00', tests.id('1')::text],
  'and the one that ended says when, and who ended it');
select is((select g.created_at from public.games g where g.id = tests.id('f1')), '2026-12-17T21:00:00Z'::timestamptz, 'a game is made when the room says it was');

select lives_ok(
  format('select tests.writes(%L, %L)', tests.id('e1'), jsonb_build_array(tests.game(tests.id('f1'), 1, '7', '1'))),
  'sent again, the same game is taken again');
select is((select count(*)::integer from public.games g join public.rounds r on r.id = g.round_id where r.event_id = tests.id('e1')), 4, 'and is still one game');

-- "Nobody is here": the pairing never happened, and whoever is next is sent there instead.
select tests.writes(tests.id('e1'), jsonb_build_array(tests.game(tests.id('f1'), 1, '7', '1', null, null, true), tests.game(tests.id('f2'), 1, '1', '8')));
select is(tests.room(tests.id('e1')), array['1: 1 v 8', '2: 4 v 3', '3: 6 v 5'], 'a pairing that never happened is gone, and the board has another');
select is((select count(*)::integer from public.games where id = tests.id('f1')), 0, 'it is in nobody''s who played whom');

-- "Undo" of a tap that ended a game: the game is on again.
select tests.writes(tests.id('e1'), jsonb_build_array(tests.game(tests.id('f2'), 1, '1', '8', '2026-12-17T21:30:00Z', '8')));
select is(tests.room(tests.id('e1')), array['2: 4 v 3', '3: 6 v 5'], 'a game ended');
select tests.writes(tests.id('e1'), jsonb_build_array(tests.game(tests.id('f2'), 1, '1', '8')));
select is(tests.room(tests.id('e1')), array['1: 1 v 8', '2: 4 v 3', '3: 6 v 5'], 'is on again when the tap that ended it is taken back');
select is((select g.finalized_by from public.games g where g.id = tests.id('f2')), null, 'with nobody having ended it');

select throws_ok(
  format('select tests.writes(%L, %L)', tests.id('e1'), jsonb_build_array(
    tests.game(tests.id('f3'), 2, '2', '7'), tests.game(tests.id('f4'), 2, '2', '7'))),
  '23505', null, 'two games on at one board are refused');
select is((select count(*)::integer from public.games where id in (tests.id('f3'), tests.id('f4'))), 0, 'whole: neither is written');
select throws_ok(
  format('select tests.writes(%L, %L)', tests.id('e2'), jsonb_build_array(tests.game(tests.id('f5'), 9, '1', '2'))),
  'FSK03', null, 'a night with no board count takes no games from the room');

select tests.login_as_browser(tests.id('1'));
select throws_ok(
  format('select public.casual_room_write(%L, %L, %L)', tests.id('e1'), jsonb_build_array(tests.game(tests.id('f6'), 2, '2', '7')), 'a guess'),
  '42501', null, 'a signed-in player who guesses at the key writes no games');
select throws_ok(format('select public.casual_room_state(%L, null)', tests.id('e1')), '42501', null, 'and reads no night with none');
select tests.logout();

-- Check-ins at a night with a board count ---------------------------------------------------------------------

select tests.login_as_browser(tests.id('9'));
insert into public.event_checkins (event_id, user_id) values (tests.id('e1'), tests.id('9'));
select tests.logout();
select is(tests.room(tests.id('e1')), array['1: 1 v 8', '2: 4 v 3', '3: 6 v 5'], 'a late arrival is seated by nobody here: the room puts them in line');
select is(
  (select count(*)::integer from jsonb_array_elements(tests.state(tests.id('e1')) -> 'here') h where h ->> 'id' = tests.id('9')::text),
  1, 'and hears of them the next time it asks');

select tests.login_as_browser(tests.id('3'));
delete from public.event_checkins where event_id = tests.id('e1') and user_id = tests.id('3');
select tests.logout();
select is(tests.room(tests.id('e1')), array['1: 1 v 8', '2: 4 v 3', '3: 6 v 5'], 'a player who leaves takes no board back here: the room undoes the pairing or ends the game');

-- A night with no board count is as it was.
select tests.login_as_browser(tests.id('9'));
insert into public.event_checkins (event_id, user_id) values (tests.id('e2'), tests.id('9'));
select tests.logout();
select tests.login_as_browser(tests.id('7'));
delete from public.event_checkins where event_id = tests.id('e2') and user_id = tests.id('7');
select tests.logout();
select is(tests.room(tests.id('e2')), array['1: 2 v 1', '2: 4 v 3', '3: 6 v 5'], 'at a night with no board count a leave inside the window still takes the board back');

-- What stays, and the close -------------------------------------------------------------------------------------

select throws_ok(format('select public.unpair_round(%L, 1, %L)', tests.id('e1'), tests.id('99')), 'FSC02', null,
  'once a game has ended the pairing is not taken back: it is the whole evening');
select lives_ok(format('select public.unpair_round(%L, 1, %L)', tests.id('e3'), tests.id('99')), 'before any game has ended it is');
select is(tests.state(tests.id('e3')) ->> 'finding', 'false', 'and the night is not finding games until it is paired again');

select is(public.close_casual_night(tests.id('e1')), '{"closed": true}'::jsonb, 'the night closes');
select is(tests.room(tests.id('e1')), '{}'::text[], 'closing ends every game');
select is(
  (select count(*)::integer from public.games g join public.rounds r on r.id = g.round_id where r.event_id = tests.id('e1') and g.finalized_at is not null),
  4, 'and every game of the evening stays, for who played whom');
select is(tests.state(tests.id('e1')) ->> 'finding', 'false', 'a closed night is not finding games, so the room forgets itself');
select throws_ok(
  format('select tests.writes(%L, %L)', tests.id('e1'), jsonb_build_array(tests.game(tests.id('f7'), 1, '1', '2'))),
  'FSK03', null, 'and takes no more games');

select * from finish();
rollback;
