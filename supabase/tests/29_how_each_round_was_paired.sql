-- How each round was paired: rounds.pairing, written by write_paired_round()
-- and fixed once written. Which round comes from a round robin's schedule is decided in
-- packages/rules and tested there and in supabase/functions/tests; this is what the database keeps
-- and what it refuses.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- tests.seen(event)                  every game of a night and its result, as the edge function sends them
-- tests.board(board, white, black)   one board for write_paired_round()
-- tests.play(event, round)           every game of a round final, White winning
-- tests.pairings(event)              how each round of a night was paired, in order

create or replace function tests.seen(p_event uuid)
returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_array(g.id, g.result)), '[]'::jsonb)
    from public.games g join public.rounds r on r.id = g.round_id
   where r.event_id = p_event;
$$;
grant execute on function tests.seen(uuid) to service_role;

create or replace function tests.board(p_board integer, p_white uuid, p_black uuid)
returns jsonb language sql as $$
  select jsonb_build_object('board', p_board, 'white', p_white, 'black', p_black);
$$;
grant execute on function tests.board(integer, uuid, uuid) to service_role;

create or replace function tests.play(p_event uuid, p_round integer)
returns void language sql as $$
  update public.games g set result = '1-0', result_status = 'final'
    from public.rounds r
   where r.id = g.round_id and r.event_id = p_event and r.number = p_round and g.black_id is not null;
$$;

create or replace function tests.pairings(p_event uuid)
returns text[] language sql as $$
  select coalesce(array_agg(r.pairing::text order by r.number), '{}') from public.rounds r where r.event_id = p_event;
$$;

select tests.create_user('29000000-0000-4000-8000-000000000001', 'Ana');
select tests.create_user('29000000-0000-4000-8000-000000000002', 'Bo');
select tests.create_user('29000000-0000-4000-8000-000000000003', 'Cy');
select tests.create_user('29000000-0000-4000-8000-000000000004', 'Di');
select tests.create_user('29000000-0000-4000-8000-000000000011', 'Olu', 'organizer');

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  ('29000000-0000-4000-8000-00000000e001', 'A small room', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 5}'),
  ('29000000-0000-4000-8000-00000000e002', 'A Swiss night', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 5}');

-- The column ----------------------------------------------------------------------------------------
select has_type('public', 'round_pairing', 'there is a type for how a round was paired');
select enum_has_labels('public', 'round_pairing', array['swiss', 'round_robin', 'casual'], 'a round is paired as a Swiss, from a round robin, or once for a casual night');
select col_type_is('public', 'rounds', 'pairing', 'round_pairing', 'a round says how it was paired');
select col_not_null('public', 'rounds', 'pairing', 'always');
select col_default_is('public', 'rounds', 'pairing', 'swiss', 'and as a Swiss unless told otherwise');

-- A round written the way a round was written before this: by an organizer through the API, as the
-- seed and the older tests do, with no word about how it was paired.
select tests.login_as('29000000-0000-4000-8000-000000000011');
insert into public.rounds (event_id, number) values ('29000000-0000-4000-8000-00000000e002', 1);
select tests.logout();
select is(tests.pairings('29000000-0000-4000-8000-00000000e002'), array['swiss'], 'a round written with no pairing is a Swiss round');
delete from public.rounds where event_id = '29000000-0000-4000-8000-00000000e002';

-- Who may call the function -------------------------------------------------------------------------
select is(
  (select count(*)::integer from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'write_paired_round'),
  1,
  'there is one write_paired_round(): the one from before this was dropped, not left beside it'
);
select tests.login_as('29000000-0000-4000-8000-000000000011');
select throws_ok(
  $$ select public.write_paired_round('29000000-0000-4000-8000-00000000e001', 1, '[]', '[]', '29000000-0000-4000-8000-000000000011', 'round_robin') $$,
  '42501', null, 'an organizer cannot call write_paired_round() through the API, with a pairing or without'
);
select tests.login_anon();
select throws_ok(
  $$ select public.write_paired_round('29000000-0000-4000-8000-00000000e001', 1, '[]', '[]', '29000000-0000-4000-8000-000000000011', 'round_robin') $$,
  '42501', null, 'nor can an anonymous visitor'
);
select tests.logout();
select ok(
  not has_function_privilege('authenticated', 'public.rounds_pairing_is_fixed()', 'execute')
  and not has_function_privilege('anon', 'public.rounds_pairing_is_fixed()', 'execute'),
  'the trigger function is nobody''s to call'
);

