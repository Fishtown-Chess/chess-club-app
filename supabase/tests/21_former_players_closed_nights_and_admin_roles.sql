-- Guards from a security review: a removed player's placeholder can't be
-- checked in, signed up or seated; an organizer can't change a closed night; and admins grant and
-- revoke organizer only, as themselves.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

select tests.create_user('21000000-0000-4000-8000-000000000001', 'Ada Admin', 'admin');
select tests.create_user('21000000-0000-4000-8000-000000000002', 'Olive Organizer', 'organizer');
select tests.create_user('21000000-0000-4000-8000-000000000003', 'Alice');
select tests.create_user('21000000-0000-4000-8000-000000000004', 'Second Admin', 'admin');

-- A placeholder as remove_player() leaves one: a profile with no account behind it.
insert into public.profiles (id, display_name, removed_at)
values ('21000000-0000-4000-8000-0000000000f1', 'Former player 1', now());

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at) values
  ('21000000-0000-4000-8000-0000000000e1', 'Open night', 'swiss', 'open',
   now() + interval '1 hour', now() - interval '1 hour', now() + interval '1 hour'),
  ('21000000-0000-4000-8000-0000000000e2', 'Closed night', 'swiss', 'closed',
   now() - interval '1 day', now() - interval '25 hours', now() - interval '1 day');
insert into public.event_sections (id, event_id, number)
values ('21000000-0000-4000-8000-0000000000a1', '21000000-0000-4000-8000-0000000000e1', 1);

-- 1. No new attendance for a placeholder ------------------------------------------------------
select tests.login_as('21000000-0000-4000-8000-000000000002');
select throws_ok(
  $$ insert into public.event_checkins (event_id, user_id)
     values ('21000000-0000-4000-8000-0000000000e1', '21000000-0000-4000-8000-0000000000f1') $$,
  '23514', 'a former player cannot be checked in, signed up or seated',
  'an organizer cannot check a removed player''s placeholder in'
);
select throws_ok(
  $$ insert into public.event_signups (event_id, user_id)
     values ('21000000-0000-4000-8000-0000000000e1', '21000000-0000-4000-8000-0000000000f1') $$,
  '23514', null,
  'nor sign one up'
);
-- Seating is the functions' alone, which run as the owner: the trigger refuses them too.
select set_config('role', 'none', true);
select throws_ok(
  $$ insert into public.event_section_members (event_id, section_id, user_id)
     values ('21000000-0000-4000-8000-0000000000e1', '21000000-0000-4000-8000-0000000000a1', '21000000-0000-4000-8000-0000000000f1') $$,
  '23514', null,
  'nor can a function seat one in a section'
);
select tests.login_as('21000000-0000-4000-8000-000000000002');
select lives_ok(
  $$ insert into public.event_checkins (event_id, user_id)
     values ('21000000-0000-4000-8000-0000000000e1', '21000000-0000-4000-8000-000000000003') $$,
  'a player with an account is checked in as before'
);
select tests.logout();

-- A row moved to a placeholder by remove_player() is an update, and stays allowed.
update public.event_checkins set user_id = '21000000-0000-4000-8000-0000000000f1'
 where event_id = '21000000-0000-4000-8000-0000000000e1' and user_id = '21000000-0000-4000-8000-000000000003';
select is(
  (select count(*)::int from public.event_checkins where user_id = '21000000-0000-4000-8000-0000000000f1'),
  1,
  'moving an existing check-in to a placeholder, as remove_player() does, still works'
);

-- 2. A closed night stays as it was written ----------------------------------------------------
select tests.login_as('21000000-0000-4000-8000-000000000002');
update public.events set status = 'open' where id = '21000000-0000-4000-8000-0000000000e2';
update public.events set name = 'Renamed' where id = '21000000-0000-4000-8000-0000000000e2';
select tests.logout();
select is(
  (select status::text || ' ' || name from public.events where id = '21000000-0000-4000-8000-0000000000e2'),
  'closed Closed night',
  'an organizer can neither reopen nor change a closed night'
);
select tests.login_as('21000000-0000-4000-8000-000000000002');
update public.events set name = 'Open night, renamed' where id = '21000000-0000-4000-8000-0000000000e1';
select tests.logout();
select is(
  (select name from public.events where id = '21000000-0000-4000-8000-0000000000e1'),
  'Open night, renamed',
  'an organizer still changes an open night'
);

-- 3. Admins grant and revoke organizer, as themselves ----------------------------------------
select tests.login_as('21000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ update public.roles set role = 'organizer', granted_by = '21000000-0000-4000-8000-000000000001'
      where user_id = '21000000-0000-4000-8000-000000000003' $$,
  'an admin makes a player an organizer'
);
select lives_ok(
  $$ update public.roles set role = 'player', granted_by = '21000000-0000-4000-8000-000000000001'
      where user_id = '21000000-0000-4000-8000-000000000003' $$,
  'and takes it back'
);
select throws_ok(
  $$ update public.roles set role = 'admin', granted_by = '21000000-0000-4000-8000-000000000001'
      where user_id = '21000000-0000-4000-8000-000000000003' $$,
  '42501', null,
  'an admin cannot make someone an admin through the API'
);
update public.roles set role = 'organizer', granted_by = '21000000-0000-4000-8000-000000000002'
 where user_id = '21000000-0000-4000-8000-000000000003';
select tests.logout();
select is(
  (select granted_by from public.roles where user_id = '21000000-0000-4000-8000-000000000003'),
  '21000000-0000-4000-8000-000000000001'::uuid,
  'granted_by is the admin who made the change, whatever the request said'
);
select tests.login_as('21000000-0000-4000-8000-000000000001');
update public.roles set role = 'player', granted_by = '21000000-0000-4000-8000-000000000001'
 where user_id = '21000000-0000-4000-8000-000000000001';
update public.roles set role = 'player', granted_by = '21000000-0000-4000-8000-000000000001'
 where user_id = '21000000-0000-4000-8000-000000000004';
select tests.logout();
select is(
  (select array_agg(role::text order by user_id) from public.roles
    where user_id in ('21000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000004')),
  array['admin', 'admin'],
  'an admin changes no admin''s row, their own included, so the club is never left without one'
);

select ok(
  exists (select 1 from pg_policy where polrelid = 'public.roles'::regclass and polname = 'roles: admins grant and revoke organizer')
    and not exists (select 1 from pg_policy where polrelid = 'public.roles'::regclass and polname = 'roles: admins update'),
  'roles has the grant-and-revoke-organizer policy in place of the old update policy'
);

select * from finish();
rollback;
