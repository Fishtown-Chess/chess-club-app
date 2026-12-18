-- What a direct API call by an organizer or a player can change:
-- a played night never goes back to draft and only an admin deletes one; a
-- closed night takes corrections and nothing else; a night with a rated result keeps its start,
-- unless an admin moves it, and then the ratings are replayed at once; a name, a dispute and a
-- no-show note show something, and two members cannot share a name; and the database, not the
-- client, says when a player's row was made. Every refusal is for the role it should be, with
-- words a person can read, and every ordinary path still works.
--
-- It does not assume empty tables: its people and nights have ids of their own, its nights start
-- after every night already in the database, and every count is of its own rows.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- Test helpers, rolled back with the test.

-- Ids for this file's rows: tests.id('e001') is 36000000-0000-4000-8000-00000000e001.
create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('36000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to authenticated, service_role;

-- How many replays ran, counted as tests/28 counts them: a replay writes rating_history again, and
-- every row takes the next number of the table's sequence, which is never given back.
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
create or replace function tests.one_replay()
returns bigint language sql as $$
  select 2 * count(*) from public.rated_games_in_order();
$$;

-- Whether a full replay, run now, changes this file's players' ratings or history.
create table tests.mine (id uuid primary key);
create or replace function tests.snapshot()
returns jsonb language sql as $$
  select jsonb_build_object(
    'ratings', (select coalesce(jsonb_agg(to_jsonb(r) - 'updated_at' order by r.user_id), '[]'::jsonb)
                  from public.ratings r where r.user_id in (select id from tests.mine)),
    'history', (select coalesce(jsonb_agg(jsonb_build_array(h.game_id, h.user_id, h.rating_before, h.rating_after) order by h.game_id, h.user_id), '[]'::jsonb)
                  from public.rating_history h where h.user_id in (select id from tests.mine)));
$$;
create or replace function tests.equals_a_replay()
returns boolean language plpgsql as $$
declare
  v_live jsonb := tests.snapshot();
begin
  perform public.recompute_ratings();
  return tests.snapshot() = v_live;
end $$;

-- This file's nights start after every night in the database, a day apart, and 17.5 seconds past a
-- minute, as a night made through the API might.
create table tests.clock (starts timestamptz not null);
insert into tests.clock
select date_trunc('minute', greatest(now(), coalesce(max(starts_at), now()))) + interval '1 day 17.5 seconds' from public.events;
grant select on tests.clock to authenticated;

create or replace function tests.night(p_tail text, p_day integer)
returns void language sql as $$
  insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings)
  select tests.id(p_tail), 'Night ' || p_tail, 'swiss', 'open',
         c.starts + make_interval(days => p_day), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 3}'
    from tests.clock c;
  -- Rounds and games go in while it is open; tests.close() closes it, as close_night() would.
$$;
create or replace function tests.close(p_tail text)
returns void language sql as $$
  update public.events set status = 'closed' where id = tests.id(p_tail);
$$;
create or replace function tests.game(p_tail text, p_round text, p_board integer, p_white text, p_black text, p_result text)
returns void language sql as $$
  insert into public.games (id, round_id, board, white_id, black_id, result, result_status)
  values (tests.id(p_tail), tests.id(p_round), p_board, tests.id(p_white), case when p_black <> '0' then tests.id(p_black) end,
          nullif(p_result, '')::public.game_result,
          case when p_result = '' then 'pending' else 'final' end::public.result_status);
$$;
grant execute on function tests.game(text, text, integer, text, text, text) to authenticated;

-- People. Names end in "Thirtysix" so that, on a database already in use, they are nobody else's.
select tests.create_user(tests.id('1'), 'Ada Thirtysix');
select tests.create_user(tests.id('2'), 'Ben Thirtysix');
select tests.create_user(tests.id('3'), 'Cleo Thirtysix');
select tests.create_user(tests.id('4'), 'Dev Thirtysix');
select tests.create_user(tests.id('5'), 'Eve Thirtysix');
select tests.create_user(tests.id('6'), 'Finn Thirtysix');
select tests.create_user(tests.id('11'), 'Org Thirtysix', 'organizer');
select tests.create_user(tests.id('21'), 'Adm Thirtysix', 'admin');
-- Everyone has been through the profile screen, so each is a member (confirmed_at).
update public.profiles set confirmed_at = now() - interval '1 day' where id::text like '36000000-%';
insert into tests.mine select id from public.profiles where id::text like '36000000-%';

