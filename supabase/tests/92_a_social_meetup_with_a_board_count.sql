-- A social meetup with a board count keeps finding games.
--
-- The switch is events.boards. Without it a casual night runs as before: paired once, late arrivals
-- seated, nothing here in its way. With it the start pairs as many as there are boards and the rest
-- are next in line; "Find me a game" ends the game you are in and sends you to whoever has waited
-- longest, never straight back to the person you just played; with nobody to play you wait at the
-- board you just played on, or the lowest free one; with no board free you are next in line. For 5
-- minutes after a pairing either player can say it never happened, and someone waiting can say a
-- game is already on at their board. A player who leaves undoes a pairing inside today's windows.
-- An organizer has six taps. A tap can be taken back for 30 seconds, whole or not at all. Closing
-- ends every game and every wait.
-- Two limits keep one player from holding up the room: "Find me a game" does not end a game made
-- less than a minute ago, and a player says "a game is already on here" of three boards a meetup.
--
-- The evening on three boards is the one packages/rules/src/casual-room.test.ts walks through, with
-- the same nine people and the same answers, so the two copies of the rule are held to each other.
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

-- The room as casual-room.test.ts prints it: a line a board in use, then the people with no board,
-- then anything that must never be true of a room.
create or replace function tests.room(p_event uuid)
returns text[] language sql security definer set search_path = '' as $$
  select coalesce(array_agg(x.line order by x.spot, x.line), '{}')
    from (
      select g.board::integer as spot, format('%s: %s v %s', g.board, right(g.white_id::text, 1), right(g.black_id::text, 1)) as line
        from public.games g join public.rounds r on r.id = g.round_id
       where r.event_id = p_event and g.finalized_at is null
      union all
      select w.board, format('%s: %s waits', w.board, right(w.user_id::text, 1))
        from public.casual_waits w
       where w.event_id = p_event and w.ended_at is null and w.board is not null
      union all
      select m.board, format('%s: in use', m.board)
        from public.casual_boards_in_use m
       where m.event_id = p_event
      union all
      select 1000, 'line: ' || string_agg(right(w.user_id::text, 1), ', ' order by w.waiting_since, w.seq)
        from public.casual_waits w
       where w.event_id = p_event and w.ended_at is null and w.board is null
      having count(*) > 0
      union all
      select 2000, 'PROBLEM: somebody is in two places, or a board holds two things'
       where not public.casual_room_is_sound(p_event)
      union all
      select 2000, 'PROBLEM: someone has no board while one is free'
       where exists (select 1 from public.casual_free_boards(p_event))
         and exists (select 1 from public.casual_line(p_event) l where l.board is null)
      union all
      select 2000, format('PROBLEM: %s and %s could be playing', right(a.user_id::text, 1), right(b.user_id::text, 1))
        from public.casual_line(p_event) a
        join public.casual_line(p_event) b on a.place < b.place
       where a.last_opponent is distinct from b.user_id
         and b.last_opponent is distinct from a.user_id
         and coalesce(a.board::integer, b.board::integer, (select min(f) from public.casual_free_boards(p_event) f)) is not null
    ) x;
$$;
grant execute on function tests.room(uuid) to authenticated, service_role;

-- Time passes: everything the meetup has written is that much older.
create or replace function tests.minutes_pass(p_event uuid, p_minutes integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_gap interval := make_interval(mins => p_minutes);
begin
  update public.games g set created_at = g.created_at - v_gap, finalized_at = g.finalized_at - v_gap
    from public.rounds r where r.id = g.round_id and r.event_id = p_event;
  update public.casual_waits set waiting_since = waiting_since - v_gap, ended_at = ended_at - v_gap where event_id = p_event;
  update public.casual_boards_in_use set marked_at = marked_at - v_gap where event_id = p_event;
  update public.casual_taps set tapped_at = tapped_at - v_gap where event_id = p_event;
end $$;

create or replace function tests.game_at(p_event uuid, p_board integer)
returns uuid language sql security definer set search_path = '' as $$
  select g.id from public.games g join public.rounds r on r.id = g.round_id
   where r.event_id = p_event and g.finalized_at is null and g.board = p_board;
$$;
grant execute on function tests.game_at(uuid, integer) to authenticated, service_role;

-- A player's own tap, as the browser makes it, and what the function answered.
create or replace function tests.taps(p_player uuid, p_call text)
returns jsonb language plpgsql as $$
declare
  v_answer jsonb;
begin
  perform tests.login_as_browser(p_player);
  execute 'select ' || p_call into v_answer;
  perform tests.logout();
  return v_answer;
end $$;

-- "Find me a game", naming the game it ends as the app does. The tap does not end a game made less
-- than a minute ago, so for a game that young a minute passes first: it has been played.
create or replace function tests.finds(p_event uuid, p_player uuid)
returns jsonb language plpgsql as $$
declare
  v_ending uuid := (
    select g.id from public.games g join public.rounds r on r.id = g.round_id
     where r.event_id = p_event and g.finalized_at is null and p_player in (g.white_id, g.black_id)
  );
begin
  if exists (select 1 from public.games g where g.id = v_ending and g.created_at > clock_timestamp() - interval '1 minute') then
    perform tests.minutes_pass(p_event, 1);
  end if;
  return tests.taps(p_player, format('public.find_me_a_game(%L, %L)', p_event, v_ending));
end $$;

create or replace function tests.says(p_event uuid, p_player uuid, p_seen text)
returns jsonb language sql as $$
  select tests.taps(p_player, format('public.say_what_i_see(%L, %L)', p_event, p_seen));
$$;

create or replace function tests.stops(p_event uuid, p_player uuid)
returns jsonb language sql as $$
  select tests.taps(p_player, format('public.stop_looking(%L)', p_event));
$$;

-- An organizer's tap, as the casual-night function makes it for Olu.
create or replace function tests.organizer(p_event uuid, p_action text, p_board integer default null, p_player uuid default null, p_game uuid default null, p_with uuid default null)
returns jsonb language plpgsql as $$
declare
  v_answer jsonb;
begin
  perform tests.login_service_role();
  v_answer := public.casual_organizer_tap_as(tests.id('99'), p_event, p_action, p_board, p_player, p_game, p_with);
  perform tests.logout();
  return v_answer;
end $$;

-- A player checks themselves in, or takes their own check-in back, as the browser does.
create or replace function tests.arrives(p_event uuid, p_player uuid)
returns void language plpgsql as $$
begin
  perform tests.login_as_browser(p_player);
  insert into public.event_checkins (event_id, user_id) values (p_event, p_player);
  perform tests.logout();
end $$;

create or replace function tests.leaves(p_event uuid, p_player uuid)
returns void language plpgsql as $$
begin
  perform tests.login_as_browser(p_player);
  delete from public.event_checkins where event_id = p_event and user_id = p_player;
  perform tests.logout();
end $$;

-- Olu marks a player as left.
create or replace function tests.marked_as_left(p_event uuid, p_player uuid)
returns void language plpgsql as $$
begin
  perform tests.login_as_browser(tests.id('99'));
  delete from public.event_checkins where event_id = p_event and user_id = p_player;
  perform tests.logout();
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
select has_table('public', 'casual_waits', 'the line is a table');
select has_table('public', 'casual_boards_in_use', 'and so are the boards in use without the app');
select has_table('public', 'casual_taps', 'and the taps that can be taken back');

select throws_ok(format('update public.events set boards = 0 where id = %L', tests.id('e2')), '23514', null, 'a board count is at least 1');
select throws_ok(
  $$ insert into public.events (name, format, status, starts_at, checkin_opens_at, checkin_closes_at, boards)
     values ('Swiss 90', 'swiss', 'draft', now(), now(), now() + interval '1 hour', 12) $$,
  '23514', null, 'and only a casual night has one');
select ok(exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'games_one_unfinished_game_a_board'), 'one game a board is an index that knows a casual game from any other');

