-- "Can't make it" is kept, for that night.
--
-- A player says no for themselves, on an open night, while not checked in, and the database keeps
-- it: one row, the time its own. Saying no takes their sign-up away, a space or a waitlist place,
-- and the waitlist moves on, so a player who said no is never counted or moved up. Saying they're
-- coming, or a check-in, takes the "no" away; so does a change to the night's time or place, and
-- nothing else. The player reads their own, organizers and admins every one, other players none,
-- anon nothing. Nobody changes or deletes one through the API. night_unanswered() counts the members
-- who have said nothing, for organizers and admins only.
--
-- Every night here is this file's own, and the count of those who haven't said is read as a change
-- from where it started, so rows left by the browser rehearsal do not change a result.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- A Swiss night of this file's, starting two hours from now, check-in open from an hour ago.
create or replace function tests.night(p_id uuid, p_spaces integer default null, p_status public.event_status default 'open')
returns uuid language sql as $$
  insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings, spaces, location)
  values (p_id, 'Night ' || right(p_id::text, 4), 'swiss', p_status, now() + interval '2 hours', now() - interval '1 hour',
          now() + interval '3 hours', '{"rounds": 3}', p_spaces, 'The back room')
  returning id;
$$;

-- As the player, through the API.
create or replace function tests.say_no(p_event uuid, p_player uuid)
returns void language plpgsql as $$
begin
  perform tests.login_as(p_player);
  insert into public.event_declines (event_id, user_id) values (p_event, p_player);
  perform tests.logout();
end $$;

create or replace function tests.sign_up(p_event uuid, p_player uuid)
returns void language plpgsql as $$
begin
  perform tests.login_as(p_player);
  insert into public.event_signups (event_id, user_id) values (p_event, p_player);
  perform tests.logout();
end $$;

-- What the database keeps about a player and a night: 'no', a sign-up's place, or nothing.
create or replace function tests.said(p_event uuid, p_player uuid)
returns text language sql as $$
  select coalesce(
    (select 'no' from public.event_declines where event_id = p_event and user_id = p_player),
    (select place::text from public.event_signups where event_id = p_event and user_id = p_player),
    'nothing'
  );
$$;

-- The count, as an organizer reads it.
create or replace function tests.unanswered(p_event uuid)
returns integer language plpgsql as $$
declare
  v integer;
begin
  perform tests.login_as('45000000-0000-4000-8000-000000000001');
  v := public.night_unanswered(p_event);
  perform tests.logout();
  return v;
end $$;

select tests.create_user('45000000-0000-4000-8000-000000000001', 'Olive Organizer', 'organizer');
select tests.create_user('45000000-0000-4000-8000-000000000002', 'Ada Admin', 'admin');
select tests.create_user('45000000-0000-4000-8000-000000000011', 'Pia One');
select tests.create_user('45000000-0000-4000-8000-000000000012', 'Pat Two');
select tests.create_user('45000000-0000-4000-8000-000000000013', 'Pam Three');
select tests.create_user('45000000-0000-4000-8000-000000000014', 'Pip Four');
select tests.create_user('45000000-0000-4000-8000-000000000015', 'Pez Five');
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '45000000-%';

-- The shape --------------------------------------------------------------------------------------
select has_table('public', 'event_declines', 'a table keeps who said they can''t make it');
select col_is_pk('public', 'event_declines', array['event_id', 'user_id'], 'one row per player per night');
select col_not_null('public', 'event_declines', 'said_at', 'with when they said it');
select is(
  (select array_agg(confdeltype::text order by conname) from pg_constraint
    where conrelid = 'public.event_declines'::regclass and contype = 'f'),
  array['c', 'c'],
  'it goes with the night and with the player''s profile, so a removed account leaves none behind'
);
select ok((select relrowsecurity from pg_class where oid = 'public.event_declines'::regclass), 'row-level security is on');
select is(
  (select array_agg(privilege_type::text order by privilege_type) from information_schema.role_table_grants
    where table_schema = 'public' and table_name = 'event_declines' and grantee = 'authenticated'),
  array['SELECT'],
  'a signed-in member may read it, and no more on the whole table'
);
select is(
  (select array_agg(column_name::text order by column_name) from information_schema.column_privileges
    where table_schema = 'public' and table_name = 'event_declines' and grantee = 'authenticated' and privilege_type = 'INSERT'),
  array['event_id', 'user_id'],
  'and may insert the night and the player, never the time'
);
select ok(not has_function_privilege('anon', 'public.night_unanswered(uuid)', 'EXECUTE'), 'anon cannot count who hasn''t said');
select ok(not has_function_privilege('authenticated', 'public.event_declines_take_the_sign_up_away()', 'EXECUTE'), 'nobody calls the triggers'' functions');
select ok(not has_function_privilege('authenticated', 'public.attendance_takes_the_no_away()', 'EXECUTE'), 'any of them');
select ok(not has_function_privilege('authenticated', 'public.events_ask_again_after_a_change()', 'EXECUTE'), 'at all');

