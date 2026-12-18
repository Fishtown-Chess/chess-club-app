-- Many phones at once: one writer of ratings at a time, one row of rating history per player per
-- game, and settling a round leaves a game that changed while it ran.
--
-- A test file is one session, so nothing here can happen at the same instant as something else.
-- What another phone would do while a round is being settled is done by a trigger instead, which
-- fires when the first board is settled: the settling has chosen its games by then, and has not
-- reached the next one. The real thing, two requests at once, is tried through the API in
-- supabase/functions/tests/many-phones-at-once.test.ts.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- Every game of a night and its result, as the edge function sends them.
create or replace function tests.seen(p_event uuid)
returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_array(g.id, g.result)), '[]'::jsonb)
    from public.games g join public.rounds r on r.id = g.round_id
   where r.event_id = p_event;
$$;
grant execute on function tests.seen(uuid) to service_role;

-- Whether this session holds the ratings lock.
create or replace function tests.holds_ratings_lock()
returns boolean language sql as $$
  select exists (
    select 1 from pg_locks
     where locktype = 'advisory' and pid = pg_backend_pid() and granted
       and classid = 1718838115 and objid = 1 and objsubid = 2
  );
$$;

-- Whether running p_sql takes the ratings lock. The lock is held until the transaction ends, so
-- p_sql runs in a block of its own that is then undone, which lets go of the lock and of anything
-- p_sql wrote.
create or replace function tests.takes_ratings_lock(p_sql text)
returns boolean language plpgsql as $$
declare
  v_held boolean;
begin
  begin
    execute p_sql;
    v_held := tests.holds_ratings_lock();
    raise exception 'undo' using errcode = 'TST01';
  exception when sqlstate 'TST01' then
    null;
  end;
  return v_held;
end $$;

-- What other phones do while a round is being settled: each row is run once, when its game goes
-- from reported to final.
create table tests.meanwhile (when_settled uuid not null, then_run text not null, ran boolean not null default false);
create or replace function tests.run_meanwhile()
returns trigger language plpgsql as $$
declare
  v_sql text;
begin
  if old.result_status = 'submitted' and new.result_status = 'final' then
    for v_sql in
      update tests.meanwhile set ran = true where when_settled = new.id and not ran returning then_run
    loop
      execute v_sql;
    end loop;
  end if;
  return null;
end $$;
create trigger tests_meanwhile
  after update on public.games
  for each row execute function tests.run_meanwhile();

-- Every report here is an old one, made while a report still waited for its window:
-- that is what settling a round and the schedule are for, and they stay for any still waiting when it
-- ships. So, in this transaction only, a report lands as it did then, reported and not final.
create or replace function tests.report_waits()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.games
     set result = new.result, result_status = 'submitted', result_submitted_at = new.created_at
   where id = new.game_id and result_status = 'pending';
  if not found then
    raise exception 'game % already has a result', new.game_id using errcode = '23505';
  end if;
  return null;
end $$;
alter table public.result_submissions disable trigger result_submissions_after_insert;
create trigger tests_report_waits after insert on public.result_submissions
  for each row execute function tests.report_waits();

select tests.create_user('24000000-0000-4000-8000-000000000001', 'Ada');
select tests.create_user('24000000-0000-4000-8000-000000000002', 'Ben');
select tests.create_user('24000000-0000-4000-8000-000000000003', 'Cleo');
select tests.create_user('24000000-0000-4000-8000-000000000004', 'Dev');
select tests.create_user('24000000-0000-4000-8000-000000000005', 'Eve');
select tests.create_user('24000000-0000-4000-8000-000000000006', 'Finn');
select tests.create_user('24000000-0000-4000-8000-000000000007', 'Gus');
select tests.create_user('24000000-0000-4000-8000-000000000008', 'Hana');
select tests.create_user('24000000-0000-4000-8000-000000000011', 'Org', 'organizer');

-- Three nights, each one round of four boards, every board reported by White and not yet confirmed.
-- The window is a day on the first and third, so nothing there is final because time passed.
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, result_confirm_window, settings) values
  ('24000000-0000-4000-8000-00000000e001', 'Settled by round', 'swiss', 'open', now() - interval '3 hours', now() - interval '4 hours', now() + interval '1 hour', interval '1 day', '{"rounds": 3}'),
  ('24000000-0000-4000-8000-00000000e002', 'Settled by the clock', 'swiss', 'open', now() - interval '2 hours', now() - interval '4 hours', now() + interval '1 hour', interval '3 minutes', '{"rounds": 3}'),
  ('24000000-0000-4000-8000-00000000e003', 'Paired and closed', 'swiss', 'open', now() - interval '1 hour', now() - interval '4 hours', now() + interval '1 hour', interval '1 day', '{"rounds": 3}');
