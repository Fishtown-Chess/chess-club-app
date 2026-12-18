-- Requested byes: bye_requests, request_bye(), withdraw_bye(), and what
-- write_paired_round() does with them. Who sits a round out, and how it scores, is decided in
-- packages/rules and tested there and in supabase/functions/tests; this is who may ask, change and
-- read a request, the rules the database keeps whoever asks, and how a requested bye is written.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- tests.seen(event)                  every game of a night and its result, as the edge function sends them
-- tests.board(board, white, black)   one board for write_paired_round()
-- tests.sits_out(board, player)      a requested bye, as pair-round sends it
-- tests.play(event, round)           every game of a round final, White winning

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

create or replace function tests.sits_out(p_board integer, p_player uuid)
returns jsonb language sql as $$
  select jsonb_build_object('board', p_board, 'white', p_player, 'black', null, 'requested', true);
$$;
grant execute on function tests.sits_out(integer, uuid) to service_role;

create or replace function tests.play(p_event uuid, p_round integer)
returns void language sql as $$
  update public.games g set result = '1-0', result_status = 'final'
    from public.rounds r
   where r.id = g.round_id and r.event_id = p_event and r.number = p_round and g.black_id is not null;
$$;

-- The people. Ana, Bo, Cy, Di and Eli are checked in to the night; Pat is not. Olu organizes.
select tests.create_user('32000000-0000-4000-8000-000000000001', 'Ana');
select tests.create_user('32000000-0000-4000-8000-000000000002', 'Bo');
select tests.create_user('32000000-0000-4000-8000-000000000003', 'Cy');
select tests.create_user('32000000-0000-4000-8000-000000000004', 'Di');
select tests.create_user('32000000-0000-4000-8000-000000000005', 'Eli');
select tests.create_user('32000000-0000-4000-8000-000000000006', 'Pat');
select tests.create_user('32000000-0000-4000-8000-000000000011', 'Olu', 'organizer');

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  ('32000000-0000-4000-8000-00000000e001', 'Five rounds', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 5}'),
  ('32000000-0000-4000-8000-00000000e002', 'A closed night', 'swiss', 'open', now() - interval '7 days', now() - interval '7 days 1 hour', now() - interval '7 days', '{"rounds": 5}'),
  ('32000000-0000-4000-8000-00000000e003', 'A draft', 'swiss', 'draft', now() + interval '7 days', now() + interval '6 days 23 hours', now() + interval '7 days', '{"rounds": 5}'),
  ('32000000-0000-4000-8000-00000000e004', 'One round', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 1}'),
  ('32000000-0000-4000-8000-00000000e005', 'A small room', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 5}');
insert into public.event_checkins (event_id, user_id)
select '32000000-0000-4000-8000-00000000e001', id from unnest(array[
  '32000000-0000-4000-8000-000000000001', '32000000-0000-4000-8000-000000000002', '32000000-0000-4000-8000-000000000003',
  '32000000-0000-4000-8000-000000000004', '32000000-0000-4000-8000-000000000005']::uuid[]) id;
insert into public.event_checkins (event_id, user_id) values
  ('32000000-0000-4000-8000-00000000e002', '32000000-0000-4000-8000-000000000001'),
  ('32000000-0000-4000-8000-00000000e003', '32000000-0000-4000-8000-000000000001'),
  ('32000000-0000-4000-8000-00000000e004', '32000000-0000-4000-8000-000000000001'),
  ('32000000-0000-4000-8000-00000000e005', '32000000-0000-4000-8000-000000000001'),
  ('32000000-0000-4000-8000-00000000e005', '32000000-0000-4000-8000-000000000002'),
  ('32000000-0000-4000-8000-00000000e005', '32000000-0000-4000-8000-000000000003');
-- A closed night is closed by close_night(); for this test it is enough to say so.
update public.events set status = 'closed' where id = '32000000-0000-4000-8000-00000000e002';

-- The table ---------------------------------------------------------------------------------------
select has_table('public', 'bye_requests', 'there is a table of requested byes');
select col_is_pk('public', 'bye_requests', array['event_id', 'user_id', 'round'], 'one request per player per round of a night');
select fk_ok('public', 'bye_requests', array['event_id', 'user_id'], 'public', 'event_checkins', array['event_id', 'user_id'],
  'a request belongs to a check-in');