-- Saying no on a night with no limit ---------------------------------------------------------------
select tests.night('45000000-0000-4000-8000-00000000e001');
select tests.night('45000000-0000-4000-8000-00000000e002');
select tests.sign_up('45000000-0000-4000-8000-00000000e001', '45000000-0000-4000-8000-000000000011');
select is(tests.said('45000000-0000-4000-8000-00000000e001', '45000000-0000-4000-8000-000000000011'), 'in', 'Pia said she is coming');
select tests.say_no('45000000-0000-4000-8000-00000000e001', '45000000-0000-4000-8000-000000000011');
select is(tests.said('45000000-0000-4000-8000-00000000e001', '45000000-0000-4000-8000-000000000011'), 'no', 'then that she can''t make it: that is kept');
select is(
  (select count(*)::integer from public.event_signups where event_id = '45000000-0000-4000-8000-00000000e001' and user_id = '45000000-0000-4000-8000-000000000011'),
  0,
  'and her sign-up is gone'
);
select tests.say_no('45000000-0000-4000-8000-00000000e002', '45000000-0000-4000-8000-000000000012');
select is(tests.said('45000000-0000-4000-8000-00000000e002', '45000000-0000-4000-8000-000000000012'), 'no', 'a player who never said they were coming can say no too');

select tests.login_as('45000000-0000-4000-8000-000000000013');
select throws_ok(
  $$ insert into public.event_declines (event_id, user_id, said_at) values ('45000000-0000-4000-8000-00000000e002', '45000000-0000-4000-8000-000000000013', '2000-01-01') $$,
  '42501', null, 'a player cannot say when they said it'
);
select throws_ok(
  $$ insert into public.event_declines (event_id, user_id) values ('45000000-0000-4000-8000-00000000e002', '45000000-0000-4000-8000-000000000014') $$,
  '42501', null, 'or say no for someone else'
);
select tests.logout();

select tests.login_as('45000000-0000-4000-8000-000000000011');
select throws_ok(
  $$ insert into public.event_declines (event_id, user_id) values ('45000000-0000-4000-8000-00000000e001', '45000000-0000-4000-8000-000000000011') $$,
  '23505', null, 'saying no twice meets the first'
);
select throws_ok(
  $$ update public.event_declines set said_at = now() where user_id = '45000000-0000-4000-8000-000000000011' $$,
  '42501', null, 'a player cannot change their answer through the API'
);
select throws_ok(
  $$ delete from public.event_declines where user_id = '45000000-0000-4000-8000-000000000011' $$,
  '42501', null, 'or delete it: changing your mind is saying you''re coming'
);
select tests.logout();
select tests.login_as('45000000-0000-4000-8000-000000000001');
select throws_ok(
  $$ delete from public.event_declines where user_id = '45000000-0000-4000-8000-000000000011' $$,
  '42501', null, 'nor can an organizer'
);
select tests.logout();

-- Who reads it ------------------------------------------------------------------------------------
select tests.login_as('45000000-0000-4000-8000-000000000011');
select is(
  (select array_agg(event_id) from public.event_declines where user_id::text like '45000000-%'),
  array['45000000-0000-4000-8000-00000000e001']::uuid[],
  'Pia reads her own answer, and not Pat''s'
);
select tests.logout();
select tests.login_as('45000000-0000-4000-8000-000000000013');
select is(
  (select count(*)::integer from public.event_declines where user_id::text like '45000000-%'),
  0,
  'a player who said nothing reads nobody''s'
);
select tests.logout();
select tests.login_as('45000000-0000-4000-8000-000000000001');
select is(
  (select count(*)::integer from public.event_declines where user_id::text like '45000000-%'),
  2,
  'an organizer reads every one'
);
select tests.logout();
select tests.login_as('45000000-0000-4000-8000-000000000002');
select is(
  (select count(*)::integer from public.event_declines where user_id::text like '45000000-%'),
  2,
  'so does an admin'
);
select tests.logout();
select tests.login_anon();
select throws_ok($$ select * from public.event_declines $$, '42501', null, 'anon reads nothing');
select throws_ok(
  $$ insert into public.event_declines (event_id, user_id) values ('45000000-0000-4000-8000-00000000e001', '45000000-0000-4000-8000-000000000013') $$,
  '42501', null, 'and writes nothing'
);
select tests.logout();