-- ======================================================== A played night never goes back to draft
-- An open night with a round and a final rated game: Ada beats Ben.
select tests.night('e001', 1);
insert into public.rounds (id, event_id, number) values (tests.id('e001f1'), tests.id('e001'), 1);
select tests.game('e001b1', 'e001f1', 1, '1', '2', '1-0');

select tests.login_as(tests.id('11'));
select throws_ok(
  $$ update public.events set status = 'draft' where id = tests.id('e001') $$,
  '23514', 'A night that has had a round paired can''t go back to being a draft.',
  'an organizer cannot set a night with a round back to draft'
);
delete from public.events where id = tests.id('e001');
select isnt_empty($$ select 1 from public.events where id = tests.id('e001') $$,
  'nor delete it while it is open (only drafts are an organizer''s to delete)');
select lives_ok($$ update public.events set status = 'cancelled' where id = tests.id('e001') $$,
  'an organizer still cancels a night that has been played');
select throws_ok(
  $$ update public.events set status = 'draft' where id = tests.id('e001') $$,
  '23514', 'A night that has had a round paired can''t go back to being a draft.',
  'and a cancelled night with a round cannot become a draft either'
);
select tests.login_as(tests.id('21'));
select throws_ok(
  $$ update public.events set status = 'draft' where id = tests.id('e001') $$,
  '23514', null,
  'nor can an admin set it back to draft'
);
select tests.logout();
select throws_ok(
  $$ update public.events set status = 'draft' where id = tests.id('e001') $$,
  '23514', null,
  'nor the database owner: nothing has a reason to'
);

-- The organizer's ordinary paths with a draft.
select tests.login_as(tests.id('11'));
select lives_ok(
  $$ insert into public.events (id, name, status, starts_at, checkin_opens_at, checkin_closes_at)
     values (tests.id('d001'), 'A draft', 'draft', now() + interval '9 days', now() + interval '9 days' - interval '1 hour', now() + interval '9 days') $$,
  'an organizer makes a draft'
);
select lives_ok($$ update public.events set name = 'A draft, renamed', starts_at = starts_at + interval '1 hour', checkin_closes_at = checkin_closes_at + interval '1 hour' where id = tests.id('d001') $$,
  'edits it, the date included');
select lives_ok($$ update public.events set status = 'cancelled' where id = tests.id('d001') $$, 'cancels it');
select lives_ok($$ update public.events set status = 'open' where id = tests.id('d001') $$, 'opens the cancelled night');
select lives_ok($$ update public.events set status = 'draft' where id = tests.id('d001') $$,
  'and takes a night with no round back to draft');
select lives_ok($$ delete from public.events where id = tests.id('d001') $$, 'and deletes the draft');
select tests.logout();
select is_empty($$ select 1 from public.events where id = tests.id('d001') $$, 'the draft is gone');

-- A draft given a round and a final rated game by hand through the API, then deleted as a draft.
select tests.login_as(tests.id('11'));
insert into public.events (id, name, status, starts_at, checkin_opens_at, checkin_closes_at)
select tests.id('d002'), 'A draft with a round', 'draft', c.starts + interval '2 days 1 hour', c.starts + interval '2 days', c.starts + interval '2 days 1 hour'
  from tests.clock c;
insert into public.rounds (id, event_id, number) values (tests.id('d002f1'), tests.id('d002'), 1);
select tests.game('d002b1', 'd002f1', 1, '3', '4', '1-0');
select throws_ok(
  $$ delete from public.events where id = tests.id('d002') $$,
  '42501', 'Only an admin can delete a night that has had a round paired.',
  'an organizer cannot delete a draft that has a round'
);
select tests.logout();
select isnt_empty($$ select 1 from public.games where id = tests.id('d002b1') $$, 'its game is still there');

select tests.login_as(tests.id('21'));
select lives_ok($$ delete from public.events where id = tests.id('d002') $$, 'an admin deletes it');
select lives_ok($$ delete from public.events where id = tests.id('e001') $$, 'and deletes the played, cancelled night');
select tests.logout();
select is_empty($$ select 1 from public.events where id in (tests.id('d002'), tests.id('e001')) $$, 'both are gone');
select is_empty($$ select 1 from public.rating_history where game_id in (tests.id('d002b1'), tests.id('e001b1')) $$,
  'with their games, out of the ratings');