-- A Swiss night, paired as before -------------------------------------------------------------------
select tests.login_service_role();
select is(
  (public.write_paired_round('29000000-0000-4000-8000-00000000e002', 1,
     jsonb_build_array(tests.board(1, '29000000-0000-4000-8000-000000000001', '29000000-0000-4000-8000-000000000003'), tests.board(2, '29000000-0000-4000-8000-000000000004', '29000000-0000-4000-8000-000000000002')),
     tests.seen('29000000-0000-4000-8000-00000000e002'), '29000000-0000-4000-8000-000000000011')) ->> 'created',
  'true',
  'a caller that names no pairing, as pair-round did before this, still writes its round'
);
select tests.logout();
select is(tests.pairings('29000000-0000-4000-8000-00000000e002'), array['swiss'], 'and it is a Swiss round');
select tests.play('29000000-0000-4000-8000-00000000e002', 1);
select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round('29000000-0000-4000-8000-00000000e002', 2,
       jsonb_build_array(tests.board(1, '29000000-0000-4000-8000-000000000001', '29000000-0000-4000-8000-000000000002'), tests.board(2, '29000000-0000-4000-8000-000000000003', '29000000-0000-4000-8000-000000000004')),
       tests.seen('29000000-0000-4000-8000-00000000e002'), '29000000-0000-4000-8000-000000000011', 'round_robin') $$,
  '22023', 'round 2 cannot come from a round robin: round 1 was paired as a Swiss',
  'a night that began as a Swiss cannot turn into a round robin: the choice was made with round 1'
);
select tests.logout();
select is(tests.pairings('29000000-0000-4000-8000-00000000e002'), array['swiss'], 'and nothing was written');
select is(
  (select count(*)::integer from public.games g join public.rounds r on r.id = g.round_id
    where r.event_id = '29000000-0000-4000-8000-00000000e002' and r.number = 1 and g.finalized_at is not null and g.result_status = 'final'),
  2,
  'round 1''s games are as they were'
);

-- A round robin ------------------------------------------------------------------------------------
select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round('29000000-0000-4000-8000-00000000e001', 1,
       jsonb_build_array(tests.board(1, '29000000-0000-4000-8000-000000000001', '29000000-0000-4000-8000-000000000004')),
       '[]', '29000000-0000-4000-8000-000000000011', null) $$,
  '22023', 'a round is paired as a Swiss or as a round robin', 'a round has to say how it was paired'
);
select is(
  (public.write_paired_round('29000000-0000-4000-8000-00000000e001', 1,
     jsonb_build_array(tests.board(1, '29000000-0000-4000-8000-000000000001', '29000000-0000-4000-8000-000000000004'), tests.board(2, '29000000-0000-4000-8000-000000000002', '29000000-0000-4000-8000-000000000003')),
     '[]', '29000000-0000-4000-8000-000000000011', 'round_robin')) ->> 'created',
  'true',
  'round 1 is written as a round robin'
);
select tests.logout();
select is(tests.pairings('29000000-0000-4000-8000-00000000e001'), array['round_robin'], 'and the round says so');
select is(
  (select new_value ->> 'pairing' from public.audit_log
    where actor_id = '29000000-0000-4000-8000-000000000011' and table_name = 'rounds' and action = 'INSERT'
      and row_id = (select id::text from public.rounds where event_id = '29000000-0000-4000-8000-00000000e001' and number = 1)),
  'round_robin',
  'and so does the audit log, against the organizer who chose it'
);