select ok(
  has_function_privilege('authenticated', sig, 'EXECUTE') and not has_function_privilege('anon', sig, 'EXECUTE'),
  format('a signed-in player calls %s', sig))
  from unnest(array[
    'public.find_me_a_game(uuid, uuid)', 'public.stop_looking(uuid)', 'public.say_what_i_see(uuid, text)', 'public.take_back_my_tap(uuid)'
  ]) as sig;
select ok(
  not has_function_privilege('authenticated', sig, 'EXECUTE') and not has_function_privilege('anon', sig, 'EXECUTE'),
  format('no API role calls %s', sig))
  from unnest(array[
    'public.casual_tap(uuid, text, integer, uuid, uuid, boolean, uuid)',
    'public.casual_organizer_tap_as(uuid, uuid, text, integer, uuid, uuid, uuid)',
    'public.take_back_tap_as(uuid, uuid)',
    'public.casual_settle(uuid, uuid, integer)',
    'public.casual_line(uuid)',
    'public.casual_free_boards(uuid)',
    'public.casual_last_opponent(uuid, uuid)',
    'public.casual_live(uuid)',
    'public.casual_room_is_sound(uuid)',
    'public.casual_unpair(uuid, uuid, integer)',
    'public.casual_looks(uuid, uuid)',
    'public.casual_start(uuid)',
    'public.casual_arrives(uuid, uuid)',
    'public.casual_leaves(uuid, uuid)',
    'public.events_a_changed_board_count_moves_the_line()',
    'public.casual_tap_people(jsonb)',
    'public.rounds_a_played_evening_stays()',
    'public.profiles_a_removed_account_leaves_the_taps()'
  ]) as sig;
select ok(
  has_function_privilege('service_role', 'public.casual_organizer_tap_as(uuid, uuid, text, integer, uuid, uuid, uuid)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.take_back_tap_as(uuid, uuid)', 'EXECUTE'),
  'an organizer''s taps are the casual-night function''s to make');

-- With no board count a casual night is as before ----------------------------------------------------------

select lives_ok(format('select public.pair_casual_night(%L)', tests.id('e2')), 'a night with no board count is paired');
select is(tests.room(tests.id('e2')), array['1: 2 v 1', '2: 4 v 3', '3: 6 v 5', '4: 8 v 7'], 'everyone at once, on as many boards as it takes');
select throws_ok(format('select tests.finds(%L, %L)', tests.id('e2'), tests.id('1')), 'FSK03', null, 'it finds nobody a game');
select tests.arrives(tests.id('e2'), tests.id('9'));
select tests.leaves(tests.id('e2'), tests.id('8'));
select is(tests.room(tests.id('e2')), array['1: 2 v 1', '2: 4 v 3', '3: 6 v 5', '4: 7 v 9'],
  'a late arrival is seated with a no-show''s opponent');
select is((select count(*) from public.casual_waits w where w.event_id = tests.id('e2')), 0::bigint, 'and nobody is ever in a line');

-- What if its board count is typed in after the start? The room paired the old way goes on from there.
savepoint a_count_typed_in_later;
update public.events set boards = 4 where id = tests.id('e2');
select tests.finds(tests.id('e2'), tests.id('1'));
select tests.finds(tests.id('e2'), tests.id('3'));
select tests.finds(tests.id('e2'), tests.id('2'));
select is(tests.room(tests.id('e2')), array['1: 1 v 3', '2: 2 waits', '3: 6 v 5', '4: 7 v 9'],
  'a board count typed in after the start finds games from the room as it stands');
rollback to savepoint a_count_typed_in_later;

select lives_ok(format('select public.close_casual_night(%L)', tests.id('e2')), 'it closes');
select is(
  (select count(*) from public.games g join public.rounds r on r.id = g.round_id where r.event_id = tests.id('e2') and g.finalized_at is not null),
  0::bigint, 'and its games have no ended time');

-- Rule 9: the start ------------------------------------------------------------------------------------------

select throws_ok(format('select tests.finds(%L, %L)', tests.id('e1'), tests.id('1')), 'FSK03', null, 'nobody is found a game before the start');
select is((public.pair_casual_night(tests.id('e1'))) ->> 'boards', '3', 'the start pairs as many as there are boards');
select is(tests.room(tests.id('e1')), array['1: 2 v 1', '2: 4 v 3', '3: 6 v 5', 'line: 7, 8'],
  'the first to check in are paired as today, and the last are next in line');
select is(public.pair_casual_night(tests.id('e1')), '{"paired": false}'::jsonb, 'the start happens once');

savepoint what_if;
select tests.login_service_role();
select public.unpair_round(tests.id('e1'), 1, tests.id('99'));
select tests.logout();
-- Until the next start there is no round to put a game in: the two who were in line are not paired,
-- whatever else happens in the room.
savepoint with_no_round;
select tests.leaves(tests.id('e1'), tests.id('1'));
update public.events set boards = 4 where id = tests.id('e1');
select count(*) as waiting_with_no_round from public.casual_waits w where w.event_id = tests.id('e1') and w.ended_at is null \gset
rollback to savepoint with_no_round;
select tests.login_service_role();
select public.pair_casual_night_as(tests.id('99'), tests.id('e1'));
select tests.logout();
select tests.room(tests.id('e1'))::text as paired_again \gset
rollback to savepoint what_if;
select is(:waiting_with_no_round, 2, 'with the pairing taken back a player can still leave and the board count can change, and nobody is paired');
select is(:'paired_again'::text[], array['1: 2 v 1', '2: 4 v 3', '3: 6 v 5', 'line: 7, 8'],
  'a pairing taken back and made again begins the line again');

