-- An organizer's writes at the door are written through the functions: a player checked in or out,
-- a waiting player moved up, and a player's name fixed.
--
-- The four writes for the functions: check_in_as(), check_out_as(), move_up_as() and
-- rename_player_as(), each the service role's alone, each written as the person so the database
-- decides as it did (who runs the night, a banned player kept out, a night with a limit gone over
-- and written down, one member to a name) and the audit log names them. The browser's own version is
-- refused, an admin's too: a check-in put in or taken out for somebody else, move_up(), and a change
-- to somebody else's name. A player's own check-in, check-out and name are still the browser's.
--
-- Its people and nights are this file's own.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_suffix text)
returns uuid language sql immutable as $$ select ('95000000-0000-4000-8000-' || lpad(encode(convert_to(p_suffix, 'UTF8'), 'hex'), 12, '0'))::uuid $$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

select tests.create_user(tests.id('o1'), 'Olu Ninetyfive', 'organizer');
select tests.create_user(tests.id('o2'), 'Uma Ninetyfive', 'organizer', false);
select tests.create_user(tests.id('a1'), 'Mo Ninetyfive', 'admin');
select tests.create_user(tests.id('p1'), 'Ann Ninetyfive');
select tests.create_user(tests.id('p2'), 'Ben Ninetyfive');
select tests.create_user(tests.id('p3'), 'Cal Ninetyfive');
select tests.create_user(tests.id('p4'), 'Dee Ninetyfive');
select tests.create_user(tests.id('p5'), 'Eve Ninetyfive');
select tests.create_user(tests.id('p6'), 'Fay Ninetyfive');
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '95000000-%';

-- Tonight, with check-in open. Next week's night with two spaces, both taken, and Cal and Dee
-- waiting, in that order: it has not started, so a waiting player can be moved up. And a night with
-- a limit that started two hours ago.
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings, spaces) values
  (tests.id('n1'), 'Ninetyfive tonight', 'swiss', 'open', now() + interval '30 minutes', now() - interval '30 minutes', now() + interval '30 minutes', '{"rounds": 4}', null),
  (tests.id('n2'), 'Ninetyfive next week', 'swiss', 'open', now() + interval '7 days', now() + interval '7 days' - interval '1 hour', now() + interval '7 days', '{"rounds": 4}', 2),
  (tests.id('n3'), 'Ninetyfive under way', 'swiss', 'open', now() - interval '2 hours', now() - interval '3 hours', now() - interval '2 hours', '{"rounds": 4}', 2);
insert into public.event_signups (event_id, user_id, created_at) values
  (tests.id('n2'), tests.id('p1'), now() - interval '4 hours'),
  (tests.id('n2'), tests.id('p2'), now() - interval '3 hours'),
  (tests.id('n2'), tests.id('p3'), now() - interval '2 hours'),
  (tests.id('n2'), tests.id('p4'), now() - interval '1 hour');

create or replace function tests.here(p_night text)
returns text language sql stable as $$
  select coalesce(string_agg(split_part(p.display_name, ' ', 1), ', ' order by p.display_name), '')
    from public.event_checkins c join public.profiles p on p.id = c.user_id
   where c.event_id = tests.id(p_night)
$$;
create or replace function tests.place_of(p_player text)
returns text language sql stable as $$
  select s.place::text from public.event_signups s where s.event_id = tests.id('n2') and s.user_id = tests.id(p_player)
$$;
grant execute on function tests.here(text), tests.place_of(text) to anon, authenticated, service_role;

select is(tests.place_of('p3') || ', ' || tests.place_of('p4'), 'waiting, waiting', 'Cal and Dee wait for a space next week');

-- Who calls what -------------------------------------------------------------------------------------------

