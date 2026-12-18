-- A ban takes the player's nights before the player.
--
-- Pairing, closing and a requested bye lock a night and then reach its players, so a ban that held
-- the player and then waited for the night could meet one of them in a circle. Seeing the circle
-- needs two connections, which pgTAP cannot hold: supabase/races/a-ban-while-the-night-is-written.sh
-- runs it, both ways round, for pairing, closing, a player leaving and a check-in. Here, in one
-- connection: which nights a written ban holds, and how (pgrowlocks reads the row locks this
-- transaction holds); that only draft and open nights the player is in are held; and that the ban
-- still clears what it did, moves the line on and refuses what it did.
--
-- Every night here is this file's own, so rows left by the browser rehearsal do not change a count.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists pgrowlocks with schema extensions;
select no_plan();

\ir helpers.psql

-- A night of this file's, with check-in open now, starting in two hours.
create or replace function tests.night(p_id uuid, p_status public.event_status, p_spaces integer default null)
returns uuid language sql as $$
  insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings, spaces)
  values (p_id, 'Night ' || right(p_id::text, 4), 'swiss', p_status, now() + interval '2 hours',
          now() - interval '1 hour', now() + interval '3 hours', '{"rounds": 3}', p_spaces)
  returning id;
$$;

-- The row locks this transaction holds on a table's row, by mode, or null when it holds none.
create or replace function tests.held(p_table regclass, p_ctid tid)
returns text[] language sql as $$
  select r.modes
    from extensions.pgrowlocks(p_table::text) r
   where r.locked_row = p_ctid and pg_current_xact_id()::xid = any(r.xids);
$$;

create or replace function tests.night_held(p_event uuid)
returns text[] language sql as $$
  select tests.held('public.events', e.ctid) from public.events e where e.id = p_event;
$$;

select tests.create_user('43000000-0000-4000-8000-000000000001', 'Ada Admin', 'admin');
select tests.create_user('43000000-0000-4000-8000-000000000002', 'Olive Organizer', 'organizer');
select tests.create_user('43000000-0000-4000-8000-000000000011', 'Pip Banned');
select tests.create_user('43000000-0000-4000-8000-000000000012', 'Quin Stays');
select tests.create_user('43000000-0000-4000-8000-000000000013', 'Wren Waiting');
select tests.create_user('43000000-0000-4000-8000-000000000014', 'Rae Nowhere');

-- Pip's nights. Written with the triggers off, foreign keys' included, because a sign-up's check of
-- its night locks the night's row for key share, in this same transaction: a lock the ban's own would
-- then hide. So each row is written as the triggers would have left it, places included.
set local session_replication_role = replica;
select tests.night('43000000-0000-4000-8000-00000000e001', 'open', 2);
select tests.night('43000000-0000-4000-8000-00000000e002', 'open');
select tests.night('43000000-0000-4000-8000-00000000e003', 'draft');
-- A night Pip played, closed since; and one called off. Both are the record and keep their rows.
select tests.night('43000000-0000-4000-8000-00000000e004', 'closed');
select tests.night('43000000-0000-4000-8000-00000000e005', 'cancelled');
select tests.night('43000000-0000-4000-8000-00000000e006', 'open', 2);
insert into public.event_signups (event_id, user_id, created_at, place) values
  ('43000000-0000-4000-8000-00000000e001', '43000000-0000-4000-8000-000000000011', now() - interval '3 minutes', 'in'),
  ('43000000-0000-4000-8000-00000000e001', '43000000-0000-4000-8000-000000000012', now() - interval '2 minutes', 'in'),
  ('43000000-0000-4000-8000-00000000e001', '43000000-0000-4000-8000-000000000013', now() - interval '1 minute', 'waiting'),
  ('43000000-0000-4000-8000-00000000e002', '43000000-0000-4000-8000-000000000011', now(), 'in'),
  ('43000000-0000-4000-8000-00000000e003', '43000000-0000-4000-8000-000000000011', now(), 'in'),
  ('43000000-0000-4000-8000-00000000e005', '43000000-0000-4000-8000-000000000011', now(), 'in'),
  ('43000000-0000-4000-8000-00000000e006', '43000000-0000-4000-8000-000000000012', now(), 'in');
insert into public.event_checkins (event_id, user_id) values
  ('43000000-0000-4000-8000-00000000e001', '43000000-0000-4000-8000-000000000011'),
  ('43000000-0000-4000-8000-00000000e004', '43000000-0000-4000-8000-000000000011');
set local session_replication_role = origin;

select is(
  (select array_agg(place::text order by created_at) from public.event_signups where event_id = '43000000-0000-4000-8000-00000000e001'),
  array['in', 'in', 'waiting'],
  'the night with two spaces: Pip and Quin have them, and Wren waits'
);
select is(tests.night_held('43000000-0000-4000-8000-00000000e002'), null, 'before the ban, this transaction holds none of the nights');