select ok(tests.equals_a_replay(), 'and the ratings equal a full replay');

-- ========================================================== A closed night takes corrections only
-- A closed night: Ada draws Ben, Cleo beats Dev. And an open night after it.
select tests.night('e002', 3);
insert into public.rounds (id, event_id, number, status) values (tests.id('e002f1'), tests.id('e002'), 1, 'complete');
select tests.game('e002b1', 'e002f1', 1, '1', '2', '1/2-1/2');
select tests.game('e002b2', 'e002f1', 2, '3', '4', '1-0');
select tests.close('e002');
select tests.night('e003', 4);
insert into public.rounds (id, event_id, number) values (tests.id('e003f1'), tests.id('e003'), 1);
select tests.game('e003b1', 'e003f1', 1, '5', '6', '');

select tests.login_as(tests.id('11'));
select throws_ok(
  $$ insert into public.games (round_id, board, white_id, black_id, result, result_status)
     values (tests.id('e002f1'), 9, tests.id('5'), tests.id('6'), '1-0', 'final') $$,
  '42501', 'This night is closed. Only an admin can add a game to it.',
  'an organizer cannot add a game to a closed night'
);
select throws_ok(
  $$ delete from public.games where id = tests.id('e002b2') $$,
  '42501', 'This night is closed. Only an admin can remove a game from it.',
  'nor remove one'
);
select lives_ok(
  $$ update public.games set result = '1-0', result_status = 'final' where id = tests.id('e002b1') $$,
  'an organizer corrects a result of a closed night, as "Correct it" does'
);
select is((select result::text from public.games where id = tests.id('e002b1')), '1-0', 'the correction stands');
select lives_ok(
  $$ update public.games set result = '-/+', result_status = 'final' where id = tests.id('e002b1') $$,
  'a correction to a forfeit is a correction too'
);
select tests.logout();
select ok(tests.equals_a_replay(), 'the ratings follow both corrections');
select tests.login_as(tests.id('11'));
select throws_ok(
  $$ update public.games set result_status = 'pending' where id = tests.id('e002b1') $$,
  '42501', 'This night is closed. A result in it can be corrected, and nothing else about its games.',
  'an organizer cannot send a game of a closed night back to no result'
);
select throws_ok($$ update public.games set white_id = tests.id('5') where id = tests.id('e002b1') $$,
  '42501', null, 'nor change who played it');
select throws_ok($$ update public.games set board = 7 where id = tests.id('e002b1') $$,
  '42501', null, 'nor its board');
select throws_ok($$ update public.games set kind = 'casual' where id = tests.id('e002b1') $$,
  '42501', null, 'nor its kind');
select throws_ok($$ update public.games set round_id = tests.id('e003f1'), board = 5 where id = tests.id('e002b1') $$,
  '42501', null, 'nor move it out of the closed night');
select throws_ok($$ update public.games set round_id = tests.id('e002f1'), board = 5 where id = tests.id('e003b1') $$,
  '42501', null, 'nor move a game into it');
select throws_ok(
  $$ insert into public.rounds (event_id, number) values (tests.id('e002'), 2) $$,
  '42501', 'This night is closed. Only an admin can add, change or remove its rounds.',
  'nor add a round to it'
);
select throws_ok($$ update public.rounds set number = 3 where id = tests.id('e002f1') $$,
  '42501', null, 'nor change its round');
select throws_ok($$ delete from public.rounds where event_id = tests.id('e002') $$,
  '42501', null, 'nor delete its rounds, games and all');
select tests.logout();
select results_eq(
  $$ select g.id, g.board, g.white_id from public.games g where g.round_id = tests.id('e002f1') order by g.board $$,
  $$ values (tests.id('e002b1'), 1::smallint, tests.id('1')), (tests.id('e002b2'), 2::smallint, tests.id('3')) $$,
  'the closed night has the same two games on the same boards'
);
select is((select count(*)::integer from public.rounds where event_id = tests.id('e002')), 1, 'and one round');

-- On a night that is still open, nothing changes for the organizer.
select tests.login_as(tests.id('11'));
select lives_ok(
  $$ insert into public.games (id, round_id, board, white_id, black_id)
     values (tests.id('e003b2'), tests.id('e003f1'), 2, tests.id('1'), tests.id('2')) $$,
  'an organizer adds a game to an open night'
);
select lives_ok($$ update public.games set board = 3 where id = tests.id('e003b2') $$, 'moves it to another board');
select lives_ok($$ delete from public.games where id = tests.id('e003b2') $$, 'and removes it');
select lives_ok($$ insert into public.rounds (id, event_id, number) values (tests.id('e003f2'), tests.id('e003'), 2) $$,
  'adds a round to an open night');
