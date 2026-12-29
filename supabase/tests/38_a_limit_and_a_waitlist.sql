-- A limit on a night and its waitlist.
--
-- A night with spaces gives each sign-up a space or a waitlist place, in the order they joined, and
-- a signed-in caller cannot choose either; a check-in needs a space of its own or a free one, and an
-- organizer's goes over the limit, audited; the waitlist moves on by itself when a sign-up or a
-- walk-in's check-in goes, or the limit goes up or is cleared, and lowering it bumps nobody; from the
-- start the room is what counts and nothing moves by itself; "move up" is for organizers and admins,
-- before the start, and audited; nobody signed out reads or calls any of it. Two sign-ups racing for
-- the last space need two connections, so that is in functions/tests/spaces.test.ts.
--
-- "The start" here is the release: the start plus the night's grace, five minutes unless said.
-- The nights below that have started did so ten minutes ago, past it; 82 has both
-- sides of the release itself, and a grace of 0.
--
-- Every night here is this file's own, so rows left by the browser rehearsal do not change a count.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- An open Swiss night of this file's, with a limit, starting p_starts from now, with check-in open
-- from an hour before now until an hour after its start.
create or replace function tests.night(p_id uuid, p_spaces integer, p_starts interval default interval '2 hours', p_status public.event_status default 'open')
returns uuid language sql as $$
  insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings, spaces)
  values (p_id, 'Night ' || right(p_id::text, 4), 'swiss', p_status, now() + p_starts, now() - interval '1 hour',
          now() + p_starts + interval '1 hour', '{"rounds": 3}', p_spaces)
  returning id;
$$;

create or replace function tests.place_of(p_event uuid, p_player uuid)
returns text language sql as $$
  select place::text from public.event_signups where event_id = p_event and user_id = p_player;
$$;

create or replace function tests.sign_up(p_event uuid, p_player uuid)
returns text language plpgsql as $$
begin
  perform tests.login_as(p_player);
  insert into public.event_signups (event_id, user_id) values (p_event, p_player);
  perform tests.logout();
  return tests.place_of(p_event, p_player);
end $$;

create or replace function tests.waitlist(p_event uuid)
returns uuid[] language sql as $$
  select waitlist from public.night_spaces(p_event);
$$;

select tests.create_user('38000000-0000-4000-8000-000000000001', 'Olive Organizer', 'organizer');
select tests.create_user('38000000-0000-4000-8000-000000000002', 'Ada Admin', 'admin');
select tests.create_user('38000000-0000-4000-8000-000000000011', 'Pia One');
select tests.create_user('38000000-0000-4000-8000-000000000012', 'Pat Two');
select tests.create_user('38000000-0000-4000-8000-000000000013', 'Pam Three');
select tests.create_user('38000000-0000-4000-8000-000000000014', 'Pip Four');
select tests.create_user('38000000-0000-4000-8000-000000000015', 'Pez Five');
select tests.create_user('38000000-0000-4000-8000-000000000016', 'Poe Six');
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '38000000-%';

-- The shape -------------------------------------------------------------------------------------
select has_column('public', 'events', 'spaces', 'a night has spaces');
select col_is_null('public', 'events', 'spaces', 'which may be left empty, for no limit');
select has_column('public', 'event_signups', 'place', 'a sign-up has a place');
select col_default_is('public', 'event_signups', 'place', 'in', 'which is a space unless the database says otherwise');
select has_column('public', 'event_signups', 'moved_in_at', 'and says when a waiting player got a space');
select enum_has_labels('public', 'signup_place', array['in', 'waiting'], 'a place is a space or the waitlist');

select throws_ok(
  $$ select tests.night('38000000-0000-4000-8000-00000000e0f0', 0) $$,
  '23514', null, 'a night cannot have no spaces at all'
);
select throws_ok(
  $$ select tests.night('38000000-0000-4000-8000-00000000e0f1', 501) $$,
  '23514', null, 'or more than 500'
);

-- A night with no limit: every sign-up has a space, as before -----------------------------------
select tests.night('38000000-0000-4000-8000-00000000e000', null);
select is(tests.sign_up('38000000-0000-4000-8000-00000000e000', '38000000-0000-4000-8000-000000000011'), 'in', 'with no limit, a sign-up has a space');
select is(
  (select row(spaces, taken, waiting, released, waitlist)::text from public.night_spaces('38000000-0000-4000-8000-00000000e000')),
  row(null::integer, 1, 0, false, '{}'::uuid[])::text,
  'and the night says no limit, one coming, nobody waiting'
);

