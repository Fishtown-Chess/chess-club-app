-- A night holds its spaces for a grace period after its start.
--
-- events.spaces_grace_minutes is a whole number from 0 to 60, 5 unless said, and spaces_release_at()
-- answers the start plus it. On a full night, until the start plus the grace, everything is as it is
-- before the start: a player with a space who is checked in takes their own space, not one over the
-- limit; a waiting player in the room is not let into it; the waitlist still moves by itself; an
-- organizer still moves a player up. At the start plus the grace, to the second, the room is what
-- counts: a space nobody claimed goes to whoever checks in, nothing moves by itself, and nobody is
-- moved up. With a grace of 0 the night releases its spaces at its start, as every night did before.
-- The night form's functions write the column for an organizer who runs the night and for nobody
-- else. And a player who holds a space checks themselves in from the start until the release though
-- the check-in window has closed: their own check-in only, not a waiting player, not someone with no
-- sign-up, not on a night with no limit, not before the start, and never with a grace of 0. 38 has
-- the rest of the limit and the waitlist, and 58 the other way past the window (a player who left).
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('82000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

-- An open Swiss night of this file's, with a limit, starting in two hours, with check-in open from
-- an hour ago until an hour after its start. Its grace is whatever the database gives it.
create or replace function tests.night(p_tail text, p_spaces integer)
returns uuid language sql as $$
  insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings, spaces)
  values (tests.id(p_tail), 'Eightytwo ' || p_tail, 'swiss', 'open', now() + interval '2 hours', now() - interval '1 hour',
          now() + interval '3 hours', '{"rounds": 3}', p_spaces)
  returning id;
$$;

-- The night started this long ago, and check-in stays open for a while after, so what is refused
-- here is refused for want of a space and not by the check-in window.
create or replace function tests.started(p_tail text, p_ago interval)
returns void language sql as $$
  update public.events
     set starts_at = now() - p_ago, checkin_closes_at = now() + interval '30 minutes'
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

-- The night started this long ago, and check-in closed at its start, as the night form has it
-- unless the organizer says otherwise.
create or replace function tests.started_and_closed(p_tail text, p_ago interval)
returns void language sql as $$
  update public.events
     set starts_at = now() - p_ago, checkin_closes_at = now() - p_ago
   where id = tests.id(p_tail);
$$;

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

select tests.create_user(tests.id('1'), 'Olive Eightytwo', 'organizer');
select tests.create_user(tests.id('2'), 'Una Unlisted', 'organizer', false);
select tests.create_user(tests.id('11'), 'Pia One');
select tests.create_user(tests.id('12'), 'Pat Two');
select tests.create_user(tests.id('13'), 'Pam Three');
select tests.create_user(tests.id('14'), 'Pip Four');
select tests.create_user(tests.id('15'), 'Pez Five');
select tests.create_user(tests.id('16'), 'Poe Six');
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '82000000-%';

-- 1. The column ---------------------------------------------------------------------------------------
select has_column('public', 'events', 'spaces_grace_minutes', 'a night has a grace, in minutes');
select col_type_is('public', 'events', 'spaces_grace_minutes', 'smallint', 'a small whole number');
select col_not_null('public', 'events', 'spaces_grace_minutes', 'that every night has');
select col_default_is('public', 'events', 'spaces_grace_minutes', '5', 'five minutes unless said');
select is_empty(
  $$ select 1 from public.events where spaces_grace_minutes <> 5 $$,
  'every night that was there has five'
);
select tests.night('e0', 2);
select is((select spaces_grace_minutes::integer from public.events where id = tests.id('e0')), 5, 'and so does a new one that does not say');
select lives_ok(format($$ update public.events set spaces_grace_minutes = 0 where id = %L $$, tests.id('e0')), 'a grace of 0 is allowed');
select lives_ok(format($$ update public.events set spaces_grace_minutes = 60 where id = %L $$, tests.id('e0')), 'and of 60');
select throws_ok(format($$ update public.events set spaces_grace_minutes = -1 where id = %L $$, tests.id('e0')),
  '23514', null, 'but not less than none');
select throws_ok(format($$ update public.events set spaces_grace_minutes = 61 where id = %L $$, tests.id('e0')),
  '23514', null, 'or more than an hour');
select throws_ok(format($$ update public.events set spaces_grace_minutes = null where id = %L $$, tests.id('e0')),
  '23502', null, 'or none said at all');

