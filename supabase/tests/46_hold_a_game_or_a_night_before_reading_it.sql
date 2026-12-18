-- Writers hold a game or a night before they read it.
--
-- Each of these was a race: a write on its way to a game was not seen by another that read the game
-- first and changed it after. Seeing the race needs two connections, which pgTAP cannot hold: the
-- scripts in supabase/races/ run each one, both ways round. Here, in one connection: that the lock
-- is held where the reading is done (pgrowlocks reads the row locks this transaction holds), and
-- that what the second writer is refused with, once it reads what the first saved, is what it is
-- refused with when it simply comes after.
--
-- Every night and person here is this file's own, so rows left by the browser rehearsal do not
-- change a count.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists pgrowlocks with schema extensions;
select no_plan();

\ir helpers.psql

-- A night of this file's, open, with check-in open now, starting in two hours.
create or replace function tests.night(p_id uuid, p_spaces integer default null)
returns uuid language sql as $$
  insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings, spaces)
  values (p_id, 'Night ' || right(p_id::text, 4), 'swiss', 'open', now() + interval '2 hours',
          now() - interval '1 hour', now() + interval '3 hours', '{"rounds": 5}', p_spaces)
  returning id;
$$;

-- A game of round p_round of a night, made with the round if it is not there yet.
create or replace function tests.game(
  p_id uuid, p_event uuid, p_round integer, p_board integer, p_white uuid, p_black uuid,
  p_result public.game_result default null, p_status public.result_status default 'pending'
)
returns uuid language plpgsql as $$
begin
  insert into public.rounds (event_id, number, status) values (p_event, p_round, 'in_progress')
  on conflict (event_id, section_id, number) do nothing;
  insert into public.games (id, round_id, board, white_id, black_id, result, result_status)
  select p_id, r.id, p_board, p_white, p_black, p_result, p_status
    from public.rounds r where r.event_id = p_event and r.number = p_round;
  return p_id;
end $$;

-- The row locks this transaction holds on a table's row, by mode, or null when it holds none.
create or replace function tests.held(p_table regclass, p_ctid tid)
returns text[] language sql as $$
  select r.modes
    from extensions.pgrowlocks(p_table::text) r
   where r.locked_row = p_ctid and pg_current_xact_id()::xid = any(r.xids);
$$;

create or replace function tests.game_held(p_game uuid)
returns text[] language sql as $$
  select tests.held('public.games', g.ctid) from public.games g where g.id = p_game;
$$;

select tests.create_user('46000000-0000-4000-8000-000000000001', 'Orla Organizer', 'organizer');
select tests.create_user('46000000-0000-4000-8000-000000000011', 'Wes White');
select tests.create_user('46000000-0000-4000-8000-000000000012', 'Bea Black');

-- 1. A report and a no-show claim hold their game before they read it ------------------------
select tests.night('46000000-0000-4000-8000-00000000e195');
insert into public.event_checkins (event_id, user_id) values
  ('46000000-0000-4000-8000-00000000e195', '46000000-0000-4000-8000-000000000011'),
  ('46000000-0000-4000-8000-00000000e195', '46000000-0000-4000-8000-000000000012');
select tests.game('46000000-0000-4000-8000-0000000a1951', '46000000-0000-4000-8000-00000000e195', 1, 1,
                  '46000000-0000-4000-8000-000000000011', '46000000-0000-4000-8000-000000000012');
select tests.game('46000000-0000-4000-8000-0000000a1952', '46000000-0000-4000-8000-00000000e195', 1, 2,
                  '46000000-0000-4000-8000-000000000012', '46000000-0000-4000-8000-000000000011');
select tests.game('46000000-0000-4000-8000-0000000a1953', '46000000-0000-4000-8000-00000000e195', 1, 3,
                  '46000000-0000-4000-8000-000000000011', '46000000-0000-4000-8000-000000000012');

