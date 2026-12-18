-- An organizer's result settles an open no-show claim on that game:
-- games_reject_a_claim_on_an_organizers_result(). A claim made just before an organizer sets the
-- result is rejected by it, in the organizer's name and audited, and stops holding up the next round.
-- A player's report, an organizer's report of their own game, and the service role's writes leave a
-- claim for an organizer; upholding a claim still makes its forfeit.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

select tests.create_user('66000000-0000-4000-8000-000000000001', 'Olive Organizer', 'organizer');
select tests.create_user('66000000-0000-4000-8000-000000000002', 'Alice');
select tests.create_user('66000000-0000-4000-8000-000000000003', 'Bob');
select tests.create_user('66000000-0000-4000-8000-000000000004', 'Carol');
select tests.create_user('66000000-0000-4000-8000-000000000005', 'Dev');
select tests.create_user('66000000-0000-4000-8000-000000000006', 'Pia Organizer', 'organizer');
select tests.create_user('66000000-0000-4000-8000-000000000007', 'Eve');

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings, auto_rounds)
values ('66000000-0000-4000-8000-00000000e001', 'Tonight', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 5}', true);
insert into public.event_checkins (event_id, user_id)
select '66000000-0000-4000-8000-00000000e001', id from public.profiles where id::text like '66000000-%' and id <> '66000000-0000-4000-8000-000000000001';
insert into public.rounds (id, event_id, number, status)
values ('66000000-0000-4000-8000-00000000f001', '66000000-0000-4000-8000-00000000e001', 1, 'in_progress');
insert into public.games (id, round_id, board, white_id, black_id) values
  ('66000000-0000-4000-8000-00000000a001', '66000000-0000-4000-8000-00000000f001', 1, '66000000-0000-4000-8000-000000000002', '66000000-0000-4000-8000-000000000003'),
  ('66000000-0000-4000-8000-00000000a002', '66000000-0000-4000-8000-00000000f001', 2, '66000000-0000-4000-8000-000000000004', '66000000-0000-4000-8000-000000000005'),
  ('66000000-0000-4000-8000-00000000a003', '66000000-0000-4000-8000-00000000f001', 3, '66000000-0000-4000-8000-000000000006', '66000000-0000-4000-8000-000000000007');
update public.games set result = '1-0', result_status = 'final' where id = '66000000-0000-4000-8000-00000000a002';

-- An organizer's result rejects the claim --------------------------------------------------------------
select tests.paired_a_while_ago();
select tests.login_as('66000000-0000-4000-8000-000000000002');
insert into public.no_show_claims (id, game_id, claimed_by, absent_user_id)
values ('66000000-0000-4000-8000-00000000c001', '66000000-0000-4000-8000-00000000a001', '66000000-0000-4000-8000-000000000002', '66000000-0000-4000-8000-000000000003');
select tests.logout();
select ok(not public.next_round_ready('66000000-0000-4000-8000-00000000e001'),
  'before: the claim holds the next round up, with round 1''s other games done but one');

select tests.login_as('66000000-0000-4000-8000-000000000001');
update public.games set result = '0-1', result_status = 'final' where id = '66000000-0000-4000-8000-00000000a001';
select tests.logout();
select results_eq(
  $$ select status::text, resolved_by, resolved_at is not null from public.no_show_claims where id = '66000000-0000-4000-8000-00000000c001' $$,
  $$ values ('rejected'::text, '66000000-0000-4000-8000-000000000001'::uuid, true) $$,
  'Olive setting the result rejects the claim, in her name'
);
select results_eq(
  $$ select result::text, result_status::text from public.games where id = '66000000-0000-4000-8000-00000000a001' $$,
  $$ values ('0-1'::text, 'final'::text) $$,
  'and the game has her result, not a forfeit'
);
select is((select actor_id from public.audit_log where table_name = 'no_show_claims' and row_id = '66000000-0000-4000-8000-00000000c001'
            and action = 'UPDATE' and new_value ->> 'status' = 'rejected'), '66000000-0000-4000-8000-000000000001'::uuid,
  'the rejection is in the audit log, under Olive');
select is((select count(*)::integer from public.event_checkins where event_id = '66000000-0000-4000-8000-00000000e001'
            and user_id = '66000000-0000-4000-8000-000000000003'), 1,
  'a rejected claim checks nobody out');

-- Board 3 has no result yet.
select ok(not public.next_round_ready('66000000-0000-4000-8000-00000000e001'), 'the round still waits for board 3');

