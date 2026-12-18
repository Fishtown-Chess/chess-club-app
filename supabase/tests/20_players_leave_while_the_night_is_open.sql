-- A player may leave a night that is under way by removing their own check-in:
-- while the night is open, after the check-in window has closed, and never for someone else.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

select tests.create_user('77000000-0000-4000-8000-000000000001', 'Olive Organizer', 'organizer');
select tests.create_user('77000000-0000-4000-8000-000000000002', 'Lena Leaver');
select tests.create_user('77000000-0000-4000-8000-000000000003', 'Sam Stayer');

-- A night under way: started an hour ago, the check-in window long closed. And one that has closed.
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at) values
  ('77000000-0000-4000-8000-0000000000e1', 'Night under way', 'swiss', 'open',
   now() - interval '1 hour', now() - interval '2 hours', now() - interval '1 hour'),
  ('77000000-0000-4000-8000-0000000000e2', 'Night over', 'swiss', 'closed',
   now() - interval '1 day', now() - interval '25 hours', now() - interval '1 day');
insert into public.event_checkins (event_id, user_id) values
  ('77000000-0000-4000-8000-0000000000e1', '77000000-0000-4000-8000-000000000002'),
  ('77000000-0000-4000-8000-0000000000e1', '77000000-0000-4000-8000-000000000003'),
  ('77000000-0000-4000-8000-0000000000e2', '77000000-0000-4000-8000-000000000002');

select ok(
  not public.checkin_window_open('77000000-0000-4000-8000-0000000000e1'),
  'the night under way is past its check-in window'
);

-- Sam can't take Lena out.
select tests.login_as('77000000-0000-4000-8000-000000000003');
delete from public.event_checkins
 where event_id = '77000000-0000-4000-8000-0000000000e1' and user_id = '77000000-0000-4000-8000-000000000002';
select tests.logout();
select is(
  (select count(*)::int from public.event_checkins
    where event_id = '77000000-0000-4000-8000-0000000000e1' and user_id = '77000000-0000-4000-8000-000000000002'),
  1,
  'a player cannot remove someone else''s check-in'
);

-- Lena leaves the night under way herself, after the window.
select tests.login_as('77000000-0000-4000-8000-000000000002');
delete from public.event_checkins
 where event_id = '77000000-0000-4000-8000-0000000000e1' and user_id = '77000000-0000-4000-8000-000000000002';
select tests.logout();
select is(
  (select count(*)::int from public.event_checkins
    where event_id = '77000000-0000-4000-8000-0000000000e1' and user_id = '77000000-0000-4000-8000-000000000002'),
  0,
  'a player leaves a night under way by removing their own check-in, after the window has closed'
);

-- Coming back after the window is an organizer's to do.
select tests.login_as('77000000-0000-4000-8000-000000000002');
select throws_ok(
  $$ insert into public.event_checkins (event_id, user_id)
     values ('77000000-0000-4000-8000-0000000000e1', '77000000-0000-4000-8000-000000000002') $$,
  '42501',
  null,
  'a player who left cannot check in again after the window'
);
select tests.logout();
select tests.login_as('77000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ insert into public.event_checkins (event_id, user_id)
     values ('77000000-0000-4000-8000-0000000000e1', '77000000-0000-4000-8000-000000000002') $$,
  'an organizer checks them back in'
);
select tests.logout();

-- A night that has closed keeps its check-ins: a player can't remove theirs.
select tests.login_as('77000000-0000-4000-8000-000000000002');
delete from public.event_checkins
 where event_id = '77000000-0000-4000-8000-0000000000e2' and user_id = '77000000-0000-4000-8000-000000000002';
select tests.logout();
select is(
  (select count(*)::int from public.event_checkins
    where event_id = '77000000-0000-4000-8000-0000000000e2' and user_id = '77000000-0000-4000-8000-000000000002'),
  1,
  'a player cannot remove a check-in from a night that has closed'
);

-- An organizer marks anyone out, whenever.
select tests.login_as('77000000-0000-4000-8000-000000000001');
delete from public.event_checkins
 where event_id = '77000000-0000-4000-8000-0000000000e1' and user_id = '77000000-0000-4000-8000-000000000003';
select tests.logout();
select is(
  (select count(*)::int from public.event_checkins
    where event_id = '77000000-0000-4000-8000-0000000000e1' and user_id = '77000000-0000-4000-8000-000000000003'),
  0,
  'an organizer marks anyone out'
);

select policies_are(
  'public',
  'event_checkins',
  array[
    'checkins: signed-in users read',
    'checkins: players check in during the window, staff anyone',
    'checkins: a player who left comes back while the night is open',
    'checkins: a player with a space checks in until the spaces are released',
    'checkins: a waiting player checks in once the spaces are released',
    'checkins: players leave while the night is open, staff remove anyone'
  ],
  'event_checkins has exactly these policies'
);

select * from finish();
rollback;