select ok(
  not has_function_privilege('authenticated', 'public.check_in_as(uuid, uuid, uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.check_out_as(uuid, uuid, uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.move_up_as(uuid, uuid, uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.rename_player_as(uuid, uuid, text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.check_in_as(uuid, uuid, uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.check_out_as(uuid, uuid, uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.move_up_as(uuid, uuid, uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.rename_player_as(uuid, uuid, text)', 'EXECUTE'),
  'no API role writes as someone else');
select ok(
  has_function_privilege('service_role', 'public.check_in_as(uuid, uuid, uuid)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.check_out_as(uuid, uuid, uuid)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.move_up_as(uuid, uuid, uuid)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.rename_player_as(uuid, uuid, text)', 'EXECUTE'),
  'the service role does, for the functions');
select has_trigger('public', 'event_checkins', 'event_checkins_a_write_through_the_functions', 'a check-in for somebody else is refused unless it is the functions''');
select has_trigger('public', 'profiles', 'profiles_anothers_name_through_the_functions', 'and so is somebody else''s name');
select ok(
  not has_function_privilege('authenticated', 'public.event_checkins_anothers_through_the_functions()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.event_checkins_anothers_through_the_functions()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.profiles_anothers_name_through_the_functions()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.profiles_anothers_name_through_the_functions()', 'EXECUTE'),
  'which no API role calls');
select ok(not has_function_privilege('anon', 'public.move_up(uuid, uuid)', 'EXECUTE'), 'anon has no grant on move_up()');

-- A player's own check-in, check-out and name are still the browser's --------------------------------------

select tests.login_as_browser(tests.id('p1'));
select lives_ok($$ insert into public.event_checkins (event_id, user_id) values (tests.id('n1'), tests.id('p1')) $$,
  'a player checks themselves in from the browser, as before');
select lives_ok($$ update public.profiles set display_name = 'Annie Ninetyfive' where id = tests.id('p1') $$,
  'and saves their own name');
select throws_ok($$ insert into public.event_checkins (event_id, user_id) values (tests.id('n1'), tests.id('p2')) $$,
  '42501', null, 'they cannot check somebody else in');
select tests.logout();
select is(tests.here('n1'), 'Annie', 'Ann is here, under her new name');
-- An organizer is a player too: their own check-in and name are their own.
select tests.login_as_browser(tests.id('o1'));
select lives_ok($$ insert into public.event_checkins (event_id, user_id) values (tests.id('n1'), tests.id('o1')) $$,
  'an organizer checks themselves in from the browser');
select lives_ok($$ delete from public.event_checkins where event_id = tests.id('n1') and user_id = tests.id('o1') $$,
  'and out again');
select lives_ok($$ update public.profiles set display_name = 'Olu Ninetyfive' where id = tests.id('o1') $$,
  'and saves their own name');
select tests.logout();

-- The browser's own version is refused, an admin's too ---------------------------------------------------------

select tests.login_as_browser(tests.id('o1'));
select throws_ok($$ insert into public.event_checkins (event_id, user_id) values (tests.id('n1'), tests.id('p2')) $$,
  '42501', 'This is written through the club''s functions, not directly (event_checkins).', 'an organizer''s browser cannot check a player in');
select throws_ok($$ delete from public.event_checkins where event_id = tests.id('n1') and user_id = tests.id('p1') $$,
  '42501', 'This is written through the club''s functions, not directly (event_checkins).', 'or out');
select throws_ok($$ select * from public.move_up(tests.id('n2'), tests.id('p4')) $$,
  '42501', 'This is written through the club''s functions, not directly (move_up).', 'or move a waiting player up');
select throws_ok($$ update public.profiles set display_name = 'Benjamin Ninetyfive' where id = tests.id('p2') $$,
  '42501', 'This is written through the club''s functions, not directly (profiles).', 'or fix a player''s name');
select tests.login_as_browser(tests.id('a1'));
select throws_ok($$ insert into public.event_checkins (event_id, user_id) values (tests.id('n1'), tests.id('p2')) $$,
  '42501', 'This is written through the club''s functions, not directly (event_checkins).', 'nor can an admin''s check a player in');
