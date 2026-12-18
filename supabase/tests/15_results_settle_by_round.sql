-- Results settle in time for the next round: a round's reported results become final at
-- pairing whatever the window says, a schedule finalizes the rest after the window, and ratings
-- always equal a full replay, whatever order games become final in.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

select tests.create_user('73000000-0000-4000-8000-000000000001', 'Ada');
select tests.create_user('73000000-0000-4000-8000-000000000002', 'Ben');
select tests.create_user('73000000-0000-4000-8000-000000000003', 'Cleo');
select tests.create_user('73000000-0000-4000-8000-000000000004', 'Dev');
select tests.create_user('73000000-0000-4000-8000-000000000005', 'Eve');
select tests.create_user('73000000-0000-4000-8000-000000000006', 'Finn');
select tests.create_user('73000000-0000-4000-8000-000000000007', 'Gus');
select tests.create_user('73000000-0000-4000-8000-000000000008', 'Hana');
select tests.create_user('73000000-0000-4000-8000-000000000009', 'Ivo');
select tests.create_user('73000000-0000-4000-8000-000000000010', 'Jo');
select tests.create_user('73000000-0000-4000-8000-000000000011', 'Org', 'organizer');

-- A night with a long window, so nothing here is final because the window passed. It starts a day
-- after every night already in the database, as tests/28 does, so no counted game of another night
-- comes after its games in the order ratings are replayed. A used database has such nights (the
-- seed's open night starts two hours after a reset, and the browser rehearsal and API probes play
-- nights), and one of them would make settling a board here replay everything.
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, result_confirm_window)
select '73000000-0000-4000-8000-00000000e001', 'Settling night', 'swiss', 'open',
       greatest(now(), coalesce(max(starts_at), now())) + interval '1 day',
       now() - interval '1 hour', now() + interval '1 hour', interval '1 day'
  from public.events;
insert into public.rounds (id, event_id, number)
values ('73000000-0000-4000-8000-0000000000f1', '73000000-0000-4000-8000-00000000e001', 1),
       ('73000000-0000-4000-8000-0000000000f2', '73000000-0000-4000-8000-00000000e001', 2);

-- Round 1, one game in each state. Board 4 has a pending no-show claim.
insert into public.games (id, round_id, board, white_id, black_id, result, result_status, result_submitted_at) values
  ('73000000-0000-4000-8000-0000000000a1', '73000000-0000-4000-8000-0000000000f1', 1, '73000000-0000-4000-8000-000000000001', '73000000-0000-4000-8000-000000000002', '1-0', 'submitted', now()),
  ('73000000-0000-4000-8000-0000000000a2', '73000000-0000-4000-8000-0000000000f1', 2, '73000000-0000-4000-8000-000000000003', '73000000-0000-4000-8000-000000000004', '0-1', 'flagged', now()),
  ('73000000-0000-4000-8000-0000000000a3', '73000000-0000-4000-8000-0000000000f1', 3, '73000000-0000-4000-8000-000000000005', '73000000-0000-4000-8000-000000000006', null, 'pending', null),
  ('73000000-0000-4000-8000-0000000000a4', '73000000-0000-4000-8000-0000000000f1', 4, '73000000-0000-4000-8000-000000000007', '73000000-0000-4000-8000-000000000008', '1/2-1/2', 'submitted', now()),
  ('73000000-0000-4000-8000-0000000000a5', '73000000-0000-4000-8000-0000000000f1', 5, '73000000-0000-4000-8000-000000000009', '73000000-0000-4000-8000-000000000010', '1-0', 'submitted', now());
insert into public.no_show_claims (game_id, claimed_by, absent_user_id)
values ('73000000-0000-4000-8000-0000000000a4', '73000000-0000-4000-8000-000000000007', '73000000-0000-4000-8000-000000000008');
-- Round 2 has a reported game too, which finalizing round 1 must not touch.
insert into public.games (id, round_id, board, white_id, black_id, result, result_status, result_submitted_at) values
  ('73000000-0000-4000-8000-0000000000b1', '73000000-0000-4000-8000-0000000000f2', 1, '73000000-0000-4000-8000-000000000003', '73000000-0000-4000-8000-000000000001', '1-0', 'submitted', now());

-- Nobody but the service role can call it ---------------------------------------------------------
select tests.login_as('73000000-0000-4000-8000-000000000011');
select throws_ok(
  $$ select public.finalize_round_results('73000000-0000-4000-8000-0000000000f1') $$,
  '42501', null, 'an organizer cannot call finalize_round_results() through the API'
);
select tests.login_anon();
select throws_ok(
  $$ select public.finalize_round_results('73000000-0000-4000-8000-0000000000f1') $$,
  '42501', null, 'nor can an anonymous visitor'
);
select tests.logout();
select ok(
  not has_function_privilege('authenticated', 'public.count_final_game(public.games)', 'execute')
  and not has_function_privilege('authenticated', 'public.game_applies_in_order(public.games)', 'execute')
  and not has_function_privilege('anon', 'public.count_final_game(public.games)', 'execute')
  and not has_function_privilege('anon', 'public.game_applies_in_order(public.games)', 'execute'),
  'the helpers behind the ratings trigger cannot be called by any API role'
);

