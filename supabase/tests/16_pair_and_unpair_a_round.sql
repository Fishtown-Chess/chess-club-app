-- Writing a paired round and unpairing one: write_paired_round() and unpair_round(), which
-- the pair-round and unpair-round edge functions call with the service role. The pairing itself
-- is worked out in packages/rules and tested there and in supabase/functions/tests.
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

create or replace function tests.board(p_board integer, p_white uuid, p_black uuid)
returns jsonb language sql as $$
  select jsonb_build_object('board', p_board, 'white', p_white, 'black', p_black);
$$;
grant execute on function tests.board(integer, uuid, uuid) to service_role;

select tests.create_user('69000000-0000-4000-8000-000000000001', 'Ana');
select tests.create_user('69000000-0000-4000-8000-000000000002', 'Bo');
select tests.create_user('69000000-0000-4000-8000-000000000003', 'Cy');
select tests.create_user('69000000-0000-4000-8000-000000000004', 'Di');
select tests.create_user('69000000-0000-4000-8000-000000000005', 'Eli');
select tests.create_user('69000000-0000-4000-8000-000000000011', 'Olu', 'organizer');
select tests.create_user('69000000-0000-4000-8000-000000000012', 'Pat');

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  ('69000000-0000-4000-8000-00000000e001', 'Pairing night', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 3}'),
  ('69000000-0000-4000-8000-00000000e002', 'Another night', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 3}'),
  ('69000000-0000-4000-8000-00000000e003', 'A Ladder night', 'ladder', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{}'),
  ('69000000-0000-4000-8000-00000000e004', 'One round only', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 1}');

-- Who may call it -----------------------------------------------------------------------------------
select tests.login_as('69000000-0000-4000-8000-000000000011');
select throws_ok(
  $$ select public.write_paired_round('69000000-0000-4000-8000-00000000e001', 1, '[]', '[]', '69000000-0000-4000-8000-000000000011') $$,
  '42501', null, 'an organizer cannot call write_paired_round() through the API'
);
select throws_ok(
  $$ select public.unpair_round('69000000-0000-4000-8000-00000000e001', 1, '69000000-0000-4000-8000-000000000011') $$,
  '42501', null, 'nor unpair_round()'
);
select tests.login_anon();
select throws_ok(
  $$ select public.write_paired_round('69000000-0000-4000-8000-00000000e001', 1, '[]', '[]', '69000000-0000-4000-8000-000000000011') $$,
  '42501', null, 'nor can an anonymous visitor'
);
select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round('69000000-0000-4000-8000-00000000e001', 1, jsonb_build_array(tests.board(1, '69000000-0000-4000-8000-000000000001', '69000000-0000-4000-8000-000000000002')), '[]', '69000000-0000-4000-8000-000000000012') $$,
  '42501', 'only an organizer or an admin can pair a round',
  'the service role cannot pair on behalf of a player'
);
select throws_ok(
  $$ select public.write_paired_round('69000000-0000-4000-8000-00000000eeee', 1, jsonb_build_array(tests.board(1, '69000000-0000-4000-8000-000000000001', '69000000-0000-4000-8000-000000000002')), '[]', '69000000-0000-4000-8000-000000000011') $$,
  'P0002', null, 'a night that does not exist is not found'
);

-- Round 1 ------------------------------------------------------------------------------------------
select is(
  (public.write_paired_round('69000000-0000-4000-8000-00000000e001', 1,
     jsonb_build_array(tests.board(1, '69000000-0000-4000-8000-000000000001', '69000000-0000-4000-8000-000000000002'), tests.board(2, '69000000-0000-4000-8000-000000000003', '69000000-0000-4000-8000-000000000004'), tests.board(3, '69000000-0000-4000-8000-000000000005', null)),
     tests.seen('69000000-0000-4000-8000-00000000e001'), '69000000-0000-4000-8000-000000000011')) ->> 'created',
  'true',
  'round 1 is written'
);
select tests.logout();
select is(
  (select (status, started_at is not null, completed_at is null)::text from public.rounds where event_id = '69000000-0000-4000-8000-00000000e001' and number = 1),
  '(in_progress,t,t)',
  'the new round is in progress'
);
select results_eq(
  $$ select g.board::integer, g.white_id, g.black_id, g.result::text, g.result_status::text, g.finalized_by
       from public.games g join public.rounds r on r.id = g.round_id
      where r.event_id = '69000000-0000-4000-8000-00000000e001' order by g.board $$,
  $$ values (1, '69000000-0000-4000-8000-000000000001'::uuid, '69000000-0000-4000-8000-000000000002'::uuid, null::text, 'pending'::text, null::uuid),
            (2, '69000000-0000-4000-8000-000000000003'::uuid, '69000000-0000-4000-8000-000000000004'::uuid, null, 'pending', null),
            (3, '69000000-0000-4000-8000-000000000005'::uuid, null, '+/-', 'final', '69000000-0000-4000-8000-000000000011'::uuid) $$,
  'two boards to play, and a bye that is already a final point, recorded as the organizer''s'
);
select is(
  (select count(*)::integer from public.rating_history h join public.games g on g.id = h.game_id
     join public.rounds r on r.id = g.round_id where r.event_id = '69000000-0000-4000-8000-00000000e001'),
  0,
  'the bye moves no rating'
);
select results_eq(
  $$ select table_name, action, count(*)::integer from public.audit_log
      where actor_id = '69000000-0000-4000-8000-000000000011' and actor_role = 'organizer' group by table_name, action order by table_name, action $$,
  $$ values ('games'::text, 'INSERT'::text, 3), ('rounds', 'INSERT', 1) $$,
  'the round and its three games are audited against the organizer'
);

