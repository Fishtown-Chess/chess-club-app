-- The next round starts by itself and a casual night by the
-- clock: when a night's next
-- round is ready to be paired by itself (every result in, not held, the setting on, never round 1 nor
-- after the last planned round), a hold let go when a round is paired, and a casual night paired at
-- its start time and closed four hours after. The pairing in the request that makes the last result
-- count is 79's; the countdown and the schedule that asked pair-round are gone.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('55000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

create or replace function tests.ready(p_event uuid)
returns boolean language sql security definer set search_path = '' as $$ select public.next_round_ready(p_event) $$;

select tests.create_user(tests.id(n::text), 'Auto ' || n) from generate_series(1, 4) n;
select tests.create_user(tests.id('9'), 'Ola Fiftyfive', 'organizer');

-- A three-round Swiss night, round 1 paired on two boards.
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings, created_by)
values (tests.id('e1'), 'Fiftyfive', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '3 hours', '{"rounds": 3}', tests.id('9'));
insert into public.event_checkins (event_id, user_id) select tests.id('e1'), tests.id(n::text) from generate_series(1, 4) n;

select is(tests.ready(tests.id('e1')), false, 'round 1 is never paired by itself');
insert into public.rounds (id, event_id, number, status) values (tests.id('f1'), tests.id('e1'), 1, 'in_progress');
insert into public.games (id, round_id, board, white_id, black_id) values
  (tests.id('a11'), tests.id('f1'), 1, tests.id('1'), tests.id('2')),
  (tests.id('a12'), tests.id('f1'), 2, tests.id('3'), tests.id('4'));

-- Ready ------------------------------------------------------------------------------------------------
select is(tests.ready(tests.id('e1')), false, 'nothing is ready while round 1 is being played');
select is((select auto_rounds from public.events where id = tests.id('e1')), true, 'a night starts its rounds by itself unless told not to');
select tests.login_as(tests.id('1'));
insert into public.result_submissions (game_id, submitted_by, result) values (tests.id('a11'), tests.id('1'), '1-0');
select tests.logout();
select is(tests.ready(tests.id('e1')), false, 'nor with one board still playing');
select tests.login_as(tests.id('4'));
insert into public.result_submissions (game_id, submitted_by, result) values (tests.id('a12'), tests.id('4'), '0-1');
select tests.logout();
select is(tests.ready(tests.id('e1')), true, 'the last result in: round 2 is ready');

-- A dispute holds nothing up.
select tests.login_as(tests.id('2'));
insert into public.result_flags (game_id, flagged_by, reason) values (tests.id('a11'), tests.id('2'), 'I won');
select tests.logout();
select is(tests.ready(tests.id('e1')), true, 'a dispute leaves it ready');

-- A game sent back makes it not ready; its result makes it ready again.
select tests.login_as(tests.id('9'));
update public.games set result_status = 'pending' where id = tests.id('a12');
select tests.logout();
select is(tests.ready(tests.id('e1')), false, 'a game sent back to no result is not ready');
select tests.login_as(tests.id('9'));
update public.games set result = '1/2-1/2', result_status = 'final' where id = tests.id('a12');
select tests.logout();
select is(tests.ready(tests.id('e1')), true, 'and with its result it is ready again');

-- Hold, and the setting.
select tests.login_as(tests.id('9'));
update public.events set next_round_held = true where id = tests.id('e1');
select is(tests.ready(tests.id('e1')), false, 'a held night is not paired by itself');
update public.events set next_round_held = false where id = tests.id('e1');
select is(tests.ready(tests.id('e1')), true, 'taking the hold back');
update public.events set auto_rounds = false where id = tests.id('e1');
select is(tests.ready(tests.id('e1')), false, 'a night set to start rounds by hand is not paired by itself');
update public.events set auto_rounds = true where id = tests.id('e1');
update public.events set next_round_held = true where id = tests.id('e1');
select tests.logout();

