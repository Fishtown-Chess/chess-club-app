-- A replay that starts where the change is gives the very numbers a full rebuild does.
--
-- Sixteen nights for twelve players, with weeks and months between some of them so the deviation
-- grows while players stay away, two nights that start at the same moment, byes, forfeits, casual
-- and tiebreak games. Then named changes (a result corrected tonight and a year back, a forfeit made
-- a played game and back, a game settled out of order by a pairing, a game, a round, a night and two
-- nights deleted, a player removed, a game moved to another round, a round renumbered and one moved
-- to another night, a history broken by hand) and a
-- run of random ones. After each, every row of ratings and rating_history in the database, every
-- column but ids and times, is compared with a full rebuild from nothing, and regularly with the
-- replay exactly as it was before that migration: every rated game applied with apply_game_rating(),
-- one after another. Those are run and undone, so the next change starts from what the fast path
-- left, never from a rebuild.
--
-- The database may hold other people's games. The file starts by rebuilding every rating once, so
-- what it compares is all of it; this file's nights come after everyone else's.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- Ids for this file's rows: tests.id('a001') is 33000000-0000-4000-8000-00000000a001.
create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('33000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
create or replace function tests.player(p integer) returns uuid language sql immutable as $$
  select tests.id(lpad(to_hex(p), 2, '0'));
$$;
create or replace function tests.night(n integer) returns uuid language sql immutable as $$
  select tests.id('a' || lpad(to_hex(n), 3, '0'));
$$;
create or replace function tests.round(n integer, r integer) returns uuid language sql immutable as $$
  select tests.id('b' || lpad(to_hex(n), 3, '0') || to_hex(r));
$$;
create or replace function tests.game(n integer, r integer, k integer) returns uuid language sql immutable as $$
  select tests.id('c' || lpad(to_hex(n), 3, '0') || to_hex(r) || lpad(to_hex(k), 2, '0'));
$$;
create table tests.counter (n integer not null);
insert into tests.counter values (0);
create or replace function tests.new_game_id() returns uuid language sql as $$
  update tests.counter set n = n + 1 where true returning tests.id('d' || lpad(to_hex(n), 5, '0'));
$$;

-- What the comparisons read: every column of ratings but updated_at, every column of rating_history
-- but id and created_at, in the whole database.
create table tests.live_ratings (
  user_id uuid, rating integer, initial_rating integer, games_played integer, established_at timestamptz,
  rating_exact double precision, deviation double precision, volatility double precision,
  initial_deviation double precision, last_rated_at timestamptz
);
create table tests.live_history (
  user_id uuid, game_id uuid, rating_before integer, rating_after integer, deviation_before double precision,
  deviation_after double precision, rating_exact_after double precision, volatility_after double precision,
  games_played_after integer
);
create or replace function tests.ratings_now()
returns setof tests.live_ratings language sql as $$
  select user_id, rating, initial_rating, games_played, established_at, rating_exact, deviation, volatility,
         initial_deviation, last_rated_at
    from public.ratings;
$$;
create or replace function tests.history_now()
returns setof tests.live_history language sql as $$
  select user_id, game_id, rating_before, rating_after, deviation_before, deviation_after, rating_exact_after,
         volatility_after, games_played_after
    from public.rating_history;
$$;

-- The replay exactly as it first was: every
-- rating back to its start, then every rated game through apply_game_rating(), the function that
-- counts an ordinary night's games one at a time.
create or replace function tests.reference_replay()
returns integer language plpgsql as $$
declare
  g public.games%rowtype;
  v_count integer := 0;
begin
  perform pg_advisory_xact_lock(1718838115, 1);
  delete from public.rating_history where true;
  insert into public.ratings (user_id, rating, initial_rating)
  select p.id, public.rules_initial_rating(p), public.rules_initial_rating(p) from public.profiles p
  on conflict (user_id) do nothing;
  update public.ratings
     set rating = initial_rating, rating_exact = initial_rating, deviation = initial_deviation, volatility = 0.09,
         last_rated_at = null, games_played = 0, established_at = null, updated_at = now()
   where true;
  for g in select * from public.rated_games_in_order() loop
    perform public.apply_game_rating(g);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- Runs p_replay, compares, and undoes it. Answers '' when ratings and history are the same, column
-- by column, as they were before it ran, and otherwise what differs.
create or replace function tests.differences(p_replay text)
returns text language plpgsql as $$
declare
  v_out text;
begin
  delete from tests.live_ratings where true;
  insert into tests.live_ratings select * from tests.ratings_now();
  delete from tests.live_history where true;
  insert into tests.live_history select * from tests.history_now();
  begin
    execute p_replay;
    select concat_ws('; ',
      (select count(*) || ' ratings rows only as they were, e.g. ' || min(d::text)
         from (select * from tests.live_ratings except all select * from tests.ratings_now()) d having count(*) > 0),
      (select count(*) || ' ratings rows only after the replay, e.g. ' || min(d::text)
         from (select * from tests.ratings_now() except all select * from tests.live_ratings) d having count(*) > 0),
      (select count(*) || ' history lines only as they were, e.g. ' || min(d::text)
         from (select * from tests.live_history except all select * from tests.history_now()) d having count(*) > 0),
      (select count(*) || ' history lines only after the replay, e.g. ' || min(d::text)
         from (select * from tests.history_now() except all select * from tests.live_history) d having count(*) > 0)
    ) into v_out;
    raise exception using errcode = 'TST01', message = 'diff:' || coalesce(v_out, '');
  exception when sqlstate 'TST01' then
    v_out := substr(sqlerrm, 6);
  end;
  return v_out;
end $$;

-- What the fast path relies on, and a value comparison cannot see: in each player's history, ids in
-- the order of their games, and each line counting one more game than the one before.
create or replace function tests.hangs_together()
returns text language sql as $$
  select concat_ws('; ',
    (select count(*) || ' lines out of the order of the games'
       from (
         select row_number() over (partition by h.user_id order by h.id) as by_id,
                row_number() over (partition by h.user_id order by e.starts_at, r.number, g.board, g.id) as by_game
           from public.rating_history h
           join public.games g on g.id = h.game_id
           join public.rounds r on r.id = g.round_id
           join public.events e on e.id = r.event_id
       ) x
      where x.by_id <> x.by_game having count(*) > 0),
    (select count(*) || ' lines whose count of games is wrong'
       from (select h.games_played_after, row_number() over (partition by h.user_id order by h.id) as place
               from public.rating_history h) x
      where x.games_played_after <> x.place having count(*) > 0),
    (select count(*) || ' rated games without a line for each player'
       from public.rated_games_in_order() g
      where (select count(*) from public.rating_history h where h.game_id = g.id and h.user_id in (g.white_id, g.black_id)) <> 2
     having count(*) > 0),
    (select count(*) || ' lines for a game that counts for no rating'
       from public.rating_history h join public.games g on g.id = h.game_id
      where not public.game_counts_for_ratings(g) having count(*) > 0)
  );
$$;

-- How many lines rating_history has ever been given, and what one replay from a game on writes.
create or replace function tests.lines_written()
returns bigint language sql as $$
  select coalesce(pg_sequence_last_value(pg_get_serial_sequence('public.rating_history', 'id')::regclass), 0);
$$;
create table tests.mark (at bigint not null);
insert into tests.mark values (0);
create or replace function tests.mark() returns void language sql as $$
  update tests.mark set at = tests.lines_written() where true;
$$;
create or replace function tests.since_mark() returns bigint language sql as $$
  select tests.lines_written() - at from tests.mark;
$$;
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
-- The ids of every history line of the nights before night n, to show a replay from night n on left them.
create table tests.kept (id bigint, game_id uuid, user_id uuid);
create or replace function tests.keep_lines_before(n integer) returns void language sql as $$
  delete from tests.kept where true;
  insert into tests.kept
  select h.id, h.game_id, h.user_id
    from public.rating_history h
    join public.games g on g.id = h.game_id
    join public.rounds r on r.id = g.round_id
   where r.event_id in (select tests.night(m) from generate_series(1, n - 1) m);
$$;
create or replace function tests.lines_kept() returns boolean language sql as $$
  select (select count(*) from tests.kept) > 0
     and (select count(*) from tests.kept k join public.rating_history h on h.id = k.id and h.game_id = k.game_id and h.user_id = k.user_id)
       = (select count(*) from tests.kept);
$$;

-- Everything in the database is a full rebuild before this file starts changing it.
select public.recompute_ratings();

-- Twelve players, four with an outside rating, and an admin. They come after everyone else's nights.
create table tests.players (n integer primary key, id uuid not null);
insert into tests.players select p, tests.player(p) from generate_series(1, 12) p;
select tests.create_user(id, 'Replay cost player ' || n) from tests.players order by n;
select tests.create_user(tests.id('ad'), 'Replay cost admin', 'admin');
update public.profiles p set external_rating = x.rating, external_rating_source = 'uscf'
  from (values (1, 1850), (4, 1210), (7, 905), (10, 1525)) as x(n, rating)
 where p.id = tests.player(x.n);

create table tests.clock (starts timestamptz not null);
insert into tests.clock
select date_trunc('day', greatest(now(), coalesce(max(starts_at), now()))) + interval '1 day 19 hours' from public.events;
create table tests.nights (n integer primary key, id uuid not null);

-- Each night has three rounds of whoever came (each player three times in four), paired at random,
-- with a bye for an odd room. Results lean to White; one game in eight is a forfeit, a double
-- forfeit, a tiebreak or a casual game. The last night's last round has two boards with no result
-- yet. Every game is inserted in order, so the ordinary path counts each one as it goes.
select setseed(0.33);
create or replace function tests.play_night(n integer, p_day integer, p_rounds integer)
returns void language plpgsql as $$
declare
  v_at timestamptz := (select starts from tests.clock) + make_interval(days => p_day);
  r integer;
  k integer;
  i integer;
  v_present uuid[];
  v_roll double precision;
  v_result text;
  v_kind text;
  v_pending boolean;
begin
  insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings)
  values (tests.night(n), 'Replay cost night ' || n, 'swiss', 'closed', v_at, v_at - interval '1 hour', v_at,
          jsonb_build_object('rounds', p_rounds));
  insert into tests.nights values (n, tests.night(n));
  for r in 1 .. p_rounds loop
    insert into public.rounds (id, event_id, number, status) values (tests.round(n, r), tests.night(n), r, 'complete');
    v_present := array(
      select p.id from tests.players p
       where random() < 0.75
         and exists (select 1 from public.profiles pr where pr.id = p.id and pr.removed_at is null)
       order by random());
    k := 0;
    for i in 1 .. coalesce(array_length(v_present, 1), 0) / 2 loop
      k := k + 1;
      v_roll := random();
      v_result := case when v_roll < 0.40 then '1-0' when v_roll < 0.68 then '0-1' when v_roll < 0.88 then '1/2-1/2'
                       when v_roll < 0.93 then '+/-' when v_roll < 0.97 then '-/+' else '-/-' end;
      v_roll := random();
      v_kind := case when v_roll < 0.94 then 'regular' when v_roll < 0.97 then 'casual' else 'tiebreak' end;
      v_pending := n = 16 and r = p_rounds and k <= 2;
      insert into public.games (id, round_id, board, white_id, black_id, kind, result, result_status)
      values (tests.game(n, r, k), tests.round(n, r), k, v_present[2 * i - 1], v_present[2 * i], v_kind::public.game_kind,
              case when not v_pending then v_result::public.game_result end,
              case when v_pending then 'pending' else 'final' end::public.result_status);
    end loop;
    if coalesce(array_length(v_present, 1), 0) % 2 = 1 then
      k := k + 1;
      insert into public.games (id, round_id, board, white_id, black_id, result, result_status)
      values (tests.game(n, r, k), tests.round(n, r), k, v_present[array_length(v_present, 1)], null, '+/-', 'final');
    end if;
  end loop;