-- Fixed once written.
select tests.login_as('29000000-0000-4000-8000-000000000011');
select throws_ok(
  $$ update public.rounds set pairing = 'swiss' where event_id = '29000000-0000-4000-8000-00000000e001' and number = 1 $$,
  '23514', 'how round 1 was paired cannot be changed; unpair it and pair it again',
  'an organizer cannot change how a round was paired'
);
select lives_ok(
  $$ update public.rounds set started_at = now() where event_id = '29000000-0000-4000-8000-00000000e001' and number = 1 $$,
  'though the rest of the round is theirs to change, as before'
);
select tests.login_service_role();
select throws_ok(
  $$ update public.rounds set pairing = 'swiss' where event_id = '29000000-0000-4000-8000-00000000e001' and number = 1 $$,
  '23514', null, 'nor can the service role'
);
select tests.logout();
select throws_ok(
  $$ update public.rounds set pairing = 'round_robin' where event_id = '29000000-0000-4000-8000-00000000e002' and number = 1 $$,
  '23514', null, 'and a Swiss round cannot be made a round robin round after the fact'
);

-- Round 2 from the schedule, round 3 as a Swiss, and no way back.
select tests.play('29000000-0000-4000-8000-00000000e001', 1);
select tests.login_service_role();
select is(
  (public.write_paired_round('29000000-0000-4000-8000-00000000e001', 2,
     jsonb_build_array(tests.board(1, '29000000-0000-4000-8000-000000000003', '29000000-0000-4000-8000-000000000001'), tests.board(2, '29000000-0000-4000-8000-000000000004', '29000000-0000-4000-8000-000000000002')),
     tests.seen('29000000-0000-4000-8000-00000000e001'), '29000000-0000-4000-8000-000000000011', 'round_robin')) ->> 'created',
  'true',
  'round 2 comes from the round robin too'
);
select tests.logout();
select is(
  (select (status, completed_at is not null, pairing)::text from public.rounds where event_id = '29000000-0000-4000-8000-00000000e001' and number = 1),
  '(complete,t,round_robin)',
  'pairing round 2 completes round 1, which keeps how it was paired'
);
select tests.play('29000000-0000-4000-8000-00000000e001', 2);
select tests.login_service_role();
select is(
  (public.write_paired_round('29000000-0000-4000-8000-00000000e001', 3,
     jsonb_build_array(tests.board(1, '29000000-0000-4000-8000-000000000001', '29000000-0000-4000-8000-000000000002'), tests.board(2, '29000000-0000-4000-8000-000000000003', null)),
     tests.seen('29000000-0000-4000-8000-00000000e001'), '29000000-0000-4000-8000-000000000011', 'swiss')) ->> 'created',
  'true',
  'round 3 is paired as a Swiss, as when someone has left'
);
select tests.logout();
select tests.play('29000000-0000-4000-8000-00000000e001', 3);
select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round('29000000-0000-4000-8000-00000000e001', 4,
       jsonb_build_array(tests.board(1, '29000000-0000-4000-8000-000000000001', '29000000-0000-4000-8000-000000000002'), tests.board(2, '29000000-0000-4000-8000-000000000003', '29000000-0000-4000-8000-000000000004')),
       tests.seen('29000000-0000-4000-8000-00000000e001'), '29000000-0000-4000-8000-000000000011', 'round_robin') $$,
  '22023', 'round 4 cannot come from a round robin: round 3 was paired as a Swiss',
  'once a round has been paired as a Swiss the night does not go back to the schedule'
);
select is(
  (public.write_paired_round('29000000-0000-4000-8000-00000000e001', 4,
     jsonb_build_array(tests.board(1, '29000000-0000-4000-8000-000000000002', '29000000-0000-4000-8000-000000000001'), tests.board(2, '29000000-0000-4000-8000-000000000003', null)),
     tests.seen('29000000-0000-4000-8000-00000000e001'), '29000000-0000-4000-8000-000000000011')) ->> 'created',
  'true',
  'round 4 is a Swiss round'
);
select tests.logout();
select is(
  tests.pairings('29000000-0000-4000-8000-00000000e001'),
  array['round_robin', 'round_robin', 'swiss', 'swiss'],
  'the night keeps how every round was paired'
);