-- Twice is harmless -------------------------------------------------------------------------------
select tests.login_service_role();
select results_eq(
  $$ select (r ->> 'created')::boolean, (r ->> 'roundId')::uuid
       from (select public.write_paired_round('69000000-0000-4000-8000-00000000e001', 1, jsonb_build_array(tests.board(1, '69000000-0000-4000-8000-000000000001', '69000000-0000-4000-8000-000000000003')), '[]', '69000000-0000-4000-8000-000000000011') as r) x $$,
  $$ select false, id from public.rounds where event_id = '69000000-0000-4000-8000-00000000e001' and number = 1 $$,
  'asking for round 1 again returns it, even with other boards and a stale view'
);
select tests.logout();
select is(
  (select count(*)::integer from public.games g join public.rounds r on r.id = g.round_id where r.event_id = '69000000-0000-4000-8000-00000000e001'),
  3,
  'and changes nothing'
);
select is((select count(*)::integer from public.audit_log where actor_id = '69000000-0000-4000-8000-000000000011'), 4, 'and audits nothing new');

-- What holds round 2 up ---------------------------------------------------------------------------
select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round('69000000-0000-4000-8000-00000000e001', 3, jsonb_build_array(tests.board(1, '69000000-0000-4000-8000-000000000001', '69000000-0000-4000-8000-000000000003')), tests.seen('69000000-0000-4000-8000-00000000e001'), '69000000-0000-4000-8000-000000000011') $$,
  'FSC03', 'round 3 is not the next round of this night', 'round 3 cannot be paired before round 2'
);
select throws_ok(
  $$ select public.write_paired_round('69000000-0000-4000-8000-00000000e001', 2, jsonb_build_array(tests.board(1, '69000000-0000-4000-8000-000000000001', '69000000-0000-4000-8000-000000000003')), '[]', '69000000-0000-4000-8000-000000000011') $$,
  'FSC01', 'the night changed while the round was being paired', 'a pairing worked out from an old view of the night is refused'
);
select throws_ok(
  $$ select public.write_paired_round('69000000-0000-4000-8000-00000000e001', 2, jsonb_build_array(tests.board(1, '69000000-0000-4000-8000-000000000001', '69000000-0000-4000-8000-000000000003')), tests.seen('69000000-0000-4000-8000-00000000e001'), '69000000-0000-4000-8000-000000000011') $$,
  'FSC02', 'round 1 is not finished: board 1, 2', 'games with no result hold round 2 up, named by board'
);
select tests.logout();

update public.games g set result = '1-0', result_status = 'submitted', result_submitted_at = now()
  from public.rounds r where r.id = g.round_id and r.event_id = '69000000-0000-4000-8000-00000000e001' and g.board = 1;
update public.games g set result = '0-1', result_status = 'flagged', result_submitted_at = now()
  from public.rounds r where r.id = g.round_id and r.event_id = '69000000-0000-4000-8000-00000000e001' and g.board = 2;
select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round('69000000-0000-4000-8000-00000000e001', 2, jsonb_build_array(tests.board(1, '69000000-0000-4000-8000-000000000001', '69000000-0000-4000-8000-000000000003')), tests.seen('69000000-0000-4000-8000-00000000e001'), '69000000-0000-4000-8000-000000000011') $$,
  'FSC02', 'round 1 is not finished: board 2', 'a disputed result holds it up; a reported one does not'
);
select tests.logout();

update public.games g set result_status = 'submitted'
  from public.rounds r where r.id = g.round_id and r.event_id = '69000000-0000-4000-8000-00000000e001' and g.board = 2;