select ok((select relrowsecurity from pg_class where oid = 'public.bye_requests'::regclass), 'it has row-level security');
select is(
  (select coalesce(string_agg(privilege_type, ', ' order by privilege_type), '') from information_schema.role_table_grants
    where table_schema = 'public' and table_name = 'bye_requests' and grantee = 'authenticated'),
  'SELECT',
  'signed-in members may only read it: the two functions write it'
);
select ok(
  has_function_privilege('authenticated', 'public.request_bye(uuid, integer, uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.withdraw_bye(uuid, integer, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.request_bye(uuid, integer, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.withdraw_bye(uuid, integer, uuid)', 'execute'),
  'a signed-in member can ask and take back; an anonymous visitor cannot'
);
select ok(
  not has_function_privilege('authenticated', 'public.bye_requests_follow_the_rules()', 'execute')
  and not has_function_privilege('anon', 'public.bye_requests_follow_the_rules()', 'execute'),
  'the trigger function is nobody''s to call'
);

-- A player asks for themselves ---------------------------------------------------------------------
select tests.login_as('32000000-0000-4000-8000-000000000001');
select is(public.request_bye('32000000-0000-4000-8000-00000000e001', 2) ->> 'created', 'true', 'Ana asks to sit round 2 out');
select is(public.request_bye('32000000-0000-4000-8000-00000000e001', 2) ->> 'created', 'false', 'asking again is no second request');
select is(
  (select count(*)::integer from public.bye_requests where event_id = '32000000-0000-4000-8000-00000000e001' and user_id = '32000000-0000-4000-8000-000000000001'),
  1, 'and there is one'
);
select is(
  public.request_bye('32000000-0000-4000-8000-00000000e001', 2, '32000000-0000-4000-8000-000000000001') ->> 'created', 'false',
  'naming herself is the same as naming nobody'
);
select throws_ok(
  $$ select public.request_bye('32000000-0000-4000-8000-00000000e001', 3, '32000000-0000-4000-8000-000000000002') $$,
  '42501', 'only an organizer or an admin can ask for a bye for someone else', 'a player cannot ask for someone else'
);
select throws_ok(
  $$ select public.withdraw_bye('32000000-0000-4000-8000-00000000e001', 2, '32000000-0000-4000-8000-000000000002') $$,
  '42501', 'only an organizer or an admin can take back someone else''s bye', 'or take someone else''s back'
);
select throws_ok(
  $$ insert into public.bye_requests (event_id, user_id, round) values ('32000000-0000-4000-8000-00000000e001', '32000000-0000-4000-8000-000000000001', 3) $$,
  '42501', null, 'nobody writes the table directly'
);
select throws_ok(
  $$ delete from public.bye_requests where event_id = '32000000-0000-4000-8000-00000000e001' $$,
  '42501', null, 'or deletes from it'
);
select throws_ok(
  $$ update public.bye_requests set round = 3 where event_id = '32000000-0000-4000-8000-00000000e001' $$,
  '42501', null, 'or changes it'
);
select tests.login_as('32000000-0000-4000-8000-000000000002');
select is(
  (select count(*)::integer from public.bye_requests where event_id = '32000000-0000-4000-8000-00000000e001'),
  1, 'another signed-in player can read it, as they can read the check-ins'
);
select tests.login_anon();
select throws_ok($$ select count(*) from public.bye_requests $$, '42501', null, 'an anonymous visitor cannot read it');
select throws_ok(
  $$ select public.request_bye('32000000-0000-4000-8000-00000000e001', 3) $$, '42501', null, 'or ask for one'
);
select throws_ok(
  $$ select public.withdraw_bye('32000000-0000-4000-8000-00000000e001', 2, '32000000-0000-4000-8000-000000000001') $$,
  '42501', null, 'or take one back'
);
select tests.logout();
select is(
  (select count(*)::integer from public.audit_log where table_name = 'bye_requests' and actor_id = '32000000-0000-4000-8000-000000000001'),
  0, 'a player asking for themselves is not audited, as their check-in is not'
);

