-- A late arrival at a casual night gets a board.
--
-- Nothing is paired before the start: pair_casual_night() pairs whoever is checked in, once.
-- From then on, each check-in saved on the open night pairs any two players
-- who are checked in and on no board: the next board, the one who has waited longer White. One
-- alone waits for the next arrival. It is the same whoever saves the check-in. A player who has had
-- a board is not seated again, and a waiting player who leaves is not paired. Boards take the lowest
-- number not in use. A player an organizer marks as left within 15 minutes of their pairing was
-- never here: the board is taken back and their opponent is paired again. So is a player who leaves
-- by themselves within 5 minutes of their pairing. Swiss nights are untouched.
--
-- Every night and player here is this file's own.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('89000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

-- The boards of a night, as "board: white v black" with the players' numbers.
create or replace function tests.boards(p_event uuid)
returns text[] language sql security definer set search_path = '' as $$
  select coalesce(array_agg(format('%s: %s v %s', g.board, right(g.white_id::text, 1), right(g.black_id::text, 1)) order by g.board), '{}')
    from public.games g join public.rounds r on r.id = g.round_id
   where r.event_id = p_event;
$$;
grant execute on function tests.boards(uuid) to authenticated;

-- A player checks themselves in, as the browser does.
create or replace function tests.arrives(p_event uuid, p_player uuid)
returns void language plpgsql as $$
begin
  perform tests.login_as_browser(p_player);
  insert into public.event_checkins (event_id, user_id) values (p_event, p_player);
  perform tests.logout();
end $$;

-- Eight players, all on the same rating so the start pairs them by id; Olu organizes.
select tests.create_user(tests.id(n::text), 'Late ' || n) from generate_series(1, 8) n;
select tests.create_user(tests.id('9'), 'Olu Eightynine', 'organizer');
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '89000000-%';

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
values (tests.id('e1'), 'Casual 89', 'casual', 'open', now(), now() - interval '1 hour', now() + interval '3 hours');

-- What was added -------------------------------------------------------------------------------------------

select has_function('public', 'seat_late_arrivals', array['uuid'], 'late arrivals are seated by a function');
select ok(
  not has_function_privilege('anon', 'public.seat_late_arrivals(uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.seat_late_arrivals(uuid)', 'EXECUTE'),
  'which no API role calls: a check-in does');

-- Before the start -----------------------------------------------------------------------------------------

insert into public.event_checkins (event_id, user_id, checked_in_at) values
  (tests.id('e1'), tests.id('1'), now() - interval '30 minutes'),
  (tests.id('e1'), tests.id('2'), now() - interval '20 minutes');
select tests.arrives(tests.id('e1'), tests.id('3'));
select is(tests.boards(tests.id('e1')), '{}'::text[], 'checking in before the night is paired seats nobody');

-- The start: three in, so one board and the last to check in waits.
select lives_ok(format('select public.pair_casual_night(%L)', tests.id('e1')), 'the start pairs whoever is checked in');
select is(tests.boards(tests.id('e1')), array['1: 2 v 1'], 'one board at the start, and Late 3 waits');

-- After it -------------------------------------------------------------------------------------------------

select tests.arrives(tests.id('e1'), tests.id('4'));
select is(tests.boards(tests.id('e1')), array['1: 2 v 1', '2: 3 v 4'],
  'the next arrival is paired with the one who waited, on the next board, the one who waited White');
select is((select kind::text from public.games g join public.rounds r on r.id = g.round_id where r.event_id = tests.id('e1') and g.board = 2),
  'casual', 'and it is a casual game: unrated, nothing to report');

select tests.arrives(tests.id('e1'), tests.id('5'));
select is(tests.boards(tests.id('e1')), array['1: 2 v 1', '2: 3 v 4'], 'one arrival alone waits: no board yet');

