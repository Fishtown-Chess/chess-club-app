-- Players write only what their report says. A report, confirmation, dispute or no-show
-- claim names the game, the player and what they say happened; the database fills in the rest.
-- Once a player could mark their own report superseded and then confirm it
-- themselves, or date it an hour back so it was final before the opponent could dispute it.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

select tests.create_user('18000000-0000-4000-8000-000000000001', 'Olive Organizer', 'organizer');
select tests.create_user('18000000-0000-4000-8000-000000000002', 'Alice');
select tests.create_user('18000000-0000-4000-8000-000000000003', 'Bob');

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, result_confirm_window)
values ('18000000-0000-4000-8000-00000000e001', 'Tonight', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', interval '15 minutes');
insert into public.rounds (id, event_id, number)
values ('18000000-0000-4000-8000-00000000f001', '18000000-0000-4000-8000-00000000e001', 1);
-- Alice and Bob play four games, so each write can be tried on a game of its own.
insert into public.games (id, round_id, board, white_id, black_id)
values ('18000000-0000-4000-8000-00000000a001', '18000000-0000-4000-8000-00000000f001', 1, '18000000-0000-4000-8000-000000000002', '18000000-0000-4000-8000-000000000003'),
       ('18000000-0000-4000-8000-00000000a002', '18000000-0000-4000-8000-00000000f001', 2, '18000000-0000-4000-8000-000000000003', '18000000-0000-4000-8000-000000000002'),
       ('18000000-0000-4000-8000-00000000a003', '18000000-0000-4000-8000-00000000f001', 3, '18000000-0000-4000-8000-000000000002', '18000000-0000-4000-8000-000000000003'),
       ('18000000-0000-4000-8000-00000000a004', '18000000-0000-4000-8000-00000000f001', 4, '18000000-0000-4000-8000-000000000003', '18000000-0000-4000-8000-000000000002');

-- What a signed-in player may write -----------------------------------------------------------------
select table_privs_are('public', 'result_submissions', 'authenticated', array['SELECT'], 'a player has no insert on the whole of result_submissions');
select table_privs_are('public', 'result_confirmations', 'authenticated', array['SELECT'], 'nor on result_confirmations');
select table_privs_are('public', 'result_flags', 'authenticated', array['SELECT'], 'nor on result_flags');
select table_privs_are('public', 'no_show_claims', 'authenticated', array['SELECT', 'UPDATE'], 'nor on no_show_claims, which organizers still update');
select is(
  (select array_agg(column_name::text order by column_name::text) from information_schema.column_privileges
    where table_schema = 'public' and table_name = 'result_submissions' and grantee = 'authenticated' and privilege_type = 'INSERT'),
  array['game_id', 'id', 'result', 'submitted_by'],
  'a report names the game, who reports and the result'
);
select is(
  (select array_agg(column_name::text order by column_name::text) from information_schema.column_privileges
    where table_schema = 'public' and table_name = 'result_confirmations' and grantee = 'authenticated' and privilege_type = 'INSERT'),
  array['confirmed_by', 'game_id', 'id'],
  'a confirmation names the game and who confirms'
);
select is(
  (select array_agg(column_name::text order by column_name::text) from information_schema.column_privileges
    where table_schema = 'public' and table_name = 'result_flags' and grantee = 'authenticated' and privilege_type = 'INSERT'),
  array['flagged_by', 'game_id', 'id', 'reason'],
  'a dispute names the game, who disputes and why'
);
select is(
  (select array_agg(column_name::text order by column_name::text) from information_schema.column_privileges
    where table_schema = 'public' and table_name = 'no_show_claims' and grantee = 'authenticated' and privilege_type = 'INSERT'),
  array['absent_user_id', 'claimed_by', 'game_id', 'id', 'note'],
  'a no-show claim names the game, who claims, who is missing and a note'
);

-- A report the player marks as superseded ------------------------------------------------------------
select tests.login_as('18000000-0000-4000-8000-000000000002');
select throws_ok(
  $$ insert into public.result_submissions (game_id, submitted_by, result, superseded_at)
     values ('18000000-0000-4000-8000-00000000a001', '18000000-0000-4000-8000-000000000002', '1-0', now()) $$,
  '42501', null,
  'Alice cannot write her report as already superseded'
);
select throws_ok(
  $$ insert into public.result_confirmations (game_id, confirmed_by)
     values ('18000000-0000-4000-8000-00000000a001', '18000000-0000-4000-8000-000000000002') $$,
  '42501', null,
  'so there is nothing she can confirm herself'
);
select tests.logout();
select is(
  (select result_status from public.games where id = '18000000-0000-4000-8000-00000000a001'),
  'pending'::public.result_status,
  'the game still has no result'
);

-- A report the player dates back -------------------------------------------------------------------
select tests.login_as('18000000-0000-4000-8000-000000000002');
select throws_ok(
  $$ insert into public.result_submissions (game_id, submitted_by, result, created_at)
     values ('18000000-0000-4000-8000-00000000a002', '18000000-0000-4000-8000-000000000002', '0-1', now() - interval '1 hour') $$,
  '42501', null,
  'Alice cannot date her report an hour back'
);
select tests.logout();
select tests.login_service_role();
select is(public.finalize_due_results(), 0, 'nothing is due');
select tests.logout();

-- What a player can still do ------------------------------------------------------------------------
select tests.login_as('18000000-0000-4000-8000-000000000002');
select lives_ok(
  $$ insert into public.result_submissions (game_id, submitted_by, result)
     values ('18000000-0000-4000-8000-00000000a001', '18000000-0000-4000-8000-000000000002', '1-0') $$,
  'Alice reports her win'
);
select lives_ok(
  $$ insert into public.result_submissions (id, game_id, submitted_by, result)
     values ('18000000-0000-4000-8000-00000000b002', '18000000-0000-4000-8000-00000000a002', '18000000-0000-4000-8000-000000000002', '0-1') $$,
  'and another game''s result on a row she names herself'
);
select tests.logout();
select is(
  (select (result_status, result_submitted_at = now())::text from public.games where id = '18000000-0000-4000-8000-00000000a001'),
  '(final,t)',
  'the report is final, and dated when it arrived'
);
select is(
  (select count(*) from public.result_submissions where game_id in ('18000000-0000-4000-8000-00000000a001', '18000000-0000-4000-8000-00000000a002') and superseded_at is null),
  2::bigint,
  'both reports are live'
);

-- The opponent has nothing to confirm, disputes, and cannot date or retire either -----------------------
select tests.login_as('18000000-0000-4000-8000-000000000003');
select throws_ok(
  $$ insert into public.result_confirmations (game_id, confirmed_by, created_at)
     values ('18000000-0000-4000-8000-00000000a001', '18000000-0000-4000-8000-000000000003', now() - interval '1 day') $$,
  '42501', null,
  'Bob cannot date his confirmation back'
);
select throws_ok(
  $$ insert into public.result_confirmations (game_id, confirmed_by, superseded_at)
     values ('18000000-0000-4000-8000-00000000a001', '18000000-0000-4000-8000-000000000003', now()) $$,
  '42501', null,
  'nor write it as superseded'
);
select throws_ok(
  $$ insert into public.result_confirmations (game_id, confirmed_by)
     values ('18000000-0000-4000-8000-00000000a001', '18000000-0000-4000-8000-000000000003') $$,
  '42501', null,
  'Bob has nothing to confirm: Alice''s win is final already'
);
select throws_ok(
  $$ insert into public.result_flags (game_id, flagged_by, reason, created_at)
     values ('18000000-0000-4000-8000-00000000a002', '18000000-0000-4000-8000-000000000003', 'It was a draw.', now() - interval '1 day') $$,
  '42501', null,
  'Bob cannot date a dispute back'
);
select throws_ok(
  $$ insert into public.result_flags (game_id, flagged_by, reason, superseded_at)
     values ('18000000-0000-4000-8000-00000000a002', '18000000-0000-4000-8000-000000000003', 'It was a draw.', now()) $$,
  '42501', null,
  'nor write it as superseded'
);
select lives_ok(
  $$ insert into public.result_flags (game_id, flagged_by, reason)
     values ('18000000-0000-4000-8000-00000000a002', '18000000-0000-4000-8000-000000000003', 'It was a draw.') $$,
  'Bob disputes the other one'
);
select tests.logout();
select is(
  (select array_agg((board, result_status, finalized_at = now(),
                     exists (select 1 from public.result_flags f where f.game_id = g.id and f.superseded_at is null))::text order by board)
     from public.games g
    where id in ('18000000-0000-4000-8000-00000000a001', '18000000-0000-4000-8000-00000000a002')),
  array['(1,final,t,f)', '(2,final,t,t)'],
  'both are final as of their reports, and the disputed one counts while it waits for an organizer'
);

-- A no-show claim: a player names who is missing, and the database the rest ----------------------------
select tests.paired_a_while_ago();
select tests.login_as('18000000-0000-4000-8000-000000000002');
select throws_ok(
  $$ insert into public.no_show_claims (game_id, claimed_by, absent_user_id, status)
     values ('18000000-0000-4000-8000-00000000a003', '18000000-0000-4000-8000-000000000002', '18000000-0000-4000-8000-000000000003', 'confirmed') $$,
  '42501', null,
  'Alice cannot write her claim as confirmed'
);
select throws_ok(
  $$ insert into public.no_show_claims (game_id, claimed_by, absent_user_id, resolved_by, resolved_at)
     values ('18000000-0000-4000-8000-00000000a003', '18000000-0000-4000-8000-000000000002', '18000000-0000-4000-8000-000000000003',
             '18000000-0000-4000-8000-000000000002', now()) $$,
  '42501', null,
  'nor as resolved by anyone'
);
select throws_ok(
  $$ insert into public.no_show_claims (game_id, claimed_by, absent_user_id, created_at)
     values ('18000000-0000-4000-8000-00000000a003', '18000000-0000-4000-8000-000000000002', '18000000-0000-4000-8000-000000000003', now() - interval '1 hour') $$,
  '42501', null,
  'nor date it back'
);
select lives_ok(
  $$ insert into public.no_show_claims (id, game_id, claimed_by, absent_user_id, note)
     values ('18000000-0000-4000-8000-00000000c003', '18000000-0000-4000-8000-00000000a003', '18000000-0000-4000-8000-000000000002',
             '18000000-0000-4000-8000-000000000003', 'Not at the board') $$,
  'Alice claims Bob is not here, with a note'
);

-- Organizers still settle it the way they did ---------------------------------------------------------
select tests.login_as('18000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ update public.no_show_claims set status = 'confirmed' where id = '18000000-0000-4000-8000-00000000c003' $$,
  'the organizer confirms the claim'
);
select tests.logout();
select is(
  (select (result, result_status)::text from public.games where id = '18000000-0000-4000-8000-00000000a003'),
  '(+/-,final)',
  'and the game is a forfeit win for Alice'
);

select * from finish();
rollback;