select public.pair_casual_night(tests.id('e3'));
select is(tests.room(tests.id('e3')), array['1: 2 v 1', '2: 4 v 3', '3: 5 waits'], 'an odd one out waits at a board of their own');

-- Rules 1 to 4, and taking a tap back -----------------------------------------------------------------------

select tests.finds(tests.id('e1'), tests.id('1')) ->> 'tap' as tap \gset
select is(tests.room(tests.id('e1')), array['1: 7 v 8', '2: 4 v 3', '3: 6 v 5', 'line: 1'],
  'Find me a game ends your game, and the board it frees goes to the two next in line');
select is(
  (select count(*) from public.games g join public.rounds r on r.id = g.round_id
    where r.event_id = tests.id('e1') and g.finalized_at is not null and g.white_id = tests.id('2') and g.black_id = tests.id('1')),
  1::bigint, 'the game was played: it is kept, with the time it ended');
select is(tests.taps(tests.id('1'), format('public.take_back_my_tap(%L)', :'tap')), '{"taken_back": true}'::jsonb, 'the tap is taken back');
select is(tests.room(tests.id('e1')), array['1: 2 v 1', '2: 4 v 3', '3: 6 v 5', 'line: 7, 8'],
  'whole: the game is on again, and the two it sent to the board are next in line as they were');
select tests.finds(tests.id('e1'), tests.id('1'));
select is(tests.room(tests.id('e1')), array['1: 7 v 8', '2: 4 v 3', '3: 6 v 5', 'line: 1'], 'tapped again, it is as it was');

select tests.finds(tests.id('e1'), tests.id('3'));
select is(tests.room(tests.id('e1')), array['1: 7 v 8', '2: 1 v 3', '3: 6 v 5'], 'you are sent to whoever has waited longest, and they have White');

select tests.finds(tests.id('e1'), tests.id('5'));
select is(tests.room(tests.id('e1')), array['1: 7 v 8', '2: 1 v 3', '3: 5 waits'], 'with nobody waiting you wait at the board you just played on');
select w.id as wait_of_5 from public.casual_waits w where w.event_id = tests.id('e1') and w.user_id = tests.id('5') and w.ended_at is null \gset

select tests.finds(tests.id('e1'), tests.id('6'));
select is(tests.room(tests.id('e1')), array['1: 7 v 8', '2: 1 v 3', '3: 5 waits', 'line: 6'],
  'never straight back to the person you just played, even when they are the only one waiting');
select is(tests.finds(tests.id('e1'), tests.id('6')), '{"tap": null}'::jsonb, 'a second tap while you wait changes nothing');

select tests.finds(tests.id('e1'), tests.id('2'));
select is(tests.room(tests.id('e1')), array['1: 7 v 8', '2: 1 v 3', '3: 5 v 2', 'line: 6'], 'the next person who taps is sent to the one who has waited longest');

-- Rule 6: nobody is here, nobody came ------------------------------------------------------------------------

select tests.says(tests.id('e1'), tests.id('5'), 'nobody');
select is(tests.room(tests.id('e1')), array['1: 7 v 8', '2: 1 v 3', '3: 5 waits', 'line: 6'], 'Nobody came removes the pairing, and the one who waited keeps their board');
select is(
  (select w.id::text from public.casual_waits w where w.event_id = tests.id('e1') and w.user_id = tests.id('5') and w.ended_at is null),
  :'wait_of_5', 'with the wait they already had');
select is(
  (select count(*) from public.casual_waits w where w.event_id = tests.id('e1') and w.user_id = tests.id('2') and w.ended_at is null),
  0::bigint, 'the other is out of the line until they tap');
select is(
  (select w.ended_by from public.casual_waits w where w.event_id = tests.id('e1') and w.user_id = tests.id('2') order by w.seq desc limit 1),
  'unpaired', 'their wait ended in a pairing that never happened');

select tests.finds(tests.id('e1'), tests.id('2'));
select is(tests.room(tests.id('e1')), array['1: 7 v 8', '2: 1 v 3', '3: 5 v 2', 'line: 6'], 'a pairing that never happened is nobody''s last opponent');

select tests.says(tests.id('e1'), tests.id('2'), 'nobody') ->> 'tap' as tap \gset
select is(tests.room(tests.id('e1')), array['1: 7 v 8', '2: 1 v 3', '3: 6 v 2'],
  'Nobody is here leaves the one who said so at the board, and the next in line is sent to them');
select tests.taps(tests.id('2'), format('public.take_back_my_tap(%L)', :'tap'));
select is(tests.room(tests.id('e1')), array['1: 7 v 8', '2: 1 v 3', '3: 5 v 2', 'line: 6'],
  'taken back, the pairing it removed is on again and the one sent there is next in line');
select tests.says(tests.id('e1'), tests.id('2'), 'nobody');
select is(tests.room(tests.id('e1')), array['1: 7 v 8', '2: 1 v 3', '3: 6 v 2'], 'and said again, it is as it was');

select tests.minutes_pass(tests.id('e1'), 5);
select throws_ok(format('select tests.says(%L, %L, %L)', tests.id('e1'), tests.id('6'), 'nobody'), 'FSK06', null, 'after 5 minutes it was a game');
select throws_ok(format('select tests.says(%L, %L, %L)', tests.id('e1'), tests.id('5'), 'nobody'), 'FSK06', null, 'and someone in no game has nothing to say');

savepoint at_the_start;
select tests.says(tests.id('e3'), tests.id('2'), 'nobody');
select tests.room(tests.id('e3'))::text as said_at_the_start \gset
rollback to savepoint at_the_start;
select is(:'said_at_the_start'::text[], array['2: 4 v 3', '3: 5 v 2'], 'said of a pairing made at the start, they are sent to whoever waits');

-- Rule 4, and an organizer ending a game ----------------------------------------------------------------------

select tests.finds(tests.id('e1'), tests.id('5'));
select tests.finds(tests.id('e1'), tests.id('4'));
select is(tests.room(tests.id('e1')), array['1: 7 v 8', '2: 1 v 3', '3: 6 v 2', 'line: 5, 4'], 'with no board free you are next in line, even with someone to play');

savepoint what_if;
update public.events set boards = 4 where id = tests.id('e1');
select tests.room(tests.id('e1'))::text as a_fourth_board \gset
rollback to savepoint what_if;
select is(:'a_fourth_board'::text[], array['1: 7 v 8', '2: 1 v 3', '3: 6 v 2', '4: 5 v 4'],
  'a board added to the count goes to the line at once');

select tests.game_at(tests.id('e1'), 1) as seven_eight \gset
select tests.organizer(tests.id('e1'), 'end', p_game => :'seven_eight');
select is(tests.room(tests.id('e1')), array['1: 5 v 4', '2: 1 v 3', '3: 6 v 2'], 'an organizer ends a game, and the board goes to the two next in line');
select throws_ok(format('select tests.organizer(%L, %L, p_game => %L)', tests.id('e1'), 'end', :'seven_eight'), 'FSK07', null, 'a game that is over is not ended again');