-- Asking for a round that is there already answers with it, whatever pairing is named.
select tests.login_service_role();
select results_eq(
  $$ select (r ->> 'created')::boolean, (r ->> 'roundId')::uuid
       from (select public.write_paired_round('29000000-0000-4000-8000-00000000e001', 1, '[]', '[]', '29000000-0000-4000-8000-000000000011', 'swiss') as r) x $$,
  $$ select false, id from public.rounds where event_id = '29000000-0000-4000-8000-00000000e001' and number = 1 $$,
  'asking for round 1 again as a Swiss returns the round robin round, unchanged'
);
select tests.logout();
select is(
  (select pairing::text from public.rounds where event_id = '29000000-0000-4000-8000-00000000e001' and number = 1),
  'round_robin',
  'it is still a round robin round'
);

-- Taking round 1 back gives the choice back -----------------------------------------------------------
-- The Swiss night's round 1 has results, so a fresh night shows it: round 1 as a round robin,
-- untouched, taken back, and paired again as a Swiss.
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  ('29000000-0000-4000-8000-00000000e003', 'A change of mind', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 5}');
select tests.login_service_role();
select is(
  (public.write_paired_round('29000000-0000-4000-8000-00000000e003', 1,
     jsonb_build_array(tests.board(1, '29000000-0000-4000-8000-000000000001', '29000000-0000-4000-8000-000000000004'), tests.board(2, '29000000-0000-4000-8000-000000000002', '29000000-0000-4000-8000-000000000003')),
     '[]', '29000000-0000-4000-8000-000000000011', 'round_robin')) ->> 'created',
  'true',
  'round 1 of another night is paired as a round robin'
);
select is(
  public.unpair_round('29000000-0000-4000-8000-00000000e003', 1, '29000000-0000-4000-8000-000000000011') ->> 'deleted',
  'true',
  'and taken back while nobody has played'
);
select tests.logout();
select is(tests.pairings('29000000-0000-4000-8000-00000000e003'), '{}'::text[], 'the round is gone, and how it was paired with it');
select is(
  (select old_value ->> 'pairing' from public.audit_log
    where actor_id = '29000000-0000-4000-8000-000000000011' and table_name = 'rounds' and action = 'DELETE'
      and old_value ->> 'event_id' = '29000000-0000-4000-8000-00000000e003'),
  'round_robin',
  'the audit log keeps what was taken back'
);
select tests.login_service_role();
select is(
  (public.write_paired_round('29000000-0000-4000-8000-00000000e003', 1,
     jsonb_build_array(tests.board(1, '29000000-0000-4000-8000-000000000001', '29000000-0000-4000-8000-000000000003'), tests.board(2, '29000000-0000-4000-8000-000000000004', '29000000-0000-4000-8000-000000000002')),
     '[]', '29000000-0000-4000-8000-000000000011', 'swiss')) ->> 'created',
  'true',
  'round 1 can then be paired as a Swiss'
);
select tests.logout();
select is(tests.pairings('29000000-0000-4000-8000-00000000e003'), array['swiss'], 'and the night is a Swiss night');

-- Who reads it --------------------------------------------------------------------------------------
select tests.login_as('29000000-0000-4000-8000-000000000001');
select is(
  (select pairing::text from public.rounds where event_id = '29000000-0000-4000-8000-00000000e001' and number = 1),
  'round_robin',
  'a signed-in player can read how a round was paired, as they can read the round'
);
select tests.login_anon();
select throws_ok(
  $$ select pairing from public.rounds where event_id = '29000000-0000-4000-8000-00000000e001' $$,
  '42501', null, 'an anonymous visitor cannot, as they cannot read the round'
);
select tests.logout();

select * from finish();
rollback;