-- 2. When the spaces are released -----------------------------------------------------------------------
select is(public.spaces_release_at('2026-12-01 19:00-05'::timestamptz, 5), '2026-12-01 19:05-05'::timestamptz, 'the spaces are released at the start plus the grace');
select is(public.spaces_release_at('2026-12-01 19:00-05'::timestamptz, 0), '2026-12-01 19:00-05'::timestamptz, 'which with no grace is the start');
select is(public.spaces_release_at('2026-12-01 23:30-05'::timestamptz, 60), '2026-12-02 00:30-05'::timestamptz, 'and with an hour may be the next day');
select ok(to_regprocedure('public.spaces_release_at(timestamptz)') is null, 'the version that took only the start is gone');
select volatility_is('public', 'spaces_release_at', array['timestamp with time zone', 'integer'], 'immutable', 'it is immutable, as the old one was');
select isnt_definer('public', 'spaces_release_at', array['timestamp with time zone', 'integer'], 'and runs as the caller');
select ok(
  not has_function_privilege('anon', 'public.spaces_release_at(timestamptz, integer)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.spaces_release_at(timestamptz, integer)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.spaces_release_at(timestamptz, integer)', 'EXECUTE'),
  'nobody signed out calls it; members and the service role do, as before'
);

-- 3. A full night inside its grace: as before the start ------------------------------------------------
-- Two spaces, Pia and Pat in them, Pam and Pip waiting. It started four minutes ago.
select tests.night('e1', 2);
select is(tests.sign_up('e1', '11'), 'in', 'Pia has a space');
select is(tests.sign_up('e1', '12'), 'in', 'and Pat');
select is(tests.sign_up('e1', '13'), 'waiting', 'Pam waits');
select is(tests.sign_up('e1', '14'), 'waiting', 'and Pip, behind her');
select tests.started('e1', interval '4 minutes');
select is(
  (select row(taken, waiting, released, releases_at = e.starts_at + interval '5 minutes')::text
     from public.events e, public.night_spaces(e.id) where e.id = tests.id('e1')),
  row(2, 2, false, true)::text,
  'four minutes after the start, the spaces are still held: 2 taken, 2 waiting, released five minutes after the start'
);
select is(tests.check_in('e1', '13', '13'), 'FSP01', 'a waiting player in the room is not let into a space that is still someone''s');
select is(tests.check_in('e1', '16', '16'), 'FSP01', 'nor is someone who never signed up');
select is(tests.check_in('e1', '11', '1'), null, 'an organizer checks in Pia, who has a space');
select is(tests.let_in_over('e1', '11'), 0, 'into her own space, not one over the limit');
select is(tests.stands('e1'), row(2, 2, false)::text, 'so the night is still 2 of 2');
select is(tests.sign_up('e1', '15'), 'waiting', 'a new sign-up on the full night waits');

-- The waitlist still moves by itself, and an organizer still moves a player up.
select tests.login_as(tests.id('12'));
select lives_ok(format($$ delete from public.event_signups where event_id = %L and user_id = %L $$, tests.id('e1'), tests.id('12')),
  'Pat, who has not come, says he can''t make it');
select tests.logout();
select is(tests.place_of('e1', '13'), 'in', 'and Pam, first in line, has his space at once, as before the start');
select ok((select moved_in_at is not null from public.event_signups where event_id = tests.id('e1') and user_id = tests.id('13')), 'moved in by the waitlist');
select tests.login_as(tests.id('1'));
select results_eq(
  format($$ select moved, over_the_limit, waiting_ahead from public.move_up(%L, %L) $$, tests.id('e1'), tests.id('15')),
  $$ values (true, true, 1) $$,
  'an organizer moves Pez up, over the limit and ahead of Pip, as before the start'
);
select tests.logout();
select is(tests.stands('e1'), row(3, 1, false)::text, 'which makes it 3 of 2, with Pip waiting');
select is(tests.check_in('e1', '13', '13'), null, 'Pam, with a space now, checks herself in while check-in is open');