-- Signing up for a night of two -----------------------------------------------------------------
select tests.night('38000000-0000-4000-8000-00000000e001', 2);
select is(tests.sign_up('38000000-0000-4000-8000-00000000e001', '38000000-0000-4000-8000-000000000011'), 'in', 'the first sign-up of two spaces has a space');
select is(tests.sign_up('38000000-0000-4000-8000-00000000e001', '38000000-0000-4000-8000-000000000012'), 'in', 'so does the second');
select is(tests.sign_up('38000000-0000-4000-8000-00000000e001', '38000000-0000-4000-8000-000000000013'), 'waiting', 'the third is on the waitlist');
select is(tests.sign_up('38000000-0000-4000-8000-00000000e001', '38000000-0000-4000-8000-000000000014'), 'waiting', 'and so is the fourth, behind them');

-- A player cannot choose a space, jump the line with an old time, or say they moved in.
select tests.login_as('38000000-0000-4000-8000-000000000015');
insert into public.event_signups (event_id, user_id, place, created_at, moved_in_at)
values ('38000000-0000-4000-8000-00000000e001', '38000000-0000-4000-8000-000000000015', 'in', '2000-01-01', '2000-01-01');
select tests.logout();
select is(
  (select row(place, created_at >= now(), moved_in_at)::text from public.event_signups
    where event_id = '38000000-0000-4000-8000-00000000e001' and user_id = '38000000-0000-4000-8000-000000000015'),
  row('waiting'::public.signup_place, true, null::timestamptz)::text,
  'a player who asks for a space and an old time on a full night waits, from now, and has not moved in'
);

select tests.login_as('38000000-0000-4000-8000-000000000011');
select is(
  (select row(spaces, taken, waiting, released, releases_at = now() + interval '2 hours' + interval '5 minutes')::text
     from public.night_spaces('38000000-0000-4000-8000-00000000e001')),
  row(2, 2, 3, false, true)::text,
  'a player reads the night: 2 spaces, 2 taken, 3 waiting, released five minutes after the start, which is still to come'
);
select is(
  tests.waitlist('38000000-0000-4000-8000-00000000e001'),
  array['38000000-0000-4000-8000-000000000013', '38000000-0000-4000-8000-000000000014', '38000000-0000-4000-8000-000000000015']::uuid[],
  'and the waitlist in the order they joined'
);
select throws_ok(
  $$ update public.event_signups set place = 'in' where user_id = '38000000-0000-4000-8000-000000000013' $$,
  '42501', null, 'nobody changes a sign-up through the API'
);
select tests.logout();
select tests.login_as('38000000-0000-4000-8000-000000000001');
select throws_ok(
  $$ update public.event_signups set place = 'in' where user_id = '38000000-0000-4000-8000-000000000013' $$,
  '42501', null, 'an organizer included'
);
select tests.logout();

-- The waitlist moves on its own -----------------------------------------------------------------
select tests.login_as('38000000-0000-4000-8000-000000000011');
delete from public.event_signups where event_id = '38000000-0000-4000-8000-00000000e001' and user_id = '38000000-0000-4000-8000-000000000011';
select tests.logout();
select is(
  (select row(place, moved_in_at = now())::text from public.event_signups
    where event_id = '38000000-0000-4000-8000-00000000e001' and user_id = '38000000-0000-4000-8000-000000000013'),
  row('in'::public.signup_place, true)::text,
  'when someone with a space says they are not coming, the first waiting player moves into it at once'
);
select is(
  tests.waitlist('38000000-0000-4000-8000-00000000e001'),
  array['38000000-0000-4000-8000-000000000014', '38000000-0000-4000-8000-000000000015']::uuid[],
  'and the next is first in line'
);

select tests.login_as('38000000-0000-4000-8000-000000000015');
delete from public.event_signups where event_id = '38000000-0000-4000-8000-00000000e001' and user_id = '38000000-0000-4000-8000-000000000015';
select tests.logout();
select is(
  (select row(taken, waitlist)::text from public.night_spaces('38000000-0000-4000-8000-00000000e001')),
  row(2, array['38000000-0000-4000-8000-000000000014']::uuid[])::text,
  'a waiting player takes themselves off, and nothing else moves'
);
select is(tests.sign_up('38000000-0000-4000-8000-00000000e001', '38000000-0000-4000-8000-000000000015'), 'waiting', 'joining again is joining at the back');
select is(
  tests.waitlist('38000000-0000-4000-8000-00000000e001'),
  array['38000000-0000-4000-8000-000000000014', '38000000-0000-4000-8000-000000000015']::uuid[],
  'behind whoever was waiting'
);

