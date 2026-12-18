-- "How was the meetup?" stops asking once the next night's check-in opens.
--
-- night_feedback_due() names the night a player is asked about: the latest closed night they played,
-- until they answer or skip, or until check-in opens for a night that starts later. Before, it was
-- until that night started. Here: a later night whose check-in has not opened does not end the
-- asking, and the moment it opens does; a closed later night counts as an open one does; a draft and
-- a cancelled night do not; a later night whose check-in is set to open after its start counts from
-- its start; a night that started earlier does not count, whatever its check-in; and a player can
-- still answer a night that no longer asks. 27 has who may answer, who reads the answers and the rest.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('84000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

-- Whether the caller is asked about last night.
create or replace function tests.asked()
returns boolean language sql as $$
  select exists (select 1 from public.night_feedback_due() where event_id = tests.id('e1'));
$$;
grant execute on function tests.asked() to anon, authenticated, service_role;

-- Start from no turns taken, and with no night in the database in the way: one still to start whose
-- check-in is already open would end the asking by the rule under test, and the seed has one. Here
-- its check-in opens at its start. Rolled back with everything else.
delete from public.night_feedback_done where true;
delete from public.night_feedback where true;
update public.events
   set checkin_opens_at = starts_at, checkin_closes_at = greatest(checkin_closes_at, starts_at + interval '1 minute')
 where starts_at > now() and checkin_opens_at <= now();

-- Pia and Quin played last night. Quin played the later night too, in the part where it is closed.
select tests.create_user(tests.id('1'), 'Pia');
select tests.create_user(tests.id('2'), 'Quin');

-- Last night started two millionths of a second ago, so no night already in the database can have
-- started after it. "Earlier" started the day before and is still open, its check-in too. "Next"
-- starts in two hours and its check-in opens in one.
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at) values
  (tests.id('e0'), 'Earlier', 'swiss', 'open', now() - interval '1 day', now() - interval '2 days', now() + interval '1 day'),
  (tests.id('e1'), 'Last night', 'swiss', 'closed', now() - interval '2 microseconds', now() - interval '1 hour', now() - interval '1 minute'),
  (tests.id('e2'), 'Next', 'swiss', 'open', now() + interval '2 hours', now() + interval '1 hour', now() + interval '2 hours');
insert into public.event_results (event_id, user_id, place, games_played, game_points) values
  (tests.id('e1'), tests.id('1'), 1, 1, 1),
  (tests.id('e1'), tests.id('2'), 2, 1, 0);

-- 1. Before the next night's check-in opens ----------------------------------------------------------------
select tests.login_as(tests.id('1'));
select ok(tests.asked(), 'a player is asked about last night while the next night''s check-in has not opened');
select results_eq(
  $$ select name from public.night_feedback_due() $$,
  $$ values ('Last night'::text) $$,
  'and a night that started earlier does not end the asking, though it is open and so is its check-in'
);
select tests.logout();

-- 2. The moment it opens -----------------------------------------------------------------------------------
update public.events set checkin_opens_at = now() + interval '1 microsecond' where id = tests.id('e2');
select tests.login_as(tests.id('1'));
select ok(tests.asked(), 'a millionth of a second before the next night''s check-in opens, still asked');
select tests.logout();
update public.events set checkin_opens_at = now() where id = tests.id('e2');
select tests.login_as(tests.id('1'));
select ok(not tests.asked(), 'the moment the next night''s check-in opens, last night stops asking, though that night has not started');
select is_empty($$ select 1 from public.night_feedback_due() $$, 'and no other night is asked about in its place');
select tests.logout();

-- 3. A night players cannot see does not count ---------------------------------------------------------------
update public.events set status = 'draft' where id = tests.id('e2');
select tests.login_as(tests.id('1'));
select ok(tests.asked(), 'a later draft with its check-in open does not end the asking');
select tests.logout();
update public.events set status = 'cancelled' where id = tests.id('e2');
select tests.login_as(tests.id('1'));
select ok(tests.asked(), 'and neither does a later night that was called off');
select tests.logout();

-- 4. A closed later night counts, and is the one asked about for who played it -------------------------------
update public.events set status = 'closed' where id = tests.id('e2');
insert into public.event_results (event_id, user_id, place, games_played, game_points) values
  (tests.id('e2'), tests.id('2'), 1, 1, 1);
select tests.login_as(tests.id('1'));
select is_empty($$ select 1 from public.night_feedback_due() $$, 'a later night that is closed ends the asking as an open one does');
select tests.login_as(tests.id('2'));
select results_eq(
  $$ select name from public.night_feedback_due() $$,
  $$ values ('Next'::text) $$,
  'and whoever played that later night is asked about it, not about last night'
);
select tests.logout();
delete from public.event_results where event_id = tests.id('e2');

-- 5. Check-in set to open after the start: the start counts --------------------------------------------------
update public.events
   set status = 'open', starts_at = now() + interval '1 microsecond', checkin_opens_at = now() + interval '1 hour', checkin_closes_at = now() + interval '2 hours'
 where id = tests.id('e2');
select tests.login_as(tests.id('1'));
select ok(tests.asked(), 'a later night that has not started, with check-in to open after its start, does not end the asking yet');
select tests.logout();
update public.events set starts_at = now() - interval '1 microsecond' where id = tests.id('e2');
select tests.login_as(tests.id('1'));
select ok(not tests.asked(), 'once it has started it does, as before, though its check-in has not opened');

-- 6. A night that no longer asks can still be answered -------------------------------------------------------
select lives_ok(
  $$ select public.answer_night_feedback(tests.id('e1'), 'great') $$,
  'a player can still answer last night after it has stopped asking: who may answer is unchanged'
);
select throws_ok(
  $$ select public.answer_night_feedback(tests.id('e1'), 'fine') $$,
  '23505', null, 'once, as before'
);
select tests.login_as(tests.id('2'));
select lives_ok($$ select public.skip_night_feedback(tests.id('e1')) $$, 'and can still skip it');

-- 7. Nothing for someone signed out --------------------------------------------------------------------------
select tests.login_anon();
select throws_ok($$ select * from public.night_feedback_due() $$, '42501', null, 'an anonymous visitor still cannot ask which night is due');
select tests.logout();

select * from finish();
rollback;
