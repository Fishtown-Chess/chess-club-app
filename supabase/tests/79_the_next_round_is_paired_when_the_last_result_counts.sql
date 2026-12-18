-- The next round is paired when the last result counts:
--   - a write that can finish a round is refused from the browser: a report, any write to a game,
--     settling a no-show claim, "It stands" and "Undo";
--   - the edge functions make each through a service-role function that writes as the person
--     (speak_for()), so the policies decide as they did: who may report, who runs the night, a result
--     as the screen saw it; and the audit log names the organizer, as for their own tap;
--   - each answers `due`, the round the write made ready to pair, and only then: not for the first
--     result of a round, a held night, a night started by hand, or after the last planned round;
--   - and leaves the transaction as it found it.
-- A dispute and a claim stay the browser's (52, 07). The pairing itself is the functions' (tests in
-- supabase/functions/tests/pair-round.test.ts); a night in sections is 78's.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('79000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

select tests.create_user(tests.id(n::text), 'Seventynine ' || n) from generate_series(1, 6) n;
select tests.create_user(tests.id('9'), 'Ola Seventynine', 'organizer');
select tests.create_user(tests.id('8'), 'Una Unlisted', 'organizer', false);

-- A three-round Swiss night, round 1 paired on three boards.
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings, created_by)
values (tests.id('e1'), 'Seventynine', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '3 hours', '{"rounds": 3}', tests.id('9'));
insert into public.event_checkins (event_id, user_id) select tests.id('e1'), tests.id(n::text) from generate_series(1, 6) n;
insert into public.rounds (id, event_id, number, status, created_at)
values (tests.id('f1'), tests.id('e1'), 1, 'in_progress', now() - interval '20 minutes');
insert into public.games (id, round_id, board, white_id, black_id) values
  (tests.id('a11'), tests.id('f1'), 1, tests.id('1'), tests.id('2')),
  (tests.id('a12'), tests.id('f1'), 2, tests.id('3'), tests.id('4')),
  (tests.id('a13'), tests.id('f1'), 3, tests.id('5'), tests.id('6'));

-- 1. The browser cannot make these writes itself -----------------------------------------------------------
select tests.login_as_browser(tests.id('1'));
select throws_ok(
  format($$ insert into public.result_submissions (game_id, submitted_by, result) values (%L, %L, '1-0') $$, tests.id('a11'), tests.id('1')),
  '42501', 'This is written through the club''s functions, not directly (result_submissions).',
  'a player''s report straight from the browser is refused');
select tests.login_as_browser(tests.id('9'));
select throws_ok(
  format($$ update public.games set result = '1-0', result_status = 'final' where id = %L $$, tests.id('a11')),
  '42501', 'This is written through the club''s functions, not directly (games).',
  'so is an organizer''s result');
select throws_ok(format($$ delete from public.games where id = %L $$, tests.id('a13')),
  '42501', null, 'and taking a game away, which could leave a round with every result in');
select throws_ok(
  format($$ insert into public.games (round_id, board, white_id, black_id) values (%L, 4, %L, null) $$, tests.id('f1'), tests.id('9')),
  '42501', null, 'or adding one');
select throws_ok(format($$ select public.settle_dispute(%L) $$, tests.id('a11')),
  '42501', 'This is written through the club''s functions, not directly (settle_dispute).', '"It stands" from the browser');
select throws_ok(format($$ select public.restore_report(%L, '1-0') $$, tests.id('a11')),
  '42501', 'This is written through the club''s functions, not directly (restore_report).', 'and "Undo"');
select tests.logout();
select is((select count(*)::integer from public.result_submissions where game_id = tests.id('a11')), 0, 'nothing was written');

select ok(
  not has_function_privilege('authenticated', 'public.speak_for(uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.stop_speaking(text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.report_result_as(uuid, uuid, public.game_result)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.set_result_as(uuid, uuid, public.result_status, public.game_result, public.game_result)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.restore_report_as(uuid, uuid, public.game_result)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.settle_dispute_as(uuid, uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.settle_claim_as(uuid, uuid, boolean)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.round_ready_to_pair(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.report_result_as(uuid, uuid, public.game_result)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.speak_for(uuid)', 'EXECUTE'),
  'only the service role writes as someone, or asks what is ready');
select ok(
  has_function_privilege('service_role', 'public.report_result_as(uuid, uuid, public.game_result)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.set_result_as(uuid, uuid, public.result_status, public.game_result, public.game_result)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.settle_claim_as(uuid, uuid, boolean)', 'EXECUTE'),
  'which the edge functions use');