-- The limit changed ------------------------------------------------------------------------------
select tests.login_as('38000000-0000-4000-8000-000000000011');
update public.events set spaces = 10 where id = '38000000-0000-4000-8000-00000000e001';
select tests.logout();
select is((select spaces from public.events where id = '38000000-0000-4000-8000-00000000e001'), 2, 'a player cannot change the limit');

select tests.login_as('38000000-0000-4000-8000-000000000001');
update public.events set spaces = 1 where id = '38000000-0000-4000-8000-00000000e001';
select tests.logout();
select is(
  (select array_agg(user_id order by user_id) from public.event_signups where event_id = '38000000-0000-4000-8000-00000000e001' and place = 'in'),
  array['38000000-0000-4000-8000-000000000012', '38000000-0000-4000-8000-000000000013']::uuid[],
  'lowering the limit below how many are coming bumps nobody'
);
select is(
  (select row(spaces, taken, waiting)::text from public.night_spaces('38000000-0000-4000-8000-00000000e001')),
  row(1, 2, 2)::text,
  'it says 2 of 1 taken'
);
select is(tests.sign_up('38000000-0000-4000-8000-00000000e001', '38000000-0000-4000-8000-000000000016'), 'waiting', 'and only stops new sign-ups');

select tests.login_as('38000000-0000-4000-8000-000000000001');
update public.events set spaces = 3 where id = '38000000-0000-4000-8000-00000000e001';
select tests.logout();
select is(
  (select row(taken, waitlist)::text from public.night_spaces('38000000-0000-4000-8000-00000000e001')),
  row(3, array['38000000-0000-4000-8000-000000000015', '38000000-0000-4000-8000-000000000016']::uuid[])::text,
  'raising it moves the first in line into the space it made'
);
select is(tests.place_of('38000000-0000-4000-8000-00000000e001', '38000000-0000-4000-8000-000000000014'), 'in', 'which is the one who waited longest');

select tests.login_as('38000000-0000-4000-8000-000000000001');
update public.events set spaces = null where id = '38000000-0000-4000-8000-00000000e001';
select tests.logout();
select is(
  (select row(spaces, taken, waiting)::text from public.night_spaces('38000000-0000-4000-8000-00000000e001')),
  row(null::integer, 5, 0)::text,
  'clearing the limit lets everyone waiting in'
);
select is(
  (select count(*)::integer from public.audit_log where table_name = 'event_signups' and row_id like '38000000-0000-4000-8000-00000000e001/%'),
  0,
  'the waitlist moving on its own writes no audit row: it is the rule, not an exception'
);

-- The organizer's list of nights counts who is coming: those waiting are not.
select tests.login_as('38000000-0000-4000-8000-000000000001');
update public.events set spaces = 2 where id = '38000000-0000-4000-8000-00000000e001';
select tests.sign_up('38000000-0000-4000-8000-00000000e001', '38000000-0000-4000-8000-000000000011');
select is(
  (select row(e.coming_count, s.taken, s.waiting)::text
     from public.events e, public.night_spaces(e.id) s where e.id = '38000000-0000-4000-8000-00000000e001'),
  row(5, 5, 1)::text,
  'the list of nights counts the five with a space as coming, and not the one waiting'
);
select tests.logout();

-- Check-in on a full night ----------------------------------------------------------------------
select tests.night('38000000-0000-4000-8000-00000000e002', 2);
select tests.sign_up('38000000-0000-4000-8000-00000000e002', '38000000-0000-4000-8000-000000000011');
select tests.sign_up('38000000-0000-4000-8000-00000000e002', '38000000-0000-4000-8000-000000000012');
select tests.sign_up('38000000-0000-4000-8000-00000000e002', '38000000-0000-4000-8000-000000000013');

