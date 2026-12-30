-- Three fixes, and the rule on a name's length validated for every row:
--
-- 1. A "can't make it", a sign-up and a check-in for the same player and night take one lock and
-- happen one after another; a "no" written once the player is checked in is refused, whoever writes
-- it. Two sessions can't race inside one pgTAP transaction, so this checks the parts: the lock is
-- taken, and the "no" looks for a check-in itself, beyond the insert policy.
-- 2. A name is 2 to 40 characters, as in the profile form.
-- 3. bans_in_force() answers which players a ban is in force on, by the database's clock, to the
-- service role only.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('62000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

-- Whether this session holds any advisory lock.
create or replace function tests.holds_an_advisory_lock()
returns boolean language sql as $$
  select exists (select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted);
$$;
grant execute on function tests.holds_an_advisory_lock() to authenticated;

select tests.create_user(tests.id('1'), 'Nia Sixtytwo');
select tests.create_user(tests.id('2'), 'Ola Sixtytwo');
select tests.create_user(tests.id('3'), 'Pat Sixtytwo');
select tests.create_user(tests.id('9'), 'Admin Sixtytwo', 'admin');

insert into public.events (id, name, status, starts_at, checkin_opens_at, checkin_closes_at)
values (tests.id('e1'), 'Sixtytwo', 'open', now() + interval '1 day', now() - interval '1 hour', now() + interval '2 days');

-- 1 -------------------------------------------------------------------------------------------------------

select ok(not tests.holds_an_advisory_lock(), 'no attendance lock is held before anything is written');
select tests.login_as(tests.id('1'));
insert into public.event_declines (event_id, user_id) values (tests.id('e1'), tests.id('1'));
select ok(tests.holds_an_advisory_lock(), 'saying no takes the attendance lock, held until the transaction ends');
select tests.logout();

-- The lock is already held in this transaction, so a check-in taking it shows nothing new here;
-- the triggers that take it are checked to be there instead.
select is(
  (select array_agg(tgname::text order by tgname) from pg_trigger
    where tgname in ('event_checkins_bide_their_turn', 'event_signups_bide_their_turn', 'event_declines_bide_their_turn')
      and not tgisinternal),
  array['event_checkins_bide_their_turn', 'event_declines_bide_their_turn', 'event_signups_bide_their_turn'],
  'a sign-up, a check-in and a "no" each wait their turn before they are written'
);
-- Right after the ban's refusal, and before the triggers that take the night's lock, so the
-- attendance lock always comes first of the two.
select is(
  (select array_agg(tgrelid::regclass::text || ': ' || names order by tgrelid::regclass::text) from (
     select t.tgrelid, string_agg(t.tgname::text, ', ' order by t.tgname) as names
       from pg_trigger t
      where t.tgrelid in ('public.event_signups'::regclass, 'public.event_checkins'::regclass)
        and not t.tgisinternal and t.tgtype & 2 = 2 and t.tgtype & 4 = 4
      group by t.tgrelid) x),
  array[
    'event_checkins: event_checkins_banned_are_refused, event_checkins_bide_their_turn, event_checkins_need_a_space, event_checkins_not_for_former_players, event_checkins_not_while_leaving, event_checkins_time_is_the_databases',
    'event_signups: event_signups_a_write_through_the_functions, event_signups_banned_are_refused, event_signups_bide_their_turn, event_signups_not_for_former_players, event_signups_not_while_leaving, event_signups_time_is_the_databases, event_signups_waitlist_takes_a_place'],
  'each fires after the ban''s refusal and before a space or the waitlist takes the night''s lock'
);

-- Checked in, the "no" is gone, and a new one is refused even where the policy isn't asked: here the
-- database owner writes it, as a session that saw no check-in yet would have got past the policy.
insert into public.event_checkins (event_id, user_id) values (tests.id('e1'), tests.id('1'));
select is((select count(*)::integer from public.event_declines where event_id = tests.id('e1') and user_id = tests.id('1')), 0,
  'checking in takes the "no" away, as before');
select throws_ok(
  format($$ insert into public.event_declines (event_id, user_id) values (%L, %L) $$, tests.id('e1'), tests.id('1')),
  '42501', 'Checked in already: there is nothing to say no to.',
  'a "no" for a checked-in player is refused by the trigger, whoever writes it'
);
-- Someone not checked in can still say no.
select tests.login_as(tests.id('2'));
select lives_ok(
  format($$ insert into public.event_declines (event_id, user_id) values (%L, %L) $$, tests.id('e1'), tests.id('2')),
  'a player not checked in still says no'
);
select tests.logout();
select ok(
  not has_function_privilege('authenticated', 'public.attendance_lock(uuid, uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.attendance_lock(uuid, uuid)', 'EXECUTE'),
  'no API role takes the attendance lock by hand'
);

-- 2 -------------------------------------------------------------------------------------------------------

-- The rule holds for every row, not only new and changed names.
select ok(
  (select convalidated from pg_constraint where conname = 'profiles_display_name_fits_the_form' and conrelid = 'public.profiles'::regclass),
  'the 2 to 40 rule is validated, so it holds for the names that were there before it'
);

-- As the database owner: the check is the table's, whoever writes (a player's first save also has
-- to agree to the terms, which is not what this is about).
select throws_ok(
  format($$ update public.profiles set display_name = 'P' where id = %L $$, tests.id('3')),
  '23514', null, 'a one-character name is refused'
);
select throws_ok(
  format($$ update public.profiles set display_name = %L where id = %L $$, repeat('x', 41), tests.id('3')),
  '23514', null, 'and a name of 41'
);
select lives_ok(
  format($$ update public.profiles set display_name = %L where id = %L $$, 'Pa', tests.id('3')),
  'two characters is a name'
);
select lives_ok(
  format($$ update public.profiles set display_name = %L where id = %L $$, repeat('y', 40), tests.id('3')),
  'and so is forty'
);

-- 3 -------------------------------------------------------------------------------------------------------

insert into public.player_bans (player_id, reason, banned_by) values
  (tests.id('1'), 'In force.', tests.id('9')),
  (tests.id('2'), 'Lifted.', tests.id('9'));
update public.player_bans set lifted_at = now(), lifted_by = tests.id('9') where player_id = tests.id('2');
select tests.login_service_role();
select set_eq(
  format($$ select * from public.bans_in_force(array[%L, %L, %L]::uuid[]) $$, tests.id('1'), tests.id('2'), tests.id('3')),
  format($$ values (%L::uuid) $$, tests.id('1')),
  'the service role learns which of them a ban is in force on: not one that was lifted, nor someone never banned'
);
select is_empty($$ select * from public.bans_in_force('{}'::uuid[]) $$, 'asked about nobody, it names nobody');
select tests.logout();
select ok(
  not has_function_privilege('authenticated', 'public.bans_in_force(uuid[])', 'EXECUTE')
  and not has_function_privilege('anon', 'public.bans_in_force(uuid[])', 'EXECUTE'),
  'no signed-in member or visitor can ask it, since it answers for anyone'
);

select * from finish();
rollback;