select throws_ok($$ delete from public.event_checkins where event_id = tests.id('n1') $$,
  '42501', 'This is written through the club''s functions, not directly (event_checkins).', 'or clear the room');
select throws_ok($$ select * from public.move_up(tests.id('n2'), tests.id('p4')) $$,
  '42501', 'This is written through the club''s functions, not directly (move_up).', 'or move a waiting player up');
select throws_ok($$ update public.profiles set display_name = 'Benjamin Ninetyfive' where id = tests.id('p2') $$,
  '42501', 'This is written through the club''s functions, not directly (profiles).', 'or fix a player''s name');
select tests.logout();
select is(tests.here('n1'), 'Annie', 'the room is as it was');
select is(tests.place_of('p4'), 'waiting', 'Dee still waits');
select is((select display_name from public.profiles where id = tests.id('p2')), 'Ben Ninetyfive', 'and Ben is still Ben');

-- A check-in, through the functions -------------------------------------------------------------------------

select is(public.check_in_as(tests.id('o1'), tests.id('n1'), tests.id('p2')), '{"changed": true}'::jsonb,
  'the night''s organizer checks Ben in');
select is(public.check_in_as(tests.id('o1'), tests.id('n1'), tests.id('p2')), '{"changed": false}'::jsonb,
  'checked in already is no failure, and changes nothing');
select is(coalesce(current_setting('fscc.through_the_functions', true), ''), '', 'the function stops speaking for them when it is done');
select is(tests.here('n1'), 'Annie, Ben', 'Ben is here');
select throws_ok($$ select public.check_in_as(tests.id('o2'), tests.id('n1'), tests.id('p3')) $$,
  '42501', null, 'an organizer who does not run the night is refused by the policy, as before');
select throws_ok($$ select public.check_in_as(tests.id('p1'), tests.id('n1'), tests.id('p3')) $$,
  '42501', null, 'and so is a player, for somebody else');
select throws_ok($$ select public.check_in_as(null, tests.id('n1'), tests.id('p3')) $$,
  '22023', 'say who the write is for', 'it has to say who it is for');
-- A night with a limit: an organizer checks a waiting player in over it, and it is written down.
select is(public.check_in_as(tests.id('a1'), tests.id('n2'), tests.id('p5')), '{"changed": true}'::jsonb,
  'an admin checks Eve in to a full night, over its limit');
select is(
  (select count(*) from public.audit_log
    where table_name = 'event_checkins' and action = 'INSERT' and actor_id = tests.id('a1') and new_value ->> 'user_id' = tests.id('p5')::text), 1::bigint,
  'and the audit log has it in the admin''s name');
-- A player a ban keeps out stays out.
insert into public.player_bans (player_id, banned_by, reason) values (tests.id('p6'), tests.id('a1'), 'Ninetyfive.');
select throws_ok($$ select public.check_in_as(tests.id('o1'), tests.id('n1'), tests.id('p6')) $$,
  'FSB01', null, 'a banned player is refused with the database''s own code');

-- A check-out, through the functions ------------------------------------------------------------------------

select is(public.check_out_as(tests.id('o2'), tests.id('n1'), tests.id('p2')), '{"changed": false, "checkedIn": true}'::jsonb,
  'an organizer who does not run the night takes nobody out: the check-in is still there, and the answer says so');
select is(public.check_out_as(tests.id('p1'), tests.id('n1'), tests.id('p2')), '{"changed": false, "checkedIn": true}'::jsonb,
  'nor does a player, for somebody else');
select is(tests.here('n1'), 'Annie, Ben', 'Ben is still here');
select is(public.check_out_as(tests.id('o1'), tests.id('n1'), tests.id('p2')), '{"changed": true, "checkedIn": false}'::jsonb,
  'the night''s organizer marks Ben as left');
select is(public.check_out_as(tests.id('o1'), tests.id('n1'), tests.id('p2')), '{"changed": false, "checkedIn": false}'::jsonb,
  'gone already is no failure');