select tests.login_as('38000000-0000-4000-8000-000000000011');
select lives_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('38000000-0000-4000-8000-00000000e002', '38000000-0000-4000-8000-000000000011') $$,
  'a player with a space checks in'
);
select throws_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('38000000-0000-4000-8000-00000000e002', '38000000-0000-4000-8000-000000000011') $$,
  '23505', null, 'checking in twice meets the check-in already there, as it always has'
);
select tests.logout();
select tests.login_as('38000000-0000-4000-8000-000000000013');
select throws_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('38000000-0000-4000-8000-00000000e002', '38000000-0000-4000-8000-000000000013') $$,
  'FSP01', null, 'a waiting player cannot check themselves in before the start: the space is not theirs yet'
);
select throws_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('38000000-0000-4000-8000-00000000e002', '38000000-0000-4000-8000-000000000016') $$,
  '42501', null, 'checking in someone else is still the policy''s to refuse'
);
select tests.logout();
select tests.login_as('38000000-0000-4000-8000-000000000016');
select throws_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('38000000-0000-4000-8000-00000000e002', '38000000-0000-4000-8000-000000000016') $$,
  'FSP01', null, 'nor can someone who never signed up, on a full night'
);
select tests.logout();

select tests.login_as('38000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('38000000-0000-4000-8000-00000000e002', '38000000-0000-4000-8000-000000000013') $$,
  'an organizer checks the waiting player in all the same'
);
select tests.logout();
select is(
  (select row(place, moved_in_at = now())::text from public.event_signups
    where event_id = '38000000-0000-4000-8000-00000000e002' and user_id = '38000000-0000-4000-8000-000000000013'),
  row('in'::public.signup_place, true)::text,
  'and from then on they have a space'
);
select is(
  (select row(actor_id, actor_role, action, (new_value ->> 'spaces')::integer, (new_value ->> 'spaces_taken')::integer, new_value ->> 'user_id')::text
     from public.audit_log where table_name = 'event_checkins' and row_id = '38000000-0000-4000-8000-00000000e002/38000000-0000-4000-8000-000000000013'),
  row('38000000-0000-4000-8000-000000000001'::uuid, 'organizer'::public.app_role, 'INSERT', 2, 2, '38000000-0000-4000-8000-000000000013')::text,
  'letting them in over the limit is audited against the organizer, with the limit and how many held a space'
);
select tests.login_as('38000000-0000-4000-8000-000000000002');
select lives_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('38000000-0000-4000-8000-00000000e002', '38000000-0000-4000-8000-000000000016') $$,
  'an admin lets in a walk-in who never signed up'
);
select tests.logout();
select is(
  (select row(actor_role, (new_value ->> 'spaces_taken')::integer)::text
     from public.audit_log where table_name = 'event_checkins' and row_id = '38000000-0000-4000-8000-00000000e002/38000000-0000-4000-8000-000000000016'),
  row('admin'::public.app_role, 3)::text,
  'audited the same'
);
select is((select taken from public.night_spaces('38000000-0000-4000-8000-00000000e002')), 4, 'the night says 4 of 2 taken');
select tests.login_as('38000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('38000000-0000-4000-8000-00000000e002', '38000000-0000-4000-8000-000000000012') $$,
  'an organizer checking in someone with a space'
);
select tests.logout();
select is(
  (select count(*)::integer from public.audit_log where table_name = 'event_checkins' and row_id = '38000000-0000-4000-8000-00000000e002/38000000-0000-4000-8000-000000000012'),
  0,
  'is no exception, and is not audited'
);