end $$;

-- Weeks between nights: none, one, two missed, then four, then a gap of twelve weeks; nights 7 and 8
-- start at the very same moment, so their rounds interleave in the order games are replayed in.
select tests.play_night(n::integer, d, 3)
  from unnest(array[0, 7, 14, 28, 35, 63, 70, 70, 77, 112, 119, 126, 210, 217, 224, 231]) with ordinality as x(d, n)
 order by n;

select cmp_ok(
  (select count(*)::integer from public.rated_games_in_order() g join public.rounds r on r.id = g.round_id
    where r.event_id in (select id from tests.nights)),
  '>', 150,
  'sixteen nights of rated games'
);
select cmp_ok(
  (select count(*)::integer from public.games g join public.rounds r on r.id = g.round_id
    where r.event_id in (select id from tests.nights) and g.result_status = 'final' and not public.game_counts_for_ratings(g)),
  '>', 10,
  'with byes, forfeits, tiebreak and casual games among them'
);
select cmp_ok(
  (select count(*)::integer from public.rating_history h
    where h.user_id in (select id from tests.players)
      and h.deviation_before > (select p.deviation_after from public.rating_history p
                                 where p.user_id = h.user_id and p.id < h.id order by p.id desc limit 1) + 1),
  '>', 10,
  'and players whose deviation grew while they were away'
);
select is(tests.hangs_together(), '', 'each player''s history is in the order of their games, and counts them');
select is(tests.differences('select public.recompute_ratings()'), '', 'the ratings counted game by game equal a full rebuild');
select is(tests.differences('select tests.reference_replay()'), '', 'and the replay as it first was');