select lives_ok($$ delete from public.rounds where id = tests.id('e003f2') $$, 'and deletes it');
select tests.logout();

-- The admin's paths: an admin adds and removes games in a closed night, and the
-- night's table is then worked out again, which is what recompute-standings writes through.
select tests.login_as(tests.id('21'));
select lives_ok(
  $$ insert into public.games (id, round_id, board, white_id, black_id, result, result_status)
     values (tests.id('e002b3'), tests.id('e002f1'), 3, tests.id('5'), tests.id('6'), '0-1', 'final') $$,
  'an admin adds a game to a closed night'
);
select lives_ok($$ delete from public.games where id = tests.id('e002b2') $$, 'and removes one');
select lives_ok($$ update public.games set result = '1/2-1/2' where id = tests.id('e002b1') $$, 'and corrects one');
select tests.logout();
select ok(tests.equals_a_replay(), 'the ratings follow the admin''s changes by themselves');
select tests.login_service_role();
select is(
  public.rewrite_night_results(
    tests.id('e002'),
    jsonb_build_array(
      jsonb_build_object('user_id', tests.id('6'), 'place', 1, 'games_played', 1, 'game_points', 1, 'season_points', 10, 'wins', 1, 'draws', 0, 'losses', 0, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0),
      jsonb_build_object('user_id', tests.id('1'), 'place', 2, 'games_played', 1, 'game_points', 0.5, 'season_points', 6, 'wins', 0, 'draws', 1, 'losses', 0, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0),
      jsonb_build_object('user_id', tests.id('2'), 'place', 2, 'games_played', 1, 'game_points', 0.5, 'season_points', 6, 'wins', 0, 'draws', 1, 'losses', 0, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0),
      jsonb_build_object('user_id', tests.id('5'), 'place', 4, 'games_played', 1, 'game_points', 0, 'season_points', 2, 'wins', 0, 'draws', 0, 'losses', 1, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0)),
    (select jsonb_agg(jsonb_build_array(g.id, g.result)) from public.games g where g.round_id = tests.id('e002f1')),
    tests.id('21')
  ) ->> 'changed',
  'true',
  'and the night''s table is written again for the night as the admin left it'
);
select tests.logout();
select results_eq(
  $$ select user_id, place from public.event_results where event_id = tests.id('e002') order by place, user_id $$,
  $$ select * from (values (tests.id('6'), 1::smallint), (tests.id('1'), 2::smallint), (tests.id('2'), 2::smallint), (tests.id('5'), 4::smallint)) v(u, p) order by p, u $$,
  'with the added game in it and the removed one out'
);

-- The database owner, in the SQL editor, is the club's own side too.
select lives_ok($$ delete from public.games where id = tests.id('e002b3') $$, 'the owner removes a game of a closed night');

-- ================================================================== A rated night keeps its start
-- Two open nights a day apart, each with a final rated game for Ada, so their order decides her
-- rating; and a third with only a bye and a game not yet played.
select tests.night('e004', 5);
insert into public.rounds (id, event_id, number) values (tests.id('e004f1'), tests.id('e004'), 1);
select tests.game('e004b1', 'e004f1', 1, '1', '3', '1-0');
select tests.night('e005', 6);
insert into public.rounds (id, event_id, number) values (tests.id('e005f1'), tests.id('e005'), 1);
select tests.game('e005b1', 'e005f1', 1, '4', '1', '1-0');
select tests.night('e006', 7);
insert into public.rounds (id, event_id, number) values (tests.id('e006f1'), tests.id('e006'), 1);
select tests.game('e006b1', 'e006f1', 1, '5', '0', '+/-');
select tests.game('e006b2', 'e006f1', 2, '6', '2', '');
create temporary table e004_start on commit drop as select starts_at from public.events where id = tests.id('e004');
select ok((select starts_at <> date_trunc('minute', starts_at) from e004_start), 'the night starts 17.5 seconds past a minute');