-- When a player cannot say no --------------------------------------------------------------------
select tests.night('45000000-0000-4000-8000-00000000e0c1', null, 'closed');
select tests.night('45000000-0000-4000-8000-00000000e0d1', null, 'draft');
select tests.login_as('45000000-0000-4000-8000-000000000013');
select throws_ok(
  $$ insert into public.event_declines (event_id, user_id) values ('45000000-0000-4000-8000-00000000e0c1', '45000000-0000-4000-8000-000000000013') $$,
  '42501', null, 'not to a closed night'
);
select throws_ok(
  $$ insert into public.event_declines (event_id, user_id) values ('45000000-0000-4000-8000-00000000e0d1', '45000000-0000-4000-8000-000000000013') $$,
  '42501', null, 'nor to a draft'
);
select tests.logout();
select tests.login_as('45000000-0000-4000-8000-000000000001');
insert into public.event_checkins (event_id, user_id) values ('45000000-0000-4000-8000-00000000e002', '45000000-0000-4000-8000-000000000013');
select tests.logout();
select tests.login_as('45000000-0000-4000-8000-000000000013');
select throws_ok(
  $$ insert into public.event_declines (event_id, user_id) values ('45000000-0000-4000-8000-00000000e002', '45000000-0000-4000-8000-000000000013') $$,
  '42501', null, 'nor once checked in: they are in the room'
);
select tests.logout();

-- Changing your mind -------------------------------------------------------------------------------
select tests.sign_up('45000000-0000-4000-8000-00000000e001', '45000000-0000-4000-8000-000000000011');
select is(tests.said('45000000-0000-4000-8000-00000000e001', '45000000-0000-4000-8000-000000000011'), 'in', 'saying she is coming after all takes the no away');
select tests.say_no('45000000-0000-4000-8000-00000000e001', '45000000-0000-4000-8000-000000000011');
select tests.login_as('45000000-0000-4000-8000-000000000001');
insert into public.event_checkins (event_id, user_id) values ('45000000-0000-4000-8000-00000000e001', '45000000-0000-4000-8000-000000000011');
select tests.logout();
select is(tests.said('45000000-0000-4000-8000-00000000e001', '45000000-0000-4000-8000-000000000011'), 'nothing', 'and so does an organizer checking her in: she came after all');
select is(
  (select count(*)::integer from public.event_checkins where event_id = '45000000-0000-4000-8000-00000000e001' and user_id = '45000000-0000-4000-8000-000000000011'),
  1,
  'checked in'
);
select tests.login_as('45000000-0000-4000-8000-000000000001');
insert into public.event_signups (event_id, user_id) values ('45000000-0000-4000-8000-00000000e002', '45000000-0000-4000-8000-000000000012');
select tests.logout();
select is(tests.said('45000000-0000-4000-8000-00000000e002', '45000000-0000-4000-8000-000000000012'), 'in', 'an organizer adding Pat to the list takes his no away too');