-- An organizer asks for someone ---------------------------------------------------------------------
select tests.login_as('32000000-0000-4000-8000-000000000011');
select is(
  public.request_bye('32000000-0000-4000-8000-00000000e001', 3, '32000000-0000-4000-8000-000000000003') ->> 'created', 'true',
  'an organizer asks for Cy to sit round 3 out'
);
select tests.logout();
select is(
  (select new_value ->> 'round' from public.audit_log
    where table_name = 'bye_requests' and action = 'INSERT' and actor_id = '32000000-0000-4000-8000-000000000011'
      and new_value ->> 'user_id' = '32000000-0000-4000-8000-000000000003'),
  '3', 'which is written in the audit log against the organizer'
);
select tests.login_as('32000000-0000-4000-8000-000000000003');
select is(
  (select count(*)::integer from public.audit_log where table_name = 'bye_requests' and actor_id = '32000000-0000-4000-8000-000000000011'),
  1, 'and Cy can read who gave it to him'
);
select tests.login_as('32000000-0000-4000-8000-000000000002');
select is(
  (select count(*)::integer from public.audit_log where table_name = 'bye_requests'),
  0, 'Bo cannot read an audit row about someone else''s bye'
);

-- The rules ------------------------------------------------------------------------------------------
select tests.login_as('32000000-0000-4000-8000-000000000001');
-- A zero-point bye, any round, as many as a player likes.
select is(public.request_bye('32000000-0000-4000-8000-00000000e001', 3) ->> 'created', 'true',
  'Ana has round 2, and can sit round 3 out as well: there is no one-a-night limit');
select is(public.withdraw_bye('32000000-0000-4000-8000-00000000e001', 3) ->> 'deleted', 'true', 'and takes that one back');
select tests.login_as('32000000-0000-4000-8000-000000000004');
select is(public.request_bye('32000000-0000-4000-8000-00000000e001', 5) ->> 'created', 'true', 'the last round can be sat out too');
select is(public.withdraw_bye('32000000-0000-4000-8000-00000000e001', 5) ->> 'deleted', 'true', 'and taken back');
select throws_ok(
  $$ select public.request_bye('32000000-0000-4000-8000-00000000e001', 6) $$,
  'FSC03', 'round 6 is not one of this night''s rounds', 'but not a round the night does not have'
);
select throws_ok(
  $$ select public.request_bye('32000000-0000-4000-8000-00000000e001', 6) $$,
  'FSC03', null, 'nor a round the night does not have'
);
select throws_ok(
  $$ select public.request_bye('32000000-0000-4000-8000-00000000e001', 0) $$,
  'FSC03', null, 'nor round 0'
);
select tests.login_as('32000000-0000-4000-8000-000000000006');
select throws_ok(
  $$ select public.request_bye('32000000-0000-4000-8000-00000000e001', 2) $$,
  'FSC08', 'a bye is asked for once the player is checked in', 'Pat is not checked in, so cannot ask'
);
select tests.login_as('32000000-0000-4000-8000-000000000011');
select throws_ok(
  $$ select public.request_bye('32000000-0000-4000-8000-00000000e001', 2, '32000000-0000-4000-8000-000000000006') $$,
  'FSC08', null, 'nor can an organizer ask for him'
);
select tests.login_as('32000000-0000-4000-8000-000000000001');
select throws_ok(
  $$ select public.request_bye('32000000-0000-4000-8000-00000000e002', 2) $$,
  'FSC04', 'a bye can be asked for only on an open Swiss night', 'not on a closed night'
);
select throws_ok(
  $$ select public.request_bye('32000000-0000-4000-8000-00000000e003', 2) $$,
  'FSC04', null, 'nor on a draft'
);
select throws_ok(
  $$ select public.request_bye('32000000-0000-4000-8000-00000000e004', 2) $$,
  'FSC03', null, 'a night of one round has no round 2'
);
select tests.login_service_role();
select throws_ok(
  $$ insert into public.bye_requests (event_id, user_id, round) values ('32000000-0000-4000-8000-00000000e001', '32000000-0000-4000-8000-000000000002', 6) $$,
  'FSC03', null, 'the rules hold for the service role too, which can write the table'
);
select tests.logout();