-- A report leaves the claim for an organizer, even an organizer's own --------------------------------------
-- Eve claims Pia never came; Pia, an organizer playing tonight, reports a win. They disagree, so the
-- claim waits for another organizer.
select tests.login_as('66000000-0000-4000-8000-000000000007');
insert into public.no_show_claims (id, game_id, claimed_by, absent_user_id)
values ('66000000-0000-4000-8000-00000000c003', '66000000-0000-4000-8000-00000000a003', '66000000-0000-4000-8000-000000000007', '66000000-0000-4000-8000-000000000006');
select tests.login_as('66000000-0000-4000-8000-000000000006');
insert into public.result_submissions (game_id, submitted_by, result)
values ('66000000-0000-4000-8000-00000000a003', '66000000-0000-4000-8000-000000000006', '1-0');
select tests.logout();
select is((select result_status::text from public.games where id = '66000000-0000-4000-8000-00000000a003'), 'final',
  'Pia''s report stands');
select is((select status::text from public.no_show_claims where id = '66000000-0000-4000-8000-00000000c003'), 'pending',
  'and Eve''s claim is still open, for an organizer to decide');
select ok(not public.next_round_ready('66000000-0000-4000-8000-00000000e001'), 'so it still holds the next round up');

-- A correction by an organizer settles it.
select tests.login_as('66000000-0000-4000-8000-000000000001');
update public.games set result = '1/2-1/2' where id = '66000000-0000-4000-8000-00000000a003';
select tests.logout();
select is((select status::text from public.no_show_claims where id = '66000000-0000-4000-8000-00000000c003'), 'rejected',
  'Olive correcting the reported result rejects the claim');
select ok(public.next_round_ready('66000000-0000-4000-8000-00000000e001'), 'and round 2 is ready to start by itself');

-- The service role's writes leave a claim alone ------------------------------------------------------------
insert into public.rounds (id, event_id, number, status)
values ('66000000-0000-4000-8000-00000000f002', '66000000-0000-4000-8000-00000000e001', 2, 'in_progress');
insert into public.games (id, round_id, board, white_id, black_id) values
  ('66000000-0000-4000-8000-00000000b001', '66000000-0000-4000-8000-00000000f002', 1, '66000000-0000-4000-8000-000000000002', '66000000-0000-4000-8000-000000000004'),
  ('66000000-0000-4000-8000-00000000b002', '66000000-0000-4000-8000-00000000f002', 2, '66000000-0000-4000-8000-000000000003', '66000000-0000-4000-8000-000000000005');
select tests.paired_a_while_ago();
select tests.login_as('66000000-0000-4000-8000-000000000002');
insert into public.no_show_claims (id, game_id, claimed_by, absent_user_id)
values ('66000000-0000-4000-8000-00000000c004', '66000000-0000-4000-8000-00000000b001', '66000000-0000-4000-8000-000000000002', '66000000-0000-4000-8000-000000000004');
select tests.login_service_role();
update public.games set result = '-/-', result_status = 'final' where id = '66000000-0000-4000-8000-00000000b001';
select tests.logout();
select is((select status::text from public.no_show_claims where id = '66000000-0000-4000-8000-00000000c004'), 'pending',
  'a write by the service role (pairing, closing) is not an organizer deciding');
update public.games set result = null, result_status = 'pending' where id = '66000000-0000-4000-8000-00000000b001';

-- Upholding a claim is unchanged ---------------------------------------------------------------------------
select tests.login_as('66000000-0000-4000-8000-000000000001');
update public.no_show_claims set status = 'confirmed' where id = '66000000-0000-4000-8000-00000000c004';
select tests.logout();
select results_eq(
  $$ select c.status::text, g.result::text, g.result_status::text from public.no_show_claims c join public.games g on g.id = c.game_id
     where c.id = '66000000-0000-4000-8000-00000000c004' $$,
  $$ values ('confirmed'::text, '+/-'::text, 'final'::text) $$,
  'an upheld claim stays upheld, and the game is the forfeit it makes'
);

-- A game with no claim: setting its result changes no claim.
select tests.login_as('66000000-0000-4000-8000-000000000001');
update public.games set result = '1-0', result_status = 'final' where id = '66000000-0000-4000-8000-00000000b002';
select tests.logout();
select is((select count(*)::integer from public.no_show_claims where game_id::text like '66000000-%'), 3, 'and no claim was made or lost by any of this');

select ok(not has_function_privilege('authenticated', 'public.games_reject_a_claim_on_an_organizers_result()', 'EXECUTE'),
  'the trigger''s function is not for calling through the API');

select * from finish();
rollback;