-- The claim reads the game and writes nothing to it, so what it holds afterwards is the lock it read
-- it under: without one, only the foreign key's key share on the game.
select is(tests.game_held('46000000-0000-4000-8000-0000000a1951'), null, 'before the claim, the game is not held');
select tests.paired_a_while_ago();
select tests.login_as('46000000-0000-4000-8000-000000000012');
insert into public.no_show_claims (game_id, claimed_by, absent_user_id)
values ('46000000-0000-4000-8000-0000000a1951', '46000000-0000-4000-8000-000000000012', '46000000-0000-4000-8000-000000000011');
select tests.logout();
select is(
  tests.game_held('46000000-0000-4000-8000-0000000a1951'),
  array['For No Key Update'],
  'a no-show claim holds its game for no key update, the lock an organizer''s result waits for, as it reads it'
);

-- A report reads the game under the same lock. Its own update of the game makes a new version of
-- the row, which carries only the foreign key's key share, so what it holds afterwards cannot show
-- the lock it read under: test 24 reads that from the function's text.
select tests.login_as('46000000-0000-4000-8000-000000000011');
insert into public.result_submissions (game_id, submitted_by, result)
values ('46000000-0000-4000-8000-0000000a1952', '46000000-0000-4000-8000-000000000011', '0-1');
select tests.logout();
select is(
  (select result::text || ' ' || result_status from public.games where id = '46000000-0000-4000-8000-0000000a1952'),
  '0-1 final',
  'and still makes it final, with the player''s result'
);

-- What the one that comes second is refused with, once it has waited and read the organizer's
-- result: the same as when it comes after.
select tests.login_as('46000000-0000-4000-8000-000000000001');
update public.games set result = '1-0', result_status = 'final' where id = '46000000-0000-4000-8000-0000000a1953';
select tests.login_as('46000000-0000-4000-8000-000000000011');
select throws_ok(
  $$ insert into public.result_submissions (game_id, submitted_by, result)
     values ('46000000-0000-4000-8000-0000000a1953', '46000000-0000-4000-8000-000000000011', '0-1') $$,
  '42501', null,
  'a report of a game that is final is refused by the policy when it can see the result'
);
select tests.logout();
-- The policy saw the game pending in the race; the trigger, which waited, is what refuses it then.
-- As the service role, which the policy does not hold, the trigger alone is left to say no.
select throws_ok(
  $$ insert into public.result_submissions (game_id, submitted_by, result)
     values ('46000000-0000-4000-8000-0000000a1953', '46000000-0000-4000-8000-000000000011', '0-1') $$,
  '23505', 'game 46000000-0000-4000-8000-0000000a1953 already has a result (final)',
  'and by the trigger, which reads the game it waited for: 23505, game already has a result (final)'
);
select throws_ok(
  $$ insert into public.no_show_claims (game_id, claimed_by, absent_user_id)
     values ('46000000-0000-4000-8000-0000000a1953', '46000000-0000-4000-8000-000000000012', '46000000-0000-4000-8000-000000000011') $$,
  '23514', 'game 46000000-0000-4000-8000-0000000a1953 is already final',
  'a claim against a game that is final is refused by its trigger: 23514, game is already final'
);
select is(
  (select result::text || ' ' || result_status || ', rated ' || (select count(*) from public.rating_history h where h.game_id = g.id)
     from public.games g where g.id = '46000000-0000-4000-8000-0000000a1953'),
  '1-0 final, rated 2',
  'and the organizer''s result stands, rated'
);

-- Both are still definers that set their search_path and that the API cannot call.
select ok(
  (select bool_and(p.prosecdef) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('result_submissions_after_insert', 'no_show_claims_after_write'))
  and not has_function_privilege('authenticated', 'public.result_submissions_after_insert()', 'execute')
  and not has_function_privilege('authenticated', 'public.no_show_claims_after_write()', 'execute')
  and not has_function_privilege('anon', 'public.result_submissions_after_insert()', 'execute')
  and not has_function_privilege('anon', 'public.no_show_claims_after_write()', 'execute'),
  'the report and claim triggers are still security definers that no API role can call'
);

-- 2. Unpairing holds the round's games before it looks at them -------------------------------
select tests.create_user('46000000-0000-4000-8000-000000000013', 'Bo Bye');
select tests.night('46000000-0000-4000-8000-00000000e196');
select tests.game('46000000-0000-4000-8000-0000000a1961', '46000000-0000-4000-8000-00000000e196', 1, 1,
                  '46000000-0000-4000-8000-000000000011', '46000000-0000-4000-8000-000000000012');