-- The functions -----------------------------------------------------------------------------------------
select ok(
  not has_function_privilege('anon', 'public.replay_ratings(boolean, timestamptz, integer, integer, uuid, uuid[])', 'execute')
  and not has_function_privilege('authenticated', 'public.replay_ratings(boolean, timestamptz, integer, integer, uuid, uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.game_counts_for_ratings(public.games)', 'execute')
  and not has_function_privilege('authenticated', 'public.game_counts_for_ratings(public.games)', 'execute'),
  'no API role can call the replay or its test of a game'
);
select is(
  (select p.prosecdef and p.proconfig @> array['search_path=""']
     from pg_proc p where p.oid = 'public.replay_ratings(boolean, timestamptz, integer, integer, uuid, uuid[])'::regprocedure),
  true,
  'the replay runs as its owner, with an empty search_path'
);
select is(
  (select pg_get_triggerdef(t.oid) from pg_trigger t where t.tgrelid = 'public.rounds'::regclass and t.tgname = 'rounds_replay_after_update'),
  'CREATE TRIGGER rounds_replay_after_update AFTER UPDATE ON public.rounds REFERENCING OLD TABLE AS old_rounds NEW TABLE AS new_rounds FOR EACH STATEMENT EXECUTE FUNCTION rounds_replay_ratings()',
  'a round renumbered or moved to another night is looked for once for each statement'
);
select ok(
  not has_function_privilege('anon', 'public.rounds_replay_ratings()', 'execute')
  and not has_function_privilege('authenticated', 'public.rounds_replay_ratings()', 'execute'),
  'and no API role can call the function behind it'
);
select is(
  (select array_agg(column_name::text || ' ' || is_nullable::text order by column_name)
     from information_schema.columns
    where table_schema = 'public' and table_name = 'rating_history'
      and column_name in ('rating_exact_after', 'volatility_after', 'games_played_after')),
  array['games_played_after NO', 'rating_exact_after NO', 'volatility_after NO'],
  'every history line carries the whole rating after its game'
);
select is_empty(
  $$ select g.id from public.games g
      where public.game_counts_for_ratings(g) <> (g.id in (select id from public.rated_games_in_order())) $$,
  'game_counts_for_ratings() picks out exactly the games rated_games_in_order() replays'
);