-- A night with a limit: the waitlist moves on, and a no is never counted or moved up -------------
select tests.night('45000000-0000-4000-8000-00000000e003', 2);
select tests.sign_up('45000000-0000-4000-8000-00000000e003', '45000000-0000-4000-8000-000000000011');
select tests.sign_up('45000000-0000-4000-8000-00000000e003', '45000000-0000-4000-8000-000000000012');
select tests.sign_up('45000000-0000-4000-8000-00000000e003', '45000000-0000-4000-8000-000000000014');
select tests.sign_up('45000000-0000-4000-8000-00000000e003', '45000000-0000-4000-8000-000000000015');
select is(
  (select row(taken, waitlist)::text from public.night_spaces('45000000-0000-4000-8000-00000000e003')),
  row(2, array['45000000-0000-4000-8000-000000000014', '45000000-0000-4000-8000-000000000015']::uuid[])::text,
  'two spaces: Pia and Pat have them, Pip and Pez wait'
);
select tests.say_no('45000000-0000-4000-8000-00000000e003', '45000000-0000-4000-8000-000000000011');
select is(
  (select row(place, moved_in_at = now())::text from public.event_signups
    where event_id = '45000000-0000-4000-8000-00000000e003' and user_id = '45000000-0000-4000-8000-000000000014'),
  row('in'::public.signup_place, true)::text,
  'Pia says she can''t make it, and Pip, first in line, moves into her space at once'
);
select is(
  (select row(taken, waiting, waitlist)::text from public.night_spaces('45000000-0000-4000-8000-00000000e003')),
  row(2, 1, array['45000000-0000-4000-8000-000000000015']::uuid[])::text,
  'Pia is not counted: two taken, Pez waits'
);
select tests.say_no('45000000-0000-4000-8000-00000000e003', '45000000-0000-4000-8000-000000000015');
select is(
  (select row(taken, waiting)::text from public.night_spaces('45000000-0000-4000-8000-00000000e003')),
  row(2, 0)::text,
  'Pez, waiting, says no: off the waitlist, and nobody else moves'
);
select is(tests.said('45000000-0000-4000-8000-00000000e003', '45000000-0000-4000-8000-000000000015'), 'no', 'his no is kept');
select tests.login_as('45000000-0000-4000-8000-000000000012');
delete from public.event_signups where event_id = '45000000-0000-4000-8000-00000000e003' and user_id = '45000000-0000-4000-8000-000000000012';
select tests.logout();
select is(
  (select row(taken, waiting)::text from public.night_spaces('45000000-0000-4000-8000-00000000e003')),
  row(1, 0)::text,
  'a space comes free, and nobody who said no is moved into it'
);
select is(
  array[tests.said('45000000-0000-4000-8000-00000000e003', '45000000-0000-4000-8000-000000000011'),
        tests.said('45000000-0000-4000-8000-00000000e003', '45000000-0000-4000-8000-000000000015')],
  array['no', 'no'],
  'Pia and Pez still said no'
);
select tests.sign_up('45000000-0000-4000-8000-00000000e003', '45000000-0000-4000-8000-000000000015');
select is(tests.said('45000000-0000-4000-8000-00000000e003', '45000000-0000-4000-8000-000000000015'), 'in', 'Pez changes his mind and takes the free space');
select tests.sign_up('45000000-0000-4000-8000-00000000e003', '45000000-0000-4000-8000-000000000011');
select is(tests.said('45000000-0000-4000-8000-00000000e003', '45000000-0000-4000-8000-000000000011'), 'waiting', 'Pia changes hers on a full night: the back of the waitlist');

-- A night that changes is asked again --------------------------------------------------------------
select tests.say_no('45000000-0000-4000-8000-00000000e002', '45000000-0000-4000-8000-000000000014');
select tests.say_no('45000000-0000-4000-8000-00000000e001', '45000000-0000-4000-8000-000000000014');
select tests.login_as('45000000-0000-4000-8000-000000000001');
update public.events set name = 'Night two, renamed' where id = '45000000-0000-4000-8000-00000000e002';
select tests.logout();
select is(tests.said('45000000-0000-4000-8000-00000000e002', '45000000-0000-4000-8000-000000000014'), 'no', 'a new name keeps the answers');
select tests.login_as('45000000-0000-4000-8000-000000000001');
update public.events set location = 'The front room' where id = '45000000-0000-4000-8000-00000000e002';
select tests.logout();
select is(tests.said('45000000-0000-4000-8000-00000000e002', '45000000-0000-4000-8000-000000000014'), 'nothing', 'a new place asks again');
select is(tests.said('45000000-0000-4000-8000-00000000e002', '45000000-0000-4000-8000-000000000012'), 'in', 'and keeps who said they are coming');
select is(tests.said('45000000-0000-4000-8000-00000000e001', '45000000-0000-4000-8000-000000000014'), 'no', 'and touches no other night');
select tests.login_as('45000000-0000-4000-8000-000000000001');
update public.events set starts_at = starts_at + interval '30 minutes' where id = '45000000-0000-4000-8000-00000000e001';
select tests.logout();
select is(tests.said('45000000-0000-4000-8000-00000000e001', '45000000-0000-4000-8000-000000000014'), 'nothing', 'a new start time asks again too');