-- A walk-in takes a free space, and gives it back -----------------------------------------------
select tests.night('38000000-0000-4000-8000-00000000e003', 2);
select tests.sign_up('38000000-0000-4000-8000-00000000e003', '38000000-0000-4000-8000-000000000011');
select tests.login_as('38000000-0000-4000-8000-000000000016');
select lives_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('38000000-0000-4000-8000-00000000e003', '38000000-0000-4000-8000-000000000016') $$,
  'someone who never signed up checks in while a space is free'
);
select tests.logout();
select is((select taken from public.night_spaces('38000000-0000-4000-8000-00000000e003')), 2, 'and takes it');
select is(tests.sign_up('38000000-0000-4000-8000-00000000e003', '38000000-0000-4000-8000-000000000016'), 'in', 'signing up afterwards, they have the space they already hold');
select is(tests.sign_up('38000000-0000-4000-8000-00000000e003', '38000000-0000-4000-8000-000000000012'), 'waiting', 'the next sign-up waits');
select tests.night('38000000-0000-4000-8000-00000000e004', 2);
select tests.sign_up('38000000-0000-4000-8000-00000000e004', '38000000-0000-4000-8000-000000000011');
select tests.login_as('38000000-0000-4000-8000-000000000016');
insert into public.event_checkins (event_id, user_id) values ('38000000-0000-4000-8000-00000000e004', '38000000-0000-4000-8000-000000000016');
select tests.logout();
select tests.sign_up('38000000-0000-4000-8000-00000000e004', '38000000-0000-4000-8000-000000000012');
select tests.sign_up('38000000-0000-4000-8000-00000000e004', '38000000-0000-4000-8000-000000000013');
select tests.login_as('38000000-0000-4000-8000-000000000011');
insert into public.event_checkins (event_id, user_id) values ('38000000-0000-4000-8000-00000000e004', '38000000-0000-4000-8000-000000000011');
delete from public.event_checkins where event_id = '38000000-0000-4000-8000-00000000e004' and user_id = '38000000-0000-4000-8000-000000000011';
select tests.logout();
select is(tests.place_of('38000000-0000-4000-8000-00000000e004', '38000000-0000-4000-8000-000000000012'), 'waiting', 'undoing the check-in of someone with a space frees nothing: it is still theirs until the start');
select tests.login_as('38000000-0000-4000-8000-000000000016');
delete from public.event_checkins where event_id = '38000000-0000-4000-8000-00000000e004' and user_id = '38000000-0000-4000-8000-000000000016';
select tests.logout();
select is(tests.place_of('38000000-0000-4000-8000-00000000e004', '38000000-0000-4000-8000-000000000012'), 'in', 'a walk-in taking theirs back frees a space, and the first in line has it');
select is(tests.place_of('38000000-0000-4000-8000-00000000e004', '38000000-0000-4000-8000-000000000013'), 'waiting', 'and only them');

-- An organizer removing a sign-up, as a ban will, moves the line on too.
select tests.login_as('38000000-0000-4000-8000-000000000001');
delete from public.event_signups where event_id = '38000000-0000-4000-8000-00000000e004' and user_id = '38000000-0000-4000-8000-000000000012';
select tests.logout();
select is(tests.place_of('38000000-0000-4000-8000-00000000e004', '38000000-0000-4000-8000-000000000013'), 'in', 'a sign-up removed by an organizer frees its space for the next in line');

-- Move up ----------------------------------------------------------------------------------------
select tests.night('38000000-0000-4000-8000-00000000e005', 2);
select tests.sign_up('38000000-0000-4000-8000-00000000e005', '38000000-0000-4000-8000-000000000011');
select tests.sign_up('38000000-0000-4000-8000-00000000e005', '38000000-0000-4000-8000-000000000012');
select tests.sign_up('38000000-0000-4000-8000-00000000e005', '38000000-0000-4000-8000-000000000013');
select tests.sign_up('38000000-0000-4000-8000-00000000e005', '38000000-0000-4000-8000-000000000014');
select tests.sign_up('38000000-0000-4000-8000-00000000e005', '38000000-0000-4000-8000-000000000015');

select tests.login_as('38000000-0000-4000-8000-000000000015');
select throws_ok(
  $$ select * from public.move_up('38000000-0000-4000-8000-00000000e005', '38000000-0000-4000-8000-000000000015') $$,
  '42501', null, 'a player cannot move themselves up'
);
select tests.logout();
select tests.login_anon();
select throws_ok(
  $$ select * from public.move_up('38000000-0000-4000-8000-00000000e005', '38000000-0000-4000-8000-000000000015') $$,
  '42501', null, 'nor can anyone signed out'
);
select tests.logout();