insert into public.no_show_claims (game_id, claimed_by, absent_user_id)
select g.id, '69000000-0000-4000-8000-000000000003', '69000000-0000-4000-8000-000000000004' from public.games g join public.rounds r on r.id = g.round_id where r.event_id = '69000000-0000-4000-8000-00000000e001' and g.board = 2;
select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round('69000000-0000-4000-8000-00000000e001', 2, jsonb_build_array(tests.board(1, '69000000-0000-4000-8000-000000000001', '69000000-0000-4000-8000-000000000003')), tests.seen('69000000-0000-4000-8000-00000000e001'), '69000000-0000-4000-8000-000000000011') $$,
  'FSC02', 'round 1 is not finished: board 2', 'so does a no-show claim nobody has settled'
);
select tests.logout();
update public.no_show_claims c set status = 'rejected', resolved_at = now()
  from public.games g join public.rounds r on r.id = g.round_id
 where c.game_id = g.id and r.event_id = '69000000-0000-4000-8000-00000000e001';

-- Round 2: pairing settles round 1 -----------------------------------------------------------------
select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round('69000000-0000-4000-8000-00000000e001', 2, '[]', tests.seen('69000000-0000-4000-8000-00000000e001'), '69000000-0000-4000-8000-000000000011') $$,
  '22023', 'a round needs at least one board', 'a round with no boards is refused'
);
select throws_ok(
  $$ select public.write_paired_round('69000000-0000-4000-8000-00000000e001', 2, jsonb_build_array(tests.board(1, '69000000-0000-4000-8000-000000000001', '69000000-0000-4000-8000-000000000003'), tests.board(2, '69000000-0000-4000-8000-000000000003', '69000000-0000-4000-8000-000000000005')), tests.seen('69000000-0000-4000-8000-00000000e001'), '69000000-0000-4000-8000-000000000011') $$,
  '22023', 'a player is on two boards', 'a player cannot be on two boards'
);
select is(
  (public.write_paired_round('69000000-0000-4000-8000-00000000e001', 2,
     jsonb_build_array(tests.board(1, '69000000-0000-4000-8000-000000000001', '69000000-0000-4000-8000-000000000004'), tests.board(2, '69000000-0000-4000-8000-000000000005', '69000000-0000-4000-8000-000000000003'), tests.board(3, '69000000-0000-4000-8000-000000000002', null)),
     tests.seen('69000000-0000-4000-8000-00000000e001'), '69000000-0000-4000-8000-000000000011')) ->> 'created',
  'true',
  'round 2 is written once round 1 has a result on every board'
);
select tests.logout();
select results_eq(
  $$ select g.board::integer, g.result::text, g.result_status::text
       from public.games g join public.rounds r on r.id = g.round_id
      where r.event_id = '69000000-0000-4000-8000-00000000e001' and r.number = 1 order by g.board $$,
  $$ values (1, '1-0'::text, 'final'::text), (2, '0-1', 'final'), (3, '+/-', 'final') $$,
  'the reported results of round 1 became final, inside their confirm window'
);
select is(
  (select count(distinct h.game_id)::integer from public.rating_history h join public.games g on g.id = h.game_id
     join public.rounds r on r.id = g.round_id where r.event_id = '69000000-0000-4000-8000-00000000e001' and r.number = 1),
  2,
  'and moved ratings'
);
select is(
  (select (status, completed_at is not null)::text from public.rounds where event_id = '69000000-0000-4000-8000-00000000e001' and number = 1),
  '(complete,t)',
  'round 1 is complete'
);
select results_eq(
  $$ select table_name, action, count(*)::integer from public.audit_log
      where actor_id = '69000000-0000-4000-8000-000000000011' and action = 'UPDATE' group by table_name, action order by table_name $$,
  $$ values ('games'::text, 'UPDATE'::text, 2), ('rounds', 'UPDATE', 1) $$,
  'finalizing the two games and closing round 1 are audited against the organizer'
);
select is(
  (select old_value ->> 'result_status' || '>' || (new_value ->> 'result_status') from public.audit_log
    where actor_id = '69000000-0000-4000-8000-000000000011' and table_name = 'games' and action = 'UPDATE' limit 1),
  'submitted>final',
  'with the game before and after'
);

