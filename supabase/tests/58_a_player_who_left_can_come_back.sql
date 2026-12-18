-- A player who left can come back by themselves:
-- after the check-in window has closed, a player who has played tonight checks themselves back in
-- while the night is open; one who hasn't played still can't, nor anyone on a night that is closed,
-- nor anyone for someone else.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- A Swiss night of this file's, starting two hours from now, check-in open from an hour ago.

select tests.create_user('58000000-0000-4000-8000-000000000001', 'Olu Fiftyeight', 'organizer');
select tests.create_user('58000000-0000-4000-8000-000000000002', 'Sol Fiftyeight');
select tests.create_user('58000000-0000-4000-8000-000000000003', 'Bea Fiftyeight');
select tests.create_user('58000000-0000-4000-8000-000000000004', 'Late Fiftyeight');

-- Check-in closed an hour ago; round 1 was played by Sol and Bea.
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  ('58000000-0000-4000-8000-00000000e001', 'Tonight', 'swiss', 'open', now() - interval '2 hours', now() - interval '3 hours', now() - interval '1 hour', '{"rounds": 3}');
insert into public.event_checkins (event_id, user_id) values
  ('58000000-0000-4000-8000-00000000e001', '58000000-0000-4000-8000-000000000002'),
  ('58000000-0000-4000-8000-00000000e001', '58000000-0000-4000-8000-000000000003');
insert into public.rounds (id, event_id, number, status) values ('58000000-0000-4000-8000-0000000000f1', '58000000-0000-4000-8000-00000000e001', 1, 'in_progress');
insert into public.games (round_id, board, white_id, black_id, result, result_status) values
  ('58000000-0000-4000-8000-0000000000f1', 1, '58000000-0000-4000-8000-000000000002', '58000000-0000-4000-8000-000000000003', '1-0', 'final');

-- Sol steps out: "I'm leaving".
select tests.login_as('58000000-0000-4000-8000-000000000002');
delete from public.event_checkins where event_id = '58000000-0000-4000-8000-00000000e001' and user_id = '58000000-0000-4000-8000-000000000002';
select is((select count(*)::integer from public.event_checkins where event_id = '58000000-0000-4000-8000-00000000e001' and user_id = '58000000-0000-4000-8000-000000000002'), 0,
  'Sol has left');
select lives_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('58000000-0000-4000-8000-00000000e001', '58000000-0000-4000-8000-000000000002') $$,
  'and checks himself back in, though check-in has closed: he played tonight'
);
select throws_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('58000000-0000-4000-8000-00000000e001', '58000000-0000-4000-8000-000000000003') $$,
  '42501', null, 'not anyone else'
);
select tests.login_as('58000000-0000-4000-8000-000000000004');
select throws_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('58000000-0000-4000-8000-00000000e001', '58000000-0000-4000-8000-000000000004') $$,
  '42501', null, 'someone who has not played tonight still needs the window, or an organizer'
);
select tests.login_as('58000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('58000000-0000-4000-8000-00000000e001', '58000000-0000-4000-8000-000000000004') $$,
  'an organizer can still check anyone in'
);

-- A closed night takes nobody back.
select tests.logout();
delete from public.event_checkins where event_id = '58000000-0000-4000-8000-00000000e001' and user_id = '58000000-0000-4000-8000-000000000003';
update public.events set status = 'cancelled' where id = '58000000-0000-4000-8000-00000000e001';
select tests.login_as('58000000-0000-4000-8000-000000000003');
select throws_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('58000000-0000-4000-8000-00000000e001', '58000000-0000-4000-8000-000000000003') $$,
  '42501', null, 'only while the night is open'
);
select tests.logout();

select ok(
  has_function_privilege('authenticated', 'public.played_tonight(uuid, uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.played_tonight(uuid, uuid)', 'EXECUTE'),
  'played_tonight() is for signed-in members only'
);

select * from finish();
rollback;
