-- One replay for each statement that changes or removes final games, however many it touches:
-- deleting a played night, deleting several, deleting rounds or games, correcting several results at
-- once, and removing a player's account. After each, the ratings and the rating history equal a
-- full replay, and a game that becomes final in order is still counted without one.
--
-- How a replay is counted. A replay writes rating_history again from the first game it can have
-- moved: two rows for each rated game from there on. Every row takes the next number
-- from the table's own sequence, which is never rolled back or reused. So the numbers taken since a
-- mark, against the rows one replay from that game writes, say how many replays ran and where they
-- started. It needs no change to the functions under test, and it is the same on a database that
-- already holds other people's games: this file's nights come after all of theirs.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- Ids for this file's rows: tests.id('e001') is 28000000-0000-4000-8000-00000000e001.
create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('28000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to authenticated;

-- The people whose ratings this file checks: its own players, and the placeholder once there is one.
create table tests.mine (id uuid primary key);

-- How many rows rating_history has ever been given.
create or replace function tests.history_rows_written()
returns bigint language sql as $$
  select coalesce(pg_sequence_last_value(pg_get_serial_sequence('public.rating_history', 'id')::regclass), 0);
$$;
create table tests.history_mark (at bigint not null);
insert into tests.history_mark values (0);
create or replace function tests.mark()
returns void language sql as $$
  update tests.history_mark set at = tests.history_rows_written() where true;
$$;
create or replace function tests.rows_since_mark()
returns bigint language sql as $$
  select tests.history_rows_written() - at from tests.history_mark;
$$;
-- What one replay writes, as the games stand now: two rows for each rated game in the database.
create or replace function tests.one_replay()
returns bigint language sql as $$
  select 2 * count(*) from public.rated_games_in_order();
$$;
-- What one replay from this game on writes, as the games stand now: two rows for each rated game at
-- or after it in the order ratings are replayed in.
create or replace function tests.one_replay_from(p_game uuid)
returns bigint language sql as $$
  select 2 * count(*)
    from public.rated_games_in_order() g
    join public.rounds r on r.id = g.round_id
    join public.events e on e.id = r.event_id
    cross join (
      select e2.starts_at, r2.number, g2.board, g2.id
        from public.games g2 join public.rounds r2 on r2.id = g2.round_id join public.events e2 on e2.id = r2.event_id
       where g2.id = p_game
    ) here
   where (e.starts_at, r.number, g.board, g.id) >= (here.starts_at, here.number, here.board, here.id);
$$;

-- The whole rating of each of this file's people, and every line of their history.
create or replace function tests.snapshot()
returns jsonb language sql as $$
  select jsonb_build_object(
    'ratings', (
      select coalesce(jsonb_agg(to_jsonb(r) - 'updated_at' order by r.user_id), '[]'::jsonb)
        from public.ratings r where r.user_id in (select id from tests.mine)),
    'history', (
      select coalesce(jsonb_agg(jsonb_build_array(h.game_id, h.user_id, h.rating_before, h.rating_after, h.deviation_before, h.deviation_after)
                                order by h.game_id, h.user_id), '[]'::jsonb)
        from public.rating_history h where h.user_id in (select id from tests.mine))
  );
$$;
-- Whether a full replay, run now, changes anything for them.
create or replace function tests.equals_a_replay()
returns boolean language plpgsql as $$
declare
  v_live jsonb := tests.snapshot();
begin
  perform public.recompute_ratings();
  return tests.snapshot() = v_live;
end $$;

-- Runs p_sql and then undoes it, as a statement that fails part of the way, or a transaction that
-- is rolled back, would be. Answers how many rows of history p_sql had written when it was undone.
create or replace function tests.run_and_undo(p_sql text)
returns bigint language plpgsql as $$
declare
  v_from bigint := tests.history_rows_written();
begin
  begin
    execute p_sql;
    raise exception 'undo' using errcode = 'TST01';
  exception when sqlstate 'TST01' then
    null;
  end;
  return tests.history_rows_written() - v_from;
end $$;

-- This file's nights come after every night already in the database, a day apart, so that whatever
-- else is there, a game of theirs that becomes final has nothing counted after it. Ratings are
-- replayed in the order nights start, and a night's place in that order is all its date is for.
create table tests.clock (starts timestamptz not null);
insert into tests.clock select greatest(now(), coalesce(max(starts_at), now())) from public.events;

-- A closed night, p_day days into this file's calendar, and one round of it with its boards. Each
-- board is White, Black and the result, by the players' numbers; Black 0 is a bye. A result of ''
-- leaves the game with no result yet.
create or replace function tests.night(p_tail text, p_name text, p_day integer)
returns void language sql as $$
  insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings)
  select tests.id(p_tail), p_name, 'swiss', 'closed',
         c.starts + make_interval(days => p_day), c.starts + make_interval(days => p_day) - interval '1 hour',
         c.starts + make_interval(days => p_day), '{"rounds": 2}'
    from tests.clock c;