insert into public.rounds (id, event_id, number, status) values
  ('24000000-0000-4000-8000-0000000000f1', '24000000-0000-4000-8000-00000000e001', 1, 'in_progress'),
  ('24000000-0000-4000-8000-0000000000f2', '24000000-0000-4000-8000-00000000e002', 1, 'in_progress'),
  ('24000000-0000-4000-8000-0000000000f3', '24000000-0000-4000-8000-00000000e003', 1, 'in_progress');
insert into public.games (id, round_id, board, white_id, black_id) values
  ('24000000-0000-4000-8000-0000000001a1', '24000000-0000-4000-8000-0000000000f1', 1, '24000000-0000-4000-8000-000000000001', '24000000-0000-4000-8000-000000000002'),
  ('24000000-0000-4000-8000-0000000001a2', '24000000-0000-4000-8000-0000000000f1', 2, '24000000-0000-4000-8000-000000000003', '24000000-0000-4000-8000-000000000004'),
  ('24000000-0000-4000-8000-0000000001a3', '24000000-0000-4000-8000-0000000000f1', 3, '24000000-0000-4000-8000-000000000005', '24000000-0000-4000-8000-000000000006'),
  ('24000000-0000-4000-8000-0000000001a4', '24000000-0000-4000-8000-0000000000f1', 4, '24000000-0000-4000-8000-000000000007', '24000000-0000-4000-8000-000000000008'),
  ('24000000-0000-4000-8000-0000000002a1', '24000000-0000-4000-8000-0000000000f2', 1, '24000000-0000-4000-8000-000000000001', '24000000-0000-4000-8000-000000000003'),
  ('24000000-0000-4000-8000-0000000002a2', '24000000-0000-4000-8000-0000000000f2', 2, '24000000-0000-4000-8000-000000000002', '24000000-0000-4000-8000-000000000004'),
  ('24000000-0000-4000-8000-0000000002a3', '24000000-0000-4000-8000-0000000000f2', 3, '24000000-0000-4000-8000-000000000005', '24000000-0000-4000-8000-000000000007'),
  ('24000000-0000-4000-8000-0000000002a4', '24000000-0000-4000-8000-0000000000f2', 4, '24000000-0000-4000-8000-000000000006', '24000000-0000-4000-8000-000000000008'),
  ('24000000-0000-4000-8000-0000000003a1', '24000000-0000-4000-8000-0000000000f3', 1, '24000000-0000-4000-8000-000000000001', '24000000-0000-4000-8000-000000000004'),
  ('24000000-0000-4000-8000-0000000003a2', '24000000-0000-4000-8000-0000000000f3', 2, '24000000-0000-4000-8000-000000000002', '24000000-0000-4000-8000-000000000003');
insert into public.result_submissions (game_id, submitted_by, result)
select g.id, g.white_id, '1-0' from public.games g where g.id::text like '24000000%';
-- The second night's reports are an hour old, well past its three minutes.
update public.games set result_submitted_at = now() - interval '1 hour' where round_id = '24000000-0000-4000-8000-0000000000f2';
select is(
  (select count(*)::integer from public.games where id::text like '24000000%' and result_status = 'submitted' and result = '1-0'),
  10,
  'ten boards, each reported and none confirmed'
);

-- One writer of ratings at a time ---------------------------------------------------------------------
-- Nothing above wrote a rating, so the lock is free; each thing that writes one takes it.
select ok(not tests.holds_ratings_lock(), 'nothing holds the ratings lock before a rating is written');
select ok(
  tests.takes_ratings_lock($$ select public.recompute_ratings() $$),
  'a full replay takes the ratings lock'
);
select ok(
  tests.takes_ratings_lock($$ select public.count_final_game(g) from public.games g where g.id = '24000000-0000-4000-8000-0000000001a1' $$),
  'counting a game that has become final takes it'
);
select ok(
  tests.takes_ratings_lock($$ select public.apply_game_rating(g) from public.games g where g.id = '24000000-0000-4000-8000-0000000001a1' $$),
  'applying one game to the ratings takes it, whoever calls'
);
select ok(
  tests.takes_ratings_lock($$ insert into public.result_confirmations (game_id, confirmed_by) values ('24000000-0000-4000-8000-0000000001a1', '24000000-0000-4000-8000-000000000002') $$),
  'so does an opponent confirming a result'
);
select ok(
  tests.takes_ratings_lock($$ update public.games set result = '0-1', result_status = 'final' where id = '24000000-0000-4000-8000-0000000001a1' $$),
  'and an organizer settling a game'
);
select ok(
  not tests.takes_ratings_lock($$ insert into public.result_flags (game_id, flagged_by, reason) values ('24000000-0000-4000-8000-0000000001a1', '24000000-0000-4000-8000-000000000002', 'I won that') $$),
  'a dispute writes no rating and does not take it'
);
select ok(not tests.holds_ratings_lock(), 'the lock goes when the work that took it is undone');
select is(
  (select count(*)::integer from public.rating_history where game_id::text like '24000000%'),
  0,
  'and none of that left a rating behind'
);

