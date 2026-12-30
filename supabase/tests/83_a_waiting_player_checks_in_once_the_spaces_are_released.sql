-- A waiting player in the room checks themselves in once the spaces are released, while one is free.
--
-- On a night with a limit, from the start plus the grace, a player on the waitlist checks themselves
-- in though the check-in window has closed: into a space while one is free, and refused with FSP01
-- once the room is full, the same player let in again when a space opens. Their own check-in only.
-- Not before the release, where the grace still holds every space (82 has that side). Not a player
-- who had a space and came after the release, and not someone with no sign-up: the window still
-- decides for them. Not on a closed night, and a night with no limit has nobody waiting. With a grace
-- of 0 the release is the start. 38 has the limit and the waitlist, 82 the grace.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('83000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

-- An open Swiss night of this file's, with a limit, starting in two hours, with check-in open from
-- an hour ago. Its grace is whatever the database gives it: five minutes.
create or replace function tests.night(p_tail text, p_spaces integer)
returns uuid language sql as $$
  insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings, spaces)
  values (tests.id(p_tail), 'Eightythree ' || p_tail, 'swiss', 'open', now() + interval '2 hours', now() - interval '1 hour',
          now() + interval '3 hours', '{"rounds": 3}', p_spaces)
  returning id;
$$;

-- The night started this long ago, and check-in closed at its start, as the night form has it
-- unless the organizer says otherwise.
create or replace function tests.started_and_closed(p_tail text, p_ago interval)
returns void language sql as $$
  update public.events
     set starts_at = now() - p_ago, checkin_closes_at = now() - p_ago
   where id = tests.id(p_tail);
$$;

create or replace function tests.place_of(p_tail text, p_player text)
returns text language sql as $$
  select place::text from public.event_signups where event_id = tests.id(p_tail) and user_id = tests.id(p_player);
$$;

create or replace function tests.sign_up(p_tail text, p_player text)
returns text language plpgsql as $$
begin
  perform tests.login_as(tests.id(p_player));
  insert into public.event_signups (event_id, user_id) values (tests.id(p_tail), tests.id(p_player));
  perform tests.logout();
  return tests.place_of(p_tail, p_player);
end $$;

-- A check-in written by p_by, as the app writes it: the player themselves from the browser, or an
-- organizer through the functions. Null when it went in, or the SQLSTATE it was refused with.
create or replace function tests.check_in(p_tail text, p_player text, p_by text)
returns text language plpgsql as $$
declare
  v_refused text;
begin
  if p_by = p_player then
    perform tests.login_as_browser(tests.id(p_by));
  else
    perform tests.login_as(tests.id(p_by));
  end if;
  begin
    insert into public.event_checkins (event_id, user_id) values (tests.id(p_tail), tests.id(p_player));
  exception when others then
    v_refused := sqlstate;
  end;
  perform tests.logout();
  return v_refused;
end $$;

-- A player takes their own check-in back from the browser, as "I'm leaving" does: how many rows went.
create or replace function tests.leave(p_tail text, p_player text)
returns integer language plpgsql as $$
declare
  v_gone integer;
begin
  perform tests.login_as_browser(tests.id(p_player));
  delete from public.event_checkins where event_id = tests.id(p_tail) and user_id = tests.id(p_player);
  get diagnostics v_gone = row_count;
  perform tests.logout();
  return v_gone;
end $$;

-- The night as night_spaces() counts it: taken, waiting, released.
create or replace function tests.stands(p_tail text)
returns text language sql as $$
  select row(taken, waiting, released)::text from public.night_spaces(tests.id(p_tail));
$$;

-- How many times an organizer let this player in over the night's limit, as the audit log has it.
create or replace function tests.let_in_over(p_tail text, p_player text)
returns integer language sql as $$
  select count(*)::integer from public.audit_log
   where table_name = 'event_checkins' and action = 'INSERT' and new_value ? 'spaces_taken'
     and row_id = tests.id(p_tail)::text || '/' || tests.id(p_player)::text;
$$;