-- Taking it back -----------------------------------------------------------------------------------
select tests.login_as('32000000-0000-4000-8000-000000000002');
select is(public.request_bye('32000000-0000-4000-8000-00000000e001', 1) ->> 'created', 'true', 'Bo asks for round 1');
select is(public.withdraw_bye('32000000-0000-4000-8000-00000000e001', 1) ->> 'deleted', 'true', 'and takes it back');
select is(public.withdraw_bye('32000000-0000-4000-8000-00000000e001', 1) ->> 'deleted', 'false', 'taking it back again finds nothing');
select is(
  (select count(*)::integer from public.bye_requests where user_id = '32000000-0000-4000-8000-000000000002'),
  0, 'and it is gone'
);
select tests.login_as('32000000-0000-4000-8000-000000000011');
select is(
  public.withdraw_bye('32000000-0000-4000-8000-00000000e001', 3, '32000000-0000-4000-8000-000000000003') ->> 'deleted', 'true',
  'an organizer takes back Cy''s'
);
select tests.logout();
select is(
  (select count(*)::integer from public.audit_log
    where table_name = 'bye_requests' and action = 'DELETE' and actor_id = '32000000-0000-4000-8000-000000000011'),
  1, 'and that is audited too'
);

-- Pairing a round with a requested bye ---------------------------------------------------------------
select tests.login_as('32000000-0000-4000-8000-000000000004');
select is(public.request_bye('32000000-0000-4000-8000-00000000e001', 1) ->> 'created', 'true', 'Di asks to sit round 1 out');
select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round('32000000-0000-4000-8000-00000000e001', 1,
       jsonb_build_array(
         tests.board(1, '32000000-0000-4000-8000-000000000001', '32000000-0000-4000-8000-000000000002'),
         tests.board(2, '32000000-0000-4000-8000-000000000003', '32000000-0000-4000-8000-000000000004'),
         tests.board(3, '32000000-0000-4000-8000-000000000005', null)),
       tests.seen('32000000-0000-4000-8000-00000000e001'), '32000000-0000-4000-8000-000000000011') $$,
  'FSC01', 'the requested byes for round 1 changed while it was being paired',
  'a pairing that seats Di, who asked to sit the round out, is refused so pair-round reads the night again'
);
select throws_ok(
  $$ select public.write_paired_round('32000000-0000-4000-8000-00000000e001', 1,
       jsonb_build_array(
         tests.board(1, '32000000-0000-4000-8000-000000000001', '32000000-0000-4000-8000-000000000002'),
         tests.board(2, '32000000-0000-4000-8000-000000000003', '32000000-0000-4000-8000-000000000005'),
         tests.sits_out(3, '32000000-0000-4000-8000-000000000004'),
         tests.sits_out(4, '32000000-0000-4000-8000-000000000006')),
       tests.seen('32000000-0000-4000-8000-00000000e001'), '32000000-0000-4000-8000-000000000011') $$,
  'FSC01', null, 'and so is one that sits out someone who did not ask'
);
select throws_ok(
  $$ select public.write_paired_round('32000000-0000-4000-8000-00000000e001', 1,
       jsonb_build_array(
         tests.board(1, '32000000-0000-4000-8000-000000000001', '32000000-0000-4000-8000-000000000002'),
         jsonb_build_object('board', 2, 'white', '32000000-0000-4000-8000-000000000004', 'black', '32000000-0000-4000-8000-000000000003', 'requested', true)),
       tests.seen('32000000-0000-4000-8000-00000000e001'), '32000000-0000-4000-8000-000000000011') $$,
  '22023', 'a requested bye is a board with no Black', 'a requested bye has nobody across the board'
);
select is(
  (public.write_paired_round('32000000-0000-4000-8000-00000000e001', 1,
     jsonb_build_array(
       tests.board(1, '32000000-0000-4000-8000-000000000001', '32000000-0000-4000-8000-000000000002'),
       tests.board(2, '32000000-0000-4000-8000-000000000003', '32000000-0000-4000-8000-000000000005'),
       tests.sits_out(3, '32000000-0000-4000-8000-000000000004')),
     tests.seen('32000000-0000-4000-8000-00000000e001'), '32000000-0000-4000-8000-000000000011')) ->> 'created',
  'true',
  'round 1 is written with Di sitting it out'
);
select tests.logout();
select results_eq(
  $$ select g.black_id, g.result::text, g.result_status::text, g.rated
       from public.games g join public.rounds r on r.id = g.round_id
      where r.event_id = '32000000-0000-4000-8000-00000000e001' and r.number = 1 and g.white_id = '32000000-0000-4000-8000-000000000004' $$,
  $$ values (null::uuid, '1/2-1/2', 'final', true) $$,
  'Di''s round is a game with no Black, final, worth half a point'
);
select is(
  (select count(*)::integer from public.rating_history h join public.games g on g.id = h.game_id
    where g.white_id = '32000000-0000-4000-8000-000000000004' and g.black_id is null),
  0, 'and it moves no rating'
);
select is(
  (select rating from public.ratings where user_id = '32000000-0000-4000-8000-000000000004'),
  (select initial_rating from public.ratings where user_id = '32000000-0000-4000-8000-000000000004'),
  'Di''s rating is where it started'
);