-- 4. At the start plus the grace, the room is what counts -----------------------------------------------
-- The same night, five minutes after its start to the second. Pia and Pam are in the room; Pez has a
-- space and has not come; Pip waits.
select tests.started('e1', interval '5 minutes');
select is(tests.stands('e1'), row(2, 1, true)::text, 'at the start plus the grace, only the room counts: 2 checked in, and Pez''s space is released');
select is(tests.check_in('e1', '15', '15'), 'FSP01', 'the room is full, so Pez, who had a space and came late, has lost it');
select is(tests.check_in('e1', '14', '14'), 'FSP01', 'and Pip, waiting, is not let in either');
select tests.login_as(tests.id('1'));
select throws_ok(format($$ select * from public.move_up(%L, %L) $$, tests.id('e1'), tests.id('14')),
  '22023', null, 'nobody is moved up any more: a space is taken by checking in');
delete from public.event_checkins where event_id = tests.id('e1') and user_id = tests.id('11');
select tests.logout();
select is(tests.place_of('e1', '14'), 'waiting', 'a space freed in the room goes to nobody by itself');
select is(tests.stands('e1'), row(1, 1, true)::text, 'it is free: 1 of 2');
select is(tests.check_in('e1', '14', '14'), null, 'so Pip, who is there, checks in and takes it');
select is(tests.place_of('e1', '14'), 'in', 'which gives him the space');
select is(tests.check_in('e1', '15', '1'), null, 'an organizer still lets Pez in');
select is(tests.let_in_over('e1', '15'), 1, 'over the limit this time, and audited');

-- To the second: a second before the release the spaces are held, and at it they are not.
select tests.night('e2', 1);
select tests.sign_up('e2', '11');
select tests.sign_up('e2', '12');
select tests.started('e2', interval '5 minutes' - interval '1 second');
select is(tests.stands('e2'), row(1, 1, false)::text, 'a second before the start plus the grace, the space is still Pia''s');
select tests.started('e2', interval '5 minutes');
select is(tests.stands('e2'), row(0, 1, true)::text, 'and at it, it is released');
select is(tests.check_in('e2', '12', '12'), null, 'so Pat, waiting and in the room, takes it');
select is(tests.check_in('e2', '11', '11'), 'FSP01', 'and Pia has lost it');

-- 5. A grace of 0: released at the start, as every night was --------------------------------------------
select tests.night('e3', 1);
update public.events set spaces_grace_minutes = 0 where id = tests.id('e3');
select tests.sign_up('e3', '11');
select tests.sign_up('e3', '12');
select is(
  (select row(taken, waiting, released, releases_at = e.starts_at)::text
     from public.events e, public.night_spaces(e.id) where e.id = tests.id('e3')),
  row(1, 1, false, true)::text,
  'with a grace of 0, before the start the space is held, and it is released at the start'
);
select tests.started('e3', interval '0 minutes');
select is(tests.stands('e3'), row(0, 1, true)::text, 'at the start itself the room is what counts');
select tests.started('e3', interval '4 minutes');
select is(tests.stands('e3'), row(0, 1, true)::text, 'and four minutes after it, when a night with the usual grace still holds its spaces');
select is(tests.check_in('e3', '12', '12'), null, 'a waiting player in the room takes the space');
select is(tests.check_in('e3', '11', '11'), 'FSP01', 'and the player who had it and came four minutes late has lost it, as before the grace');

-- 6. A grace of an hour ----------------------------------------------------------------------------------
select tests.night('e4', 1);
update public.events set spaces_grace_minutes = 60 where id = tests.id('e4');
select tests.sign_up('e4', '11');
select tests.sign_up('e4', '12');
select tests.started('e4', interval '59 minutes');
select is(tests.stands('e4'), row(1, 1, false)::text, 'with an hour''s grace, 59 minutes after the start the space is still held');
select is(tests.check_in('e4', '12', '12'), 'FSP01', 'so a waiting player is not let into it');
select is(tests.check_in('e4', '11', '11'), null, 'and the player it belongs to checks in');

-- 7. The night form writes it, for one who runs the night -----------------------------------------------
select ok('spaces_grace_minutes' = any(public.night_form_columns()), 'the grace is one of the columns the night form writes');
select tests.night('e5', 4);
select tests.login_service_role();
select is(public.update_night_as(tests.id('1'), tests.id('e5'), '{"spaces_grace_minutes": 10}', '{open}'), '{"changed": true}'::jsonb,
  'an organizer who runs the night sets its grace');