-- Named changes ---------------------------------------------------------------------------------------
-- Tonight's game: the last night's last rated board. Only the games from it on are written again.
create table tests.target (id uuid);
insert into tests.target
select g.id from public.rated_games_in_order() g join public.rounds r on r.id = g.round_id
 where r.event_id = tests.night(16) order by r.number desc, g.board desc limit 1;
select tests.keep_lines_before(16);
select tests.mark();
update public.games set result = case result when '1-0' then '0-1'::public.game_result else '1-0' end
 where id = (select id from tests.target);
select is(tests.since_mark(), tests.one_replay_from((select id from tests.target)), 'a correction to tonight''s game replays from that game on');
select cmp_ok(tests.since_mark(), '<', 12::bigint, 'which is a handful of lines');
select ok(tests.lines_kept(), 'and every earlier night''s lines are the very rows they were');
select is(tests.differences('select public.recompute_ratings()'), '', 'the ratings equal a full rebuild');
select is(tests.differences('select tests.reference_replay()'), '', 'and the replay as it was');

-- A game from the first night, about eight months back.
delete from tests.target where true;
insert into tests.target
select g.id from public.rated_games_in_order() g join public.rounds r on r.id = g.round_id
 where r.event_id = tests.night(1) order by r.number, g.board limit 1;
select tests.mark();
update public.games set result = '1/2-1/2' where id = (select id from tests.target);
select is(tests.since_mark(), tests.one_replay_from((select id from tests.target)), 'a correction to the first night replays from that game on');
select is(tests.differences('select public.recompute_ratings()'), '', 'the ratings equal a full rebuild');
select is(tests.hangs_together(), '', 'and each history still hangs together');

-- A forfeit made a played game, then back: it starts and stops counting.
delete from tests.target where true;
insert into tests.target
select g.id from public.games g join public.rounds r on r.id = g.round_id
 where r.event_id = tests.night(9) and g.black_id is not null order by r.number, g.board limit 1;
update public.games set result = '+/-' where id = (select id from tests.target);
select is(tests.differences('select public.recompute_ratings()'), '', 'a played game made a forfeit: equal to a full rebuild');
update public.games set result = '0-1' where id = (select id from tests.target);
select is(tests.differences('select public.recompute_ratings()'), '', 'and a forfeit made a played game: equal to a full rebuild');
update public.games set kind = 'casual' where id = (select id from tests.target);
select is(tests.differences('select public.recompute_ratings()'), '', 'a rated game made casual: equal to a full rebuild');
update public.games set kind = 'regular' where id = (select id from tests.target);
select is(tests.differences('select public.recompute_ratings()'), '', 'and made regular again: equal to a full rebuild');
update public.games set white_id = black_id, black_id = white_id where id = (select id from tests.target);
select is(tests.differences('select public.recompute_ratings()'), '', 'its colours swapped: equal to a full rebuild');