select tests.login_as('38000000-0000-4000-8000-000000000001');
select is(
  (select row(moved, over_the_limit, waiting_ahead)::text from public.move_up('38000000-0000-4000-8000-00000000e005', '38000000-0000-4000-8000-000000000014')),
  row(true, true, 1)::text,
  'an organizer moves the second in line into a space, over the limit, ahead of one who waited longer'
);
select is(
  (select row(moved, over_the_limit, waiting_ahead)::text from public.move_up('38000000-0000-4000-8000-00000000e005', '38000000-0000-4000-8000-000000000014')),
  row(false, false, 0)::text,
  'asking again, from another phone, changes nothing'
);
select is(
  (select row(moved)::text from public.move_up('38000000-0000-4000-8000-00000000e005', '38000000-0000-4000-8000-000000000011')),
  row(false)::text,
  'nor does moving up someone who has a space'
);
select is(
  (select row(moved)::text from public.move_up('38000000-0000-4000-8000-00000000e005', '38000000-0000-4000-8000-000000000016')),
  row(false)::text,
  'or someone who is not on the list'
);
select tests.logout();
select is(
  (select row(place, moved_in_at = now())::text from public.event_signups
    where event_id = '38000000-0000-4000-8000-00000000e005' and user_id = '38000000-0000-4000-8000-000000000014'),
  row('in'::public.signup_place, true)::text,
  'they have a space'
);
select is(
  (select count(*)::integer from public.audit_log where table_name = 'event_signups' and row_id = '38000000-0000-4000-8000-00000000e005/38000000-0000-4000-8000-000000000014'),
  1,
  'once, in the audit log'
);
select is(
  (select row(actor_id, action, old_value ->> 'place', new_value ->> 'place', (new_value ->> 'spaces')::integer,
              (new_value ->> 'spaces_taken')::integer, (new_value ->> 'waiting_ahead')::integer)::text
     from public.audit_log where table_name = 'event_signups' and row_id = '38000000-0000-4000-8000-00000000e005/38000000-0000-4000-8000-000000000014'),
  row('38000000-0000-4000-8000-000000000001'::uuid, 'UPDATE', 'waiting', 'in', 2, 2, 1)::text,
  'naming the organizer, the place before and after, the limit, how many held a space and how many waited longer'
);
select tests.login_as('38000000-0000-4000-8000-000000000002');
select is(
  (select row(moved, waiting_ahead)::text from public.move_up('38000000-0000-4000-8000-00000000e005', '38000000-0000-4000-8000-000000000015')),
  row(true, 1)::text,
  'an admin moves up too'
);
select tests.logout();
select is(
  tests.waitlist('38000000-0000-4000-8000-00000000e005'),
  array['38000000-0000-4000-8000-000000000013']::uuid[],
  'and the one passed over is still first in line'
);
select tests.login_as('38000000-0000-4000-8000-000000000011');
delete from public.event_signups where event_id = '38000000-0000-4000-8000-00000000e005' and user_id = '38000000-0000-4000-8000-000000000011';
select tests.logout();
select is(tests.place_of('38000000-0000-4000-8000-00000000e005', '38000000-0000-4000-8000-000000000013'), 'waiting', 'over the limit, a withdrawal moves nobody in until there is room');

select tests.night('38000000-0000-4000-8000-00000000e006', 1, interval '2 hours', 'draft');
select tests.login_as('38000000-0000-4000-8000-000000000001');
insert into public.event_signups (event_id, user_id) values ('38000000-0000-4000-8000-00000000e006', '38000000-0000-4000-8000-000000000011');
insert into public.event_signups (event_id, user_id) values ('38000000-0000-4000-8000-00000000e006', '38000000-0000-4000-8000-000000000012');
select is(tests.place_of('38000000-0000-4000-8000-00000000e006', '38000000-0000-4000-8000-000000000012'), 'waiting', 'an organizer signing someone up is held to the limit too');
select throws_ok(
  $$ select * from public.move_up('38000000-0000-4000-8000-00000000e006', '38000000-0000-4000-8000-000000000012') $$,
  '22023', null, 'nobody is moved up on a night that is not open'
);
select is(
  (select spaces from public.night_spaces('38000000-0000-4000-8000-00000000e006')),
  1, 'an organizer reads a draft''s spaces'
);
select tests.logout();
select tests.login_as('38000000-0000-4000-8000-000000000011');
select is(
  (select count(*)::integer from public.night_spaces('38000000-0000-4000-8000-00000000e006')),
  0, 'a player reads nothing of a draft'
);
select tests.logout();

-- From the start, the room is what counts --------------------------------------------------------
select tests.night('38000000-0000-4000-8000-00000000e007', 2);
select tests.sign_up('38000000-0000-4000-8000-00000000e007', '38000000-0000-4000-8000-000000000011');
select tests.sign_up('38000000-0000-4000-8000-00000000e007', '38000000-0000-4000-8000-000000000012');
select tests.sign_up('38000000-0000-4000-8000-00000000e007', '38000000-0000-4000-8000-000000000013');
select tests.sign_up('38000000-0000-4000-8000-00000000e007', '38000000-0000-4000-8000-000000000014');
-- The night started ten minutes ago, past its five minutes' grace, and check-in stays open for a while after.
update public.events
   set starts_at = now() - interval '10 minutes', checkin_closes_at = now() + interval '30 minutes'
 where id = '38000000-0000-4000-8000-00000000e007';