$$;
create or replace function tests.round(p_night text, p_number integer, p_boards text[])
returns void language plpgsql as $$
declare
  v_round uuid := tests.id(p_night || 'f' || p_number);
  v_board text[];
  v_number integer := 0;
begin
  insert into public.rounds (id, event_id, number, status) values (v_round, tests.id(p_night), p_number, 'complete');
  foreach v_board slice 1 in array p_boards loop
    v_number := v_number + 1;
    insert into public.games (id, round_id, board, white_id, black_id, result, result_status)
    values (tests.id(p_night || 'f' || p_number || 'b' || v_number), v_round, v_number,
            tests.id(v_board[1]), case when v_board[2] <> '0' then tests.id(v_board[2]) end,
            nullif(v_board[3], '')::public.game_result,
            case when v_board[3] = '' then 'pending' else 'final' end::public.result_status);
  end loop;
end $$;

-- Nine players, an organizer and an admin. Lea, player 7, is the one who asks to be removed; Nia,
-- player 9, has an account and has never had a result.
select tests.create_user(tests.id('1'), 'Ada');
select tests.create_user(tests.id('2'), 'Ben');
select tests.create_user(tests.id('3'), 'Cleo');
select tests.create_user(tests.id('4'), 'Dev');
select tests.create_user(tests.id('5'), 'Eve');
select tests.create_user(tests.id('6'), 'Finn');
select tests.create_user(tests.id('7'), 'Lea');
select tests.create_user(tests.id('8'), 'Hana');
select tests.create_user(tests.id('9'), 'Nia');
select tests.create_user(tests.id('11'), 'Org', 'organizer');
select tests.create_user(tests.id('21'), 'Adm', 'admin');
update public.profiles set external_rating = 1500, external_rating_source = 'uscf' where id = tests.id('7');
insert into tests.mine select id from public.profiles where id::text like '28000000-%';

-- Nine nights, earliest first, so each game is counted in order as it is inserted. Lea plays in the
-- first eight, as White and as Black. The rehearsal has a section and a forfeit, and the second
-- rehearsal a bye: games that are final and never touch a rating.
select tests.night('e001', 'Night one', 1);
select tests.round('e001', 1, array[['1','2','1-0'], ['3','4','0-1'], ['5','6','1/2-1/2'], ['7','8','1-0']]);
select tests.round('e001', 2, array[['3','1','1-0'], ['2','4','1/2-1/2'], ['7','5','0-1'], ['8','6','1-0']]);
select tests.night('e002', 'Rehearsal', 2);
select tests.round('e002', 1, array[['1','4','0-1'], ['2','3','1-0'], ['5','8','1-0'], ['6','7','1/2-1/2']]);
select tests.round('e002', 2, array[['5','1','1-0'], ['6','2','0-1'], ['7','3','1-0'], ['8','4','+/-']]);
insert into public.event_sections (id, event_id, number) values (tests.id('e002c1'), tests.id('e002'), 1);
update public.games set section_id = tests.id('e002c1') where round_id = tests.id('e002f1');
select tests.night('e003', 'Night two', 3);
select tests.round('e003', 1, array[['1','6','1/2-1/2'], ['2','5','1-0'], ['3','8','0-1'], ['4','7','1-0']]);
select tests.round('e003', 2, array[['7','1','1-0'], ['8','2','0-1'], ['5','3','1/2-1/2'], ['6','4','1-0']]);
select tests.night('e004', 'Second rehearsal', 4);
select tests.round('e004', 1, array[['1','8','1-0'], ['2','7','0-1'], ['3','6','1/2-1/2'], ['4','0','+/-']]);
select tests.night('e005', 'Third rehearsal', 5);
select tests.round('e005', 1, array[['1','2','0-1'], ['3','4','1-0'], ['5','6','1-0'], ['7','8','1/2-1/2']]);
select tests.night('e006', 'The organizer''s night', 6);
select tests.round('e006', 1, array[['3','1','0-1'], ['2','4','1-0'], ['7','5','1-0'], ['8','6','1/2-1/2']]);
select tests.round('e006', 2, array[['1','4','1-0'], ['2','3','1/2-1/2'], ['5','8','0-1'], ['6','7','1-0']]);
select tests.night('e007', 'A night of one round', 7);
select tests.round('e007', 1, array[['5','1','1/2-1/2'], ['6','2','1-0'], ['7','3','0-1'], ['8','4','1-0']]);
select tests.night('e008', 'Last night', 8);
select tests.round('e008', 1, array[['1','6','1-0'], ['2','5',''], ['3','8',''], ['4','7','']]);
select tests.night('e009', 'Never played', 9);
select tests.round('e009', 1, array[['1','8',''], ['2','9','']]);