-- Too late, and one a night counting one already taken.
select tests.login_as('32000000-0000-4000-8000-000000000005');
select throws_ok(
  $$ select public.request_bye('32000000-0000-4000-8000-00000000e001', 1) $$,
  'FSC03', 'round 1 is paired already', 'once a round is paired it is too late to ask for it'
);
select tests.login_as('32000000-0000-4000-8000-000000000004');
select throws_ok(
  $$ select public.withdraw_bye('32000000-0000-4000-8000-00000000e001', 1) $$,
  'FSC03', 'round 1 is paired already', 'or to take it back'
);
select is(public.request_bye('32000000-0000-4000-8000-00000000e001', 3) ->> 'created', 'true',
  'Di, who sat round 1 out, can sit round 3 out too');
-- Di leaves, which takes his requests with his check-in, and is checked back in.
delete from public.event_checkins where event_id = '32000000-0000-4000-8000-00000000e001' and user_id = '32000000-0000-4000-8000-000000000004';
select tests.logout();
select is(
  (select count(*)::integer from public.bye_requests where user_id = '32000000-0000-4000-8000-000000000004'),
  0, 'a request goes with the check-in'
);
insert into public.event_checkins (event_id, user_id) values ('32000000-0000-4000-8000-00000000e001', '32000000-0000-4000-8000-000000000004');
select tests.login_as('32000000-0000-4000-8000-000000000004');
select is(public.request_bye('32000000-0000-4000-8000-00000000e001', 3) ->> 'created', 'true',
  'and back in after leaving, he asks again: the round he sat out limits nothing');
select tests.logout();

-- Round 2, with Ana's request standing since before round 1.
select tests.play('32000000-0000-4000-8000-00000000e001', 1);
select tests.login_service_role();
select is(
  (public.write_paired_round('32000000-0000-4000-8000-00000000e001', 2,
     jsonb_build_array(
       tests.board(1, '32000000-0000-4000-8000-000000000002', '32000000-0000-4000-8000-000000000003'),
       tests.board(2, '32000000-0000-4000-8000-000000000004', '32000000-0000-4000-8000-000000000005'),
       tests.sits_out(3, '32000000-0000-4000-8000-000000000001')),
     tests.seen('32000000-0000-4000-8000-00000000e001'), '32000000-0000-4000-8000-000000000011')) ->> 'created',
  'true',
  'round 2 is written with Ana sitting it out: a request for a later round waits for it'
);
-- Taken back for a late arrival: the request stands, so pairing again without it is refused.
select is(
  (public.unpair_round('32000000-0000-4000-8000-00000000e001', 2, '32000000-0000-4000-8000-000000000011')) ->> 'deleted',
  'true',
  'an organizer takes round 2 back, as nobody has played on it'
);
select tests.logout();
select is(
  (select count(*)::integer from public.bye_requests where user_id = '32000000-0000-4000-8000-000000000001' and round = 2),
  1, 'Ana''s request is still there'
);
select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round('32000000-0000-4000-8000-00000000e001', 2,
       jsonb_build_array(
         tests.board(1, '32000000-0000-4000-8000-000000000002', '32000000-0000-4000-8000-000000000003'),
         tests.board(2, '32000000-0000-4000-8000-000000000004', '32000000-0000-4000-8000-000000000005'),
         tests.board(3, '32000000-0000-4000-8000-000000000001', null)),
       tests.seen('32000000-0000-4000-8000-00000000e001'), '32000000-0000-4000-8000-000000000011') $$,
  'FSC01', null, 'so round 2 paired again has to have her sitting it out, not on the odd-room bye'
);
select tests.logout();
select tests.login_as('32000000-0000-4000-8000-000000000001');
select is(
  public.withdraw_bye('32000000-0000-4000-8000-00000000e001', 2) ->> 'deleted', 'true',
  'and with the round taken back she can take it back too'
);
select tests.logout();