select tests.game('46000000-0000-4000-8000-0000000a1962', '46000000-0000-4000-8000-00000000e196', 1, 2,
                  '46000000-0000-4000-8000-000000000013', null, '+/-', 'final');

-- What unpair_round() holds as it writes each game's audit row, which it does once it has looked at
-- the games and before it deletes them.
create temporary table held_when_audited (game_id uuid, modes text[]);
create or replace function tests.note_what_is_held()
returns trigger language plpgsql as $$
begin
  if new.table_name = 'games' and new.action = 'DELETE' then
    insert into held_when_audited
    select g.id, tests.held('public.games', g.ctid) from public.games g where g.id = new.row_id::uuid;
  end if;
  return null;
end $$;
create trigger tests_note_what_is_held after insert on public.audit_log
  for each row execute function tests.note_what_is_held();

select is(
  public.unpair_round('46000000-0000-4000-8000-00000000e196', 1, '46000000-0000-4000-8000-000000000001'),
  '{"deleted": true}'::jsonb,
  'a round nobody has played on is unpaired'
);
select results_eq(
  $$ select game_id, modes from held_when_audited order by game_id $$,
  $$ values ('46000000-0000-4000-8000-0000000a1961'::uuid, array['For Update']),
            ('46000000-0000-4000-8000-0000000a1962'::uuid, array['For Update']) $$,
  'its games, the bye among them, were held for update, the lock the delete takes, before they were looked at'
);
drop trigger tests_note_what_is_held on public.audit_log;

-- What the unpairing that waited for a report says once it sees it, and what a report that waited
-- for the unpairing says once its game is gone: the same as when either simply comes after.
select tests.night('46000000-0000-4000-8000-00000000e19b');
select tests.game('46000000-0000-4000-8000-0000000a19b1', '46000000-0000-4000-8000-00000000e19b', 1, 1,
                  '46000000-0000-4000-8000-000000000011', '46000000-0000-4000-8000-000000000012');
select tests.login_as('46000000-0000-4000-8000-000000000011');
insert into public.result_submissions (game_id, submitted_by, result)
values ('46000000-0000-4000-8000-0000000a19b1', '46000000-0000-4000-8000-000000000011', '1-0');
select tests.logout();
select throws_ok(
  $$ select public.unpair_round('46000000-0000-4000-8000-00000000e19b', 1, '46000000-0000-4000-8000-000000000001') $$,
  'FSC02', 'round 1 has started: board 1',
  'a round with a report on it is not unpaired: FSC02, round 1 has started'
);
select is(
  (select count(*)::integer from public.result_submissions where game_id = '46000000-0000-4000-8000-0000000a19b1'),
  1,
  'and the report is kept'
);
select throws_ok(
  $$ insert into public.result_submissions (game_id, submitted_by, result)
     values ('46000000-0000-4000-8000-0000000a1961', '46000000-0000-4000-8000-000000000011', '1-0') $$,
  '23503', null,
  'a report on a game whose round was taken back is refused by its foreign key: 23503'
);

select ok(
  (select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'unpair_round')
  and has_function_privilege('service_role', 'public.unpair_round(uuid, integer, uuid, integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.unpair_round(uuid, integer, uuid, integer)', 'execute')
  and not has_function_privilege('anon', 'public.unpair_round(uuid, integer, uuid, integer)', 'execute'),
  'unpair_round() is still a security definer only the service role can call'
);

-- 3. Closing, recomputing and pairing hold the night's games before they compare them --------
-- night_matches() is where each compares the games with what the edge function saw. For this test
-- only (it is rolled back), it notes first which of the night's games this transaction holds then.
create temporary table held_when_compared (event_id uuid, game_id uuid, modes text[]);
alter function public.night_matches(uuid, jsonb) rename to night_matches_as_it_is;
create function public.night_matches(p_event uuid, p_expected jsonb)
returns boolean language plpgsql as $$
begin
  insert into pg_temp.held_when_compared
  select p_event, g.id, tests.held('public.games', g.ctid)
    from public.games g join public.rounds r on r.id = g.round_id
   where r.event_id = p_event;
  return public.night_matches_as_it_is(p_event, p_expected);
end $$;