select is(
  (select count(*)::integer from public.games where id::text like '28000000-%' and result_status = 'final'),
  45,
  'forty-five final games, across eight nights'
);
select is(
  (select count(*)::integer from public.rated_games_in_order() where id::text like '28000000-%'),
  43,
  'forty-three of them rated: a forfeit and a bye are final and never touch a rating'
);
select ok(tests.equals_a_replay(), 'before anything is changed, the ratings equal a full replay');

-- The triggers ---------------------------------------------------------------------------------------
select is(
  array(
    select pg_get_triggerdef(t.oid)
      from pg_trigger t
     where t.tgrelid = 'public.games'::regclass and not t.tgisinternal
       and t.tgname in ('games_sync_ratings', 'games_replay_after_update', 'games_replay_after_delete')
     order by t.tgname
  ),
  array[
    'CREATE TRIGGER games_replay_after_delete AFTER DELETE ON public.games REFERENCING OLD TABLE AS old_games FOR EACH STATEMENT EXECUTE FUNCTION games_replay_ratings()',
    'CREATE TRIGGER games_replay_after_update AFTER UPDATE ON public.games REFERENCING OLD TABLE AS old_games NEW TABLE AS new_games FOR EACH STATEMENT EXECUTE FUNCTION games_replay_ratings()',
    'CREATE TRIGGER games_sync_ratings AFTER INSERT OR UPDATE ON public.games FOR EACH ROW EXECUTE FUNCTION games_sync_ratings()'
  ],
  'a game that becomes final is counted row by row; a final game changed or gone is looked for once for each statement'
);
select is(
  (select count(*)::integer from pg_trigger t
    where t.tgrelid = 'public.games'::regclass and t.tgenabled = 'O'
      and t.tgname in ('games_sync_ratings', 'games_replay_after_update', 'games_replay_after_delete')),
  3,
  'all three are switched on'
);
select is(
  (select count(*)::integer from pg_trigger t join pg_proc p on p.oid = t.tgfoid
    where t.tgrelid = 'public.games'::regclass and not t.tgisinternal
      and p.prosrc ~* 'recompute_ratings|replay_ratings\('),
  2,
  'and nothing else on a game asks for a replay: only the two statement triggers'
);
select ok(
  not has_function_privilege('anon', 'public.games_replay_ratings()', 'execute')
  and not has_function_privilege('authenticated', 'public.games_replay_ratings()', 'execute'),
  'no API role can call the function behind them'
);
select is(
  (select p.prosecdef and p.proconfig @> array['search_path=""']
     from pg_proc p where p.oid = 'public.games_replay_ratings()'::regprocedure),
  true,
  'it runs as its owner, with an empty search_path'
);