-- Rules 5 and 7: a game is already on here ----------------------------------------------------------------------

select tests.says(tests.id('e1'), tests.id('4'), 'in_use');
select is(tests.room(tests.id('e1')), array['1: in use', '2: 1 v 3', '3: 6 v 2', 'line: 4'],
  'said of a pairing, it marks the board and puts the one who said so back in line');
select throws_ok(format('select tests.organizer(%L, %L, 2)', tests.id('e1'), 'mark'), 'FSK07', null, 'a board with a game on it is not free to mark');
select tests.organizer(tests.id('e1'), 'free', 1);
select is(tests.room(tests.id('e1')), array['1: 4 waits', '2: 1 v 3', '3: 6 v 2'], 'an organizer frees a marked board, and it goes to the next in line');
select throws_ok(format('select tests.organizer(%L, %L, 1)', tests.id('e1'), 'free'), 'FSK07', null, 'a board that is not marked is not freed');

select tests.says(tests.id('e1'), tests.id('4'), 'in_use');
select is(tests.room(tests.id('e1')), array['1: in use', '2: 1 v 3', '3: 6 v 2', 'line: 4'], 'said by someone waiting at the board, it marks the board and finds them another');
select throws_ok(format('select tests.says(%L, %L, %L)', tests.id('e1'), tests.id('4'), 'in_use'), 'FSK06', null, 'someone with no board has nothing to say');
select throws_ok(format('select tests.says(%L, %L, %L)', tests.id('e1'), tests.id('1'), 'in_use'), 'FSK06', null, 'nor someone in a game for more than 5 minutes');
select throws_ok(format('select tests.says(%L, %L, %L)', tests.id('e1'), tests.id('1'), 'nothing'), '22023', null, 'and there are two things to say');
select tests.organizer(tests.id('e1'), 'free', 1);

-- A late arrival, and rule 8: leaving ---------------------------------------------------------------------------

select tests.arrives(tests.id('e1'), tests.id('9'));
select is(tests.room(tests.id('e1')), array['1: 4 v 9', '2: 1 v 3', '3: 6 v 2'], 'a late arrival is in line the moment they check in');

select tests.leaves(tests.id('e1'), tests.id('9'));
select is(tests.room(tests.id('e1')), array['1: 4 waits', '2: 1 v 3', '3: 6 v 2'],
  'a player who leaves within 5 minutes of their pairing undoes it, and the other waits where they sit');

select tests.arrives(tests.id('e1'), tests.id('9'));
select tests.minutes_pass(tests.id('e1'), 5);
select tests.leaves(tests.id('e1'), tests.id('9'));
select is(tests.room(tests.id('e1')), array['2: 1 v 3', '3: 6 v 2'], 'after 5 minutes the game simply ends, and the one who remains is not in a game');
select is(public.casual_last_opponent(tests.id('e1'), tests.id('4')), tests.id('9'), 'it was played: they are each other''s last opponent');

select tests.finds(tests.id('e1'), tests.id('4'));
select tests.finds(tests.id('e1'), tests.id('5'));
select is(tests.room(tests.id('e1')), array['1: 4 v 5', '2: 1 v 3', '3: 6 v 2'], 'the one who remained taps, waits at that board, and the next tap is sent to them');
select tests.minutes_pass(tests.id('e1'), 9);
select tests.marked_as_left(tests.id('e1'), tests.id('5'));
select is(tests.room(tests.id('e1')), array['1: 4 waits', '2: 1 v 3', '3: 6 v 2'], 'an organizer marking a player as left has 15 minutes');

savepoint what_if;
select tests.marked_as_left(tests.id('e1'), tests.id('3'));
select tests.room(tests.id('e1'))::text as after_15 \gset
rollback to savepoint what_if;
select is(:'after_15'::text[], array['1: 4 waits', '3: 6 v 2'], 'after 15 the game simply ends');

savepoint what_if;
select tests.leaves(tests.id('e1'), tests.id('4'));
select tests.room(tests.id('e1'))::text as waiter_left \gset
rollback to savepoint what_if;
select is(:'waiter_left'::text[], array['2: 1 v 3', '3: 6 v 2'], 'a waiting player who leaves frees their board');

-- An organizer seats someone ------------------------------------------------------------------------------------

select throws_ok(format('select tests.organizer(%L, %L, 2, %L, p_with => %L)', tests.id('e1'), 'seat', tests.id('8'), tests.id('4')), 'FSK07', null, 'nobody is seated at a board with nobody waiting');
select throws_ok(format('select tests.organizer(%L, %L, 1, %L, p_with => %L)', tests.id('e1'), 'seat', tests.id('1'), tests.id('4')), 'FSK07', null, 'nor is someone in a game');
select throws_ok(format('select tests.organizer(%L, %L, 1, %L, p_with => %L)', tests.id('e1'), 'seat', tests.id('4'), tests.id('4')), 'FSK07', null, 'nor the one who waits there');
-- The tap names who the organizer saw waiting there: by the time it lands they may have gone, and
-- the board gone to someone else.
select throws_ok(format('select tests.organizer(%L, %L, 1, %L, p_with => %L)', tests.id('e1'), 'seat', tests.id('8'), tests.id('3')), 'FSK07', null, 'nor with anyone but the one who waits there now');
select throws_ok(format('select tests.organizer(%L, %L, 1, %L)', tests.id('e1'), 'seat', tests.id('8')), 'FSK07', null, 'nor without naming them');
select tests.organizer(tests.id('e1'), 'seat', 1, tests.id('8'), p_with => tests.id('4'));
select is(tests.room(tests.id('e1')), array['1: 4 v 8', '2: 1 v 3', '3: 6 v 2'], 'an organizer seats a named player with someone waiting, who has White');

select tests.organizer(tests.id('e1'), 'end', p_game => tests.game_at(tests.id('e1'), 1));
select tests.organizer(tests.id('e1'), 'end', p_game => tests.game_at(tests.id('e1'), 2));
select tests.finds(tests.id('e1'), tests.id('4'));
select tests.finds(tests.id('e1'), tests.id('8'));
select is(tests.room(tests.id('e1')), array['1: 4 waits', '2: 8 waits', '3: 6 v 2'], 'two who have just played each other each wait at a board');

savepoint what_if;
select tests.says(tests.id('e1'), tests.id('8'), 'in_use');
select tests.room(tests.id('e1'))::text as other_waiter \gset
rollback to savepoint what_if;
select is(:'other_waiter'::text[], array['1: 4 waits', '2: in use', '3: 6 v 2', 'line: 8'], 'one of them marking their board leaves the other where they are');