-- Settling a round leaves a game that changed -------------------------------------------------------
-- While board 1 is being settled: Black on board 2 disputes, the organizer sends board 3 back to no
-- result, and White on board 4 says the opponent never came.
insert into tests.meanwhile (when_settled, then_run) values
  ('24000000-0000-4000-8000-0000000001a1', $$ insert into public.result_flags (game_id, flagged_by, reason) values ('24000000-0000-4000-8000-0000000001a2', '24000000-0000-4000-8000-000000000004', 'I won that') $$),
  ('24000000-0000-4000-8000-0000000001a1', $$ update public.games set result_status = 'pending' where id = '24000000-0000-4000-8000-0000000001a3' $$),
  ('24000000-0000-4000-8000-0000000001a1', $$ insert into public.no_show_claims (game_id, claimed_by, absent_user_id) values ('24000000-0000-4000-8000-0000000001a4', '24000000-0000-4000-8000-000000000007', '24000000-0000-4000-8000-000000000008') $$);
select tests.login_service_role();
select is(
  public.finalize_round_results('24000000-0000-4000-8000-0000000000f1'),
  1,
  'settling a round whose other three boards changed meanwhile settles one game, and does not fail'
);
select tests.logout();
select is((select count(*)::integer from tests.meanwhile where ran), 3, 'all three changes landed while the round was being settled');
select results_eq(
  $$ select board::integer, result_status::text, result::text from public.games
      where round_id = '24000000-0000-4000-8000-0000000000f1' order by board $$,
  $$ values (1, 'final', '1-0'), (2, 'flagged', '1-0'), (3, 'pending', null), (4, 'submitted', '1-0') $$,
  'the disputed game stays disputed, the game sent back stays without a result, and the claimed game stays reported'
);
select is(
  (select count(*)::integer from public.result_flags where game_id = '24000000-0000-4000-8000-0000000001a2' and superseded_at is null),
  1,
  'the dispute is still live'
);
select results_eq(
  $$ select distinct game_id from public.rating_history where game_id::text like '24000000%' $$,
  $$ values ('24000000-0000-4000-8000-0000000001a1'::uuid) $$,
  'only the settled game moved a rating'
);
select tests.login_service_role();
select is(public.finalize_round_results('24000000-0000-4000-8000-0000000000f1'), 0, 'settling the round again leaves all three alone');
select tests.logout();

-- A game cannot be both reported and disputed through the app, but if one ever is, it is not settled.
insert into public.result_flags (game_id, flagged_by, reason)
values ('24000000-0000-4000-8000-0000000003a2', '24000000-0000-4000-8000-000000000003', 'Not what happened');
update public.games set result_status = 'submitted' where id = '24000000-0000-4000-8000-0000000003a2';
select tests.login_service_role();
select is(
  public.finalize_round_results('24000000-0000-4000-8000-0000000000f3'),
  1,
  'a reported game with a live dispute is left; the other board of its round is settled'
);
select tests.logout();
select is(
  (select result_status::text from public.games where id = '24000000-0000-4000-8000-0000000003a2'),
  'submitted',
  'the disputed game is not final'
);
-- Put that night back as it was for the pairing and closing below: both boards reported, no dispute.
update public.games set result_status = 'pending' where round_id = '24000000-0000-4000-8000-0000000000f3';
insert into public.result_submissions (game_id, submitted_by, result)
select g.id, g.white_id, '1-0' from public.games g where g.round_id = '24000000-0000-4000-8000-0000000000f3';