-- An ordinary night: no replay -------------------------------------------------------------------------
-- Last night's board 2 is settled by the organizer. Nothing counted comes after it.
create temporary table history_before on commit drop as
select id, game_id, user_id from public.rating_history where user_id in (select id from tests.mine);
select tests.mark();
select tests.login_as(tests.id('11'));
update public.games set result = '1-0', result_status = 'final' where id = tests.id('e008f1b2');
select tests.logout();
select is(tests.rows_since_mark(), 2::bigint, 'a game that becomes final in order writes its own two rows of history');
select is(
  (select count(*)::integer from history_before b join public.rating_history h on h.id = b.id and h.game_id = b.game_id and h.user_id = b.user_id),
  (select count(*)::integer from history_before),
  'and every row that was there is still the same row: nothing was replayed'
);
select tests.mark();
insert into public.result_submissions (game_id, submitted_by, result) values (tests.id('e008f1b3'), tests.id('3'), '1-0');
select is(tests.rows_since_mark(), 2::bigint, 'a report is final at once, and in order it writes its own two rows');
select tests.mark();
insert into public.result_flags (game_id, flagged_by, reason) values (tests.id('e008f1b3'), tests.id('8'), 'I won that');
select is(tests.rows_since_mark(), 0::bigint, 'a dispute writes no history: the result counts while an organizer looks');
update public.games set result_status = 'pending' where id = tests.id('e008f1b3');
select ok(tests.equals_a_replay(), 'sending the reported game back leaves the ratings a full replay would');
select tests.mark();
update public.games set board = board where round_id = tests.id('e001f1');
update public.games set section_id = null where round_id = tests.id('e003f1');
update public.games set result = '1-0' where id = tests.id('0');
delete from public.games where id = tests.id('0');
select is(
  tests.rows_since_mark(), 0::bigint,
  'nor does a statement that changes nothing a rating depends on, or one that matches no game'
);
select ok(tests.equals_a_replay(), 'the ratings equal a full replay after all of that');

-- Corrections --------------------------------------------------------------------------------------------
select tests.mark();
select tests.login_as(tests.id('11'));
update public.games set result = '0-1' where id = tests.id('e001f1b1');
select tests.logout();
select is(
  tests.rows_since_mark(), tests.one_replay_from(tests.id('e001f1b1')),
  'correcting one final game replays the ratings once, from that game on'
);
select ok(tests.equals_a_replay(), 'and they equal a full replay');

-- Every board of a round, in one statement, each to a result it did not have.
select tests.mark();
update public.games
   set result = case result when '1-0' then '0-1' when '0-1' then '1/2-1/2' else '1-0' end::public.game_result
 where round_id = tests.id('e001f2');
select is(
  tests.rows_since_mark(), tests.one_replay_from(tests.id('e001f2b1')),
  'correcting four final games in one statement replays once, not four times, from the first of them'
);
select ok(tests.equals_a_replay(), 'and the ratings equal a full replay');

select tests.mark();
update public.games set result_status = 'pending' where id = tests.id('e008f1b2');
select is(
  tests.rows_since_mark(), tests.one_replay_from(tests.id('e008f1b2')),
  'sending a final game back to no result replays once from it, which here is nothing: no game counted comes after it'
);
select is(
  (select count(*)::integer from public.rating_history where game_id = tests.id('e008f1b2')),
  0,
  'and the game no longer has a line in the history'
);

-- One statement that settles a game and corrects another: the settled game is counted, in order,
-- and then everything is replayed because of the correction.
select tests.mark();
update public.games set result = '1-0', result_status = 'final'
 where id in (tests.id('e008f1b2'), tests.id('e001f1b1'));
select is(
  tests.rows_since_mark(), 2 + tests.one_replay_from(tests.id('e001f1b1')),
  'a statement that settles one game and corrects another counts the first and replays once, from the second'
);
select ok(tests.equals_a_replay(), 'and the ratings equal a full replay');

-- Removing a player ----------------------------------------------------------------------------------------
select is(
  (select array[count(*) filter (where white_id = tests.id('7')), count(*) filter (where black_id = tests.id('7'))]::integer[]
     from public.games where result_status = 'final'),
  array[7, 4],
  'Lea has eleven final games, seven as White and four as Black'
);
create temporary table before_removal on commit drop as
select r.user_id, to_jsonb(r) - 'updated_at' - 'user_id' as rating from public.ratings r where r.user_id in (select id from tests.mine);
create temporary table history_before_removal on commit drop as
select h.game_id, h.user_id, h.rating_before, h.rating_after, h.deviation_before, h.deviation_after
  from public.rating_history h where h.user_id in (select id from tests.mine);

-- As the README has it: in the SQL editor, naming the admin who took the request.
select tests.mark();
create temporary table removal on commit drop as
select public.remove_player(tests.id('7'), 'Lea', tests.id('21')) as answer;
insert into tests.mine select (answer ->> 'placeholderId')::uuid from removal;