-- What the edge functions send as what they saw: every game, its result and players.
create or replace function tests.seen(p_event uuid)
returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_array(g.id, g.result::text, g.white_id, g.black_id) order by r.number, g.board)
    from public.games g join public.rounds r on r.id = g.round_id where r.event_id = p_event;
$$;

select tests.create_user('46000000-0000-4000-8000-000000000014', 'Cy Fourth');

-- The nights, written with the triggers off, foreign keys' included: a final game's rating and a
-- game's foreign keys lock rows in this same transaction, and would hide the locks looked for.
set local session_replication_role = replica;
select tests.night('46000000-0000-4000-8000-00000000e197');
select tests.game('46000000-0000-4000-8000-0000000a1971', '46000000-0000-4000-8000-00000000e197', 1, 1,
                  '46000000-0000-4000-8000-000000000011', '46000000-0000-4000-8000-000000000012', '1-0', 'final');
select tests.night('46000000-0000-4000-8000-00000000e19c');
select tests.game('46000000-0000-4000-8000-0000000a19c1', '46000000-0000-4000-8000-00000000e19c', 1, 1,
                  '46000000-0000-4000-8000-000000000011', '46000000-0000-4000-8000-000000000012', '1-0', 'final');
update public.events set status = 'closed' where id = '46000000-0000-4000-8000-00000000e19c';
select tests.night('46000000-0000-4000-8000-00000000e19d');
select tests.night('46000000-0000-4000-8000-00000000e19e');
insert into public.event_checkins (event_id, user_id)
select e, u
  from unnest(array['46000000-0000-4000-8000-00000000e19d', '46000000-0000-4000-8000-00000000e19e']::uuid[]) e,
       unnest(array['46000000-0000-4000-8000-000000000011', '46000000-0000-4000-8000-000000000012',
                    '46000000-0000-4000-8000-000000000013', '46000000-0000-4000-8000-000000000014']::uuid[]) u;
select tests.game('46000000-0000-4000-8000-0000000a19d1', '46000000-0000-4000-8000-00000000e19d', 1, 1,
                  '46000000-0000-4000-8000-000000000011', '46000000-0000-4000-8000-000000000012', '1-0', 'final');
select tests.game('46000000-0000-4000-8000-0000000a19d2', '46000000-0000-4000-8000-00000000e19d', 1, 2,
                  '46000000-0000-4000-8000-000000000013', '46000000-0000-4000-8000-000000000014', '1-0', 'final');
select tests.game('46000000-0000-4000-8000-0000000a19e1', '46000000-0000-4000-8000-00000000e19e', 1, 1,
                  '46000000-0000-4000-8000-000000000011', '46000000-0000-4000-8000-000000000012', '1-0', 'final');
select tests.game('46000000-0000-4000-8000-0000000a19e2', '46000000-0000-4000-8000-00000000e19e', 1, 2,
                  '46000000-0000-4000-8000-000000000013', '46000000-0000-4000-8000-000000000014', '1-0', 'final');
select tests.game('46000000-0000-4000-8000-0000000a19e3', '46000000-0000-4000-8000-00000000e19e', 2, 1,
                  '46000000-0000-4000-8000-000000000011', '46000000-0000-4000-8000-000000000013', '1-0', 'final');
select tests.game('46000000-0000-4000-8000-0000000a19e4', '46000000-0000-4000-8000-00000000e19e', 2, 2,
                  '46000000-0000-4000-8000-000000000014', '46000000-0000-4000-8000-000000000012', '1-0', 'final');
update public.rounds set status = 'complete'
 where event_id in ('46000000-0000-4000-8000-00000000e197', '46000000-0000-4000-8000-00000000e19c',
                    '46000000-0000-4000-8000-00000000e19d', '46000000-0000-4000-8000-00000000e19e');
set local session_replication_role = origin;

select is(
  (select count(*)::integer from held_when_compared h
     join public.games g on g.id = h.game_id where g.id::text like '46000000-0000-4000-8000-0000000a19%'),
  0,
  'nothing has been compared yet'
);

