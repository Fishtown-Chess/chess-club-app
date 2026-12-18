-- Requested byes without limits: a
-- zero-point bye, so a player asks for any round not yet paired, at any time of the night, the last
-- round included, as many as they like; an organizer gives one the same way. The rest of the rules
-- (checked in, an open Swiss night, a round not yet paired) are in 32_requested_byes.sql.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.paired_through(p_event uuid, p_through integer)
returns void language sql as $$
  insert into public.rounds (event_id, number, status)
  select p_event, n, 'pending' from generate_series(1, p_through) n
  on conflict (event_id, section_id, number) do nothing;
$$;

-- Ana and Bo play; Olu organizes.
select tests.create_user('50000000-0000-4000-8000-000000000001', 'Ana');
select tests.create_user('50000000-0000-4000-8000-000000000002', 'Bo');
select tests.create_user('50000000-0000-4000-8000-000000000011', 'Olu', 'organizer');
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  ('50000000-0000-4000-8000-00000000e005', 'Five rounds', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 5}');
insert into public.event_checkins (event_id, user_id) values
  ('50000000-0000-4000-8000-00000000e005', '50000000-0000-4000-8000-000000000001'),
  ('50000000-0000-4000-8000-00000000e005', '50000000-0000-4000-8000-000000000002'),
  ('50000000-0000-4000-8000-00000000e005', '50000000-0000-4000-8000-000000000011');

-- Late in the night, the last round, more than one -------------------------------------------------
select tests.paired_through('50000000-0000-4000-8000-00000000e005', 3);
select tests.login_as('50000000-0000-4000-8000-000000000001');
select is(public.request_bye('50000000-0000-4000-8000-00000000e005', 4) ->> 'created', 'true',
  'with round 3 of five paired, Ana asks for round 4 herself: there is no first-half line');
select is(public.request_bye('50000000-0000-4000-8000-00000000e005', 5) ->> 'created', 'true',
  'and for round 5, the last, as well: as many as she likes');
select is(public.request_bye('50000000-0000-4000-8000-00000000e005', 5) ->> 'created', 'false',
  'asking again for round 5 is the request she has');
select is(
  (select array_agg(round order by round) from public.bye_requests
    where event_id = '50000000-0000-4000-8000-00000000e005' and user_id = '50000000-0000-4000-8000-000000000001'),
  array[4, 5], 'she has rounds 4 and 5 waiting');
select throws_ok(
  $$ select public.request_bye('50000000-0000-4000-8000-00000000e005', 3) $$,
  'FSC03', 'round 3 is paired already', 'a round already paired is still too late'
);

-- An organizer, the same way --------------------------------------------------------------------
select tests.login_as('50000000-0000-4000-8000-000000000011');
select is(public.request_bye('50000000-0000-4000-8000-00000000e005', 5, '50000000-0000-4000-8000-000000000002') ->> 'created', 'true',
  'Olu gives Bo the last round');
select tests.logout();

select ok(
  (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'public.bye_requests_follow_the_rules()'::regprocedure),
  'the rules trigger is still a security definer with an empty search_path'
);
select ok(
  not has_function_privilege('authenticated', 'public.bye_requests_follow_the_rules()', 'execute')
  and not has_function_privilege('anon', 'public.bye_requests_follow_the_rules()', 'execute'),
  'and nobody calls it directly'
);

select * from finish();
rollback;