select is(public.update_night_as(tests.id('2'), tests.id('e5'), '{"spaces_grace_minutes": 20}', '{open}'), '{"changed": false}'::jsonb,
  'an organizer who does not run its league changes nothing');
select is(public.update_night_as(tests.id('11'), tests.id('e5'), '{"spaces_grace_minutes": 30}', '{open}'), '{"changed": false}'::jsonb,
  'nor does a player');
select throws_ok(format($$ select public.update_night_as(%L, %L, '{"spaces_grace_minutes": 61}', '{open}') $$, tests.id('1'), tests.id('e5')),
  '23514', null, 'more than an hour is refused through the form too');
create temporary table made on commit drop as
select public.create_night_as(tests.id('1'), jsonb_build_object(
  'name', 'Eightytwo made', 'format', 'swiss', 'settings', '{"rounds": 4}'::jsonb, 'spaces', 16, 'spaces_grace_minutes', 0,
  'starts_at', now() + interval '10 days', 'checkin_opens_at', now() + interval '10 days' - interval '1 hour',
  'checkin_closes_at', now() + interval '10 days')) as id
union all
select public.create_night_as(tests.id('1'), jsonb_build_object(
  'name', 'Eightytwo made, not saying', 'format', 'swiss', 'settings', '{"rounds": 4}'::jsonb, 'spaces', 16,
  'starts_at', now() + interval '11 days', 'checkin_opens_at', now() + interval '11 days' - interval '1 hour',
  'checkin_closes_at', now() + interval '11 days')) as id;
select tests.logout();
select tests.login_as_browser(tests.id('11'));
update public.events set spaces_grace_minutes = 40 where id = tests.id('e5');
select tests.logout();
select is(
  (select row(e.spaces_grace_minutes::integer, s.releases_at = e.starts_at + interval '10 minutes')::text
     from public.events e, public.night_spaces(e.id) s where e.id = tests.id('e5')),
  row(10, true)::text,
  'the night keeps the organizer''s ten minutes, whatever a player sends from the browser, and is released ten after its start'
);
select results_eq(
  $$ select e.name, e.spaces_grace_minutes::integer from public.events e where e.id in (select id from made) order by e.name $$,
  $$ values ('Eightytwo made', 0), ('Eightytwo made, not saying', 5) $$,
  'a night made with a grace has it, and one made without has five'
);

-- 8. A player with a space checks themselves in until the grace ends, whatever the window says ----------
select ok(
  not has_function_privilege('anon', 'public.holds_a_space_in_the_grace(uuid, uuid)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.holds_a_space_in_the_grace(uuid, uuid)', 'EXECUTE'),
  'nobody signed out asks who holds a space in the grace'
);
select is_definer('public', 'holds_a_space_in_the_grace', array['uuid', 'uuid'], 'it reads the night and the sign-up as the owner, for the policy');
select policy_cmd_is('public', 'event_checkins', 'checkins: a player with a space checks in until the spaces are released', 'insert',
  'a third way to check in, beside the window and coming back');
select policy_roles_are('public', 'event_checkins', 'checkins: a player with a space checks in until the spaces are released', array['authenticated'],
  'for signed-in members only');

-- Two spaces, Pia and Pat in them, Pam waiting, Poe not signed up. Check-in closes at the start.
select tests.night('e6', 2);
select tests.sign_up('e6', '11');
select tests.sign_up('e6', '12');
select tests.sign_up('e6', '13');
-- Before the start the window decides, as it always has: here it closed a minute ago, ten minutes early.
update public.events set starts_at = now() + interval '10 minutes', checkin_closes_at = now() - interval '1 minute' where id = tests.id('e6');
select ok(not public.holds_a_space_in_the_grace(tests.id('e6'), tests.id('11')), 'before the start nobody is in the grace');
select is(tests.check_in('e6', '11', '11'), '42501', 'so a player with a space cannot check in once the window has closed before the start');