-- A round robin needs everyone every round -----------------------------------------------------------
select tests.login_as('32000000-0000-4000-8000-000000000002');
select is(public.request_bye('32000000-0000-4000-8000-00000000e005', 3) ->> 'created', 'true', 'in the small room Bo asks to sit round 3 out');
select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round('32000000-0000-4000-8000-00000000e005', 1,
       jsonb_build_array(
         tests.board(1, '32000000-0000-4000-8000-000000000002', '32000000-0000-4000-8000-000000000003'),
         tests.board(2, '32000000-0000-4000-8000-000000000001', null)),
       '[]', '32000000-0000-4000-8000-000000000011', 'round_robin') $$,
  'FSC01', 'a round robin is not paired while a bye is asked for',
  'a round robin is not begun while a bye is standing, even for a later round'
);
select tests.logout();
select tests.login_as('32000000-0000-4000-8000-000000000002');
select is(public.withdraw_bye('32000000-0000-4000-8000-00000000e005', 3) ->> 'deleted', 'true', 'Bo takes it back');
select tests.login_service_role();
select is(
  (public.write_paired_round('32000000-0000-4000-8000-00000000e005', 1,
     jsonb_build_array(
       tests.board(1, '32000000-0000-4000-8000-000000000002', '32000000-0000-4000-8000-000000000003'),
       tests.board(2, '32000000-0000-4000-8000-000000000001', null)),
     '[]', '32000000-0000-4000-8000-000000000011', 'round_robin')) ->> 'created',
  'true',
  'and the round robin begins'
);
select tests.logout();
select tests.play('32000000-0000-4000-8000-00000000e005', 1);
select tests.login_as('32000000-0000-4000-8000-000000000003');
select is(public.request_bye('32000000-0000-4000-8000-00000000e005', 2) ->> 'created', 'true', 'a bye can still be asked for once it has begun');
select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round('32000000-0000-4000-8000-00000000e005', 2,
       jsonb_build_array(
         tests.board(1, '32000000-0000-4000-8000-000000000001', '32000000-0000-4000-8000-000000000002'),
         tests.sits_out(2, '32000000-0000-4000-8000-000000000003')),
       tests.seen('32000000-0000-4000-8000-00000000e005'), '32000000-0000-4000-8000-000000000011', 'round_robin') $$,
  'FSC01', null, 'but the round it is for is not a round robin round'
);
select is(
  (public.write_paired_round('32000000-0000-4000-8000-00000000e005', 2,
     jsonb_build_array(
       tests.board(1, '32000000-0000-4000-8000-000000000001', '32000000-0000-4000-8000-000000000002'),
       tests.sits_out(2, '32000000-0000-4000-8000-000000000003')),
     tests.seen('32000000-0000-4000-8000-00000000e005'), '32000000-0000-4000-8000-000000000011', 'swiss')) ->> 'created',
  'true',
  'it is a Swiss round, with Cy sitting it out'
);
select tests.logout();

select * from finish();
rollback;