select is((select (answer ->> 'games')::integer from removal), 12, 'she is removed: twelve games move, the one with no result too');
-- Two things keep a removal to one replay, and a later migration can undo either. The triggers
-- make it one replay for each statement that moves final games, not one for each game; and
-- remove_player() moves the games in one statement, not one for each colour. Whoever replaces
-- remove_player() next starts from its live text and keeps that statement.
select cmp_ok(
  tests.rows_since_mark(), '<=', 2 * tests.one_replay(),
  'the ratings are not replayed once for each of her eleven final games'
);
select is(
  tests.rows_since_mark(), tests.one_replay_from(tests.id('e001f1b4')),
  'they are replayed exactly once, from her first game: remove_player() moves both colours in one statement'
);
select is(
  (select count(*)::integer
     from pg_proc p,
          regexp_matches(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '\mupdate\s+public\.games\M', 'gi') as moved
    where p.oid = 'public.remove_player(uuid, text, uuid)'::regprocedure),
  1,
  'and its text has one statement that updates games, where two would be two replays'
);
select is(
  (select count(*)::integer from public.games where tests.id('7') in (white_id, black_id)),
  0,
  'none of her games is hers any more'
);
select is(
  (select array[count(*) filter (where white_id = (select (answer ->> 'placeholderId')::uuid from removal)),
                count(*) filter (where black_id = (select (answer ->> 'placeholderId')::uuid from removal))]::integer[]
     from public.games where result_status = 'final'),
  array[7, 4],
  'the placeholder has them, in the colours she had'
);
select results_eq(
  $$ select case when r.user_id = (select (answer ->> 'placeholderId')::uuid from removal) then tests.id('7') else r.user_id end,
            to_jsonb(r) - 'updated_at' - 'user_id'
       from public.ratings r where r.user_id in (select id from tests.mine) order by 1 $$,
  $$ select user_id, rating from before_removal order by 1 $$,
  'everyone''s whole rating is what it was, and the placeholder''s is hers'
);
select results_eq(
  $$ select h.game_id, case when h.user_id = (select (answer ->> 'placeholderId')::uuid from removal) then tests.id('7') else h.user_id end,
            h.rating_before, h.rating_after, h.deviation_before, h.deviation_after
       from public.rating_history h where h.user_id in (select id from tests.mine) order by 1, 2 $$,
  $$ select * from history_before_removal order by 1, 2 $$,
  'and so is every line of the history'
);
select ok(tests.equals_a_replay(), 'the ratings equal a full replay after a removal');

-- Nia never had a result: nothing to replay. This time as the admin, signed in.
select tests.mark();
select tests.login_as(tests.id('21'));
select is((public.remove_player(tests.id('9'), 'Nia') ->> 'games')::integer, 1, 'an admin removes a player whose one game has no result yet, and the game moves');
select tests.logout();
select is(tests.rows_since_mark(), 0::bigint, 'with no replay: no final game was touched');

-- Deleting a played night ---------------------------------------------------------------------------------
-- The rehearsal: two rounds, eight final games, one of them a forfeit, four of them in a section.
-- Its rows go by the foreign keys, round by round; the section goes too, which first empties
-- games.section_id. It is still one statement.
--
-- First, a delete that is undone: its replay is undone with it.
create temporary table history_before_delete on commit drop as
select id, game_id, user_id, rating_before, rating_after from public.rating_history where user_id in (select id from tests.mine);
select ok(
  tests.run_and_undo($$ delete from public.events where id = tests.id('e002') $$) > 0,
  'deleting a played night replays the ratings'
);
select is(
  (select count(*)::integer from public.games where round_id in (tests.id('e002f1'), tests.id('e002f2'))),
  8,
  'when the delete is undone, the night''s games are back'
);
select results_eq(
  $$ select id, game_id, user_id, rating_before, rating_after from public.rating_history
      where user_id in (select id from tests.mine) order by id $$,
  $$ select * from history_before_delete order by id $$,
  'and the history is the very rows it was: the replay was undone with the delete'
);
select ok(tests.equals_a_replay(), 'with the ratings equal to a full replay, as before');

select tests.mark();
select tests.login_as(tests.id('11'));
delete from public.events where id = tests.id('e002');
select tests.logout();
select is(tests.rows_since_mark(), 0::bigint, 'an organizer cannot delete a played night: nothing is replayed');
select isnt_empty($$ select 1 from public.events where id = tests.id('e002') $$, 'and the night is still there');