-- Out of order: night 5's first round is sent back and reported again after
-- every later night counted, and the pairing settles it in one pass (one statement for each board).
update public.games set result_status = 'pending' where round_id = tests.round(5, 1) and result_status = 'final';
update public.games set result = '1-0', result_status = 'submitted' where round_id = tests.round(5, 1) and result_status = 'pending' and black_id is not null;
select tests.keep_lines_before(5);
select tests.mark();
select cmp_ok(public.finalize_round_results(tests.round(5, 1)), '>', 1, 'a pairing settles several out-of-order games of an earlier night');
select cmp_ok(
  tests.since_mark(), '<=',
  (select count(*) from public.games g where g.round_id = tests.round(5, 1) and public.game_counts_for_ratings(g))
    * tests.one_replay_from((select g.id from public.games g where g.round_id = tests.round(5, 1) and public.game_counts_for_ratings(g) order by g.board limit 1)),
  'each replays from its own game on, never from the first night'
);
select ok(tests.lines_kept(), 'and every line of the four nights before it is the very row it was');
select is(tests.differences('select public.recompute_ratings()'), '', 'the ratings equal a full rebuild');
select is(tests.differences('select tests.reference_replay()'), '', 'and the replay as it was');

-- A bye and a forfeit move no rating: adding one to an early round, or deleting one, replays nothing.
select tests.mark();
insert into public.games (id, round_id, board, white_id, black_id, result, result_status)
select tests.new_game_id(), tests.round(2, 1), 99, p.id, null, '+/-', 'final'
  from tests.players p
 where not exists (select 1 from public.games g where g.round_id = tests.round(2, 1) and p.id in (g.white_id, g.black_id))
 order by p.n limit 1;
delete from public.games where round_id = tests.round(3, 2) and black_id is null;
update public.games set result = '-/+' where round_id = tests.round(4, 1) and result = '+/-' and black_id is not null;
select is(tests.since_mark(), 0::bigint, 'a bye added out of order, a bye deleted and a forfeit turned round write no history');
select is(tests.differences('select public.recompute_ratings()'), '', 'and the ratings equal a full rebuild');

-- A game, a round, a night, and two nights, deleted.
delete from public.games where id = (
  select g.id from public.rated_games_in_order() g join public.rounds r on r.id = g.round_id
   where r.event_id = tests.night(6) order by g.board limit 1);
select is(tests.differences('select public.recompute_ratings()'), '', 'a deleted game: equal to a full rebuild');
delete from public.rounds where id = tests.round(10, 2);
select is(tests.differences('select public.recompute_ratings()'), '', 'a deleted round: equal to a full rebuild');
select tests.keep_lines_before(11);
delete from public.events where id = tests.night(11);
select ok(tests.lines_kept(), 'deleting a night leaves every line of the nights before it as it was');
select is(tests.differences('select public.recompute_ratings()'), '', 'and the ratings equal a full rebuild');
delete from public.events where id in (tests.night(3), tests.night(12));
select is(tests.differences('select public.recompute_ratings()'), '', 'two nights deleted in one statement: equal to a full rebuild');
select is(tests.differences('select tests.reference_replay()'), '', 'and the replay as it was');
select is(tests.hangs_together(), '', 'each history still hangs together');

-- The last games two players ever play, deleted: nothing comes after, and they are left as their
-- game before it left them.
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings)
select tests.night(17), 'Replay cost night 17', 'swiss', 'closed', starts + interval '300 days', starts + interval '300 days' - interval '1 hour', starts + interval '300 days', '{"rounds": 1}'
  from tests.clock;
insert into tests.nights values (17, tests.night(17));
insert into public.rounds (id, event_id, number, status) values (tests.round(17, 1), tests.night(17), 1, 'complete');
insert into public.games (id, round_id, board, white_id, black_id, result, result_status)
values (tests.game(17, 1, 1), tests.round(17, 1), 1, tests.player(2), tests.player(5), '1-0', 'final');
select tests.mark();
delete from public.games where id = tests.game(17, 1, 1);
select is(tests.since_mark(), 0::bigint, 'deleting the last game two players ever played writes no history');
select is(tests.differences('select public.recompute_ratings()'), '', 'and both are back where their game before left them');

-- A game moved to another round, where it plays in a different place.
delete from tests.target where true;
insert into tests.target
select g.id from public.rated_games_in_order() g join public.rounds r on r.id = g.round_id
 where r.event_id = tests.night(14) order by g.board limit 1;