select is(
  (select row(taken, waiting, released)::text from public.night_spaces('38000000-0000-4000-8000-00000000e007')),
  row(0, 2, true)::text,
  'once the start and the grace have passed, the spaces of those not checked in are released'
);
select tests.login_as('38000000-0000-4000-8000-000000000014');
select lives_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('38000000-0000-4000-8000-00000000e007', '38000000-0000-4000-8000-000000000014') $$,
  'and a waiting player who is there checks in, even second in line'
);
select tests.logout();
select is(tests.place_of('38000000-0000-4000-8000-00000000e007', '38000000-0000-4000-8000-000000000014'), 'in', 'which gives them the space');
select tests.login_as('38000000-0000-4000-8000-000000000011');
select lives_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('38000000-0000-4000-8000-00000000e007', '38000000-0000-4000-8000-000000000011') $$,
  'someone who had a space checks in while one is free'
);
select tests.logout();
select tests.login_as('38000000-0000-4000-8000-000000000012');
select throws_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('38000000-0000-4000-8000-00000000e007', '38000000-0000-4000-8000-000000000012') $$,
  'FSP01', null, 'once the room is full, someone who had a space and came late has lost it'
);
delete from public.event_signups where event_id = '38000000-0000-4000-8000-00000000e007' and user_id = '38000000-0000-4000-8000-000000000012';
select tests.logout();
select is(tests.place_of('38000000-0000-4000-8000-00000000e007', '38000000-0000-4000-8000-000000000013'), 'waiting', 'after the start nothing moves by itself, so a space never goes to someone at home');
select is(tests.sign_up('38000000-0000-4000-8000-00000000e007', '38000000-0000-4000-8000-000000000015'), 'waiting', 'a sign-up after the start, with the room full, waits');
select tests.login_as('38000000-0000-4000-8000-000000000001');
select throws_ok(
  $$ select * from public.move_up('38000000-0000-4000-8000-00000000e007', '38000000-0000-4000-8000-000000000013') $$,
  '22023', null, 'and nobody is moved up: from the start a space is taken by checking in'
);
select lives_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('38000000-0000-4000-8000-00000000e007', '38000000-0000-4000-8000-000000000013') $$,
  'which an organizer does, over the limit'
);
select tests.logout();
select is((select taken from public.night_spaces('38000000-0000-4000-8000-00000000e007')), 3, 'and the night says 3 of 2');

-- Moving the start later gives the spaces back, and fills any room before it.
select tests.night('38000000-0000-4000-8000-00000000e008', 1);
select tests.sign_up('38000000-0000-4000-8000-00000000e008', '38000000-0000-4000-8000-000000000011');
select tests.sign_up('38000000-0000-4000-8000-00000000e008', '38000000-0000-4000-8000-000000000012');
update public.events set starts_at = now() - interval '10 minutes' where id = '38000000-0000-4000-8000-00000000e008';
select tests.login_as('38000000-0000-4000-8000-000000000011');
delete from public.event_signups where event_id = '38000000-0000-4000-8000-00000000e008' and user_id = '38000000-0000-4000-8000-000000000011';
select tests.logout();
select is(tests.place_of('38000000-0000-4000-8000-00000000e008', '38000000-0000-4000-8000-000000000012'), 'waiting', 'a space freed after the start is not filled');
select tests.login_as('38000000-0000-4000-8000-000000000001');
update public.events set starts_at = now() + interval '1 hour' where id = '38000000-0000-4000-8000-00000000e008';
select tests.logout();
select is(tests.place_of('38000000-0000-4000-8000-00000000e008', '38000000-0000-4000-8000-000000000012'), 'in', 'until an organizer moves the start later, which fills it');

