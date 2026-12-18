-- An admin can't add or delete an admin
-- row either, and granted_by is stamped on insert too; only close_night() closes a night; and "has
-- the night moved" notices a change of players, for pairing as well as closing.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- tests.seen(event)                  every game of a night and its result, as the edge functions send it
-- tests.seen_players(event)          the same with each game's players
-- tests.board(board, white, black)   one board for write_paired_round()

create or replace function tests.seen(p_event uuid)
returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_array(g.id, g.result)), '[]'::jsonb)
    from public.games g join public.rounds r on r.id = g.round_id
   where r.event_id = p_event;
$$;
create or replace function tests.seen_players(p_event uuid)
returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_array(g.id, g.result, g.white_id, g.black_id)), '[]'::jsonb)
    from public.games g join public.rounds r on r.id = g.round_id
   where r.event_id = p_event;
$$;
grant execute on function tests.seen(uuid) to service_role;
grant execute on function tests.seen_players(uuid) to service_role;

create or replace function tests.board(p_board integer, p_white uuid, p_black uuid)
returns jsonb language sql as $$
  select jsonb_build_object('board', p_board, 'white', p_white, 'black', p_black);
$$;
grant execute on function tests.board(integer, uuid, uuid) to service_role;

select tests.create_user('22000000-0000-4000-8000-000000000001', 'Ada Admin', 'admin');
select tests.create_user('22000000-0000-4000-8000-000000000002', 'Olive Organizer', 'organizer');
select tests.create_user('22000000-0000-4000-8000-000000000003', 'Alice');
select tests.create_user('22000000-0000-4000-8000-000000000004', 'Second Admin', 'admin');
select tests.create_user('22000000-0000-4000-8000-000000000005', 'Bob');
select tests.create_user('22000000-0000-4000-8000-000000000006', 'Cy');
select tests.create_user('22000000-0000-4000-8000-000000000007', 'Di');
select tests.create_user('22000000-0000-4000-8000-000000000008', 'Newcomer');

-- An admin adds and deletes organizer and player rows, never an admin's ----------------------

-- Newcomer's row is deleted, as an admin may, so that it can be added again.
delete from public.roles where user_id = '22000000-0000-4000-8000-000000000008';

select tests.login_as('22000000-0000-4000-8000-000000000001');
select throws_ok(
  $$ insert into public.roles (user_id, role) values ('22000000-0000-4000-8000-000000000008', 'admin') $$,
  '42501', null,
  'an admin cannot add an admin row, so deleting a row and adding it back as admin does not make an admin'
);
select lives_ok(
  $$ insert into public.roles (user_id, role, granted_by)
     values ('22000000-0000-4000-8000-000000000008', 'organizer', '22000000-0000-4000-8000-000000000002') $$,
  'an admin still adds an organizer row'
);
select tests.logout();
select is(
  (select role::text || ' ' || granted_by::text from public.roles where user_id = '22000000-0000-4000-8000-000000000008'),
  'organizer 22000000-0000-4000-8000-000000000001',
  'and granted_by on an insert is the admin who added it, whatever the request said'
);

select tests.login_as('22000000-0000-4000-8000-000000000001');
delete from public.roles where user_id in ('22000000-0000-4000-8000-000000000001', '22000000-0000-4000-8000-000000000004');
select tests.logout();
select is(
  (select array_agg(role::text order by user_id) from public.roles
    where user_id in ('22000000-0000-4000-8000-000000000001', '22000000-0000-4000-8000-000000000004')),
  array['admin', 'admin'],
  'an admin cannot delete an admin''s row, their own included'
);

select tests.login_as('22000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ delete from public.roles where user_id = '22000000-0000-4000-8000-000000000008' $$,
  'an admin deletes an organizer row'
);
select tests.logout();
select is(
  (select count(*)::integer from public.roles where user_id = '22000000-0000-4000-8000-000000000008'),
  0,
  'and it is gone'
);

-- With nobody signed in (the SQL editor, the service role) granted_by is what the change gives.
insert into public.roles (user_id, role, granted_by)
values ('22000000-0000-4000-8000-000000000008', 'admin', '22000000-0000-4000-8000-000000000004');
select is(
  (select role::text || ' ' || granted_by::text from public.roles where user_id = '22000000-0000-4000-8000-000000000008'),
  'admin 22000000-0000-4000-8000-000000000004',
  'the database owner still makes an admin, and granted_by is kept as given'
);

select ok(
  exists (select 1 from pg_policy where polrelid = 'public.roles'::regclass and polname = 'roles: admins insert, never an admin')
    and exists (select 1 from pg_policy where polrelid = 'public.roles'::regclass and polname = 'roles: admins delete, never an admin')
    and not exists (select 1 from pg_policy where polrelid = 'public.roles'::regclass and polname in ('roles: admins insert', 'roles: admins delete')),
  'roles has the never-an-admin insert and delete policies in place of the old ones'
);
select is(
  (select array_agg(t.event_manipulation::text order by t.event_manipulation)
     from information_schema.triggers t
    where t.event_object_schema = 'public' and t.event_object_table = 'roles'
      and t.trigger_name = 'roles_granted_by_whoever_changed_it'),
  array['INSERT', 'UPDATE'],
  'granted_by is stamped on insert and on update'
);

-- Only close_night() closes a night ------------------------------------------------------------

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  ('22000000-0000-4000-8000-0000000000e1', 'Open night', 'swiss', 'open',
   now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 3}'),
  ('22000000-0000-4000-8000-0000000000e2', 'One round only', 'swiss', 'open',
   now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 1}');