-- The schedule does the same ---------------------------------------------------------------------------
insert into tests.meanwhile (when_settled, then_run) values
  ('24000000-0000-4000-8000-0000000002a1', $$ insert into public.result_flags (game_id, flagged_by, reason) values ('24000000-0000-4000-8000-0000000002a2', '24000000-0000-4000-8000-000000000004', 'I won that') $$),
  ('24000000-0000-4000-8000-0000000002a1', $$ update public.games set result_status = 'pending' where id = '24000000-0000-4000-8000-0000000002a3' $$),
  ('24000000-0000-4000-8000-0000000002a1', $$ insert into public.no_show_claims (game_id, claimed_by, absent_user_id) values ('24000000-0000-4000-8000-0000000002a4', '24000000-0000-4000-8000-000000000006', '24000000-0000-4000-8000-000000000008') $$);
select tests.login_service_role();
select lives_ok(
  $$ select public.finalize_due_results() $$,
  'the schedule does not fail when three of the games it chose changed meanwhile'
);
select tests.logout();
select results_eq(
  $$ select board::integer, result_status::text, result::text from public.games
      where round_id = '24000000-0000-4000-8000-0000000000f2' order by board $$,
  $$ values (1, 'final', '1-0'), (2, 'flagged', '1-0'), (3, 'pending', null), (4, 'submitted', '1-0') $$,
  'and it leaves the same three games as it found them after the change'
);
select is(
  (select count(distinct game_id)::integer from public.rating_history where game_id::text like '24000000-0000-4000-8000-0000000002%'),
  1,
  'only the game it settled moved a rating'
);

-- Pairing and closing refuse rather than go on over a game that was left ------------------------------
-- A no-show claim does not change its game, so it can land after pairing has looked at the round.
insert into tests.meanwhile (when_settled, then_run) values
  ('24000000-0000-4000-8000-0000000003a1', $$ insert into public.no_show_claims (game_id, claimed_by, absent_user_id) values ('24000000-0000-4000-8000-0000000003a2', '24000000-0000-4000-8000-000000000002', '24000000-0000-4000-8000-000000000003') $$);
select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round('24000000-0000-4000-8000-00000000e003', 2,
       jsonb_build_array(jsonb_build_object('board', 1, 'white', '24000000-0000-4000-8000-000000000001', 'black', '24000000-0000-4000-8000-000000000002')),
       tests.seen('24000000-0000-4000-8000-00000000e003'), '24000000-0000-4000-8000-000000000011') $$,
  'FSC02', 'round 1 is not finished: board 2',
  'a no-show claim that lands while round 1 is being settled holds round 2 up, by board'
);
select throws_ok(
  $$ select public.close_night('24000000-0000-4000-8000-00000000e003', '[]', tests.seen('24000000-0000-4000-8000-00000000e003'), '24000000-0000-4000-8000-000000000011') $$,
  'FSC02', 'the night has games that are not settled: round 1 board 2',
  'and holds the closing up, by round and board'
);
select tests.logout();
-- The same with a dispute, which the settling used to make final and pair over.
update tests.meanwhile set then_run = $$ insert into public.result_flags (game_id, flagged_by, reason) values ('24000000-0000-4000-8000-0000000003a2', '24000000-0000-4000-8000-000000000003', 'Not what happened') $$
 where when_settled = '24000000-0000-4000-8000-0000000003a1';
select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round('24000000-0000-4000-8000-00000000e003', 2,
       jsonb_build_array(jsonb_build_object('board', 1, 'white', '24000000-0000-4000-8000-000000000001', 'black', '24000000-0000-4000-8000-000000000002')),
       tests.seen('24000000-0000-4000-8000-00000000e003'), '24000000-0000-4000-8000-000000000011') $$,
  'FSC02', 'round 1 is not finished: board 2',
  'a dispute that lands while round 1 is being settled holds round 2 up'
);
select throws_ok(
  $$ select public.close_night('24000000-0000-4000-8000-00000000e003', '[]', tests.seen('24000000-0000-4000-8000-00000000e003'), '24000000-0000-4000-8000-000000000011') $$,
  'FSC02', 'the night has games that are not settled: round 1 board 2',
  'and the closing'
);
select tests.logout();
select results_eq(
  $$ select board::integer, result_status::text from public.games where round_id = '24000000-0000-4000-8000-0000000000f3' order by board $$,
  $$ values (1, 'submitted'), (2, 'submitted') $$,
  'a refusal settles nothing: both boards are as they were'
);
select is(
  (select count(*)::integer from public.rounds where event_id = '24000000-0000-4000-8000-00000000e003'),
  1,
  'and no round was added'
);
select is(
  (select status::text from public.events where id = '24000000-0000-4000-8000-00000000e003'),
  'open',
  'and the night is still open'
);
-- With nothing landing meanwhile, the same pairing goes through.
delete from tests.meanwhile where when_settled = '24000000-0000-4000-8000-0000000003a1';
select tests.login_service_role();
select is(
  (public.write_paired_round('24000000-0000-4000-8000-00000000e003', 2,
     jsonb_build_array(jsonb_build_object('board', 1, 'white', '24000000-0000-4000-8000-000000000001', 'black', '24000000-0000-4000-8000-000000000002')),
     tests.seen('24000000-0000-4000-8000-00000000e003'), '24000000-0000-4000-8000-000000000011')) ->> 'created',
  'true',
  'with nothing in the way, round 2 is paired'
);
select tests.logout();
select results_eq(
  $$ select board::integer, result_status::text from public.games where round_id = '24000000-0000-4000-8000-0000000000f3' order by board $$,
  $$ values (1, 'final'), (2, 'final') $$,
  'and round 1''s reported results are final'
);