select tests.login_as(tests.id('11'));
select throws_ok(
  $$ update public.events set starts_at = starts_at + interval '2 days' where id = tests.id('e004') $$,
  '42501', 'This night has rated results, so when it starts can''t change.',
  'an organizer cannot move the start of a night with a final rated game'
);
select lives_ok($$ update public.events set name = 'Night e004, renamed' where id = tests.id('e004') $$,
  'an organizer still renames it');
select lives_ok(
  $$ update public.events set name = 'Night e004, as the form saves it', starts_at = date_trunc('minute', starts_at),
            checkin_opens_at = date_trunc('minute', checkin_opens_at) where id = tests.id('e004') $$,
  'and saves it as the night form does, with the start''s seconds dropped'
);
select lives_ok($$ update public.events set starts_at = starts_at + interval '1 hour', checkin_closes_at = checkin_closes_at + interval '1 hour' where id = tests.id('e006') $$,
  'an organizer moves a night that has only a bye and a game not yet played');
select tests.logout();
select is((select starts_at from public.events where id = tests.id('e004')), (select starts_at from e004_start),
  'the form''s save kept the start as it was');

-- The admin moves the first night after the second: one replay, at once, and Ada's history now has
-- the second night's game first.
select tests.mark();
select tests.login_as(tests.id('21'));
select lives_ok($$ update public.events set starts_at = starts_at + interval '2 days' where id = tests.id('e004') $$,
  'an admin moves the start of a night with a final rated game');
select tests.logout();
select is(tests.rows_since_mark(), tests.one_replay(), 'and the ratings are replayed once, at once');
select ok(
  (select a.rating_after = b.rating_before
     from public.rating_history a, public.rating_history b
    where a.game_id = tests.id('e005b1') and a.user_id = tests.id('1')
      and b.game_id = tests.id('e004b1') and b.user_id = tests.id('1')),
  'in the new order: Ada''s game of the moved night starts from where the other night left her'
);
select ok(tests.equals_a_replay(), 'the ratings equal a full replay');

select tests.mark();
select tests.login_as(tests.id('21'));
select lives_ok($$ update public.events set name = 'Night e004, renamed again' where id = tests.id('e004') $$,
  'an admin renames it');
select tests.logout();
select is(tests.rows_since_mark(), 0::bigint, 'which replays nothing');

-- The owner moves both nights in one statement: one replay.
select tests.mark();
update public.events set starts_at = starts_at - interval '10 days' where id in (tests.id('e004'), tests.id('e005'));
select is(tests.rows_since_mark(), tests.one_replay(), 'the owner moves two nights in one statement: one replay');
select ok(tests.equals_a_replay(), 'and the ratings equal a full replay');

-- ==================================================== A name, a dispute and a note show something
select results_eq(
  $$ select t, public.has_visible_text(t) from (values
       (''), (' '), (E'\t\n \r'), (U&'\200B\200B\200B'), (U&'\00A0'), (U&'\3000'), (U&'\FEFF'), (U&'\202E'),
       (U&'\3164\3164'), (U&'\115F\1160'), (U&'\2800'), (U&'\FE0F'), (U&'\+0E0041'), (U&'\00AD'), (U&'\200D\2060'),
       ('Ada'), (U&'Jos\00E9'), (U&'\674E\5C0F\9F8D'), (U&'\05D0\05D1\05D9'), (U&'Zo\00EB'), ('D''Arcy'), (U&'\265E'),
       (U&'\+01F600'), (U&'Nasr\200Cin'), (U&'a\0301'), ('7'), ('.'), (U&' \200BA\200B ')) v(t) $$,
  $$ values
       ('', false), (' ', false), (E'\t\n \r', false), (U&'\200B\200B\200B', false), (U&'\00A0', false), (U&'\3000', false),
       (U&'\FEFF', false), (U&'\202E', false), (U&'\3164\3164', false), (U&'\115F\1160', false), (U&'\2800', false),
       (U&'\FE0F', false), (U&'\+0E0041', false), (U&'\00AD', false), (U&'\200D\2060', false),
       ('Ada', true), (U&'Jos\00E9', true), (U&'\674E\5C0F\9F8D', true), (U&'\05D0\05D1\05D9', true), (U&'Zo\00EB', true),
       ('D''Arcy', true), (U&'\265E', true), (U&'\+01F600', true), (U&'Nasr\200Cin', true), (U&'a\0301', true),
       ('7', true), ('.', true), (U&' \200BA\200B ', true) $$,
  'spaces, controls, zero-width and other invisible characters show nothing; letters of any script, symbols, emoji and marks do'
);
select is(
  (select array_agg(conname::text order by conname) from pg_constraint
    where conname in ('profiles_display_name_visible', 'result_flags_reason_visible', 'no_show_claims_note_visible') and convalidated),
  array['no_show_claims_note_visible', 'profiles_display_name_visible', 'result_flags_reason_visible'],
  'the three constraints hold for every row already in the database'
);