select is(tests.here('n1'), 'Annie', 'and Ben is not here');
select is(public.check_out_as(tests.id('a1'), tests.id('n2'), tests.id('p5')), '{"changed": true, "checkedIn": false}'::jsonb,
  'an admin takes Eve''s check-in back');

-- A move up, through the functions --------------------------------------------------------------------------

select throws_ok($$ select public.move_up_as(tests.id('o2'), tests.id('n2'), tests.id('p4')) $$,
  '42501', 'only organizers and admins move a player up', 'an organizer who does not run the night is refused as before');
select throws_ok($$ select public.move_up_as(tests.id('p1'), tests.id('n2'), tests.id('p4')) $$,
  '42501', 'only organizers and admins move a player up', 'and so is a player');
select is(tests.place_of('p4'), 'waiting', 'Dee still waits');
select is(
  public.move_up_as(tests.id('o1'), tests.id('n2'), tests.id('p4')),
  '{"moved": true, "overTheLimit": true, "waitingAhead": 1}'::jsonb,
  'the night''s organizer moves Dee up: over the limit, and ahead of Cal');
select is(tests.place_of('p4') || ', ' || tests.place_of('p3'), 'in, waiting', 'Dee has a space and Cal still waits');
select is(
  (select count(*) from public.audit_log
    where table_name = 'event_signups' and action = 'UPDATE' and actor_id = tests.id('o1')
      and row_id = tests.id('n2')::text || '/' || tests.id('p4')::text), 1::bigint,
  'and the audit log has it in the organizer''s name');
select is(
  (select count(*) from public.email_outbox where user_id = tests.id('p4') and event_id = tests.id('n2') and kind = 'moved_in'), 1::bigint,
  'her "You''re in" email is queued, for the function to send');
select is(
  public.move_up_as(tests.id('o1'), tests.id('n2'), tests.id('p4')),
  '{"moved": false, "overTheLimit": false, "waitingAhead": 0}'::jsonb,
  'a player who no longer waits is not moved');
select throws_ok($$ select public.move_up_as(tests.id('o1'), tests.id('n3'), tests.id('p3')) $$,
  '22023', 'the night has started: check them in instead', 'a night past its start is refused as before');

-- A name, through the functions -----------------------------------------------------------------------------

select is(public.rename_player_as(tests.id('o1'), tests.id('p2'), '  Benjamin   Ninetyfive '), '{"changed": true}'::jsonb,
  'an organizer fixes Ben''s name');
select is((select display_name from public.profiles where id = tests.id('p2')), 'Benjamin Ninetyfive', 'tidied by the database, as the browser''s was');
select is(
  (select actor_id from public.audit_log where table_name = 'profiles' and row_id = tests.id('p2')::text and action = 'UPDATE' order by id desc limit 1),
  tests.id('o1'), 'and the audit log has it in the organizer''s name');
-- Any organizer: a profile is in no league.
select is(public.rename_player_as(tests.id('o2'), tests.id('p2'), 'Ben Ninetyfive'), '{"changed": true}'::jsonb,
  'an organizer who runs no league fixes a name too, as before');
select is(public.rename_player_as(tests.id('p1'), tests.id('p2'), 'Taken'), '{"changed": false}'::jsonb,
  'a player changes nobody else''s: the policy gives them no row');
select is((select display_name from public.profiles where id = tests.id('p2')), 'Ben Ninetyfive', 'Ben is Ben');
select throws_ok($$ select public.rename_player_as(tests.id('o1'), tests.id('p2'), 'annie ninetyfive') $$,
  '23505', null, 'a name another member goes by is refused with the database''s own code');
select is(public.rename_player_as(tests.id('o1'), tests.id('none'), 'Nobody'), '{"changed": false}'::jsonb,
  'a profile that is not there is not renamed');

select * from finish();
rollback;