-- A player cannot hold it.
select tests.login_as(tests.id('1'));
update public.events set next_round_held = false where id = tests.id('e1');
select tests.logout();
select is((select next_round_held from public.events where id = tests.id('e1')), true, 'a player''s write to the night changes nothing');

-- Pairing lets the hold go.
insert into public.rounds (id, event_id, number, status) values (tests.id('f2'), tests.id('e1'), 2, 'in_progress');
insert into public.games (id, round_id, board, white_id, black_id) values
  (tests.id('a21'), tests.id('f2'), 1, tests.id('4'), tests.id('1')),
  (tests.id('a22'), tests.id('f2'), 2, tests.id('2'), tests.id('3'));
select is((select next_round_held from public.events where id = tests.id('e1')), false, 'a round paired lets the hold go');
select is(tests.ready(tests.id('e1')), false, 'and its games with no result leave nothing ready');

-- The last planned round: nothing comes after it.
insert into public.rounds (id, event_id, number, status) values (tests.id('f3'), tests.id('e1'), 3, 'in_progress');
update public.games set result = '1-0', result_status = 'final' where round_id = tests.id('f2');
select is(tests.ready(tests.id('e1')), false, 'after the last planned round nothing is ready');

-- The countdown and the schedule are gone ---------------------------------------------------------------------
select hasnt_column('public', 'events', 'next_round_due_at', 'a night has no due time');
select hasnt_column('public', 'event_sections', 'next_round_due_at', 'nor a section');
select ok(to_regprocedure('public.start_due_rounds()') is null and to_regprocedure('public.scheduled_function_target()') is null
          and to_regprocedure('public.next_round_wait()') is null and to_regprocedure('public.refresh_next_round(uuid)') is null,
  'no schedule asks pair-round, and nothing reads a key from Vault');
select is_empty($$ select 1 from cron.job where jobname = 'start-due-rounds' $$, 'the start-due-rounds job is gone');
select isnt_empty($$ select 1 from cron.job where jobname = 'casual-nights' and schedule = '* * * * *'
                      and command = 'select public.pair_and_close_casual_nights()' $$,
  'and the casual nights'' job runs every minute, in SQL alone');
select ok(
  not has_function_privilege('authenticated', 'public.pair_and_close_casual_nights()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.pair_and_close_casual_nights()', 'EXECUTE'),
  'the job cannot be called through the API'
);

-- A casual night by the clock ------------------------------------------------------------------------------------
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at) values
  (tests.id('c1'), 'Casual soon', 'casual', 'open', now() + interval '10 minutes', now() - interval '1 hour', now() + interval '3 hours'),
  (tests.id('c2'), 'Casual started', 'casual', 'open', now() - interval '1 minute', now() - interval '1 hour', now() + interval '3 hours'),
  (tests.id('c3'), 'Casual late', 'casual', 'open', now() - interval '5 hours', now() - interval '6 hours', now() - interval '1 hour');
insert into public.event_checkins (event_id, user_id)
select e, tests.id(n::text) from unnest(array[tests.id('c1'), tests.id('c2'), tests.id('c3')]) e, generate_series(1, 4) n;
select is(public.pair_and_close_casual_nights(), 3, 'the job pairs the casual nights that have started and closes the one four hours on');
select results_eq(
  format($$ select e.id, e.status::text, (select count(*)::integer from public.rounds r where r.event_id = e.id)
              from public.events e where e.id in (%L, %L, %L) order by e.name $$, tests.id('c3'), tests.id('c1'), tests.id('c2')),
  format($$ values (%L::uuid, 'closed', 1), (%L::uuid, 'open', 0), (%L::uuid, 'open', 1) $$, tests.id('c3'), tests.id('c1'), tests.id('c2')),
  'one starting in ten minutes waits; one started a minute ago is paired; one five hours on is paired and closed'
);
select is(public.pair_and_close_casual_nights(), 0, 'and the next run has nothing left to do');

select * from finish();
rollback;