-- The night's table for its one game at 1-0: White first with the win.
create or replace function tests.table_for(p_white uuid, p_black uuid)
returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('user_id', p_white, 'place', 1, 'games_played', 1, 'game_points', 1, 'season_points', 3,
                       'wins', 1, 'draws', 0, 'losses', 0, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0),
    jsonb_build_object('user_id', p_black, 'place', 2, 'games_played', 1, 'game_points', 0, 'season_points', 1,
                       'wins', 0, 'draws', 0, 'losses', 1, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0));
$$;

select is(
  public.close_night('46000000-0000-4000-8000-00000000e197',
                     tests.table_for('46000000-0000-4000-8000-000000000011', '46000000-0000-4000-8000-000000000012'),
                     tests.seen('46000000-0000-4000-8000-00000000e197'), '46000000-0000-4000-8000-000000000001'),
  '{"closed": true}'::jsonb,
  'close_night() closes a night whose games are as the edge function saw them'
);
select results_eq(
  $$ select game_id, modes from held_when_compared where event_id = '46000000-0000-4000-8000-00000000e197' $$,
  $$ values ('46000000-0000-4000-8000-0000000a1971'::uuid, array['For No Key Update']) $$,
  'and held its game for no key update when it compared it, so a correction on its way was waited for'
);

select is(
  public.rewrite_night_results('46000000-0000-4000-8000-00000000e19c',
                               tests.table_for('46000000-0000-4000-8000-000000000011', '46000000-0000-4000-8000-000000000012'),
                               tests.seen('46000000-0000-4000-8000-00000000e19c'), '46000000-0000-4000-8000-000000000001'),
  '{"changed": true}'::jsonb,
  'rewrite_night_results() writes a closed night''s table'
);
select results_eq(
  $$ select game_id, modes from held_when_compared where event_id = '46000000-0000-4000-8000-00000000e19c' $$,
  $$ values ('46000000-0000-4000-8000-0000000a19c1'::uuid, array['For No Key Update']) $$,
  'and held its game when it compared it'
);

select is(
  public.write_paired_round('46000000-0000-4000-8000-00000000e19d', 2,
    jsonb_build_array(
      jsonb_build_object('board', 1, 'white', '46000000-0000-4000-8000-000000000011', 'black', '46000000-0000-4000-8000-000000000013'),
      jsonb_build_object('board', 2, 'white', '46000000-0000-4000-8000-000000000014', 'black', '46000000-0000-4000-8000-000000000012')),
    tests.seen('46000000-0000-4000-8000-00000000e19d'), '46000000-0000-4000-8000-000000000001') ->> 'created',
  'true',
  'write_paired_round() pairs round 2'
);
select results_eq(
  $$ select game_id, modes from held_when_compared where event_id = '46000000-0000-4000-8000-00000000e19d' order by game_id $$,
  $$ values ('46000000-0000-4000-8000-0000000a19d1'::uuid, array['For No Key Update']),
            ('46000000-0000-4000-8000-0000000a19d2'::uuid, array['For No Key Update']) $$,
  'and held round 1''s games when it compared them, where it used to hold them only after'
);

select is(
  public.write_paired_round('46000000-0000-4000-8000-00000000e19e', 3,
    jsonb_build_array(
      jsonb_build_object('board', 1, 'white', '46000000-0000-4000-8000-000000000011', 'black', '46000000-0000-4000-8000-000000000014'),
      jsonb_build_object('board', 2, 'white', '46000000-0000-4000-8000-000000000012', 'black', '46000000-0000-4000-8000-000000000013')),
    tests.seen('46000000-0000-4000-8000-00000000e19e'), '46000000-0000-4000-8000-000000000001') ->> 'created',
  'true',
  'write_paired_round() pairs round 3'
);
select results_eq(
  $$ select game_id, modes from held_when_compared where event_id = '46000000-0000-4000-8000-00000000e19e' order by game_id $$,
  $$ values ('46000000-0000-4000-8000-0000000a19e1'::uuid, array['For No Key Update']),
            ('46000000-0000-4000-8000-0000000a19e2'::uuid, array['For No Key Update']),
            ('46000000-0000-4000-8000-0000000a19e3'::uuid, array['For No Key Update']),
            ('46000000-0000-4000-8000-0000000a19e4'::uuid, array['For No Key Update']) $$,
  'and held every game of the night when it compared them, round 1''s as well as round 2''s, which it used never to hold'
);