-- An organizer checks the next one in at the door: the same.
select tests.login_as_browser(tests.id('9'));
insert into public.event_checkins (event_id, user_id) values (tests.id('e1'), tests.id('6'));
select tests.logout();
select is(tests.boards(tests.id('e1')), array['1: 2 v 1', '2: 3 v 4', '3: 5 v 6'], 'a check-in an organizer makes pairs them too');

-- Someone waiting who leaves is not paired with the next arrival.
select tests.arrives(tests.id('e1'), tests.id('7'));
select tests.login_as_browser(tests.id('7'));
delete from public.event_checkins where event_id = tests.id('e1') and user_id = tests.id('7');
select tests.logout();
select tests.arrives(tests.id('e1'), tests.id('8'));
select is(tests.boards(tests.id('e1')), array['1: 2 v 1', '2: 3 v 4', '3: 5 v 6'], 'a waiting player who left is not paired: Late 8 waits');

-- Someone who has had a board is not seated again when they come back: Late 1 has played, leaves
-- by themselves and an organizer checks them back in.
update public.games g set created_at = now() - interval '6 minutes'
  from public.rounds r where r.id = g.round_id and r.event_id = tests.id('e1');
select tests.login_as_browser(tests.id('1'));
delete from public.event_checkins where event_id = tests.id('e1') and user_id = tests.id('1');
select tests.login_as_browser(tests.id('9'));
insert into public.event_checkins (event_id, user_id) values (tests.id('e1'), tests.id('1'));
select tests.logout();
select is(tests.boards(tests.id('e1')), array['1: 2 v 1', '2: 3 v 4', '3: 5 v 6'], 'a player back in the room keeps the board they had: Late 8 still waits');

-- An organizer who checks in is paired like anyone.
select tests.arrives(tests.id('e1'), tests.id('9'));
select is(tests.boards(tests.id('e1')), array['1: 2 v 1', '2: 3 v 4', '3: 5 v 6', '4: 8 v 9'], 'an organizer who checks in gets a board like anyone');

-- A no-show's opponent is free again ---------------------------------------------------------------------