-- Who hasn't said ---------------------------------------------------------------------------------
select tests.night('45000000-0000-4000-8000-00000000e004', 1);
select tests.create_user('45000000-0000-4000-8000-000000000021', 'Quin One');
select tests.create_user('45000000-0000-4000-8000-000000000022', 'Quin Two');
select tests.create_user('45000000-0000-4000-8000-000000000023', 'Quin Three');
select tests.create_user('45000000-0000-4000-8000-000000000024', 'Quin Four');
select tests.create_user('45000000-0000-4000-8000-000000000025', 'Quin Five');
select tests.create_user('45000000-0000-4000-8000-000000000026', 'Quin Six');
select tests.create_user('45000000-0000-4000-8000-000000000027', 'Quin Seven');
create temporary table before_quins on commit drop as select tests.unanswered('45000000-0000-4000-8000-00000000e004') as n;
grant select on before_quins to authenticated;
select is(
  tests.unanswered('45000000-0000-4000-8000-00000000e004'),
  (select n from before_quins),
  'new accounts that have not saved a profile are not members yet'
);
-- Six of them save their profiles; the seventh never does.
update public.profiles set confirmed_at = now()
 where id in ('45000000-0000-4000-8000-000000000021', '45000000-0000-4000-8000-000000000022', '45000000-0000-4000-8000-000000000023',
              '45000000-0000-4000-8000-000000000024', '45000000-0000-4000-8000-000000000025', '45000000-0000-4000-8000-000000000026');
select is(tests.unanswered('45000000-0000-4000-8000-00000000e004'), (select n + 6 from before_quins), 'six members more, and none has said');
select tests.sign_up('45000000-0000-4000-8000-00000000e004', '45000000-0000-4000-8000-000000000021');
select tests.sign_up('45000000-0000-4000-8000-00000000e004', '45000000-0000-4000-8000-000000000022');
select is(tests.said('45000000-0000-4000-8000-00000000e004', '45000000-0000-4000-8000-000000000022'), 'waiting', 'one has the space, one waits');
select is(tests.unanswered('45000000-0000-4000-8000-00000000e004'), (select n + 4 from before_quins), 'both have said: with a space or on the waitlist');
select tests.login_as('45000000-0000-4000-8000-000000000001');
insert into public.event_checkins (event_id, user_id) values ('45000000-0000-4000-8000-00000000e004', '45000000-0000-4000-8000-000000000023');
select tests.logout();
select is(tests.unanswered('45000000-0000-4000-8000-00000000e004'), (select n + 3 from before_quins), 'one checked in without saying');
select tests.say_no('45000000-0000-4000-8000-00000000e004', '45000000-0000-4000-8000-000000000024');
select is(tests.unanswered('45000000-0000-4000-8000-00000000e004'), (select n + 2 from before_quins), 'one said they can''t make it');
select tests.login_as('45000000-0000-4000-8000-000000000002');
insert into public.player_bans (player_id, reason) values ('45000000-0000-4000-8000-000000000025', 'Testing who has not said');
select tests.logout();
select is(tests.unanswered('45000000-0000-4000-8000-00000000e004'), (select n + 1 from before_quins), 'and one is banned, so can''t come: one has said nothing');

select tests.login_as('45000000-0000-4000-8000-000000000002');
select is(public.night_unanswered('45000000-0000-4000-8000-00000000e004'), (select n + 1 from before_quins), 'an admin reads the same count');
select throws_ok($$ select public.night_unanswered('45000000-0000-4000-8000-00000000ffff') $$, 'P0002', null, 'and is told there is no such night');
select tests.logout();
select tests.login_as('45000000-0000-4000-8000-000000000026');
select throws_ok($$ select public.night_unanswered('45000000-0000-4000-8000-00000000e004') $$, '42501', null, 'a player cannot read it');
select tests.logout();
select tests.login_anon();
select throws_ok($$ select public.night_unanswered('45000000-0000-4000-8000-00000000e004') $$, '42501', null, 'nor can anon');
select tests.logout();

select * from finish();
rollback;