-- What the one that waited says once it sees the correction: the same as when it comes after.
update public.games set result = '0-1' where id = '46000000-0000-4000-8000-0000000a19c1';
select throws_ok(
  $$ select public.rewrite_night_results('46000000-0000-4000-8000-00000000e19c',
       tests.table_for('46000000-0000-4000-8000-000000000011', '46000000-0000-4000-8000-000000000012'),
       '[["46000000-0000-4000-8000-0000000a19c1", "1-0"]]', '46000000-0000-4000-8000-000000000001') $$,
  'FSC01', 'the night changed while its results were being worked out',
  'a table worked out from a result since corrected is refused: FSC01'
);
select is(
  (select array_agg(right(x.user_id::text, 2) order by x.place) from public.event_results x
    where x.event_id = '46000000-0000-4000-8000-00000000e19c'),
  array['11', '12'],
  'and the night''s table is as it was, for the edge function to work out again'
);

drop function public.night_matches(uuid, jsonb);
alter function public.night_matches_as_it_is(uuid, jsonb) rename to night_matches;

-- 4. Pairing compares who is checked in, and taking a check-in back waits for it ------------
create or replace function tests.night_held(p_event uuid)
returns text[] language sql as $$
  select tests.held('public.events', e.ctid) from public.events e where e.id = p_event;
$$;

-- A night with no limit, its check-ins written with the triggers off: a check-in's foreign key
-- holds its night for key share in this same transaction, which would hide the one looked for.
set local session_replication_role = replica;
select tests.night('46000000-0000-4000-8000-00000000e203');
insert into public.event_checkins (event_id, user_id) values
  ('46000000-0000-4000-8000-00000000e203', '46000000-0000-4000-8000-000000000011'),
  ('46000000-0000-4000-8000-00000000e203', '46000000-0000-4000-8000-000000000012');
set local session_replication_role = origin;
select is(tests.night_held('46000000-0000-4000-8000-00000000e203'), null, 'before anyone leaves, the night is not held');
select tests.login_as('46000000-0000-4000-8000-000000000011');
delete from public.event_checkins
 where event_id = '46000000-0000-4000-8000-00000000e203' and user_id = '46000000-0000-4000-8000-000000000011';
select tests.logout();
select is(
  tests.night_held('46000000-0000-4000-8000-00000000e203'),
  array['For Key Share'],
  'a player taking their own check-in back holds the night for key share, which only pairing, closing and unpairing wait for'
);
select is(
  (select array_agg(right(user_id::text, 2)) from public.event_checkins where event_id = '46000000-0000-4000-8000-00000000e203'),
  array['12'],
  'and is gone from the night'
);

-- The comparison, as pair-round makes it: the players it paired from.
select tests.create_user('46000000-0000-4000-8000-000000000015', 'Ike Banned');
select tests.night('46000000-0000-4000-8000-00000000e20b');
select tests.night('46000000-0000-4000-8000-00000000e20c');
select tests.night('46000000-0000-4000-8000-00000000e20d');
insert into public.event_checkins (event_id, user_id)
select e, u
  from unnest(array['46000000-0000-4000-8000-00000000e20b', '46000000-0000-4000-8000-00000000e20c',
                    '46000000-0000-4000-8000-00000000e20d']::uuid[]) e,
       unnest(array['46000000-0000-4000-8000-000000000011', '46000000-0000-4000-8000-000000000012',
                    '46000000-0000-4000-8000-000000000013', '46000000-0000-4000-8000-000000000014']::uuid[]) u;
-- On the last night a fifth player is checked in and banned since: a night cancelled with them
-- checked in and opened again. Written with the triggers off, which would have taken the check-in.
set local session_replication_role = replica;
insert into public.event_checkins (event_id, user_id)
values ('46000000-0000-4000-8000-00000000e20d', '46000000-0000-4000-8000-000000000015');
insert into public.player_bans (player_id, reason, banned_by)
values ('46000000-0000-4000-8000-000000000015', 'Testing who is in the room', '46000000-0000-4000-8000-000000000001');
set local session_replication_role = origin;