-- 2. A report through the function -----------------------------------------------------------------------------
select tests.login_service_role();
select is(public.report_result_as(tests.id('1'), tests.id('a11'), '1-0'), '{"due": null}'::jsonb,
  'the first report of the round makes nothing ready');
select ok(current_user = 'service_role' and auth.uid() is null and coalesce(current_setting('fscc.through_the_functions', true), '') = '',
  'and leaves the transaction as it found it: the service role, signed in as nobody');
select throws_ok(
  format($$ select public.report_result_as(%L, %L, '1-0') $$, tests.id('3'), tests.id('a11')),
  '42501', null, 'a player reports only their own game, as the policy has it');
select throws_ok(
  format($$ select public.report_result_as(%L, %L, '0-1') $$, tests.id('2'), tests.id('a11')),
  '42501', null, 'and only one with no result yet');
select is(public.report_result_as(tests.id('4'), tests.id('a12'), '0-1'), '{"due": null}'::jsonb, 'nor does the second');
select tests.logout();
select results_eq(
  format($$ select submitted_by, result::text, (select result_status::text from public.games where id = %L)
              from public.result_submissions where game_id = %L $$, tests.id('a11'), tests.id('a11')),
  format($$ values (%L::uuid, '1-0', 'final') $$, tests.id('1')),
  'the report is the player''s, and the game is final at once');
select is((select count(*)::integer from public.audit_log where table_name = 'result_submissions' and actor_id = tests.id('1')), 0,
  'a player''s own report is not audited, as from the browser');

select tests.login_service_role();
select is(public.report_result_as(tests.id('6'), tests.id('a13'), '1/2-1/2'),
  jsonb_build_object('due', jsonb_build_object('eventId', tests.id('e1'), 'round', 2)),
  'the last report of the round: round 2 is due');
select tests.logout();

-- 3. An organizer's result through the function -----------------------------------------------------------------
select tests.login_service_role();
select is(public.set_result_as(tests.id('8'), tests.id('a13'), 'final', '1-0', '1/2-1/2'),
  '{"changed": false, "due": null}'::jsonb, 'an organizer who does not run the night''s league changes nothing');
select is(public.set_result_as(tests.id('9'), tests.id('a13'), 'final', '1-0', '1-0'),
  '{"changed": false, "due": null}'::jsonb, 'nor does one whose screen saw another result');
select is(public.set_result_as(tests.id('9'), tests.id('a13'), 'final', null, '1/2-1/2'),
  '{"changed": true, "due": null}'::jsonb, 'sent back to no result, nothing is ready');
select is(public.set_result_as(tests.id('9'), tests.id('a13'), 'pending', '1-0', null),
  jsonb_build_object('changed', true, 'due', jsonb_build_object('eventId', tests.id('e1'), 'round', 2)),
  'and the organizer''s result makes round 2 due again');
select is(public.set_result_as(tests.id('9'), tests.id('a13'), 'final', '0-1', '1-0'),
  '{"changed": true, "due": null}'::jsonb, 'a correction to a round already over makes nothing newly due');
select tests.logout();
select is(
  (select count(*)::integer from public.audit_log
    where table_name = 'games' and row_id = tests.id('a13')::text and actor_id = tests.id('9') and actor_role = 'organizer'),
  3, 'each of the organizer''s results is audited in their name');

-- 4. Held, by hand, and the last round ------------------------------------------------------------------------
update public.games set result_status = 'pending' where id = tests.id('a13');
update public.events set next_round_held = true where id = tests.id('e1');
select tests.login_service_role();
select is(public.set_result_as(tests.id('9'), tests.id('a13'), 'pending', '1-0', null),
  '{"changed": true, "due": null}'::jsonb, 'a held night is not paired by itself');
select tests.logout();
update public.games set result_status = 'pending' where id = tests.id('a13');
update public.events set next_round_held = false, auto_rounds = false where id = tests.id('e1');
select tests.login_service_role();
select is(public.set_result_as(tests.id('9'), tests.id('a13'), 'pending', '1-0', null),
  '{"changed": true, "due": null}'::jsonb, 'nor one that starts its rounds by hand');
select tests.logout();
update public.events set auto_rounds = true where id = tests.id('e1');

insert into public.rounds (id, event_id, number, status, created_at) values
  (tests.id('f2'), tests.id('e1'), 2, 'complete', now() - interval '15 minutes'),
  (tests.id('f3'), tests.id('e1'), 3, 'in_progress', now() - interval '10 minutes');