select tests.mark();
select tests.login_as(tests.id('21'));
delete from public.events where id = tests.id('e002');
select tests.logout();
select is_empty(
  $$ select 1 from public.games where round_id in (tests.id('e002f1'), tests.id('e002f2')) $$,
  'an admin deletes it, as the README says to: its games are gone'
);
-- Its players' next games are night two's first round, so the replay starts at its first board.
select is(
  tests.rows_since_mark(), tests.one_replay_from(tests.id('e003f1b1')),
  'and the ratings are replayed once, not once for each of its eight games, from the first game after it'
);
select is_empty(
  $$ select 1 from public.rating_history where game_id::text like '28000000-0000-4000-8000-0000e002%' $$,
  'no line of history is left for a game of that night'
);
select ok(tests.equals_a_replay(), 'the ratings equal a full replay');

-- Two nights in one statement. One of them has a bye.
select tests.mark();
delete from public.events where id in (tests.id('e004'), tests.id('e005'));
select is(
  (select count(*)::integer from public.events where id in (tests.id('e004'), tests.id('e005'))),
  0,
  'two played nights are deleted by one statement'
);
select is(tests.rows_since_mark(), tests.one_replay_from(tests.id('e006f1b1')), 'with one replay for both, from the next night on');
select ok(tests.equals_a_replay(), 'and the ratings equal a full replay');

-- An organizer may delete rounds while the night is open; a closed night's are an admin's.
-- Both rounds of a night, in one statement.
select tests.mark();
select tests.login_as(tests.id('11'));
select throws_ok(
  $$ delete from public.rounds where event_id = tests.id('e006') $$,
  '42501', 'This night is closed. Only an admin can add, change or remove its rounds.',
  'an organizer cannot delete the rounds of a closed night'
);
select tests.logout();
select is(tests.rows_since_mark(), 0::bigint, 'and nothing is replayed');
update public.events set status = 'open' where id = tests.id('e006');
select tests.mark();
select tests.login_as(tests.id('11'));
delete from public.rounds where event_id = tests.id('e006');
select tests.logout();
select is_empty($$ select 1 from public.rounds where event_id = tests.id('e006') $$, 'an organizer deletes both rounds of a night at once');
select is(tests.rows_since_mark(), tests.one_replay_from(tests.id('e007f1b1')), 'which replays once for their eight games, from the next night on');
select ok(tests.equals_a_replay(), 'and the ratings equal a full replay');

-- Games on their own.
select tests.mark();
delete from public.games where round_id = tests.id('e007f1');
select is(tests.rows_since_mark(), tests.one_replay_from(tests.id('e008f1b1')), 'deleting the four games of a round replays once, from the next game of theirs');
select ok(tests.equals_a_replay(), 'and the ratings equal a full replay');

-- Nights with nothing final in them.
select tests.mark();
delete from public.events where id in (tests.id('e006'), tests.id('e007'), tests.id('e009'));
select is_empty(
  $$ select 1 from public.events where id in (tests.id('e006'), tests.id('e007'), tests.id('e009')) $$,
  'a night with no round, one whose round has no game and one whose games have no result are deleted'
);
select is(tests.rows_since_mark(), 0::bigint, 'and nothing is replayed: no final game went');

-- What is left is the two nights nobody deleted and last night, and they add up.
select results_eq(
  $$ select e.name, count(g.id)::integer
       from public.events e
       left join public.rounds r on r.event_id = e.id
       left join public.games g on g.round_id = r.id and g.result_status = 'final'
      where e.id::text like '28000000-%' group by e.name order by e.name $$,
  $$ values ('Last night', 2), ('Night one', 8), ('Night two', 8) $$,
  'the three nights that were not deleted have every one of their final games'
);
select is(
  (select count(*)::integer from public.rating_history h join public.games g on g.id = h.game_id where g.id::text like '28000000-%'),
  36,
  'and the history has two rows for each of those eighteen games'
);
select is(
  (select count(*)::integer from public.ratings r
    where r.user_id in (select id from tests.mine)
      and r.games_played <> (select count(*) from public.rating_history h where h.user_id = r.user_id)),
  0,
  'each player''s count of rated games is their number of rows'
);

select * from finish();
rollback;