-- The night's limits -------------------------------------------------------------------------------
select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round('69000000-0000-4000-8000-00000000e003', 1, jsonb_build_array(tests.board(1, '69000000-0000-4000-8000-000000000001', '69000000-0000-4000-8000-000000000002')), '[]', '69000000-0000-4000-8000-000000000011') $$,
  'FSC04', 'the event is not an open Swiss night', 'a Ladder night is not paired here'
);
select tests.logout();
update public.events set status = 'closed' where id = '69000000-0000-4000-8000-00000000e002';
select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round('69000000-0000-4000-8000-00000000e002', 1, jsonb_build_array(tests.board(1, '69000000-0000-4000-8000-000000000001', '69000000-0000-4000-8000-000000000002')), '[]', '69000000-0000-4000-8000-000000000011') $$,
  'FSC04', 'the event is not an open Swiss night', 'nor a closed night'
);
select is(
  (public.write_paired_round('69000000-0000-4000-8000-00000000e004', 1, jsonb_build_array(tests.board(1, '69000000-0000-4000-8000-000000000001', '69000000-0000-4000-8000-000000000002')), '[]', '69000000-0000-4000-8000-000000000011')) ->> 'created',
  'true',
  'a one-round night gets its round'
);
select tests.logout();
update public.games g set result = '1/2-1/2', result_status = 'final'
  from public.rounds r where r.id = g.round_id and r.event_id = '69000000-0000-4000-8000-00000000e004';
select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round('69000000-0000-4000-8000-00000000e004', 2, jsonb_build_array(tests.board(1, '69000000-0000-4000-8000-000000000001', '69000000-0000-4000-8000-000000000002')), tests.seen('69000000-0000-4000-8000-00000000e004'), '69000000-0000-4000-8000-000000000011') $$,
  'FSC03', 'round 2 is not the next round of this night', 'and nothing past it'
);

-- Unpair -------------------------------------------------------------------------------------------
select throws_ok(
  $$ select public.unpair_round('69000000-0000-4000-8000-00000000e001', 1, '69000000-0000-4000-8000-000000000011') $$,
  'FSC03', 'only the latest round can be unpaired', 'round 1 cannot be unpaired while round 2 exists'
);
select throws_ok(
  $$ select public.unpair_round('69000000-0000-4000-8000-00000000e001', 2, '69000000-0000-4000-8000-000000000012') $$,
  '42501', 'only an organizer or an admin can unpair a round', 'nor on behalf of a player'
);
select tests.logout();
create temporary table ratings_before on commit drop as
select user_id, rating, games_played from public.ratings where user_id::text like '69000000%';
select tests.login_service_role();
select is(
  public.unpair_round('69000000-0000-4000-8000-00000000e001', 2, '69000000-0000-4000-8000-000000000011') ->> 'deleted',
  'true',
  'an untouched round 2 is unpaired, bye and all'
);
select tests.logout();
select is((select count(*)::integer from public.rounds where event_id = '69000000-0000-4000-8000-00000000e001' and number = 2), 0, 'round 2 is gone');
select is(
  (select (status, completed_at is null)::text from public.rounds where event_id = '69000000-0000-4000-8000-00000000e001' and number = 1),
  '(in_progress,t)',
  'round 1 is in progress again'
);
select results_eq(
  $$ select user_id, rating, games_played from public.ratings where user_id::text like '69000000%' order by user_id $$,
  $$ select user_id, rating, games_played from ratings_before order by user_id $$,
  'and nobody''s rating moved'
);
select results_eq(
  $$ select table_name, count(*)::integer from public.audit_log
      where actor_id = '69000000-0000-4000-8000-000000000011' and action = 'DELETE' group by table_name order by table_name $$,
  $$ values ('games'::text, 3), ('rounds', 1) $$,
  'the round and its three games are audited as deleted'
);
select tests.login_service_role();
select is(public.unpair_round('69000000-0000-4000-8000-00000000e001', 2, '69000000-0000-4000-8000-000000000011') ->> 'deleted', 'false', 'unpairing it again is not a failure');

-- A round that has started stays.
select is(
  (public.write_paired_round('69000000-0000-4000-8000-00000000e001', 2,
     jsonb_build_array(tests.board(1, '69000000-0000-4000-8000-000000000001', '69000000-0000-4000-8000-000000000004'), tests.board(2, '69000000-0000-4000-8000-000000000005', '69000000-0000-4000-8000-000000000003'), tests.board(3, '69000000-0000-4000-8000-000000000002', null)),
     tests.seen('69000000-0000-4000-8000-00000000e001'), '69000000-0000-4000-8000-000000000011')) ->> 'created',
  'true',
  'round 2 is paired again'
);
select tests.logout();
insert into public.result_submissions (game_id, submitted_by, result)
select g.id, '69000000-0000-4000-8000-000000000005', '1-0' from public.games g join public.rounds r on r.id = g.round_id
 where r.event_id = '69000000-0000-4000-8000-00000000e001' and r.number = 2 and g.board = 2;
select tests.login_service_role();
select throws_ok(
  $$ select public.unpair_round('69000000-0000-4000-8000-00000000e001', 2, '69000000-0000-4000-8000-000000000011') $$,
  'FSC02', 'round 2 has started: board 2', 'a round with a reported game cannot be unpaired'
);
select tests.logout();

select * from finish();
rollback;