insert into public.games (id, round_id, board, white_id, black_id, result, result_status) values
  (tests.id('a21'), tests.id('f2'), 1, tests.id('1'), tests.id('3'), '1-0', 'final'),
  (tests.id('a31'), tests.id('f3'), 1, tests.id('1'), tests.id('5'), null, 'pending');
select tests.login_service_role();
select is(public.report_result_as(tests.id('5'), tests.id('a31'), '0-1'), '{"due": null}'::jsonb,
  'nothing is due after the last planned round: the night waits for an organizer to close it');
select tests.logout();

-- 5. A no-show claim, a dispute, "Undo" ------------------------------------------------------------------------
-- Round 3 again, with a game a claim holds up.
delete from public.rounds where id = tests.id('f3');
insert into public.rounds (id, event_id, number, status, created_at) values (tests.id('f4'), tests.id('e1'), 3, 'in_progress', now() - interval '10 minutes');
update public.events set settings = '{"rounds": 4}' where id = tests.id('e1');
insert into public.games (id, round_id, board, white_id, black_id, result, result_status) values
  (tests.id('a41'), tests.id('f4'), 1, tests.id('1'), tests.id('2'), '1-0', 'final'),
  (tests.id('a42'), tests.id('f4'), 2, tests.id('3'), tests.id('4'), null, 'pending');
select tests.login_as_browser(tests.id('3'));
insert into public.no_show_claims (id, game_id, claimed_by, absent_user_id) values (tests.id('c1'), tests.id('a42'), tests.id('3'), tests.id('4'));
select tests.login_as_browser(tests.id('9'));
select throws_ok(
  format($$ update public.no_show_claims set status = 'confirmed' where id = %L $$, tests.id('c1')),
  '42501', 'This is written through the club''s functions, not directly (no_show_claims).',
  'a claim is still the player''s to make from the browser, and the organizer settles it through the functions');
select tests.login_service_role();
select is(public.settle_claim_as(tests.id('8'), tests.id('c1'), true), '{"changed": false, "due": null}'::jsonb,
  'an organizer who does not run the night cannot settle it');
select is(public.settle_claim_as(tests.id('9'), tests.id('c1'), true),
  jsonb_build_object('changed', true, 'due', jsonb_build_object('eventId', tests.id('e1'), 'round', 4)),
  'upheld, the game is the forfeit it makes, and round 4 is due');
select is(public.settle_claim_as(tests.id('9'), tests.id('c1'), false), '{"changed": false, "due": null}'::jsonb,
  'a settled claim stays settled');
select tests.logout();
select results_eq(format($$ select result::text, result_status::text from public.games where id = %L $$, tests.id('a42')),
  $$ values ('+/-', 'final') $$, 'the forfeit, as an upheld claim has always written it');

-- A report from before reports were final at once held by its dispute: "It stands" settles it.
update public.games set result = '1-0', result_status = 'flagged' where id = tests.id('a42');
select tests.login_service_role();
select is(public.settle_dispute_as(tests.id('9'), tests.id('a42')),
  jsonb_build_object('settled', true, 'due', jsonb_build_object('eventId', tests.id('e1'), 'round', 4)),
  '"It stands" on a game a dispute held makes round 4 due');
select throws_ok(format($$ select public.settle_dispute_as(%L, %L) $$, tests.id('3'), tests.id('a42')),
  '42501', 'only an organizer or an admin settles a dispute', 'a player cannot say it stands');
select tests.logout();

-- "Undo": an organizer's result over a player's report, taken back within the minute.
update public.games set result = null, result_status = 'pending' where id = tests.id('a41');
update public.result_submissions set superseded_at = now() where game_id = tests.id('a41');
select tests.login_service_role();
select is(public.report_result_as(tests.id('1'), tests.id('a41'), '1-0'),
  jsonb_build_object('due', jsonb_build_object('eventId', tests.id('e1'), 'round', 4)), 'Ana reports her game again, the last of round 3');
select is(public.set_result_as(tests.id('9'), tests.id('a41'), 'final', '0-1', '1-0') ->> 'changed', 'true', 'Ola sets another result');
select is(public.restore_report_as(tests.id('9'), tests.id('a41'), '0-1'), '{"due": null, "restored": true}'::jsonb,
  'and puts Ana''s report back, with nothing newly due');
select throws_ok(format($$ select public.restore_report_as(%L, %L, '1-0') $$, tests.id('3'), tests.id('a41')),
  '42501', 'only an organizer or an admin puts a report back', 'a player cannot');
select tests.logout();

select * from finish();
rollback;
