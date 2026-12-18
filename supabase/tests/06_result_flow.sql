-- The result flow: either player reports, the first report is final at once,
-- either player can say it's wrong while the night is open, an organizer settles it, and ratings
-- follow the final result. Reports from before reports were final at once that were still waiting settle as
-- they did: they are written here directly, as the database owner.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

select tests.create_user('60000000-0000-4000-8000-000000000001', 'Olive Organizer', 'organizer');
select tests.create_user('60000000-0000-4000-8000-000000000002', 'Alice');
select tests.create_user('60000000-0000-4000-8000-000000000003', 'Bob');
select tests.create_user('60000000-0000-4000-8000-000000000004', 'Carol');

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, result_confirm_window)
values ('60000000-0000-4000-8000-00000000e001', 'Tonight', 'ladder', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', interval '15 minutes'),
       ('60000000-0000-4000-8000-00000000e002', 'Last week', 'ladder', 'closed', now() - interval '7 days', now() - interval '7 days', now() - interval '6 days', interval '15 minutes');
insert into public.rounds (id, event_id, number, status)
values ('60000000-0000-4000-8000-00000000f001', '60000000-0000-4000-8000-00000000e001', 1, 'in_progress'),
       ('60000000-0000-4000-8000-00000000f002', '60000000-0000-4000-8000-00000000e002', 1, 'complete');
-- Game 1: Alice (white) v Bob (black), tonight. Game 2: Alice v Carol, tonight. Game 3: Alice v Bob, last week.
insert into public.games (id, round_id, board, white_id, black_id)
values ('60000000-0000-4000-8000-00000000a001', '60000000-0000-4000-8000-00000000f001', 1, '60000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000003'),
       ('60000000-0000-4000-8000-00000000a002', '60000000-0000-4000-8000-00000000f001', 2, '60000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000004'),
       ('60000000-0000-4000-8000-00000000a003', '60000000-0000-4000-8000-00000000f002', 1, '60000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000003');

-- Someone outside the game ------------------------------------------------------------------
select tests.login_as('60000000-0000-4000-8000-000000000004');
select throws_ok(
  $$ insert into public.result_submissions (game_id, submitted_by, result)
     values ('60000000-0000-4000-8000-00000000a001', '60000000-0000-4000-8000-000000000004', '1-0') $$,
  '42501', null,
  'a player outside the game cannot submit its result'
);
select throws_ok(
  $$ insert into public.result_submissions (game_id, submitted_by, result)
     values ('60000000-0000-4000-8000-00000000a001', '60000000-0000-4000-8000-000000000002', '1-0') $$,
  '42501', null,
  'a player cannot submit a result pretending to be one of the players'
);
select is(
  (select count(*) from public.result_submissions where game_id = '60000000-0000-4000-8000-00000000a001'),
  0::bigint,
  'nothing was recorded'
);

-- Alice submits ------------------------------------------------------------------------------
select tests.login_as('60000000-0000-4000-8000-000000000002');
update public.games set result = '1-0', result_status = 'final' where id = '60000000-0000-4000-8000-00000000a001';
select is(
  (select result_status from public.games where id = '60000000-0000-4000-8000-00000000a001'),
  'pending'::public.result_status,
  'a player writing to games directly changes nothing'
);

select throws_ok(
  $$ insert into public.result_submissions (game_id, submitted_by, result)
     values ('60000000-0000-4000-8000-00000000a001', '60000000-0000-4000-8000-000000000002', '+/-') $$,
  '23514', null,
  'a player cannot submit a forfeit; that goes through a no-show claim'
);

select lives_ok(
  $$ insert into public.result_submissions (game_id, submitted_by, result)
     values ('60000000-0000-4000-8000-00000000a001', '60000000-0000-4000-8000-000000000002', '1-0') $$,
  'Alice submits 1-0 for her own game'
);
select is(
  (select (result, result_status, finalized_by::text)::text from public.games where id = '60000000-0000-4000-8000-00000000a001'),
  '(1-0,final,60000000-0000-4000-8000-000000000002)',
  'the game is final the moment Alice reports it, made final by her'
);

select throws_ok(
  $$ insert into public.result_submissions (game_id, submitted_by, result)
     values ('60000000-0000-4000-8000-00000000a003', '60000000-0000-4000-8000-000000000002', '1-0') $$,
  '42501', null,
  'a player cannot submit a result for a game in a closed event'
);

-- Bob tries to overwrite, then flags -------------------------------------------------------------
select tests.login_as('60000000-0000-4000-8000-000000000003');
select throws_ok(
  $$ insert into public.result_submissions (game_id, submitted_by, result)
     values ('60000000-0000-4000-8000-00000000a001', '60000000-0000-4000-8000-000000000003', '0-1') $$,
  '42501', null,
  'Bob cannot submit a second result; the first submission stands'
);
select is(
  (select result from public.games where id = '60000000-0000-4000-8000-00000000a001'),
  '1-0'::public.game_result,
  'the first submission still stands'
);

select throws_ok(
  $$ insert into public.result_flags (game_id, flagged_by, reason)
     values ('60000000-0000-4000-8000-00000000a001', '60000000-0000-4000-8000-000000000002', 'spoof') $$,
  '42501', null,
  'Bob cannot flag in Alice''s name'
);

select lives_ok(
  $$ insert into public.result_flags (game_id, flagged_by, reason)
     values ('60000000-0000-4000-8000-00000000a001', '60000000-0000-4000-8000-000000000003', 'It was a draw by repetition') $$,
  'Bob disputes the result'
);
select is(
  (select (result, result_status)::text from public.games where id = '60000000-0000-4000-8000-00000000a001'),
  '(1-0,final)',
  'the result still counts while it is disputed: final, as Alice reported it'
);
select throws_ok(
  $$ insert into public.result_flags (game_id, flagged_by, reason)
     values ('60000000-0000-4000-8000-00000000a001', '60000000-0000-4000-8000-000000000003', 'again') $$,
  '23505', null,
  'a game has one live dispute at a time'
);

-- Carol cannot see the dispute on a game that is not hers ---------------------------------------
select tests.login_as('60000000-0000-4000-8000-000000000004');
select is(
  (select count(*) from public.result_flags where game_id = '60000000-0000-4000-8000-00000000a001'),
  0::bigint,
  'a player outside the game cannot read its flags'
);
select is(
  (select count(*) from public.result_submissions where game_id = '60000000-0000-4000-8000-00000000a001'),
  0::bigint,
  'a player outside the game cannot read its submissions'
);

-- The organizer settles it -----------------------------------------------------------------------
select tests.login_as('60000000-0000-4000-8000-000000000001');
select is(
  (select count(*) from public.result_flags where game_id = '60000000-0000-4000-8000-00000000a001'),
  1::bigint,
  'the organizer can read the flag'
);
select lives_ok(
  $$ update public.games set result = '1/2-1/2', result_status = 'final' where id = '60000000-0000-4000-8000-00000000a001' $$,
  'the organizer corrects the result and makes it final'
);
select is(
  (select (result, result_status, finalized_by::text)::text from public.games where id = '60000000-0000-4000-8000-00000000a001'),
  '(1/2-1/2,final,60000000-0000-4000-8000-000000000002)',
  'the game is final with the corrected result, still made final by Alice''s report, which is when it first counted'
);
select is(
  (select count(*) from public.result_flags where game_id = '60000000-0000-4000-8000-00000000a001' and superseded_at is null),
  0::bigint,
  'the correction settles the dispute'
);

-- Ratings followed -----------------------------------------------------------------------------------
select tests.logout();
select is(
  (select count(*) from public.rating_history where game_id = '60000000-0000-4000-8000-00000000a001'),
  2::bigint,
  'both players got a rating history row when the game became final'
);
select is(
  (select array_agg(rating order by user_id) from public.ratings
    where user_id in ('60000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000003')),
  array[400, 400],
  'a draw between equal players leaves both where they started, at 400'
);

-- A correction after the fact replays everything.
select tests.login_as('60000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ update public.games set result = '0-1' where id = '60000000-0000-4000-8000-00000000a001' $$,
  'the organizer changes an already-final result'
);
select tests.logout();
select is(
  (select array_agg(rating order by user_id) from public.ratings
    where user_id in ('60000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000003')),
  array[238, 562],
  'ratings were recomputed from scratch for the corrected result (two newcomers at 400 ± 350: 162 points each way under Glicko-2)'
);
select is(
  (select count(*) from public.rating_history where game_id = '60000000-0000-4000-8000-00000000a001'),
  2::bigint,
  'the history was rebuilt, not appended to'
);
select is((select games_played from public.ratings where user_id = '60000000-0000-4000-8000-000000000002'), 1, 'games played counts the one final game');

select is(
  public.recompute_ratings(),
  (select count(*)::integer from public.games where result_status = 'final' and black_id is not null and result in ('1-0', '0-1', '1/2-1/2')),
  'recompute_ratings() replays every rated final game in the database'
);
select is(
  (select array_agg(rating order by user_id) from public.ratings
    where user_id in ('60000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000003')),
  array[238, 562],
  'an explicit replay reproduces the same ratings'
);

-- Everything the organizer did is in the audit log --------------------------------------------------
select is(
  (select count(*) from public.audit_log
    where table_name = 'games' and action = 'UPDATE' and actor_id = '60000000-0000-4000-8000-000000000001'
      and row_id = '60000000-0000-4000-8000-00000000a001'),
  2::bigint,
  'both organizer corrections are audited'
);
select is(
  (select (old_value ->> 'result', new_value ->> 'result') from public.audit_log
    where table_name = 'games' and actor_id = '60000000-0000-4000-8000-000000000001'
      and row_id = '60000000-0000-4000-8000-00000000a001'
    order by id limit 1),
  ('1-0'::text, '1/2-1/2'::text),
  'the audit row carries the old and new result'
);
select is(
  (select count(*) from public.audit_log where actor_id in ('60000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000003')),
  0::bigint,
  'the players'' own submissions and flags are not audited'
);

-- A player can say their own report is wrong: the mis-tap is theirs ------------------------------------
select tests.login_as('60000000-0000-4000-8000-000000000002');
insert into public.result_submissions (game_id, submitted_by, result)
values ('60000000-0000-4000-8000-00000000a002', '60000000-0000-4000-8000-000000000002', '0-1');
select lives_ok(
  $$ insert into public.result_flags (game_id, flagged_by, reason)
     values ('60000000-0000-4000-8000-00000000a002', '60000000-0000-4000-8000-000000000002', 'I tapped the wrong one: I won') $$,
  'Alice says her own report is wrong'
);
select tests.logout();
select is(
  (select (result, result_status)::text from public.games where id = '60000000-0000-4000-8000-00000000a002'),
  '(0-1,final)',
  'and it still counts until an organizer looks'
);
select is((select games_played from public.ratings where user_id = '60000000-0000-4000-8000-000000000002'), 2, 'it counted toward ratings when it was reported');

-- A report from before reports were final at once, still waiting, goes final on its own after the window ----------
insert into public.games (id, round_id, board, white_id, black_id, result, result_status, result_submitted_at)
values ('60000000-0000-4000-8000-00000000a005', '60000000-0000-4000-8000-00000000f001', 4,
        '60000000-0000-4000-8000-000000000003', '60000000-0000-4000-8000-000000000004', '1-0', 'submitted', now());
select tests.login_service_role();
select is(public.finalize_due_results(), 0, 'nothing is due before the confirmation window passes');
select tests.logout();
update public.games set result_submitted_at = now() - interval '16 minutes' where id = '60000000-0000-4000-8000-00000000a005';
select tests.login_service_role();
select is(public.finalize_due_results(), 1, 'the waiting report is finalized once its window has passed');
select tests.logout();
select is(
  (select result_status from public.games where id = '60000000-0000-4000-8000-00000000a005'),
  'final'::public.result_status,
  'the game is final'
);

-- Sending a game back to pending retires the old submission and flag -----------------------------------
select tests.login_as('60000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ update public.games set result_status = 'pending' where id = '60000000-0000-4000-8000-00000000a001' $$,
  'the organizer sends the disputed game back to pending'
);
select tests.logout();
select is(
  (select (result is null, result_status::text)::text from public.games where id = '60000000-0000-4000-8000-00000000a001'),
  '(t,pending)',
  'the game has no result again'
);
select is(
  (select count(*) from public.result_submissions where game_id = '60000000-0000-4000-8000-00000000a001' and superseded_at is not null),
  1::bigint,
  'the old submission is kept as history, marked superseded'
);
select is(
  (select count(*) from public.result_flags where game_id = '60000000-0000-4000-8000-00000000a001' and superseded_at is not null),
  1::bigint,
  'so is the old flag'
);
select is((select games_played from public.ratings where user_id = '60000000-0000-4000-8000-000000000002'), 1, 'ratings were replayed without the reopened game');

select tests.login_as('60000000-0000-4000-8000-000000000003');
select lives_ok(
  $$ insert into public.result_submissions (game_id, submitted_by, result)
     values ('60000000-0000-4000-8000-00000000a001', '60000000-0000-4000-8000-000000000003', '1/2-1/2') $$,
  'Bob can now submit the result afresh'
);
select is(
  (select (result, result_status)::text from public.games where id = '60000000-0000-4000-8000-00000000a001'),
  '(1/2-1/2,final)',
  'the game shows the new report, final at once'
);
select is(
  (select count(*) from public.result_submissions where game_id = '60000000-0000-4000-8000-00000000a001'),
  2::bigint,
  'both submissions are on record, one live and one superseded'
);

-- Nothing is left to confirm: a report is final, so the old confirm step takes nothing ----------------
select tests.login_as('60000000-0000-4000-8000-000000000002');
select throws_ok(
  $$ insert into public.result_confirmations (game_id, confirmed_by)
     values ('60000000-0000-4000-8000-00000000a001', '60000000-0000-4000-8000-000000000002') $$,
  '42501', null,
  'Alice cannot confirm Bob''s report: it is final already'
);
select tests.logout();
select is(
  (select (result, result_status, finalized_by::text)::text from public.games where id = '60000000-0000-4000-8000-00000000a001'),
  '(1/2-1/2,final,60000000-0000-4000-8000-000000000003)',
  'the game is final, made final by the reporting player'
);
select is((select games_played from public.ratings where user_id = '60000000-0000-4000-8000-000000000002'), 2, 'and it counted toward ratings');

-- A pending no-show claim holds the result back from auto-finalizing --------------------------------------
select tests.logout();
insert into public.games (id, round_id, board, white_id, black_id)
values ('60000000-0000-4000-8000-00000000a004', '60000000-0000-4000-8000-00000000f001', 3, '60000000-0000-4000-8000-000000000003', '60000000-0000-4000-8000-000000000004');
-- A report from before reports were final at once, still waiting, with a claim made against it before it was final.
update public.games set result = '1-0', result_status = 'submitted', result_submitted_at = now()
 where id = '60000000-0000-4000-8000-00000000a004';
select tests.paired_a_while_ago();
select tests.login_as('60000000-0000-4000-8000-000000000004');
insert into public.no_show_claims (id, game_id, claimed_by, absent_user_id)
values ('60000000-0000-4000-8000-00000000c004', '60000000-0000-4000-8000-00000000a004', '60000000-0000-4000-8000-000000000004', '60000000-0000-4000-8000-000000000003');
select tests.logout();
update public.games set result_submitted_at = now() - interval '1 hour' where id = '60000000-0000-4000-8000-00000000a004';
select tests.login_service_role();
select is(public.finalize_due_results(), 0, 'a game with a pending no-show claim is not finalized even after its window');
select tests.logout();
select tests.login_as('60000000-0000-4000-8000-000000000001');
update public.no_show_claims set status = 'rejected' where id = '60000000-0000-4000-8000-00000000c004';
select tests.logout();
select tests.login_service_role();
select is(public.finalize_due_results(), 1, 'once the claim is rejected the game finalizes');
select tests.logout();

select * from finish();
rollback;