select tests.organizer(tests.id('e1'), 'seat', 1, tests.id('8'), p_with => tests.id('4'));
select is(tests.room(tests.id('e1')), array['1: 4 v 8', '3: 6 v 2'], 'only an organizer offers the rematch');

-- Stop looking, the board you played on, and marking a board ------------------------------------------------------

select tests.finds(tests.id('e1'), tests.id('1'));
select tests.finds(tests.id('e1'), tests.id('3'));
select is(tests.room(tests.id('e1')), array['1: 4 v 8', '2: 1 waits', '3: 6 v 2', 'line: 3'], 'one waits at a board and one is next in line');
select is(tests.stops(tests.id('e1'), tests.id('7')), '{"tap": null}'::jsonb, 'someone who is not looking has nothing to stop');
-- Taken back, the first of these two rows gets its board back from the second. With these ids that
-- is the order they are put back in, so it only works if the boards are given up first.
update public.casual_waits set id = tests.id('f1') where event_id = tests.id('e1') and user_id = tests.id('1') and ended_at is null;
update public.casual_waits set id = tests.id('f2') where event_id = tests.id('e1') and user_id = tests.id('3') and ended_at is null;
select tests.stops(tests.id('e1'), tests.id('1')) ->> 'tap' as tap \gset
select is(tests.room(tests.id('e1')), array['1: 4 v 8', '2: 3 waits', '3: 6 v 2'], 'Stop looking takes you out of the line, and the board you held goes to the next in it');
select tests.taps(tests.id('1'), format('public.take_back_my_tap(%L)', :'tap'));
select is(tests.room(tests.id('e1')), array['1: 4 v 8', '2: 1 waits', '3: 6 v 2', 'line: 3'],
  'taken back, the board is theirs again and the one it went to is next in line as before');
select tests.stops(tests.id('e1'), tests.id('1'));
select tests.organizer(tests.id('e1'), 'drop', p_player => tests.id('3'));
select is(tests.room(tests.id('e1')), array['1: 4 v 8', '3: 6 v 2'], 'an organizer says someone isn''t waiting any more');

select tests.finds(tests.id('e1'), tests.id('6'));
select is(tests.room(tests.id('e1')), array['1: 4 v 8', '3: 6 waits'], 'you wait at the board you just played on, even when a lower number is free');

select tests.organizer(tests.id('e1'), 'mark', 2);
select is(tests.room(tests.id('e1')), array['1: 4 v 8', '2: in use', '3: 6 waits'], 'an organizer marks a free board in use');
select throws_ok(format('select tests.organizer(%L, %L, 2)', tests.id('e1'), 'mark'), 'FSK07', null, 'not one already marked');
select throws_ok(format('select tests.organizer(%L, %L, 3)', tests.id('e1'), 'mark'), 'FSK07', null, 'nor one someone waits at');
select throws_ok(format('select tests.organizer(%L, %L, 4)', tests.id('e1'), 'mark'), 'FSK07', null, 'nor one the room does not have');

select tests.arrives(tests.id('e1'), tests.id('5'));
select is(tests.room(tests.id('e1')), array['1: 4 v 8', '2: in use', '3: 6 waits', 'line: 5'],
  'nor straight back to the person you just played when they have played someone else since');

select tests.finds(tests.id('e1'), tests.id('8'));
select is(tests.room(tests.id('e1')), array['1: 5 waits', '2: in use', '3: 6 v 8'],
  'the board a tap frees goes to the line, while the one who tapped is sent to someone waiting');

-- Who an organizer acts for, and who taps -----------------------------------------------------------------------

select throws_ok(format('select tests.finds(%L, %L)', tests.id('e1'), tests.id('9')), 'FSK04', null, 'someone who is not checked in is not found a game');
select throws_ok(format('select tests.organizer(%L, %L, p_player => %L)', tests.id('e1'), 'find_for', tests.id('9')), 'FSK04', null, 'by an organizer either');
select throws_ok(format('select tests.organizer(%L, %L, p_player => %L)', tests.id('e1'), 'find_for', tests.id('6')), 'FSK07', null,
  'an organizer finds a game for someone who is not in one');
select tests.organizer(tests.id('e1'), 'find_for', p_player => tests.id('7'));
select is(tests.room(tests.id('e1')), array['1: 5 v 7', '2: in use', '3: 6 v 8'], 'and they are sent to whoever has waited longest, like anyone');
select throws_ok(format('select tests.organizer(%L, %L)', tests.id('e1'), 'tidy'), '22023', null, 'an organizer has six taps');
select throws_ok(
  format('select tests.taps(%L, %L)', tests.id('1'), format('public.casual_organizer_tap_as(%L, %L, %L)', tests.id('99'), tests.id('e1'), 'free')),
  '42501', null, 'which a browser cannot make');
select tests.login_service_role();
select throws_ok(
  format('select public.casual_organizer_tap_as(%L, %L, %L, 2)', tests.id('1'), tests.id('e1'), 'free'),
  '42501', null, 'and the function makes them only for someone who runs the night');
select tests.logout();

-- Once games have been played, the first pairing is not taken back: it would take every game of the evening.
select throws_ok(format('select public.unpair_round(%L, 1, %L)', tests.id('e1'), tests.id('99')), 'FSC02', null,
  'the pairing is not taken back once a game has been played: who played whom stays');

-- Rule 10: closing ------------------------------------------------------------------------------------------------

select lives_ok(format('select public.close_casual_night(%L)', tests.id('e1')), 'the meetup closes');
select is(tests.room(tests.id('e1')), '{}'::text[], 'and every game and every wait ends with it, and the marks go');
select is(
  (select count(*) from public.games g join public.rounds r on r.id = g.round_id where r.event_id = tests.id('e1') and g.finalized_at is null),
  0::bigint, 'who played whom is every game that was played, each with the time it ended');
select throws_ok(format('select tests.finds(%L, %L)', tests.id('e1'), tests.id('1')), 'FSK03', null, 'nobody is found a game after it');

-- A doubled tap ---------------------------------------------------------------------------------------------------

select tests.game_at(tests.id('e3'), 1) as two_one \gset
select is(tests.taps(tests.id('1'), format('public.find_me_a_game(%L)', tests.id('e3'))), '{"tap": null}'::jsonb,
  'a tap that names no game does not end the one you are in');
select is(tests.taps(tests.id('1'), format('public.find_me_a_game(%L, %L)', tests.id('e3'), tests.id('abc'))), '{"tap": null}'::jsonb,
  'nor does one that names another');