-- An organizer marks a player as left within the window of their pairing: the player was never
-- here. The board is taken back and their opponent plays whoever is waiting, or the next arrival.
select is(public.casual_no_show_window(), interval '15 minutes', 'a no-show is someone marked as left within 15 minutes of their pairing');
select ok(
  not has_function_privilege('anon', 'public.casual_no_show_window()', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.casual_no_show_window()', 'EXECUTE'),
  'which a signed-in login may read, for the organizer''s page');

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
values (tests.id('e3'), 'Casual no-show 89', 'casual', 'open', now(), now() - interval '1 hour', now() + interval '3 hours');
insert into public.event_checkins (event_id, user_id, checked_in_at) values
  (tests.id('e3'), tests.id('1'), now() - interval '40 minutes'),
  (tests.id('e3'), tests.id('2'), now() - interval '30 minutes'),
  (tests.id('e3'), tests.id('3'), now() - interval '20 minutes'),
  (tests.id('e3'), tests.id('4'), now() - interval '10 minutes');
select public.pair_casual_night(tests.id('e3'));
select is(tests.boards(tests.id('e3')), array['1: 2 v 1', '2: 4 v 3'], 'two boards at the start');

-- Late 2 is not in the room. With nobody waiting, Late 1 has no board until someone comes.
select tests.login_as_browser(tests.id('9'));
delete from public.event_checkins where event_id = tests.id('e3') and user_id = tests.id('2');
select tests.logout();
select is(tests.boards(tests.id('e3')), array['2: 4 v 3'], 'an organizer marks a no-show as left: the board is taken back');
select tests.arrives(tests.id('e3'), tests.id('5'));
select is(tests.boards(tests.id('e3')), array['1: 1 v 5', '2: 4 v 3'],
  'and the opponent plays the next arrival, on the board they were at, the longer wait White');
select ok(
  exists (select 1 from public.audit_log a where a.table_name = 'games' and a.action = 'DELETE' and a.actor_id = tests.id('9')),
  'the audit log says which organizer took the board back');

-- With someone waiting, the opponent plays them at once.
select tests.arrives(tests.id('e3'), tests.id('6'));
select tests.login_as_browser(tests.id('9'));
delete from public.event_checkins where event_id = tests.id('e3') and user_id = tests.id('4');
select tests.logout();
select is(tests.boards(tests.id('e3')), array['1: 1 v 5', '2: 3 v 6'], 'with someone waiting, a no-show''s opponent plays them at once, on the same board');

-- After 5 minutes a player who leaves by themselves takes no board back: they played, and the app
-- has stepped back.
update public.games g set created_at = now() - interval '6 minutes'
  from public.rounds r where r.id = g.round_id and r.event_id = tests.id('e3');
select tests.login_as_browser(tests.id('5'));
delete from public.event_checkins where event_id = tests.id('e3') and user_id = tests.id('5');
select tests.logout();
select is(tests.boards(tests.id('e3')), array['1: 1 v 5', '2: 3 v 6'], 'after 5 minutes a player who leaves by themselves has played: the board stays');

-- After the window, a player marked as left has played and gone: nothing is taken back.
update public.games g set created_at = now() - interval '16 minutes'
  from public.rounds r where r.id = g.round_id and r.event_id = tests.id('e3');
select tests.login_as_browser(tests.id('9'));
delete from public.event_checkins where event_id = tests.id('e3') and user_id = tests.id('6');
select tests.logout();
select is(tests.boards(tests.id('e3')), array['1: 1 v 5', '2: 3 v 6'], 'after 15 minutes a player marked as left has played: the board stays');

-- A player who leaves just after their pairing --------------------------------------

-- Late 3 was waiting and leaves as Late 4 checks in: the pairing is not one they waited for. Late 4
-- is not left at a board with nobody; the board is taken back and Late 4 plays the next arrival.
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
values (tests.id('e4'), 'Casual left as paired 89', 'casual', 'open', now(), now() - interval '1 hour', now() + interval '3 hours');
insert into public.event_checkins (event_id, user_id, checked_in_at) values
  (tests.id('e4'), tests.id('1'), now() - interval '30 minutes'),
  (tests.id('e4'), tests.id('2'), now() - interval '20 minutes'),
  (tests.id('e4'), tests.id('3'), now() - interval '10 minutes');
select public.pair_casual_night(tests.id('e4'));
select tests.arrives(tests.id('e4'), tests.id('4'));
select is(tests.boards(tests.id('e4')), array['1: 2 v 1', '2: 3 v 4'], 'the waiting player and the next arrival are paired');
select tests.login_as_browser(tests.id('3'));
delete from public.event_checkins where event_id = tests.id('e4') and user_id = tests.id('3');
select tests.logout();
select is(tests.boards(tests.id('e4')), array['1: 2 v 1'],
  'a player who leaves by themselves within 5 minutes of their pairing has not played: the board is taken back');
select tests.arrives(tests.id('e4'), tests.id('5'));
select is(tests.boards(tests.id('e4')), array['1: 2 v 1', '2: 4 v 5'], 'and their opponent plays the next arrival, on the same board');

-- A check-in removed with nobody signed in takes no board back, however soon.
delete from public.event_checkins where event_id = tests.id('e4') and user_id = tests.id('5');
select is(tests.boards(tests.id('e4')), array['1: 2 v 1', '2: 4 v 5'], 'a check-in removed with nobody signed in takes no board back');

-- Not on a Swiss night -------------------------------------------------------------------------------------

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings)
values (tests.id('e2'), 'Swiss 89', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '3 hours', '{"rounds": 3}');
insert into public.rounds (id, event_id, number, status) values (tests.id('a2'), tests.id('e2'), 1, 'in_progress');
select tests.arrives(tests.id('e2'), tests.id('1'));
select tests.arrives(tests.id('e2'), tests.id('2'));
select is(tests.boards(tests.id('e2')), '{}'::text[], 'a Swiss night is not paired by a check-in');

select * from finish();
rollback;