select tests.login_as(tests.id('1'));
select throws_ok($$ update public.profiles set display_name = U&'\200B\200B\200B' where id = tests.id('1') $$,
  '23514', null, 'a player cannot be named three zero-width spaces');
select throws_ok($$ update public.profiles set display_name = U&'\3164\3164' where id = tests.id('1') $$,
  '23514', null, 'nor two Hangul fillers');
select throws_ok($$ update public.profiles set display_name = U&'\00A0\00A0' where id = tests.id('1') $$,
  '23514', null, 'nor no-break spaces, which the length check counts');
select lives_ok($$ update public.profiles set display_name = U&'Ad\00E1 Thirtysix' where id = tests.id('1') $$,
  'an accented name is a name');
select lives_ok($$ update public.profiles set display_name = U&'\674E Thirtysix' where id = tests.id('1') $$,
  'so is one in another script');
select lives_ok($$ update public.profiles set display_name = 'Ada Thirtysix' where id = tests.id('1') $$,
  'and the one she had');
select tests.logout();

-- A new account whose sign-in brings a name that shows nothing gets the made-up name, as an account
-- with no name does, rather than failing to sign in.
select lives_ok($$ select tests.create_user(tests.id('7'), U&'\200B\200B') $$, 'an account arriving with an invisible name is made');
select is((select display_name from public.profiles where id = tests.id('7')), 'Player ' || left(tests.id('7')::text, 8),
  'with the made-up name, so the profile screen asks for a real one');

-- A dispute and a no-show claim on an open night: Ben reports, Ada disputes.
select tests.night('e007', 8);
insert into public.rounds (id, event_id, number) values (tests.id('e007f1'), tests.id('e007'), 1);
select tests.game('e007b1', 'e007f1', 1, '1', '2', '');
select tests.game('e007b2', 'e007f1', 2, '3', '4', '');
select tests.game('e007b3', 'e007f1', 3, '5', '6', '');
select tests.login_as(tests.id('2'));
insert into public.result_submissions (game_id, submitted_by, result) values (tests.id('e007b1'), tests.id('2'), '0-1');
select tests.login_as(tests.id('1'));
select throws_ok(
  $$ insert into public.result_flags (game_id, flagged_by, reason) values (tests.id('e007b1'), tests.id('1'), E'   \t\n ') $$,
  '23514', null, 'a dispute that says nothing but tabs and newlines is refused'
);
select lives_ok(
  $$ insert into public.result_flags (game_id, flagged_by, reason) values (tests.id('e007b1'), tests.id('1'), 'White won (1-0).') $$,
  'a dispute as the app writes it is taken'
);
select tests.paired_a_while_ago();
select tests.login_as(tests.id('3'));
select throws_ok(
  $$ insert into public.no_show_claims (game_id, claimed_by, absent_user_id, note) values (tests.id('e007b2'), tests.id('3'), tests.id('4'), E'\n\t') $$,
  '23514', null, 'a no-show note that says nothing is refused'
);
select lives_ok(
  $$ insert into public.no_show_claims (game_id, claimed_by, absent_user_id) values (tests.id('e007b2'), tests.id('3'), tests.id('4')) $$,
  'a claim with no note, as the app makes it, is taken'
);
select tests.login_as(tests.id('5'));
select lives_ok(
  $$ insert into public.no_show_claims (game_id, claimed_by, absent_user_id, note) values (tests.id('e007b3'), tests.id('5'), tests.id('6'), 'Never sat down.') $$,
  'and so is one with a note'
);
select tests.logout();

-- One member to a name.
select tests.login_as(tests.id('1'));
select throws_ok($$ update public.profiles set display_name = 'Ben Thirtysix' where id = tests.id('1') $$,
  '23505', 'Someone else here already goes by that name.', 'a player cannot take a name another member goes by');
select throws_ok($$ update public.profiles set display_name = 'BEN thirtysix' where id = tests.id('1') $$,
  '23505', null, 'whatever the capitals');