select tests.finds(tests.id('e3'), tests.id('1')) ->> 'tap' as tap \gset
select is(tests.room(tests.id('e3')), array['2: 4 v 3', '3: 5 v 1'], 'the tap that names it ends it, and they are sent to the one waiting');
savepoint what_if;
select tests.leaves(tests.id('e3'), tests.id('1'));
select tests.room(tests.id('e3'))::text as stays_put \gset
rollback to savepoint what_if;
select is(:'stays_put'::text[], array['2: 4 v 3', '3: 5 waits'],
  'when their opponent leaves at once, the one who remains waits where they sit, though a lower board is free');

select is(tests.taps(tests.id('1'), format('public.find_me_a_game(%L, %L)', tests.id('e3'), :'two_one')), '{"tap": null}'::jsonb,
  'sent twice, the second does not end the game the first one made');
select is(tests.room(tests.id('e3')), array['2: 4 v 3', '3: 5 v 1'], 'which is still on');

-- Taking a tap back -----------------------------------------------------------------------------------------------

select throws_ok(format('select tests.taps(%L, %L)', tests.id('2'), format('public.take_back_my_tap(%L)', :'tap')), '42501', null,
  'nobody takes back someone else''s tap');
select tests.taps(tests.id('1'), format('public.take_back_my_tap(%L)', :'tap'));
select is(tests.room(tests.id('e3')), array['1: 2 v 1', '2: 4 v 3', '3: 5 waits'], 'your own goes back whole: your game is on, and the one you were sent to waits again');
select is(tests.taps(tests.id('1'), format('public.take_back_my_tap(%L)', :'tap')), '{"taken_back": false}'::jsonb, 'once');

-- Whoever a tap moved has to be where it left them, and still here. Each row can be as the tap left
-- it while its person has gone on: looked for a game and stopped, or left.
savepoint what_if;
select tests.finds(tests.id('e3'), tests.id('1')) ->> 'tap' as moved \gset
select tests.finds(tests.id('e3'), tests.id('2'));
select tests.stops(tests.id('e3'), tests.id('2'));
select throws_ok(format('select tests.taps(%L, %L)', tests.id('1'), format('public.take_back_my_tap(%L)', :'moved')), 'FSK05', null,
  'a tap is not taken back once someone it moved has tapped since');
select is(tests.room(tests.id('e3')), array['2: 4 v 3', '3: 5 v 1'], 'so the game it ended stays ended');
rollback to savepoint what_if;

savepoint what_if;
select tests.finds(tests.id('e3'), tests.id('1')) ->> 'tap' as moved \gset
select tests.leaves(tests.id('e3'), tests.id('2'));
select throws_ok(format('select tests.taps(%L, %L)', tests.id('1'), format('public.take_back_my_tap(%L)', :'moved')), 'FSK05', null,
  'nor once the other player of the game it ended has left: nobody is put back at a board who is not here');
rollback to savepoint what_if;

savepoint what_if;
select tests.stops(tests.id('e3'), tests.id('5')) ->> 'tap' as gone \gset
select tests.leaves(tests.id('e3'), tests.id('5'));
select throws_ok(format('select tests.taps(%L, %L)', tests.id('5'), format('public.take_back_my_tap(%L)', :'gone')), 'FSK05', null,
  'nor by someone who has left since: nobody is put back in the line who is not here');
select is(tests.room(tests.id('e3')), array['1: 2 v 1', '2: 4 v 3'], 'and the room is as it was');
rollback to savepoint what_if;

-- A ban set for later lets its player check in again, and then begins: still nobody is put back.
savepoint what_if;
select tests.stops(tests.id('e3'), tests.id('5')) ->> 'tap' as gone \gset
insert into public.player_bans (player_id, reason, starts_at, banned_by) values (tests.id('5'), 'Testing a tap taken back', now() + interval '1 hour', tests.id('a1'));
alter table public.player_bans disable trigger user;
alter table public.event_checkins disable trigger user;
update public.player_bans set starts_at = now() - interval '1 minute' where player_id = tests.id('5') and lifted_at is null;
insert into public.event_checkins (event_id, user_id) values (tests.id('e3'), tests.id('5')) on conflict do nothing;
alter table public.event_checkins enable trigger user;
alter table public.player_bans enable trigger user;
select throws_ok(format('select tests.taps(%L, %L)', tests.id('5'), format('public.take_back_my_tap(%L)', :'gone')), 'FSK05', null,
  'nor by someone whose ban has begun since');
rollback to savepoint what_if;

-- What a tap changed can be forgotten (an account in it was removed): there is nothing to put back.
savepoint what_if;
select tests.stops(tests.id('e3'), tests.id('5')) ->> 'tap' as gone \gset
update public.casual_taps set changed = '[]'::jsonb where id = :'gone';
select throws_ok(format('select tests.taps(%L, %L)', tests.id('5'), format('public.take_back_my_tap(%L)', :'gone')), 'FSK05', null,
  'a tap whose rows were forgotten is not taken back');
rollback to savepoint what_if;

select tests.finds(tests.id('e3'), tests.id('1')) ->> 'tap' as tap \gset
select tests.says(tests.id('e3'), tests.id('5'), 'nobody');
select throws_ok(format('select tests.taps(%L, %L)', tests.id('1'), format('public.take_back_my_tap(%L)', :'tap')), 'FSK05', null,
  'a tap is not taken back once the room has moved on');
select is(tests.room(tests.id('e3')), array['2: 4 v 3', '3: 5 waits'], 'and nothing is half put back');

select tests.stops(tests.id('e3'), tests.id('5')) ->> 'tap' as tap \gset
select tests.taps(tests.id('5'), format('public.take_back_my_tap(%L)', :'tap'));
select is(tests.room(tests.id('e3')), array['2: 4 v 3', '3: 5 waits'], 'Stop looking is taken back');

select tests.says(tests.id('e3'), tests.id('5'), 'in_use') ->> 'tap' as tap \gset
select is(tests.room(tests.id('e3')), array['1: 5 waits', '2: 4 v 3', '3: in use'], 'someone waiting marks their board and is given another');
select tests.taps(tests.id('5'), format('public.take_back_my_tap(%L)', :'tap'));
select is(tests.room(tests.id('e3')), array['2: 4 v 3', '3: 5 waits'], 'and takes that back: the mark goes and the board is theirs again');

select tests.stops(tests.id('e3'), tests.id('5')) ->> 'tap' as tap \gset
update public.casual_taps set tapped_at = tapped_at - interval '31 seconds' where id = :'tap';
select throws_ok(format('select tests.taps(%L, %L)', tests.id('5'), format('public.take_back_my_tap(%L)', :'tap')), 'FSK05', null,
  'a tap is taken back within 30 seconds, not after');

select tests.organizer(tests.id('e3'), 'end', p_game => tests.game_at(tests.id('e3'), 2)) ->> 'tap' as tap \gset
select is(tests.room(tests.id('e3')), '{}'::text[], 'an organizer ends the last game');
select throws_ok(format('select tests.taps(%L, %L)', tests.id('99'), format('public.take_back_my_tap(%L)', :'tap')), '42501', null,
  'an organizer''s tap is not taken back from the browser');