select tests.create_user(tests.id('1'), 'Olive Eightythree', 'organizer');
select tests.create_user(tests.id('11'), 'Pia One');
select tests.create_user(tests.id('12'), 'Pat Two');
select tests.create_user(tests.id('13'), 'Pam Three');
select tests.create_user(tests.id('14'), 'Pip Four');
select tests.create_user(tests.id('16'), 'Poe Six');
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '83000000-%';

-- 1. The function and its policy ------------------------------------------------------------------------
select ok(
  not has_function_privilege('anon', 'public.waits_once_spaces_are_released(uuid, uuid)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.waits_once_spaces_are_released(uuid, uuid)', 'EXECUTE'),
  'nobody signed out asks who waits once the spaces are released'
);
select is_definer('public', 'waits_once_spaces_are_released', array['uuid', 'uuid'], 'it reads the night and the sign-up as the owner, for the policy');
select volatility_is('public', 'waits_once_spaces_are_released', array['uuid', 'uuid'], 'stable',
  'stable, so inside an insert it reads the sign-up as it was before the insert moved it');
select policy_cmd_is('public', 'event_checkins', 'checkins: a waiting player checks in once the spaces are released', 'insert',
  'a fourth way to check in, beside the window, coming back and the grace');
select policy_roles_are('public', 'event_checkins', 'checkins: a waiting player checks in once the spaces are released', array['authenticated'],
  'for signed-in members only');

-- 2. Before the release nobody on the waitlist is let through -------------------------------------------
-- Two spaces, Pia and Pat in them, Pam and then Pip waiting, Poe not signed up. Check-in closes at the start.
select tests.night('e1', 2);
select is(tests.sign_up('e1', '11'), 'in', 'Pia has a space');
select is(tests.sign_up('e1', '12'), 'in', 'so has Pat');
select is(tests.sign_up('e1', '13'), 'waiting', 'Pam waits');
select is(tests.sign_up('e1', '14'), 'waiting', 'and Pip behind her');
select ok(not public.waits_once_spaces_are_released(tests.id('e1'), tests.id('13')), 'before the start nothing is released, so Pam is not let through');

-- Two minutes after the start, inside the five minutes' grace. Pia is there and checks in.
select tests.started_and_closed('e1', interval '2 minutes');
select is(tests.check_in('e1', '11', '11'), null, 'inside the grace Pia checks herself in to her own space');
select ok(not public.waits_once_spaces_are_released(tests.id('e1'), tests.id('13')), 'inside the grace Pam is still not let through');
select is(tests.check_in('e1', '13', '13'), 'FSP01', 'and is refused: every space is held, Pat''s too');
select is(tests.place_of('e1', '13'), 'waiting', 'she still waits');

-- 3. From the release, a waiting player takes a free space themselves ------------------------------------
-- Five minutes after the start, to the second. Pat never came, so the room has one free space.
select tests.started_and_closed('e1', interval '5 minutes');
select ok(not public.checkin_window_open(tests.id('e1')), 'check-in closed at the start');
select is(tests.stands('e1'), row(1, 2, true)::text, 'at the release the room is 1 of 2, with two waiting');
select ok(public.waits_once_spaces_are_released(tests.id('e1'), tests.id('13')), 'Pam, waiting, is let through');
select ok(public.waits_once_spaces_are_released(tests.id('e1'), tests.id('14')), 'so is Pip');
select ok(not public.waits_once_spaces_are_released(tests.id('e1'), tests.id('12')), 'not Pat, who had a space and is not on the waitlist');
select ok(not public.waits_once_spaces_are_released(tests.id('e1'), tests.id('16')), 'not Poe, who never signed up');
select ok(not public.waits_once_spaces_are_released(tests.id('e1'), tests.id('11')), 'and not Pia, who is in');

-- The window still decides for everyone else, and a player checks in only themselves.
select is(tests.check_in('e1', '12', '12'), '42501', 'Pat, whose space was released, is refused by the window, as before');
select is(tests.check_in('e1', '16', '16'), '42501', 'so is Poe, with no sign-up');
select is(tests.check_in('e1', '14', '13'), '42501', 'Pam cannot check Pip in: a player checks in only themselves');
select is(tests.stands('e1'), row(1, 2, true)::text, 'none of that took the space');