-- One row of rating history per player per game ---------------------------------------------------------
select is(
  (select indexdef from pg_indexes where schemaname = 'public' and indexname = 'rating_history_one_row_per_player_per_game'),
  'CREATE UNIQUE INDEX rating_history_one_row_per_player_per_game ON public.rating_history USING btree (user_id, game_id)',
  'rating_history has a unique index on the player and the game'
);
select throws_ok(
  $$ insert into public.rating_history (user_id, game_id, rating_before, rating_after, deviation_before, deviation_after,
                                       rating_exact_after, volatility_after, games_played_after)
     select user_id, game_id, rating_before, rating_after, deviation_before, deviation_after,
            rating_exact_after, volatility_after, games_played_after
       from public.rating_history where game_id = '24000000-0000-4000-8000-0000000001a1' $$,
  '23505', null,
  'a second row for the same player and game is refused'
);
select tests.login_service_role();
select ok(public.recompute_ratings() > 0, 'a full replay runs');
select ok(public.recompute_ratings() > 0, 'and runs again straight after');
select tests.logout();
select is(
  (select count(*)::integer from (select 1 from public.rating_history group by user_id, game_id having count(*) > 1) twice),
  0,
  'after two replays no player has two rows for one game'
);
select results_eq(
  $$ select g.id, count(h.id)::integer
       from public.games g left join public.rating_history h on h.game_id = g.id
      where g.id::text like '24000000%' and g.result_status = 'final' and g.black_id is not null
      group by g.id order by g.id $$,
  $$ select g.id, 2 from public.games g
      where g.id::text like '24000000%' and g.result_status = 'final' and g.black_id is not null order by g.id $$,
  'every final game has exactly two rows, one for each player'
);
select is(
  (select count(*)::integer from public.ratings r
    where r.user_id::text like '24000000%'
      and r.games_played <> (select count(*) from public.rating_history h where h.user_id = r.user_id)),
  0,
  'and each player''s count of rated games is their number of rows'
);

-- A confirmation, a dispute, a report and a claim hold the game before they read it -------------------
-- Two of them at the same instant cannot be tried in one session; that each one takes the game's row
-- lock before reading it is in the function's text. The report and the claim do too;
-- supabase/races/a-report-while-an-organizer-sets-the-result.sh runs them in two connections.
select is(
  (select array_agg(p.proname::text order by p.proname)
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('result_confirmations_after_insert', 'result_flags_after_insert',
                        'result_submissions_after_insert', 'no_show_claims_after_write')
      and p.prosrc ~* 'select \* into g from public\.games where id = new\.game_id for no key update;'),
  array['no_show_claims_after_write', 'result_confirmations_after_insert', 'result_flags_after_insert',
        'result_submissions_after_insert'],
  'the confirmation, dispute, report and claim triggers lock the game as they read it'
);
-- And the one that comes second is refused by the trigger itself, whatever the policy saw.
select lives_ok(
  $$ insert into public.result_flags (game_id, flagged_by, reason)
     values ('24000000-0000-4000-8000-0000000001a1', '24000000-0000-4000-8000-000000000002', 'Not too late') $$,
  'a dispute of a game that has just become final is taken, while the night is open'
);
select is(
  (select result_status from public.games where id = '24000000-0000-4000-8000-0000000001a1'),
  'final'::public.result_status,
  'and the game stays final: the dispute asks an organizer to look'
);
select throws_ok(
  $$ insert into public.result_confirmations (game_id, confirmed_by)
     values ('24000000-0000-4000-8000-0000000001a2', '24000000-0000-4000-8000-000000000004') $$,
  '23514', 'only a submitted result can be confirmed (game is flagged)',
  'a confirmation of a game that has just been disputed is refused'
);

select * from finish();
rollback;