-- Two minutes after the start, check-in closed at it.
select tests.started_and_closed('e6', interval '2 minutes');
select ok(not public.checkin_window_open(tests.id('e6')), 'two minutes after the start, check-in has closed');
select ok(public.holds_a_space_in_the_grace(tests.id('e6'), tests.id('11')), 'Pia holds a space in the grace');
select ok(not public.holds_a_space_in_the_grace(tests.id('e6'), tests.id('13')), 'Pam, waiting, does not');
select ok(not public.holds_a_space_in_the_grace(tests.id('e6'), tests.id('16')), 'nor Poe, who never signed up');
select is(tests.check_in('e6', '12', '11'), '42501', 'Pia cannot check Pat in: a player checks in only themselves');
select is(tests.check_in('e6', '11', '11'), null, 'Pia checks herself in, though check-in has closed');
select is(tests.let_in_over('e6', '11'), 0, 'into her own space');
select is(tests.stands('e6'), row(2, 1, false)::text, 'and the night is still 2 of 2');
select is(tests.check_in('e6', '13', '13'), 'FSP01', 'Pam, waiting, is refused: the night is full');
select is(tests.check_in('e6', '16', '16'), 'FSP01', 'and so is Poe');
select is(tests.place_of('e6', '13'), 'waiting', 'Pam still waits');

-- At the release the way in closes: Pat, who had a space, is refused by the window, as he was before
-- there was a grace. The room has one free space, so it is the window that refuses him, not the limit.
select tests.started_and_closed('e6', interval '5 minutes');
select ok(not public.holds_a_space_in_the_grace(tests.id('e6'), tests.id('12')), 'at the start plus the grace, nobody is in the grace any more');
select is(tests.stands('e6'), row(1, 1, true)::text, 'the room has a free space: 1 of 2');
select is(tests.check_in('e6', '12', '12'), '42501', 'but Pat cannot check himself in: check-in has closed, and his space is released');
select is(tests.check_in('e6', '12', '1'), null, 'an organizer checks him in, as before');

-- A waiting player with a free space in front of them is not let through either. The waitlist
-- moves a waiting player into a free space by itself until the release, so the two never meet for
-- long: Pam is put on the waitlist by hand, as the owner, once the night has started.
select tests.night('e7', 2);
select tests.sign_up('e7', '11');
select tests.sign_up('e7', '13');
select tests.started_and_closed('e7', interval '2 minutes');
update public.event_signups set place = 'waiting' where event_id = tests.id('e7') and user_id = tests.id('13');
select is(tests.stands('e7'), row(1, 1, false)::text, 'a night inside its grace with a free space and Pam waiting');
select is(tests.check_in('e7', '13', '13'), '42501', 'Pam is refused by the window: only a player who already holds a space gets past it');
select is(tests.place_of('e7', '13'), 'waiting', 'and still waits');
select is(tests.check_in('e7', '16', '16'), '42501', 'so is Poe, who never signed up');

-- With a grace of 0 nothing changes: a minute after the start, the window has closed and that is that.
select tests.night('e8', 1);
update public.events set spaces_grace_minutes = 0 where id = tests.id('e8');
select tests.sign_up('e8', '11');
select tests.started_and_closed('e8', interval '1 minute');
select ok(not public.holds_a_space_in_the_grace(tests.id('e8'), tests.id('11')), 'with a grace of 0 nobody is ever in the grace');
select is(tests.check_in('e8', '11', '11'), '42501', 'and a player who had a space checks in through an organizer after the start, as before');

-- A night with no limit has no spaces to hold: the window decides, as before.
select tests.night('e9', null);
select tests.sign_up('e9', '11');
select tests.started_and_closed('e9', interval '2 minutes');
select ok(not public.holds_a_space_in_the_grace(tests.id('e9'), tests.id('11')), 'on a night with no limit nobody holds a space');
select is(tests.check_in('e9', '11', '11'), '42501', 'so a player who signed up and came two minutes late is refused by the window, as before');

-- An hour's grace: 59 minutes after the start the player still checks themselves in.
select tests.night('ea', 1);
update public.events set spaces_grace_minutes = 60, checkin_opens_at = now() - interval '3 hours' where id = tests.id('ea');
select tests.sign_up('ea', '11');
select tests.started_and_closed('ea', interval '59 minutes');
select is(tests.check_in('ea', '11', '11'), null, 'with an hour''s grace, a player with a space checks in 59 minutes after the start');

-- A night that is not open holds nothing.
select tests.night('eb', 1);
select tests.sign_up('eb', '11');
select tests.started_and_closed('eb', interval '2 minutes');
update public.events set status = 'cancelled' where id = tests.id('eb');
select ok(not public.holds_a_space_in_the_grace(tests.id('eb'), tests.id('11')), 'nobody holds a space in the grace of a cancelled night');

select * from finish();
rollback;