-- The ban, as an admin through the API -----------------------------------------------------------
select tests.login_as('43000000-0000-4000-8000-000000000001');
insert into public.player_bans (player_id, reason) values ('43000000-0000-4000-8000-000000000011', 'Testing the order of locks');
select tests.logout();

-- What it holds, until this transaction ends.
select is(
  tests.night_held('43000000-0000-4000-8000-00000000e002'),
  array['For Key Share'],
  'an open night with no limit Pip was signed up to is held, in key share: the ban took it before Pip'
);
select is(
  tests.night_held('43000000-0000-4000-8000-00000000e003'),
  array['For Key Share'],
  'a draft night Pip was signed up to is held the same way'
);
select ok(
  'For No Key Update' = any(tests.night_held('43000000-0000-4000-8000-00000000e001')),
  'the night with a limit is held for no key update: moving its line on took the stronger lock after'
);
select is(tests.night_held('43000000-0000-4000-8000-00000000e004'), null, 'the closed night is not held');
select is(tests.night_held('43000000-0000-4000-8000-00000000e005'), null, 'nor the cancelled one');
select is(tests.night_held('43000000-0000-4000-8000-00000000e006'), null, 'nor a night Pip was never in');
select is(
  (select tests.held('public.profiles', p.ctid) from public.profiles p where p.id = '43000000-0000-4000-8000-000000000011'),
  array['For Update'],
  'and Pip''s profile is held for update, so a sign-up or check-in for Pip waits for the ban, as before'
);

-- What it cleared, as before.
select is(
  (select count(*)::integer from public.event_signups s join public.events e on e.id = s.event_id
    where s.user_id = '43000000-0000-4000-8000-000000000011' and e.status in ('draft', 'open')),
  0,
  'Pip''s sign-ups for draft and open nights are gone'
);
select is(
  (select count(*)::integer from public.event_checkins c join public.events e on e.id = c.event_id
    where c.user_id = '43000000-0000-4000-8000-000000000011' and e.status in ('draft', 'open')),
  0,
  'and the check-in on the open night'
);
select is(
  (select count(*)::integer from public.event_checkins where user_id = '43000000-0000-4000-8000-000000000011' and event_id = '43000000-0000-4000-8000-00000000e004'),
  1,
  'the closed night keeps Pip''s check-in'
);
select is(
  (select count(*)::integer from public.event_signups where user_id = '43000000-0000-4000-8000-000000000011' and event_id = '43000000-0000-4000-8000-00000000e005'),
  1,
  'and the cancelled night Pip''s sign-up'
);
select is(
  (select place::text from public.event_signups where event_id = '43000000-0000-4000-8000-00000000e001' and user_id = '43000000-0000-4000-8000-000000000013'),
  'in',
  'Wren, who was waiting, has the space Pip left'
);
select ok(public.ban_in_force('43000000-0000-4000-8000-000000000011'), 'and the ban is in force');

-- A player in no night at all: nothing to hold but the player.
select tests.login_as('43000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ insert into public.player_bans (player_id, reason) values ('43000000-0000-4000-8000-000000000014', 'In no night') $$,
  'a player in no night can be banned'
);
select tests.logout();
select is(tests.night_held('43000000-0000-4000-8000-00000000e006'), null, 'and that ban held no night');

-- What it refuses, as before.
select tests.login_as('43000000-0000-4000-8000-000000000001');
select throws_ok(
  $$ insert into public.player_bans (player_id, reason) values ('43000000-0000-4000-8000-000000000011', 'Again') $$,
  'FSB03', null, 'a second ban while one is in force is refused'
);
select throws_ok(
  $$ insert into public.player_bans (player_id, reason) values ('43000000-0000-4000-8000-000000000002', 'An organizer') $$,
  'FSB02', null, 'an organizer cannot be banned'
);
select tests.logout();
select tests.login_as('43000000-0000-4000-8000-000000000002');
select throws_ok(
  $$ insert into public.player_bans (player_id, reason) values ('43000000-0000-4000-8000-000000000012', 'Not mine to give') $$,
  '42501', null, 'and only an admin bans'
);
select tests.logout();

-- The two functions, replaced in place: the same triggers call them, and the API cannot.
select is_definer('public', 'player_bans_before_insert', array[]::name[], 'player_bans_before_insert() is a security definer');
select is_definer('public', 'player_bans_clear_what_is_to_come', array[]::name[], 'and player_bans_clear_what_is_to_come()');
select trigger_is('public', 'player_bans', 'player_bans_before_insert', 'public', 'player_bans_before_insert', 'the ban''s checks run before the insert');
select trigger_is('public', 'player_bans', 'player_bans_clear_what_is_to_come', 'public', 'player_bans_clear_what_is_to_come', 'and its clearing after it');
select ok(
  not has_function_privilege('authenticated', 'public.player_bans_before_insert()', 'execute')
    and not has_function_privilege('anon', 'public.player_bans_clear_what_is_to_come()', 'execute'),
  'neither is callable through the API'
);

select * from finish();
rollback;