-- At pairing: one round's reported results become final at once --------------------------------
select tests.login_service_role();
select is(
  public.finalize_round_results('73000000-0000-4000-8000-0000000000f1'),
  2,
  'finalizing round 1 makes its two reported, undisputed results final, inside the window'
);
select tests.logout();
select results_eq(
  $$ select board::integer, result_status::text from public.games
      where round_id = '73000000-0000-4000-8000-0000000000f1' order by board $$,
  $$ values (1, 'final'), (2, 'flagged'), (3, 'pending'), (4, 'submitted'), (5, 'final') $$,
  'the disputed game, the unreported game and the game under a no-show claim are left alone'
);
select is(
  (select result_status::text from public.games where id = '73000000-0000-4000-8000-0000000000b1'),
  'submitted',
  'a reported game in another round is not touched'
);
select tests.login_service_role();
select is(public.finalize_round_results('73000000-0000-4000-8000-0000000000f1'), 0, 'finalizing the round again changes nothing');
select tests.logout();
select is(
  (select count(distinct game_id)::integer from public.rating_history
    where game_id in ('73000000-0000-4000-8000-0000000000a1', '73000000-0000-4000-8000-0000000000a5')),
  2,
  'both games moved ratings'
);

-- Boards of one round in any order: no replay ------------------------------------------------------
-- Board 5 became final after board 1 in the same pass, and board 2 is settled now, after both.
-- They share no player, so the history rows written for boards 1 and 5 stay as they were.
create temporary table history_before on commit drop as
select id, game_id from public.rating_history
 where game_id in ('73000000-0000-4000-8000-0000000000a1', '73000000-0000-4000-8000-0000000000a5');
update public.games set result = '0-1', result_status = 'final' where id = '73000000-0000-4000-8000-0000000000a2';
select results_eq(
  $$ select id from public.rating_history
      where game_id in ('73000000-0000-4000-8000-0000000000a1', '73000000-0000-4000-8000-0000000000a5') order by id $$,
  $$ select id from history_before order by id $$,
  'settling another board of the same round adds to the history without replaying it'
);

-- Out of order: an earlier game settled after a later one replays everything -------------------
-- Round 2: Cleo beats Ada. Ada's round-1 game is final already. Then the organizer sends Ada's
-- round-1 game back and settles it the other way, after round 2 has counted.
update public.games set result_status = 'final' where id = '73000000-0000-4000-8000-0000000000b1';
update public.games set result = null, result_status = 'pending' where id = '73000000-0000-4000-8000-0000000000a1';
update public.games set result = '0-1', result_status = 'final' where id = '73000000-0000-4000-8000-0000000000a1';

create temporary table live on commit drop as
select user_id, rating, games_played from public.ratings where user_id::text like '73000000%';
create temporary table live_history on commit drop as
select game_id, user_id, rating_before, rating_after from public.rating_history where game_id::text like '73000000%';
select tests.login_service_role();
select ok(public.recompute_ratings() >= 0, 'a full replay runs');
select tests.logout();
select results_eq(
  $$ select user_id, rating, games_played from public.ratings where user_id::text like '73000000%' order by user_id $$,
  $$ select user_id, rating, games_played from live order by user_id $$,
  'after an earlier game is settled late, the live ratings equal a full replay'
);
select results_eq(
  $$ select game_id, user_id, rating_before, rating_after from public.rating_history
      where game_id::text like '73000000%' order by game_id, user_id $$,
  $$ select game_id, user_id, rating_before, rating_after from live_history order by game_id, user_id $$,
  'and so does every line of the rating history'
);
select is(
  (select rating_before from public.rating_history
    where game_id = '73000000-0000-4000-8000-0000000000b1' and user_id = '73000000-0000-4000-8000-000000000001'),
  (select rating_after from public.rating_history
    where game_id = '73000000-0000-4000-8000-0000000000a1' and user_id = '73000000-0000-4000-8000-000000000001'),
  'Ada''s round-2 game starts from her corrected round-1 rating'
);

-- Several games made final by one statement are each counted once ---------------------------------
insert into public.rounds (id, event_id, number)
values ('73000000-0000-4000-8000-0000000000f3', '73000000-0000-4000-8000-00000000e001', 3),
       ('73000000-0000-4000-8000-0000000000f4', '73000000-0000-4000-8000-00000000e001', 4);
insert into public.games (round_id, board, white_id, black_id, result, result_status) values
  ('73000000-0000-4000-8000-0000000000f4', 1, '73000000-0000-4000-8000-000000000005', '73000000-0000-4000-8000-000000000006', '1-0', 'final'),
  ('73000000-0000-4000-8000-0000000000f3', 1, '73000000-0000-4000-8000-000000000005', '73000000-0000-4000-8000-000000000006', '0-1', 'final');
select is(
  (select games_played from public.ratings where user_id = '73000000-0000-4000-8000-000000000005'),
  2,
  'two games inserted final in one statement, later round first, count once each'
);
create temporary table live_again on commit drop as
select user_id, rating, games_played from public.ratings where user_id::text like '73000000%';
select tests.login_service_role();
select ok(public.recompute_ratings() >= 0, 'a full replay runs again');
select tests.logout();
select results_eq(
  $$ select user_id, rating, games_played from public.ratings where user_id::text like '73000000%' order by user_id $$,
  $$ select user_id, rating, games_played from live_again order by user_id $$,
  'and the live ratings still equal a full replay'
);

-- As a fallback: the schedule ---------------------------------------------------------------------
select results_eq(
  $$ select schedule, command from cron.job where jobname = 'finalize-due-results' $$,
  $$ values ('* * * * *'::text, 'select public.finalize_due_results()'::text) $$,
  'finalize_due_results() runs every minute on pg_cron'
);

select * from finish();
rollback;