select tests.login_service_role();
select is(public.take_back_tap_as(tests.id('99'), :'tap'), '{"taken_back": true}'::jsonb, 'the casual-night function takes it back for them');
select tests.logout();
select is(tests.room(tests.id('e3')), array['2: 4 v 3'], 'and the game is on again');

-- A banned player, and clearing the board count ---------------------------------------------------------------------

select tests.finds(tests.id('e3'), tests.id('5'));
select is(tests.room(tests.id('e3')), array['1: 5 waits', '2: 4 v 3'], 'someone who has not played waits at the lowest free board');
select tests.login_as(tests.id('a1'));
insert into public.player_bans (player_id, reason) values (tests.id('5'), 'Testing the line');
select tests.logout();
select is(tests.room(tests.id('e3')), array['2: 4 v 3'], 'a ban takes the player''s check-in, and their place in the line with it');
-- A ban set for later comes into force while its player waits: the wait is still there.
insert into public.casual_waits (event_id, user_id, board) values (tests.id('e3'), tests.id('5'), 1);
select lives_ok(format('select tests.finds(%L, %L)', tests.id('e3'), tests.id('2')), 'a banned player still in the line is in nobody''s way');
select is(tests.room(tests.id('e3')), array['1: 5 waits', '2: 4 v 3', '3: 2 waits'], 'nobody is sent to them: the next to tap waits at a board of their own');
select throws_ok(format('select tests.finds(%L, %L)', tests.id('e3'), tests.id('5')), 'FSK04', null, 'nor are they found a game');

update public.events set boards = null where id = tests.id('e3');
select is(tests.room(tests.id('e3')), array['2: 4 v 3'], 'clearing the board count ends the line at once, and the games go on');
select throws_ok(format('select tests.finds(%L, %L)', tests.id('e3'), tests.id('1')), 'FSK03', null, 'with the board count cleared nobody is found a game');
select lives_ok(format('select public.close_casual_night(%L)', tests.id('e3')), 'and the meetup still closes');
select is((select count(*) from public.casual_waits w where w.event_id = tests.id('e3') and w.ended_at is null), 0::bigint, 'with every wait ended');

-- One player does not hold up the room -------------------------------------------------------------------------

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, boards)
values (tests.id('e6'), 'Social 92 of three', 'casual', 'open', now(), now() - interval '1 hour', now() + interval '3 hours', 6);
insert into public.event_checkins (event_id, user_id, checked_in_at)
select tests.id('e6'), tests.id(n::text), now() - interval '30 minutes' + make_interval(mins => n) from generate_series(6, 8) n;
select public.pair_casual_night(tests.id('e6'));
select is(tests.room(tests.id('e6')), array['1: 7 v 6', '2: 8 waits'], 'three at six boards: one game, and one waits');

select tests.game_at(tests.id('e6'), 1) as fresh \gset
select throws_ok(format('select tests.taps(%L, %L)', tests.id('7'), format('public.find_me_a_game(%L, %L)', tests.id('e6'), :'fresh')), 'FSK08', null,
  'Find me a game does not end a game made less than a minute ago');
select is(tests.room(tests.id('e6')), array['1: 7 v 6', '2: 8 waits'], 'which is still on');
savepoint what_if;
select tests.minutes_pass(tests.id('e6'), 1);
select tests.taps(tests.id('7'), format('public.find_me_a_game(%L, %L)', tests.id('e6'), :'fresh'));
select tests.room(tests.id('e6'))::text as a_minute_on \gset
select throws_ok(format('select tests.taps(%L, %L)', tests.id('7'), format('public.find_me_a_game(%L, %L)', tests.id('e6'), tests.game_at(tests.id('e6'), 2))), 'FSK08', null,
  'so tapping again at once does not take the next person in line too');
rollback to savepoint what_if;
select is(:'a_minute_on'::text[], array['2: 8 v 7'], 'a minute on it is a game, and the tap ends it');

select tests.says(tests.id('e6'), tests.id('8'), 'in_use');
select tests.says(tests.id('e6'), tests.id('8'), 'in_use');
select tests.says(tests.id('e6'), tests.id('8'), 'in_use') ->> 'tap' as tap \gset
select is(tests.room(tests.id('e6')), array['1: 7 v 6', '2: in use', '3: in use', '4: in use', '5: 8 waits'],
  'a player says a game is already on at three boards, and is given the next each time');
select throws_ok(format('select tests.says(%L, %L, %L)', tests.id('e6'), tests.id('8'), 'in_use'), 'FSK09', null, 'the fourth is not theirs to mark');
select is(tests.room(tests.id('e6')), array['1: 7 v 6', '2: in use', '3: in use', '4: in use', '5: 8 waits'], 'and nothing changes');
select tests.taps(tests.id('8'), format('public.take_back_my_tap(%L)', :'tap'));
select lives_ok(format('select tests.says(%L, %L, %L)', tests.id('e6'), tests.id('8'), 'in_use'), 'one they took back is not counted');
select throws_ok(format('select tests.says(%L, %L, %L)', tests.id('e6'), tests.id('8'), 'in_use'), 'FSK09', null, 'and then they are at three again');
select lives_ok(format('select tests.organizer(%L, %L, 6)', tests.id('e6'), 'mark'), 'an organizer, who can see the room, marks any more');
select public.close_casual_night(tests.id('e6'));

-- One unfinished game a board ------------------------------------------------------------------------------------

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
values (tests.id('e4'), 'Social 92 boards', 'casual', 'open', now(), now() - interval '1 hour', now() + interval '3 hours');
insert into public.rounds (id, event_id, number, status, pairing) values (tests.id('a4'), tests.id('e4'), 1, 'in_progress', 'casual');
insert into public.games (round_id, board, white_id, black_id, kind, finalized_at) values (tests.id('a4'), 1, tests.id('1'), tests.id('2'), 'casual', now());
select lives_ok(
  format('insert into public.games (round_id, board, white_id, black_id, kind) values (%L, 1, %L, %L, %L)', tests.id('a4'), tests.id('3'), tests.id('4'), 'casual'),
  'a board has a new game once the last one on it has ended');
select throws_ok(
  format('insert into public.games (round_id, board, white_id, black_id, kind) values (%L, 1, %L, %L, %L)', tests.id('a4'), tests.id('6'), tests.id('7'), 'casual'),
  '23505', null, 'and one unfinished game at a time');

select isnt(
  (select g.finalized_at from public.games g where g.round_id = tests.id('a4') and g.white_id = tests.id('1')), null,
  'a casual game keeps the time it ended, with no result');