update public.games g
   set round_id = tests.round(2, 3),
       board = 50
 where g.id = (select id from tests.target)
   and not exists (select 1 from public.games o where o.round_id = tests.round(2, 3)
                    and (o.white_id in (g.white_id, g.black_id) or o.black_id in (g.white_id, g.black_id)));
select is(tests.differences('select public.recompute_ratings()'), '', 'a game moved to an earlier round: equal to a full rebuild');

-- A round renumbered, and a round moved to another night: its games move in the order with it.
update public.rounds set number = 5 where id = tests.round(9, 1);
select is(tests.differences('select public.recompute_ratings()'), '', 'a round renumbered after its games are final: equal to a full rebuild');
update public.rounds set event_id = tests.night(4), number = 7 where id = tests.round(13, 2);
select is(tests.differences('select public.recompute_ratings()'), '', 'a round moved to an earlier night: equal to a full rebuild');
select tests.mark();
update public.rounds set status = 'complete', completed_at = now() where event_id = tests.night(15);
select is(tests.since_mark(), 0::bigint, 'a round''s status and time changed replay nothing');

-- The time a player's first game became final is when their rating was established.
update public.games set finalized_at = finalized_at - interval '3 days'
 where id = (select h.game_id from public.rating_history h where h.user_id = tests.player(1) and h.games_played_after = 1);
select is(tests.differences('select public.recompute_ratings()'), '', 'a first game''s time moved: equal to a full rebuild');

-- Two nights that start together: a correction in the second.
update public.games set result = '0-1'
 where id = (select g.id from public.rated_games_in_order() g join public.rounds r on r.id = g.round_id
              where r.event_id = tests.night(8) order by r.number, g.board limit 1);
select is(tests.differences('select public.recompute_ratings()'), '', 'a correction in one of two nights that start together: equal to a full rebuild');

-- A player removed.
select is(
  (public.remove_player(tests.player(6), 'Replay cost player 6', tests.id('ad')) ->> 'games')::integer > 0,
  true,
  'a player who has played is removed'
);
select is(tests.differences('select public.recompute_ratings()'), '', 'and the ratings equal a full rebuild');
select is(tests.differences('select tests.reference_replay()'), '', 'and the replay as it was');

-- A history broken by hand (a line deleted from the middle) is not one to start from: the next replay
-- finds a player whose lines do not add up, and rebuilds everything.
delete from public.rating_history
 where id = (select h.id from public.rating_history h where h.user_id = tests.player(3) order by h.id limit 1 offset 3);
select tests.mark();
update public.games set result = '1/2-1/2'
 where id = (select g.id from public.rated_games_in_order() g
              where tests.player(3) in (g.white_id, g.black_id)
                and g.round_id in (select r.id from public.rounds r where r.event_id in (tests.night(15), tests.night(16)))
              limit 1);
select is(tests.since_mark(), tests.one_replay_from((select g.id from public.rated_games_in_order() g limit 1)), 'a later correction then rebuilds every rating');
select is(tests.differences('select public.recompute_ratings()'), '', 'and the ratings equal a full rebuild again');
select is(tests.hangs_together(), '', 'and the history hangs together again');

-- Random changes ------------------------------------------------------------------------------------------
-- One statement each, of the kinds an organizer, an admin or the pairing makes, on random games of
-- this file's nights. A change the database refuses (a board taken, a check) changes nothing and is
-- counted; anything else that fails stops the file.
create table tests.refused (n integer not null);
insert into tests.refused values (0);
create table tests.done (kind text, n integer not null default 0);

-- A random one of the ids p_sql selects, the same one on every run of a fresh database.
create or replace function tests.pick(p_sql text)
returns uuid language plpgsql as $$
declare
  v_count integer;
  v_id uuid;
begin
  execute format('select count(*) from (%s) x', p_sql) into v_count;
  if v_count = 0 then
    return null;
  end if;
  execute format('select id from (%s) x order by id offset %s limit 1', p_sql, floor(random() * v_count)::integer) into v_id;
  return v_id;
end $$;

create or replace function tests.random_change()
returns text language plpgsql as $$
declare
  c_games constant text := 'select g.id from public.games g join public.rounds r on r.id = g.round_id where r.event_id in (select id from tests.nights)';
  v_roll double precision := random();
  v_kind text;
  v_game uuid;
  v_other uuid;
  v_round uuid;
  v_player uuid;
  v_sql text;
  v_result text := (array['1-0', '0-1', '1/2-1/2', '1-0', '0-1', '+/-', '-/+', '-/-'])[1 + floor(random() * 8)::integer];