-- Pip is second in line and gets there first: being in the room beats the waitlist's order.
select is(tests.check_in('e1', '14', '14'), null, 'Pip, waiting, checks himself in though check-in has closed');
select is(tests.place_of('e1', '14'), 'in', 'and is off the waitlist, with the space');
select is(tests.let_in_over('e1', '14'), 0, 'a free space, not one over the limit');
select is(tests.stands('e1'), row(2, 1, true)::text, 'the room is 2 of 2, and Pam still waits');

-- 4. Once the room is full the next one is refused, and let in when a space opens ------------------------
select ok(public.waits_once_spaces_are_released(tests.id('e1'), tests.id('13')), 'Pam is still one who may check herself in');
select is(tests.check_in('e1', '13', '13'), 'FSP01', 'but the room is full, so she is refused, and told so');
select is(tests.place_of('e1', '13'), 'waiting', 'she still waits');
select is(tests.stands('e1'), row(2, 1, true)::text, 'and the room is still 2 of 2');

-- Pia leaves. Nothing moves by itself after the release, so the space waits for whoever is there.
select is(tests.leave('e1', '11'), 1, 'Pia takes her check-in back');
select is(tests.stands('e1'), row(1, 1, true)::text, 'a space is free, and Pam was not moved into it by itself');
select is(tests.check_in('e1', '13', '13'), null, 'Pam checks herself in to it');
select is(tests.place_of('e1', '13'), 'in', 'and is off the waitlist');
select is(tests.stands('e1'), row(2, 0, true)::text, 'the room is full again, with nobody waiting');
select is(tests.let_in_over('e1', '13'), 0, 'and nobody was let in over the limit');

-- An organizer still lets anyone in over the limit, as before.
select is(tests.check_in('e1', '12', '1'), null, 'an organizer checks Pat in though the room is full');
select is(tests.let_in_over('e1', '12'), 1, 'over the limit, and written down');

-- 5. With a grace of 0 the release is the start ----------------------------------------------------------
select tests.night('e2', 1);
update public.events set spaces_grace_minutes = 0 where id = tests.id('e2');
select tests.sign_up('e2', '11');
select is(tests.sign_up('e2', '13'), 'waiting', 'a night of one space: Pia has it, Pam waits');
select tests.started_and_closed('e2', interval '1 minute');
select is(tests.stands('e2'), row(0, 1, true)::text, 'a minute after the start the space is released, and Pia is not there');
select is(tests.check_in('e2', '13', '13'), null, 'so Pam, who is, checks herself in');
select is(tests.place_of('e2', '13'), 'in', 'and has the space');

-- 6. Not on a night that is closed, nor one with no limit -------------------------------------------------
select tests.night('e3', 1);
select tests.sign_up('e3', '11');
select tests.sign_up('e3', '13');
select tests.started_and_closed('e3', interval '10 minutes');
select ok(public.waits_once_spaces_are_released(tests.id('e3'), tests.id('13')), 'on an open night past its release, Pam is let through');
update public.events set status = 'closed' where id = tests.id('e3');
select ok(not public.waits_once_spaces_are_released(tests.id('e3'), tests.id('13')), 'once the night is closed she is not');
select isnt(tests.check_in('e3', '13', '13'), null, 'and her check-in is refused');
select is(tests.place_of('e3', '13'), 'waiting', 'she is where she was');

-- A night with no limit has no waitlist: the window decides, as it always has.
select tests.night('e4', null);
select is(tests.sign_up('e4', '13'), 'in', 'with no limit a sign-up is never waiting');
select tests.started_and_closed('e4', interval '10 minutes');
select ok(not public.waits_once_spaces_are_released(tests.id('e4'), tests.id('13')), 'so nobody waits once the spaces are released');
select is(tests.check_in('e4', '13', '13'), '42501', 'and a player who came ten minutes late is refused by the window, as before');

select * from finish();
rollback;