update public.games set finalized_at = null where round_id = tests.id('a4') and white_id = tests.id('3');
select is(
  (select g.finalized_by from public.games g where g.round_id = tests.id('a4') and g.white_id = tests.id('3')), null,
  'and a game that is on has nobody who ended it');

-- Every other game is as it was -----------------------------------------------------------------------------------

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
values (tests.id('e5'), 'Swiss 90 boards', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '3 hours');
insert into public.rounds (id, event_id, number, status) values (tests.id('a5'), tests.id('e5'), 1, 'in_progress');
insert into public.games (id, round_id, board, white_id, black_id, finalized_at) values (tests.id('b5'), tests.id('a5'), 1, tests.id('1'), tests.id('2'), now());
select is(
  (select g.finalized_at from public.games g where g.id = tests.id('b5')), null,
  'a league game with no result has no finalized time, whatever a write says');
update public.games set finalized_at = now(), finalized_by = tests.id('99') where id = tests.id('b5');
select is(
  (select (g.finalized_at, g.finalized_by)::text from public.games g where g.id = tests.id('b5')), '(,)',
  'nor on a later write');
update public.games set result = '1-0', result_status = 'final' where id = tests.id('b5');
select isnt(
  (select g.finalized_at from public.games g where g.id = tests.id('b5')), null,
  'its result made final gives it one, as before');
select throws_ok(
  format('insert into public.games (round_id, board, white_id, black_id) values (%L, 1, %L, %L)', tests.id('a5'), tests.id('3'), tests.id('4')),
  '23505', null, 'and its board has no second game in the round, final or not');
update public.games set result_status = 'pending' where id = tests.id('b5');
select is(
  (select g.finalized_at from public.games g where g.id = tests.id('b5')), null,
  'sent back to no result, it is not final');
select lives_ok(
  format('delete from public.rounds where id = %L', tests.id('a5')),
  'and a league round is taken back as before: the guard on a played evening is a casual night''s');

-- The meetup form writes it ---------------------------------------------------------------------------------------

select ok('boards' = any(public.night_form_columns()), 'the board count is one of the columns the meetup form writes');
select tests.login_service_role();
create temporary table typed on commit drop as
select public.create_night_as(tests.id('99'), jsonb_build_object(
  'name', 'Social 92 typed', 'format', 'casual', 'boards', 12,
  'starts_at', now() + interval '10 days', 'checkin_opens_at', now() + interval '10 days' - interval '1 hour',
  'checkin_closes_at', now() + interval '10 days' + interval '3 hours')) as id;
select is((select e.boards::integer from public.events e where e.id = (select id from typed)), 12,
  'an organizer''s new social meetup is saved with the board count typed on its form');
select is(public.update_night_as(tests.id('99'), (select id from typed), '{"boards": 25}', '{draft}'), '{"changed": true}'::jsonb, 'the form changes it');
select is((select e.boards::integer from public.events e where e.id = (select id from typed)), 25, 'to the count typed');
select throws_ok(format($$ select public.update_night_as(%L, %L, '{"boards": 100}', '{draft}') $$, tests.id('99'), (select id from typed)),
  '23514', null, 'a count the database would not take is refused through the form too');
select throws_ok(
  format($$ select public.update_night_as(%L, %L, '{"format": "swiss", "settings": {"rounds": 4}, "boards": 25}', '{draft}') $$, tests.id('99'), (select id from typed)),
  '23514', null, 'and only a social meetup has one');
select is(public.update_night_as(tests.id('1'), (select id from typed), '{"boards": 3}', '{draft}'), '{"changed": false}'::jsonb, 'a player changes nothing');
select is(public.update_night_as(tests.id('99'), (select id from typed), '{"boards": null}', '{draft}'), '{"changed": true}'::jsonb, 'the form clears it');
select ok((select e.boards is null from public.events e where e.id = (select id from typed)), 'and the meetup pairs once, as before');
select tests.logout();

-- Who reads what ----------------------------------------------------------------------------------------------------

select tests.login_as_browser(tests.id('1'));
select ok((select count(*) from public.casual_waits w where w.event_id = tests.id('e1') and w.user_id <> tests.id('1')) > 0,
  'a member reads the line as they read check-ins');
select throws_ok('select count(*) from public.casual_taps', '42501', null, 'nobody reads the taps: taking one back names it');
select throws_ok(
  format('insert into public.casual_waits (event_id, user_id) values (%L, %L)', tests.id('e4'), tests.id('1')),
  '42501', null, 'nobody writes the line except through a tap');
select throws_ok(
  format('insert into public.casual_boards_in_use (event_id, board) values (%L, 1)', tests.id('e4')),
  '42501', null, 'nor a board in use');
select throws_ok(format('delete from public.casual_taps where actor_id = %L', tests.id('1')), '42501', null, 'or the taps');
select tests.logout();

insert into public.casual_boards_in_use (event_id, board) values (tests.id('e4'), 2);
select tests.login_as_browser(tests.id('1'));
select is((select count(*) from public.casual_boards_in_use m where m.event_id = tests.id('e4')), 1::bigint, 'a member reads the boards in use');
select tests.logout();

select tests.never_checked_in(tests.id('7'));
select tests.login_as_browser(tests.id('7'));
select ok((select count(*) from public.casual_waits w where w.user_id = tests.id('7')) > 0, 'a new account reads its own waits');
select is((select count(*) from public.casual_waits w where w.user_id <> tests.id('7')), 0::bigint, 'and nobody else''s');
select is((select count(*) from public.casual_boards_in_use), 0::bigint, 'nor the boards in use');
select tests.logout();

select tests.login_anon();
select throws_ok('select count(*) from public.casual_waits', '42501', null, 'nobody signed out reads the line');
select throws_ok('select count(*) from public.casual_boards_in_use', '42501', null, 'or the boards in use');
select throws_ok('select count(*) from public.casual_taps', '42501', null, 'or the taps, as nobody does');
select tests.logout();

-- A removed account, and a deleted night -------------------------------------------------------------------------

select ok((select count(*) from public.casual_taps t where strpos(t.changed::text, tests.id('8')::text) > 0 and t.actor_id <> tests.id('8')) > 0,
  'what a tap changed names the people in the rows, other people''s taps included');
select lives_ok(format('select public.remove_player(%L, %L, %L)', tests.id('8'), 'Social 8', tests.id('a1')), 'an account is removed after the meetup');
select is((select count(*) from public.casual_taps t where strpos(t.changed::text, tests.id('8')::text) > 0), 0::bigint,
  'and no tap names it any more: the rows that tap changed are forgotten');
select ok((select count(*) from public.casual_taps t where t.event_id = tests.id('e1') and t.changed = '[]'::jsonb) > 0, 'the taps themselves stay');

select lives_ok(format('delete from public.events where id = %L', tests.id('e1')), 'a night with a played evening can still be deleted whole');

select * from finish();
rollback;