-- A removed account frees its space -------------------------------------------------------------
-- Pez Five is checked in on no open night, which remove_player() would refuse.
select tests.night('38000000-0000-4000-8000-00000000e009', 1);
select tests.sign_up('38000000-0000-4000-8000-00000000e009', '38000000-0000-4000-8000-000000000015');
select tests.sign_up('38000000-0000-4000-8000-00000000e009', '38000000-0000-4000-8000-000000000016');
select tests.login_as('38000000-0000-4000-8000-000000000002');
select lives_ok($$ select public.remove_player('38000000-0000-4000-8000-000000000015', 'Pez Five') $$, 'an admin removes an account with a space');
select tests.logout();
select is(tests.place_of('38000000-0000-4000-8000-00000000e009', '38000000-0000-4000-8000-000000000016'), 'in', 'and the next in line has it');

-- A night deleted with its sign-ups goes quietly.
select tests.login_as('38000000-0000-4000-8000-000000000002');
select lives_ok($$ delete from public.events where id = '38000000-0000-4000-8000-00000000e005' $$, 'an admin deletes a night with a waitlist');
select tests.logout();
select is((select count(*)::integer from public.event_signups where event_id = '38000000-0000-4000-8000-00000000e005'), 0, 'its sign-ups go with it');

-- A ban frees the banned player's space, and the line moves ---------------
select tests.night('38000000-0000-4000-8000-00000000e010', 1);
select tests.sign_up('38000000-0000-4000-8000-00000000e010', '38000000-0000-4000-8000-000000000014');
select is(tests.sign_up('38000000-0000-4000-8000-00000000e010', '38000000-0000-4000-8000-000000000013'), 'waiting',
  'Pam Three waits behind Pip Four for the one space');
select tests.login_as('38000000-0000-4000-8000-000000000002');
select lives_ok(
  $$ insert into public.player_bans (player_id, reason) values ('38000000-0000-4000-8000-000000000014', 'Threw a piece at the clock.') $$,
  'an admin bans Pip Four, who holds the space'
);
select tests.logout();
select is((select count(*)::integer from public.event_signups
            where event_id = '38000000-0000-4000-8000-00000000e010' and user_id = '38000000-0000-4000-8000-000000000014'),
  0, 'the ban takes his sign-up');
select is(tests.place_of('38000000-0000-4000-8000-00000000e010', '38000000-0000-4000-8000-000000000013'), 'in',
  'and Pam Three, first in line, has the space');

-- When a player joined is when the database served them, under the night's lock --------------------
-- The guardrails' trigger on created_at sets a signed-in caller's created_at to the start of the
-- transaction; this file's trigger is named to fire after it, so the time kept is the moment served.
-- The attendance lock is taken right after the ban's refusal.
select ok(
  (select array_agg(t.tgname::text order by t.tgname) from pg_trigger t
    where t.tgrelid = 'public.event_signups'::regclass and not t.tgisinternal and t.tgtype & 2 = 2 and t.tgtype & 4 = 4)
  = array['event_signups_a_write_through_the_functions', 'event_signups_banned_are_refused', 'event_signups_bide_their_turn', 'event_signups_not_for_former_players', 'event_signups_not_while_leaving', 'event_signups_time_is_the_databases',
          'event_signups_waitlist_takes_a_place'],
  'a sign-up is refused unless it comes through the functions, then for a ban, a former player or an account on its way out, then given the database''s time, then a place and the moment it was served'
);
select tests.night('38000000-0000-4000-8000-00000000e011', 1);
select pg_sleep(0.05);
select tests.sign_up('38000000-0000-4000-8000-00000000e011', '38000000-0000-4000-8000-000000000013');
select ok(
  (select created_at > now() and created_at <= clock_timestamp() from public.event_signups
    where event_id = '38000000-0000-4000-8000-00000000e011' and user_id = '38000000-0000-4000-8000-000000000013'),
  'a signed-in sign-up joined at the moment it was served, not at the start of its transaction'
);

-- Nobody signed out reads or calls any of it ------------------------------------------------------
select tests.login_anon();
select throws_ok($$ select * from public.night_spaces('38000000-0000-4000-8000-00000000e001') $$, '42501', null, 'anonymous visitors cannot read a night''s spaces');
select throws_ok($$ select * from public.event_signups $$, '42501', null, 'or its sign-ups');
select tests.logout();
select ok(not has_function_privilege('authenticated', 'public.fill_spaces(uuid)', 'EXECUTE'), 'nobody signed in moves the waitlist by hand');
select ok(not has_function_privilege('service_role', 'public.fill_spaces(uuid)', 'EXECUTE'), 'not even the service role');

select * from finish();
rollback;