begin
  if v_roll < 0.22 then
    v_kind := 'a result corrected';
    v_game := tests.pick(c_games || ' and g.result_status = ''final'' and g.black_id is not null');
    v_sql := format('update public.games set result = %L where id = %L', v_result, v_game);
  elsif v_roll < 0.29 then
    v_kind := 'a final game sent back';
    v_game := tests.pick(c_games || ' and g.result_status = ''final''');
    v_sql := format('update public.games set result_status = ''pending'' where id = %L', v_game);
  elsif v_roll < 0.39 then
    v_kind := 'a game settled';
    v_game := tests.pick(c_games || ' and g.result_status <> ''final'' and g.black_id is not null');
    v_sql := format('update public.games set result = %L, result_status = ''final'' where id = %L', v_result, v_game);
  elsif v_roll < 0.43 then
    v_kind := 'a round reported and settled by the pairing';
    v_round := tests.pick('select g.round_id as id from public.games g join public.rounds r on r.id = g.round_id where r.event_id in (select id from tests.nights) and g.result_status = ''pending'' and g.black_id is not null');
    if v_round is not null then
      execute format('update public.games set result = %L, result_status = ''submitted'' where round_id = %L and result_status = ''pending'' and black_id is not null', v_result, v_round);
    end if;
    v_sql := format('select public.finalize_round_results(%L)', v_round);
  elsif v_roll < 0.49 then
    v_kind := 'a game deleted';
    v_game := tests.pick(c_games);
    v_sql := format('delete from public.games where id = %L', v_game);
  elsif v_roll < 0.52 then
    v_kind := 'a round deleted';
    v_round := tests.pick('select r.id from public.rounds r where r.event_id in (select id from tests.nights)');
    v_sql := format('delete from public.rounds where id = %L', v_round);
  elsif v_roll < 0.545 then
    v_kind := 'a night deleted';
    if (select count(*) from tests.done where kind = v_kind) < 2 then
      v_game := tests.pick('select id from tests.nights where exists (select 1 from public.events e where e.id = tests.nights.id)');
    end if;
    v_sql := format('delete from public.events where id = %L', v_game);
  elsif v_roll < 0.57 then
    v_kind := 'a player removed';
    if (select count(*) from tests.done where kind = v_kind) < 2 then
      v_player := tests.pick('select p.id from tests.players p join public.profiles pr on pr.id = p.id where pr.removed_at is null');
    end if;
    v_sql := format('select public.remove_player(%L, (select display_name from public.profiles where id = %L), %L)', v_player, v_player, tests.id('ad'));
  elsif v_roll < 0.63 then
    v_kind := 'a game''s kind changed';
    v_game := tests.pick(c_games || ' and g.black_id is not null');
    v_sql := format('update public.games set kind = %L where id = %L',
                    (array['regular', 'regular', 'casual', 'tiebreak'])[1 + floor(random() * 4)::integer], v_game);
  elsif v_roll < 0.68 then
    v_kind := 'colours swapped';
    v_game := tests.pick(c_games || ' and g.black_id is not null');
    v_sql := format('update public.games set white_id = black_id, black_id = white_id where id = %L', v_game);
  elsif v_roll < 0.74 then
    v_kind := 'a player replaced';
    v_game := tests.pick(c_games || ' and g.black_id is not null');
    v_player := tests.pick(format(
      'select p.id from tests.players p join public.profiles pr on pr.id = p.id where pr.removed_at is null
          and not exists (select 1 from public.games o where o.round_id = (select round_id from public.games where id = %L)
                           and p.id in (o.white_id, o.black_id))', v_game));
    v_sql := format('update public.games set %s = %L where id = %L', (array['white_id', 'black_id'])[1 + floor(random() * 2)::integer], v_player, v_game);
  elsif v_roll < 0.78 then
    v_kind := 'the time a game became final moved';
    v_game := tests.pick(c_games || ' and g.result_status = ''final''');
    v_sql := format('update public.games set finalized_at = finalized_at - interval ''%s hours'' where id = %L', 1 + floor(random() * 100)::integer, v_game);
  elsif v_roll < 0.82 then
    v_kind := 'a game moved to another round';
    v_game := tests.pick(c_games || ' and g.result_status = ''final'' and g.black_id is not null');
    v_round := tests.pick(format(
      'select r.id from public.rounds r where r.event_id in (select id from tests.nights)
          and not exists (select 1 from public.games o join public.games m on m.id = %L
                           where o.round_id = r.id and (o.white_id in (m.white_id, m.black_id) or o.black_id in (m.white_id, m.black_id)))', v_game));
    v_sql := format('update public.games set round_id = %L, board = (select coalesce(max(board), 0) + 1 from public.games where round_id = %L) where id = %L', v_round, v_round, v_game);
  elsif v_roll < 0.88 then
    v_kind := 'a whole round corrected in one statement';
    v_round := tests.pick('select r.id from public.rounds r where r.event_id in (select id from tests.nights)');
    v_sql := format(
      'update public.games set result = case result when ''1-0'' then ''0-1'' when ''0-1'' then ''1/2-1/2'' when ''1/2-1/2'' then ''1-0'' else result end::public.game_result
        where round_id = %L and result_status = ''final''', v_round);
  elsif v_roll < 0.92 then
    v_kind := 'a round renumbered';
    v_round := tests.pick('select r.id from public.rounds r where r.event_id in (select id from tests.nights)');
    v_sql := format('update public.rounds set number = (select max(o.number) + 1 from public.rounds o where o.event_id = (select event_id from public.rounds where id = %L)) where id = %L', v_round, v_round);
  else
    v_kind := 'a game added to a round';
    v_round := tests.pick('select r.id from public.rounds r where r.event_id in (select id from tests.nights)');
    v_player := tests.pick(format(
      'select p.id from tests.players p join public.profiles pr on pr.id = p.id where pr.removed_at is null
          and not exists (select 1 from public.games o where o.round_id = %L and p.id in (o.white_id, o.black_id))', v_round));
    v_other := tests.pick(format(
      'select p.id from tests.players p join public.profiles pr on pr.id = p.id where pr.removed_at is null and p.id <> %L
          and not exists (select 1 from public.games o where o.round_id = %L and p.id in (o.white_id, o.black_id))', v_player, v_round));
    v_sql := format(
      'insert into public.games (id, round_id, board, white_id, black_id, result, result_status)
       values (%L, %L, (select coalesce(max(board), 0) + 1 from public.games where round_id = %L), %L, %L, %L, ''final'')',
      tests.new_game_id(), v_round, v_round, v_player, v_other, case when v_other is null then '+/-' else v_result end);
  end if;

  if v_sql is null
     or (v_kind in ('a result corrected', 'a final game sent back', 'a game settled', 'a game deleted', 'a game''s kind changed',
                    'colours swapped', 'the time a game became final moved', 'a night deleted') and v_game is null)
     or (v_kind = 'a player replaced' and (v_game is null or v_player is null))
     or (v_kind = 'a game moved to another round' and (v_game is null or v_round is null))
     or (v_kind in ('a round reported and settled by the pairing', 'a round deleted', 'a whole round corrected in one statement',
                    'a round renumbered')
         and v_round is null)
     or (v_kind = 'a game added to a round' and (v_round is null or v_player is null))
     or (v_kind = 'a player removed' and v_player is null) then
    return v_kind || ': nothing to change';
  end if;
  begin
    execute v_sql;
    insert into tests.done (kind) values (v_kind);
  exception when unique_violation or check_violation or foreign_key_violation or not_null_violation or sqlstate '22023' then
    update tests.refused set n = n + 1 where true;
    return v_kind || ': refused (' || sqlstate || ')';
  end;
  return v_kind || ': ' || left(regexp_replace(v_sql, '\s+', ' ', 'g'), 140);
end $$;

create or replace function tests.random_run(p_count integer)
returns setof text language plpgsql as $$
declare
  i integer;
  v_what text;
  v_diff text;
  v_order text;
begin
  for i in 1 .. p_count loop
    v_what := tests.random_change();
    v_diff := tests.differences('select public.recompute_ratings()');
    v_order := tests.hangs_together();
    return next ok(
      v_diff = '' and v_order = '',
      format('random change %s, %s: equal to a full rebuild%s', i, v_what,
             case when v_diff || v_order <> '' then ' BUT ' || concat_ws('; ', nullif(v_diff, ''), nullif(v_order, '')) else '' end)
    );
    if i % 10 = 0 then
      v_diff := tests.differences('select tests.reference_replay()');
      return next ok(v_diff = '', format('after random change %s: equal to the replay as it was%s', i,
                                         case when v_diff <> '' then ' BUT ' || v_diff else '' end));
    end if;
  end loop;
end $$;

select setseed(0.71);
select * from tests.random_run(80);

select cmp_ok(
  (select count(distinct kind)::integer from tests.done), '>=', 12,
  'the random changes were of at least twelve kinds'
);
select cmp_ok((select n from tests.refused), '<', 10, 'and the database refused few of them');
select is(tests.differences('select tests.reference_replay()'), '', 'at the end, the ratings equal the replay as it was');

select * from finish();
rollback;