select tests.login_as('22000000-0000-4000-8000-000000000002');
select throws_ok(
  $$ update public.events set status = 'closed' where id = '22000000-0000-4000-8000-0000000000e1' $$,
  '42501', null,
  'an organizer cannot close a night with a plain update, skipping close_night()'
);
select throws_ok(
  $$ insert into public.events (name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
     values ('Closed from the start', 'swiss', 'closed', now(), now() - interval '1 hour', now() + interval '1 hour') $$,
  '42501', null,
  'nor add a night that is already closed'
);
select lives_ok(
  $$ insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
     values ('22000000-0000-4000-8000-0000000000e3', 'Next week', 'swiss', 'open', now() + interval '7 days', now() + interval '7 days' - interval '1 hour', now() + interval '7 days') $$,
  'an organizer still adds an open night'
);
select lives_ok(
  $$ update public.events set status = 'cancelled' where id = '22000000-0000-4000-8000-0000000000e3' $$,
  'and still cancels one'
);
select tests.logout();
select is(
  (select status::text from public.events where id = '22000000-0000-4000-8000-0000000000e1'),
  'open',
  'the night the organizer tried to close is still open'
);

-- close_night() runs as the owner, so the policy does not stop it. One round: Alice's bye.
select tests.login_service_role();
select is(
  public.write_paired_round('22000000-0000-4000-8000-0000000000e2', 1,
    jsonb_build_array(tests.board(1, '22000000-0000-4000-8000-000000000003', null)), '[]',
    '22000000-0000-4000-8000-000000000002') ->> 'created',
  'true',
  'a one-round night is paired, with a bye'
);
select is(
  public.close_night('22000000-0000-4000-8000-0000000000e2',
    jsonb_build_array(jsonb_build_object('user_id', '22000000-0000-4000-8000-000000000003', 'place', 1,
      'games_played', 0, 'game_points', 1, 'season_points', 1, 'wins', 0, 'draws', 0, 'losses', 0,
      'byes', 1, 'forfeit_wins', 0, 'forfeit_losses', 0)),
    tests.seen('22000000-0000-4000-8000-0000000000e2'), '22000000-0000-4000-8000-000000000002') ->> 'closed',
  'true',
  'close_night() still closes a night for an organizer'
);
select tests.logout();
select is(
  (select status::text from public.events where id = '22000000-0000-4000-8000-0000000000e2'),
  'closed',
  'and the night is closed'
);

-- A change of players is a change of the night ------------------------------------------

select tests.login_service_role();
select is(
  public.write_paired_round('22000000-0000-4000-8000-0000000000e1', 1,
    jsonb_build_array(
      tests.board(1, '22000000-0000-4000-8000-000000000003', '22000000-0000-4000-8000-000000000005'),
      tests.board(2, '22000000-0000-4000-8000-000000000006', '22000000-0000-4000-8000-000000000007')),
    '[]', '22000000-0000-4000-8000-000000000002') ->> 'created',
  'true',
  'round 1 is paired: Alice against Bob, Cy against Di'
);
select tests.logout();

create temporary table seen_before as
select tests.seen('22000000-0000-4000-8000-0000000000e1') as results,
       tests.seen_players('22000000-0000-4000-8000-0000000000e1') as with_players;

select ok(public.night_matches('22000000-0000-4000-8000-0000000000e1', (select with_players from seen_before)),
  'the night matches what was seen, players and all');
select ok(public.night_matches('22000000-0000-4000-8000-0000000000e1', (select results from seen_before)),
  'and what was seen without the players, as the edge functions send it today');

-- Alice and Bob swap colours on board 1.
update public.games g
   set white_id = '22000000-0000-4000-8000-000000000005', black_id = '22000000-0000-4000-8000-000000000003'
  from public.rounds r
 where r.id = g.round_id and r.event_id = '22000000-0000-4000-8000-0000000000e1' and g.board = 1;

select ok(not public.night_matches('22000000-0000-4000-8000-0000000000e1', (select with_players from seen_before)),
  'a change of players on a board is a change of the night');
select ok(public.night_matches('22000000-0000-4000-8000-0000000000e1', (select results from seen_before)),
  'which a view without the players cannot see, as before');
select ok(public.night_matches('22000000-0000-4000-8000-0000000000e1', tests.seen_players('22000000-0000-4000-8000-0000000000e1')),
  'the night as it is now matches');

select throws_ok(
  $$ select public.write_paired_round('22000000-0000-4000-8000-0000000000e1', 2,
       jsonb_build_array(tests.board(1, '22000000-0000-4000-8000-000000000003', '22000000-0000-4000-8000-000000000006')),
       (select with_players from seen_before), '22000000-0000-4000-8000-000000000002') $$,
  'FSC01', 'the night changed while the round was being paired',
  'pairing from a view of the night with the old players is refused'
);
select throws_ok(
  $$ select public.write_paired_round('22000000-0000-4000-8000-0000000000e1', 2,
       jsonb_build_array(tests.board(1, '22000000-0000-4000-8000-000000000003', '22000000-0000-4000-8000-000000000006')),
       tests.seen_players('22000000-0000-4000-8000-0000000000e1'), '22000000-0000-4000-8000-000000000002') $$,
  'FSC02', null,
  'with the night as it is, the check passes, and round 1 having no results is what holds pairing up'
);

select * from finish();
rollback;