select lives_ok($$ update public.profiles set display_name = 'ADA THIRTYSIX' where id = tests.id('1') $$,
  'a player changes the capitals of her own name');
select tests.logout();

-- An account nobody has saved yet holds no name; a removed player's placeholder holds none either.
select tests.create_user(tests.id('8'), 'Gus Thirtysix');
-- Its owner has agreed to the rules and terms, which a first save needs.
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id = tests.id('8');
insert into public.profiles (id, display_name, removed_at, confirmed_at)
values (tests.id('9'), 'Former player Thirtysix', now(), now());
select tests.login_as(tests.id('1'));
select lives_ok($$ update public.profiles set display_name = 'Gus Thirtysix' where id = tests.id('1') $$,
  'a player takes the name of an account nobody has saved');
select lives_ok($$ update public.profiles set display_name = 'Former player Thirtysix' where id = tests.id('1') $$,
  'and the name of a removed player''s placeholder');
select lives_ok($$ update public.profiles set display_name = 'Ada Thirtysix' where id = tests.id('1') $$,
  'and goes back to her own');
-- That account's first save, on a name a member has taken since, is where it is refused.
select tests.login_as(tests.id('8'));
select lives_ok($$ update public.profiles set display_name = 'Gus Thirtysix' where id = tests.id('8') $$,
  'the account''s owner saves the name');
select tests.login_as(tests.id('2'));
select throws_ok($$ update public.profiles set display_name = 'gus thirtysix' where id = tests.id('2') $$,
  '23505', null, 'and from then on it is a member''s name');
select tests.logout();
select tests.create_user(tests.id('10'), 'Ben Thirtysix');
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id = tests.id('10');
select tests.login_as(tests.id('10'));
select throws_ok($$ update public.profiles set external_rating = null, external_rating_source = null where id = tests.id('10') $$,
  '23505', null, 'an account cannot become a member on a name another member has, by saving it unchanged');
select tests.login_as(tests.id('11'));
select throws_ok($$ update public.profiles set display_name = 'Ben Thirtysix' where id = tests.id('4') $$,
  '23505', null, 'nor can an organizer rename someone onto it');
select tests.logout();

-- A pair that is already there, as a database from before this rule may hold: it stays until an
-- organizer renames one, and neither of them is stopped from saving their own profile.
alter table public.profiles disable trigger profiles_one_member_to_a_name;
update public.profiles set display_name = 'Sam Thirtysix' where id in (tests.id('5'), tests.id('6'));
alter table public.profiles enable trigger profiles_one_member_to_a_name;
select tests.login_as(tests.id('5'));
select lives_ok($$ update public.profiles set display_name = 'Sam Thirtysix', external_rating = 1500, external_rating_source = 'uscf' where id = tests.id('5') $$,
  'a member already sharing a name still saves their profile');
select tests.login_as(tests.id('11'));
select lives_ok($$ update public.profiles set display_name = 'Sam R Thirtysix' where id = tests.id('6') $$,
  'and an organizer renames the other');
select tests.logout();
select ok(
  -- The name's key, which was once lower() of the name.
  (select prosrc ~ 'pg_advisory_xact_lock\(1718838116, hashtext\(public\.name_key\(new\.display_name\)\)\)' from pg_proc
    where oid = 'public.profiles_one_member_to_a_name()'::regprocedure),
  'two saves of one name at once wait for each other on the name''s own lock (tried through the API in functions/tests)'
);

-- ========================================================== The database says when a row was made
create temporary table ada_created on commit drop as select created_at from public.profiles where id = tests.id('1');
select tests.login_as(tests.id('1'));
select lives_ok($$ update public.profiles set created_at = '2020-01-01' where id = tests.id('1') $$,
  'a player''s update that sends created_at is taken');
select lives_ok(
  $$ insert into public.event_checkins (event_id, user_id, checked_in_at) values (tests.id('e007'), tests.id('1'), '2020-01-01') $$,
  'a player checks in, sending a check-in time from 2020'
);
select lives_ok(
  $$ insert into public.event_signups (event_id, user_id, created_at) values (tests.id('e007'), tests.id('1'), '2020-01-01') $$,
  'a player signs up, sending a time from 2020'
);
select tests.login_as(tests.id('11'));
select lives_ok(
  $$ insert into public.event_checkins (event_id, user_id, checked_in_at) values (tests.id('e007'), tests.id('2'), '2020-01-01') $$,
  'an organizer checks someone in, sending a time'
);
select tests.logout();
select is((select created_at from public.profiles where id = tests.id('1')), (select created_at from ada_created),
  'the profile''s created_at stays as it was');