create or replace function tests.pair_round_1(p_event uuid, p_checked_in jsonb)
returns jsonb language sql as $$
  select public.write_paired_round(p_event, 1,
    jsonb_build_array(
      jsonb_build_object('board', 1, 'white', '46000000-0000-4000-8000-000000000011', 'black', '46000000-0000-4000-8000-000000000012'),
      jsonb_build_object('board', 2, 'white', '46000000-0000-4000-8000-000000000013', 'black', '46000000-0000-4000-8000-000000000014')),
    '[]', '46000000-0000-4000-8000-000000000001', p_checked_in => p_checked_in);
$$;

select throws_ok(
  $$ select tests.pair_round_1('46000000-0000-4000-8000-00000000e20b',
       '["46000000-0000-4000-8000-000000000011", "46000000-0000-4000-8000-000000000012", "46000000-0000-4000-8000-000000000013",
         "46000000-0000-4000-8000-000000000014", "46000000-0000-4000-8000-000000000015"]') $$,
  'FSC01', 'who is checked in changed while the round was being paired',
  'a pairing worked out with a player who is not checked in (one who left meanwhile) is refused: FSC01'
);
select throws_ok(
  $$ select tests.pair_round_1('46000000-0000-4000-8000-00000000e20b',
       '["46000000-0000-4000-8000-000000000011", "46000000-0000-4000-8000-000000000012", "46000000-0000-4000-8000-000000000013"]') $$,
  'FSC01', 'who is checked in changed while the round was being paired',
  'and so is one worked out without a player who is checked in (one who arrived meanwhile)'
);
select throws_ok(
  $$ select tests.pair_round_1('46000000-0000-4000-8000-00000000e20b', '{}') $$,
  '22023', 'who is checked in is a list of players',
  'who is checked in is a list: 22023'
);
select is(
  (select count(*)::integer from public.rounds where event_id = '46000000-0000-4000-8000-00000000e20b'),
  0,
  'and none of them wrote anything'
);
select is(
  tests.pair_round_1('46000000-0000-4000-8000-00000000e20b',
    '["46000000-0000-4000-8000-000000000014", "46000000-0000-4000-8000-000000000012", "46000000-0000-4000-8000-000000000011",
      "46000000-0000-4000-8000-000000000013"]') ->> 'created',
  'true',
  'a pairing worked out from exactly those checked in, in any order, is written'
);
select is(
  tests.pair_round_1('46000000-0000-4000-8000-00000000e20c', null) ->> 'created',
  'true',
  'and one from a caller that sends no list (pair-round before this migration) is written as before, not compared'
);
select throws_ok(
  $$ select tests.pair_round_1('46000000-0000-4000-8000-00000000e20d',
       '["46000000-0000-4000-8000-000000000011", "46000000-0000-4000-8000-000000000012", "46000000-0000-4000-8000-000000000013",
         "46000000-0000-4000-8000-000000000014", "46000000-0000-4000-8000-000000000015"]') $$,
  'FSC01', 'who is checked in changed while the round was being paired',
  'a player a ban keeps out is not in the room, though still checked in'
);
select is(
  tests.pair_round_1('46000000-0000-4000-8000-00000000e20d',
    '["46000000-0000-4000-8000-000000000011", "46000000-0000-4000-8000-000000000012", "46000000-0000-4000-8000-000000000013",
      "46000000-0000-4000-8000-000000000014"]') ->> 'created',
  'true',
  'so the room pair-round sees without them, as loadNightState() leaves them out, is written'
);

select ok(
  (select count(*) = 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'write_paired_round')
  and has_function_privilege('service_role', 'public.write_paired_round(uuid, integer, jsonb, jsonb, uuid, public.round_pairing, jsonb, integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.write_paired_round(uuid, integer, jsonb, jsonb, uuid, public.round_pairing, jsonb, integer)', 'execute')
  and not has_function_privilege('anon', 'public.write_paired_round(uuid, integer, jsonb, jsonb, uuid, public.round_pairing, jsonb, integer)', 'execute'),
  'there is one write_paired_round(), with who was checked in, and only the service role can call it'
);
select ok(
  (select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'event_checkins_hold_the_night')
  and not has_function_privilege('authenticated', 'public.event_checkins_hold_the_night()', 'execute')
  and not has_function_privilege('anon', 'public.event_checkins_hold_the_night()', 'execute'),
  'the check-in trigger is a security definer no API role can call'
);

select * from finish();
rollback;
