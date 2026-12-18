-- Events, sign-ups and check-ins: players act for themselves, inside the window.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

select tests.create_user('40000000-0000-4000-8000-000000000001', 'Olive Organizer', 'organizer');
select tests.create_user('40000000-0000-4000-8000-000000000002', 'Alice');
select tests.create_user('40000000-0000-4000-8000-000000000003', 'Bob');
select tests.create_user('40000000-0000-4000-8000-000000000004', 'Ada Admin', 'admin');

-- Organizers create events ----------------------------------------------------------------
select tests.login_as('40000000-0000-4000-8000-000000000001');

select lives_ok(
  $$ insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
     values ('40000000-0000-4000-8000-00000000e001', 'Tonight', 'ladder', 'open',
             now() + interval '1 hour', now() - interval '30 minutes', now() + interval '2 hours') $$,
  'an organizer can create an open event with the check-in window open now'
);
select lives_ok(
  $$ insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
     values ('40000000-0000-4000-8000-00000000e002', 'Last week', 'swiss', 'open',
             now() - interval '7 days', now() - interval '8 days', now() - interval '7 days') $$,
  'an organizer can create an event whose check-in window has already closed'
);
select lives_ok(
  $$ insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
     values ('40000000-0000-4000-8000-00000000e003', 'Someday', 'ladder', 'draft',
             now() + interval '30 days', now() + interval '29 days', now() + interval '30 days') $$,
  'an organizer can create a draft event'
);
select throws_ok(
  $$ insert into public.events (name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
     values ('Backwards', 'ladder', 'open', now(), now() + interval '1 hour', now()) $$,
  '23514', null,
  'a check-in window must close after it opens'
);

-- Players cannot --------------------------------------------------------------------------
select tests.login_as('40000000-0000-4000-8000-000000000002');

select throws_ok(
  $$ insert into public.events (name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
     values ('Mine', 'ladder', 'open', now(), now(), now() + interval '1 hour') $$,
  '42501', null,
  'a player cannot create an event'
);

update public.events set name = 'Renamed' where id = '40000000-0000-4000-8000-00000000e001';
select is(
  (select name from public.events where id = '40000000-0000-4000-8000-00000000e001'),
  'Tonight',
  'a player updating an event changes nothing'
);

select is(
  (select count(*) from public.events where id = '40000000-0000-4000-8000-00000000e003'),
  0::bigint,
  'a player cannot see a draft event'
);

-- Sign-ups ----------------------------------------------------------------------------------
select lives_ok(
  $$ insert into public.event_signups (event_id, user_id)
     values ('40000000-0000-4000-8000-00000000e001', '40000000-0000-4000-8000-000000000002') $$,
  'a player can sign themselves up for an open event'
);
select throws_ok(
  $$ insert into public.event_signups (event_id, user_id)
     values ('40000000-0000-4000-8000-00000000e001', '40000000-0000-4000-8000-000000000003') $$,
  '42501', null,
  'a player cannot sign another player up'
);
select throws_ok(
  $$ insert into public.event_signups (event_id, user_id)
     values ('40000000-0000-4000-8000-00000000e003', '40000000-0000-4000-8000-000000000002') $$,
  '42501', null,
  'a player cannot sign up for a draft event'
);

-- Check-ins -----------------------------------------------------------------------------------
select lives_ok(
  $$ insert into public.event_checkins (event_id, user_id)
     values ('40000000-0000-4000-8000-00000000e001', '40000000-0000-4000-8000-000000000002') $$,
  'a player can check themselves in during the window'
);
select throws_ok(
  $$ insert into public.event_checkins (event_id, user_id)
     values ('40000000-0000-4000-8000-00000000e001', '40000000-0000-4000-8000-000000000003') $$,
  '42501', null,
  'a player cannot check another player in'
);
select throws_ok(
  $$ insert into public.event_checkins (event_id, user_id)
     values ('40000000-0000-4000-8000-00000000e002', '40000000-0000-4000-8000-000000000002') $$,
  '42501', null,
  'a player cannot check in once the window has closed'
);
select throws_ok(
  $$ update public.event_checkins set checked_in_at = now() - interval '1 day'
      where event_id = '40000000-0000-4000-8000-00000000e001' $$,
  '42501', null,
  'check-ins cannot be edited, only added or removed'
);

-- Organizers check anyone in, any time --------------------------------------------------------
select tests.login_as('40000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ insert into public.event_checkins (event_id, user_id)
     values ('40000000-0000-4000-8000-00000000e001', '40000000-0000-4000-8000-000000000003') $$,
  'an organizer can check another player in'
);
select lives_ok(
  $$ insert into public.event_checkins (event_id, user_id)
     values ('40000000-0000-4000-8000-00000000e002', '40000000-0000-4000-8000-000000000003') $$,
  'an organizer can check a player in after the window closed'
);

-- Undoing a check-in ----------------------------------------------------------------------------
select tests.login_as('40000000-0000-4000-8000-000000000002');
delete from public.event_checkins
 where event_id = '40000000-0000-4000-8000-00000000e001' and user_id = '40000000-0000-4000-8000-000000000003';
select is(
  (select count(*) from public.event_checkins
    where event_id = '40000000-0000-4000-8000-00000000e001' and user_id = '40000000-0000-4000-8000-000000000003'),
  1::bigint,
  'a player deleting another player''s check-in changes nothing'
);
delete from public.event_checkins
 where event_id = '40000000-0000-4000-8000-00000000e001' and user_id = '40000000-0000-4000-8000-000000000002';
select is(
  (select count(*) from public.event_checkins
    where event_id = '40000000-0000-4000-8000-00000000e001' and user_id = '40000000-0000-4000-8000-000000000002'),
  0::bigint,
  'a player can undo their own check-in during the window'
);

-- Anonymous visitors ----------------------------------------------------------------------------
select tests.login_anon();
select throws_ok($$ select * from public.events $$, '42501', null, 'anonymous visitors cannot read the event list');
select throws_ok($$ select * from public.event_checkins $$, '42501', null, 'anonymous visitors cannot read check-ins');
select throws_ok($$ select * from public.event_signups $$, '42501', null, 'anonymous visitors cannot read sign-ups');

-- Cancelled events are visible but take no sign-ups ----------------------------------------------------
select tests.login_as('40000000-0000-4000-8000-000000000001');
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
values ('40000000-0000-4000-8000-00000000e004', 'Snowed out', 'ladder', 'cancelled',
        now() + interval '1 day', now() + interval '23 hours', now() + interval '25 hours');
select tests.login_as('40000000-0000-4000-8000-000000000002');
select is(
  (select status from public.events where id = '40000000-0000-4000-8000-00000000e004'),
  'cancelled'::public.event_status,
  'a player can see a cancelled event'
);
select throws_ok(
  $$ insert into public.event_signups (event_id, user_id)
     values ('40000000-0000-4000-8000-00000000e004', '40000000-0000-4000-8000-000000000002') $$,
  '42501', null,
  'a player cannot sign up for a cancelled event'
);

-- Deleting events: organizers only drafts, admins anything -------------------------------------------
select tests.login_as('40000000-0000-4000-8000-000000000001');
delete from public.events where id = '40000000-0000-4000-8000-00000000e001';
select is(
  (select count(*) from public.events where id = '40000000-0000-4000-8000-00000000e001'),
  1::bigint,
  'an organizer deleting an open event changes nothing'
);
select lives_ok(
  $$ delete from public.events where id = '40000000-0000-4000-8000-00000000e003' $$,
  'an organizer can delete a draft event'
);
select tests.logout();
select is(
  (select count(*) from public.events where id = '40000000-0000-4000-8000-00000000e003'),
  0::bigint,
  'the draft is gone'
);
select tests.login_as('40000000-0000-4000-8000-000000000004');
select lives_ok(
  $$ delete from public.events where id = '40000000-0000-4000-8000-00000000e002' $$,
  'an admin can delete an event that is not a draft'
);
select tests.logout();
select is(
  (select count(*) from public.events where id = '40000000-0000-4000-8000-00000000e002'),
  0::bigint,
  'the admin''s delete stuck'
);

-- Audit ---------------------------------------------------------------------------------------------
select is(
  (select count(*) from public.audit_log where table_name = 'events' and action = 'INSERT' and actor_id = '40000000-0000-4000-8000-000000000001'),
  4::bigint,
  'each event the organizer created is audited'
);
-- The deletes of this file's own events, and who made them: a database that has been used holds
-- other staff deletes in its audit log. The organizer's refused delete of the open event is not there.
select results_eq(
  $$ select row_id, actor_id from public.audit_log
      where table_name = 'events' and action = 'DELETE'
        and row_id in ('40000000-0000-4000-8000-00000000e001', '40000000-0000-4000-8000-00000000e002',
                       '40000000-0000-4000-8000-00000000e003', '40000000-0000-4000-8000-00000000e004')
      order by row_id $$,
  $$ values ('40000000-0000-4000-8000-00000000e002', '40000000-0000-4000-8000-000000000004'::uuid),
            ('40000000-0000-4000-8000-00000000e003', '40000000-0000-4000-8000-000000000001'::uuid) $$,
  'both deletes are audited'
);

select * from finish();
rollback;