select is((select checked_in_at from public.event_checkins where event_id = tests.id('e007') and user_id = tests.id('1')), now(),
  'the player is checked in now');
-- A sign-up's time is the moment the waitlist served it, later in
-- this transaction than now(): the database's time either way, never the one sent.
select ok((select created_at >= now() and created_at <= clock_timestamp() from public.event_signups
            where event_id = tests.id('e007') and user_id = tests.id('1')),
  'and signed up at the database''s time, not the one sent');
select is((select checked_in_at from public.event_checkins where event_id = tests.id('e007') and user_id = tests.id('2')), now(),
  'and the organizer''s check-in is at the database''s time too');
-- A player whose profile is missing makes their own (their policy); its time is the database's.
delete from public.profiles where id = tests.id('7');
select tests.login_as(tests.id('7'));
select lives_ok(
  $$ insert into public.profiles (id, display_name, created_at, updated_at) values (tests.id('7'), 'Hal Thirtysix', '2020-01-01', '2020-01-01') $$,
  'a player makes their own missing profile, sending times from 2020'
);
select tests.logout();
select ok((select created_at = now() and updated_at = now() from public.profiles where id = tests.id('7')),
  'and it was made now');
-- The owner and the service role (the seed, fixtures, a restore) may still say when.
insert into public.event_checkins (event_id, user_id, checked_in_at) values (tests.id('e007'), tests.id('3'), '2020-01-01');
select is((select checked_in_at from public.event_checkins where event_id = tests.id('e007') and user_id = tests.id('3')), '2020-01-01'::timestamptz,
  'the database owner can still give a check-in time');

-- ======================================================================================== The pieces
select is(
  (select array_agg(t.tgname::text order by t.tgname) from pg_trigger t
    where not t.tgisinternal and t.tgname in (
      'events_no_draft_once_paired', 'events_only_admins_delete_a_paired_night', 'games_in_a_closed_night_take_corrections_only',
      'rounds_of_a_closed_night_stay_as_they_are', 'events_start_fixed_once_rated', 'events_replay_after_a_moved_start',
      'profiles_new_name_shows_something', 'profiles_one_member_to_a_name', 'profiles_times_are_the_databases',
      'event_checkins_time_is_the_databases', 'event_signups_time_is_the_databases') and t.tgenabled = 'O'),
  array['event_checkins_time_is_the_databases', 'event_signups_time_is_the_databases', 'events_no_draft_once_paired',
        'events_only_admins_delete_a_paired_night', 'events_replay_after_a_moved_start', 'events_start_fixed_once_rated',
        'games_in_a_closed_night_take_corrections_only', 'profiles_new_name_shows_something', 'profiles_one_member_to_a_name',
        'profiles_times_are_the_databases', 'rounds_of_a_closed_night_stay_as_they_are'],
  'the eleven triggers are there and switched on'
);
select is(
  (select count(*)::integer from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('events_no_draft_once_paired', 'events_only_admins_delete_a_paired_night',
        'games_in_a_closed_night_take_corrections_only', 'rounds_of_a_closed_night_stay_as_they_are',
        'events_start_fixed_once_rated', 'events_replay_after_a_moved_start', 'profiles_new_name_shows_something',
        'profiles_one_member_to_a_name', 'profiles_times_are_the_databases', 'attendance_times_are_the_databases')
      and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))),
  0,
  'no API role can call a trigger function behind them'
);
select ok(
  has_function_privilege('authenticated', 'public.has_visible_text(text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.has_visible_text(text)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.night_has_a_rated_result(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.night_has_a_rated_result(uuid)', 'EXECUTE'),
  'the two helpers are for signed-in members, whose writes run them, and not for an anonymous visitor'
);
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p
    where p.proname in ('events_no_draft_once_paired', 'events_only_admins_delete_a_paired_night',
        'games_in_a_closed_night_take_corrections_only', 'rounds_of_a_closed_night_stay_as_they_are',
        'events_start_fixed_once_rated', 'profiles_times_are_the_databases', 'attendance_times_are_the_databases')
      and p.prosecdef),
  null::text[],
  'the triggers that look at who is asking run as the caller, so current_user is the API''s role'
);

select * from finish();
rollback;
