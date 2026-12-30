-- A "You're in" email when the waitlist moves a player into a space.
--
-- A sign-up that moves from the waitlist into a space queues one `moved_in` email for that player:
-- when someone ahead takes their sign-up back, when the limit is raised, and when an organizer moves
-- them up. Not for a player with calendar emails off, not while their confirmation is still queued
-- (it will say they have a space), and not for a night that has started. A cancellation drops it,
-- and a move of the night sends no second email on top of it. What takes the emails drops one that
-- should no longer go (the sign-up gone, back on the waitlist, already checked in) and hands it over
-- after a move and before a confirmation, with the night as the player now stands on it.
--
-- Every night and player here is this file's own.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_suffix text)
returns uuid language sql immutable as $$ select ('85000000-0000-4000-8000-' || lpad(encode(convert_to(p_suffix, 'UTF8'), 'hex'), 12, '0'))::uuid $$;

-- An open night of this file's with a limit, starting p_starts from now.
create or replace function tests.night(p_id text, p_starts interval, p_spaces integer)
returns uuid language sql as $$
  insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, location, settings, spaces)
  values (tests.id(p_id), 'Night ' || p_id, 'swiss', 'open',
          now() + p_starts, now() + p_starts - interval '30 minutes', now() + p_starts + interval '1 hour', 'The Back Room',
          '{"rounds": 4}', p_spaces)
  returning id;
$$;

create or replace function tests.place_of(p_event text, p_player text)
returns text language sql as $$
  select place::text from public.event_signups where event_id = tests.id(p_event) and user_id = tests.id(p_player);
$$;

create or replace function tests.queued(p_player text, p_kind public.calendar_email_kind default null)
returns bigint language sql security definer set search_path = '' as $$
  select count(*) from public.email_outbox o
   where o.user_id = tests.id(p_player) and public.email_is_queued(o) and (p_kind is null or o.kind = p_kind);
$$;

-- How many "You're in" emails are queued about one night.
create or replace function tests.youre_in_queued(p_event text)
returns bigint language sql security definer set search_path = '' as $$
  select count(*) from public.email_outbox o
   where o.event_id = tests.id(p_event) and o.kind = 'moved_in' and public.email_is_queued(o);
$$;

-- Why an email of this file's was dropped, or null while it is queued or sent.
create or replace function tests.dropped(p_event text, p_player text, p_kind public.calendar_email_kind)
returns text language sql security definer set search_path = '' as $$
  select o.error from public.email_outbox o
   where o.event_id = tests.id(p_event) and o.user_id = tests.id(p_player) and o.kind = p_kind and o.skipped_at is not null
   order by o.id desc limit 1;
$$;

-- A sign-up as the player, through the functions' write; then its confirmation counted as sent.
create or replace function tests.signs_up(p_event text, p_player text)
returns void language plpgsql as $$
begin
  perform tests.login_as(tests.id(p_player));
  insert into public.event_signups (event_id, user_id) values (tests.id(p_event), tests.id(p_player));
  perform tests.logout();
  update public.email_outbox set sent_at = now() where user_id = tests.id(p_player) and event_id = tests.id(p_event) and kind = 'signup';
end;
$$;

-- Players 1 to 8 and an organizer (o1).
select tests.create_user(tests.id('1'), 'Ana First');
select tests.create_user(tests.id('2'), 'Bo Second');
select tests.create_user(tests.id('3'), 'Cy Waiting');
select tests.create_user(tests.id('4'), 'Di Quiet');
select tests.create_user(tests.id('5'), 'Eli Waiting');
select tests.create_user(tests.id('6'), 'Flo Fresh');
select tests.create_user(tests.id('7'), 'Gus Waiting');
select tests.create_user(tests.id('8'), 'Hal Waiting');
select tests.create_user(tests.id('o1'), 'Olu Organizer', 'organizer');
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '85000000-%';
update public.profiles set calendar_emails = false where id = tests.id('4');

-- What was added -------------------------------------------------------------------------------------------

select ok('moved_in' = any (enum_range(null::public.calendar_email_kind)::text[]), 'the emails have a kind for "You''re in"');
select has_function('public', 'event_signups_queue_a_youre_in', 'the trigger''s function is there');
select has_trigger('public', 'event_signups', 'event_signups_queue_a_youre_in', 'and its trigger is on the sign-ups');
select ok(
  not has_function_privilege('anon', 'public.event_signups_queue_a_youre_in()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.event_signups_queue_a_youre_in()', 'EXECUTE'),
  'nobody calls the trigger''s function through the API');
select ok(
  not has_function_privilege('anon', 'public.claim_calendar_emails(integer)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.claim_calendar_emails(integer)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.claim_calendar_emails(integer)', 'EXECUTE'),
  'taking the emails is still the service role''s alone');

-- The line moves by itself -----------------------------------------------------------------------------------

select tests.night('n1', interval '2 days', 2);
select tests.signs_up('n1', '1');
select tests.signs_up('n1', '2');
select tests.signs_up('n1', '3');
select tests.signs_up('n1', '4');
select tests.signs_up('n1', '5');
select is(tests.place_of('n1', '3'), 'waiting', 'Cy waits on a full night');
select is(tests.queued('3'), 0::bigint, 'with nothing queued for him once his confirmation has gone');

select tests.login_as_browser(tests.id('1'));
delete from public.event_signups where event_id = tests.id('n1') and user_id = tests.id('1');
select tests.logout();
select is(tests.place_of('n1', '3'), 'in', 'Ana takes her sign-up back, and Cy has her space');
select is(tests.queued('3', 'moved_in'), 1::bigint, 'and a "You''re in" email is queued for him');
select is(tests.queued('5'), 0::bigint, 'nothing for Eli, who still waits');

select tests.login_as_browser(tests.id('2'));
delete from public.event_signups where event_id = tests.id('n1') and user_id = tests.id('2');
select tests.logout();
select is(tests.place_of('n1', '4'), 'in', 'Bo takes his back, and Di, next in line, has the space');
select is(tests.queued('4'), 0::bigint, 'Di has calendar emails off, so none is queued for her');

-- A limit raised, and a confirmation not yet gone ---------------------------------------------------------------

select tests.login_as(tests.id('6'));
insert into public.event_signups (event_id, user_id) values (tests.id('n1'), tests.id('6'));
select tests.logout();
select is(tests.queued('6', 'signup'), 1::bigint, 'Flo signs up onto the waitlist: her confirmation is queued');
select tests.login_as(tests.id('o1'));
update public.events set spaces = 4 where id = tests.id('n1');
select tests.logout();
select is(tests.place_of('n1', '5') || ', ' || tests.place_of('n1', '6'), 'in, in', 'the organizer raises the limit to four, and Eli and Flo are in');
select is(tests.queued('5', 'moved_in'), 1::bigint, 'Eli is told');
select is(tests.queued('6', 'moved_in'), 0::bigint, 'Flo is not told twice: her confirmation has not gone yet, and will say she has a space');

-- An organizer moves a player up --------------------------------------------------------------------------------

select tests.signs_up('n1', '7');
select tests.signs_up('n1', '8');
select is(tests.place_of('n1', '8'), 'waiting', 'Hal waits behind Gus');
-- Through the functions, as an organizer's move up is written (pgTAP 95).
select tests.login_as(tests.id('o1'));
select lives_ok($$ select * from public.move_up(tests.id('n1'), tests.id('8')) $$, 'the organizer moves Hal up, out of turn');
select tests.logout();
select is(tests.place_of('n1', '8'), 'in', 'he has a space');
select is(tests.queued('8', 'moved_in'), 1::bigint, 'and his "You''re in" is queued, as when the line moves by itself');
select is(tests.queued('7'), 0::bigint, 'Gus, passed over, hears nothing');

-- A night that has started --------------------------------------------------------------------------------------

select tests.night('n0', interval '2 days', 1);
select tests.signs_up('n0', '1');
select tests.signs_up('n0', '7');
update public.events set starts_at = now() - interval '1 minute', checkin_opens_at = now() - interval '31 minutes' where id = tests.id('n0');
update public.event_signups set place = 'in' where event_id = tests.id('n0') and user_id = tests.id('7');
select is(tests.queued('7'), 0::bigint, 'a move into a space after the night has started queues nothing');

-- What is handed over, and in what order ------------------------------------------------------------------------

-- A move of the night: Cy, Eli and Hal each have a "You're in" waiting, so they get no second email.
select tests.login_as(tests.id('o1'));
update public.events set location = 'The Front Room' where id = tests.id('n1');
select tests.logout();
select is((select count(*) from public.email_outbox where event_id = tests.id('n1') and kind = 'moved' and user_id in (tests.id('3'), tests.id('5'), tests.id('8'))),
  0::bigint, 'the night moves: a player whose "You''re in" has not gone gets no move email on top of it');
select is(tests.queued('7', 'moved'), 1::bigint, 'Gus, with nothing waiting, gets the move');

-- Only this file's nights: a database that has been used may have other emails due.
create temporary table claimed on commit drop as
  select mail from public.claim_calendar_emails(20) as c(mail) where mail #>> '{night,id}' like '85000000-%';
select results_eq(
  $$ select mail ->> 'kind' from claimed order by 1 $$,
  $$ values ('moved'), ('moved_in'), ('moved_in'), ('moved_in'), ('signup') $$,
  'what is due is taken: the move, the three "You''re in", and Flo''s confirmation');
select results_eq(
  $$ select array_agg(mail ->> 'kind') from (select mail, row_number() over () as n from claimed) c $$,
  $$ values (array['moved', 'moved_in', 'moved_in', 'moved_in', 'signup']) $$,
  'in order: a move first, then "You''re in", then a confirmation');
select is(
  (select mail #>> '{night,place}' from claimed where mail ->> 'kind' = 'moved_in' limit 1), 'in',
  'a "You''re in" comes with the night and the player''s place on it');
select is(
  (select mail #>> '{night,location}' from claimed where mail ->> 'kind' = 'moved_in' limit 1), 'The Front Room',
  'as the night stands now, so it says the new place');

-- What should no longer go ---------------------------------------------------------------------------------------

-- A second night, where each "You're in" is undone before it is sent.
select tests.night('n2', interval '3 days', 1);
select tests.signs_up('n2', '1');
select tests.signs_up('n2', '3');
select tests.signs_up('n2', '5');
select tests.signs_up('n2', '8');
update public.events set spaces = 4 where id = tests.id('n2');
select is(tests.youre_in_queued('n2'), 3::bigint,
  'three more move in on a second night (the three above are being sent, so not due again for ten minutes)');
delete from public.event_signups where event_id = tests.id('n2') and user_id = tests.id('3');
update public.event_signups set place = 'waiting' where event_id = tests.id('n2') and user_id = tests.id('5');
insert into public.event_checkins (event_id, user_id) values (tests.id('n2'), tests.id('8'));
select is((select count(*) from public.claim_calendar_emails(20) as c(mail) where mail #>> '{night,id}' like '85000000-%'), 0::bigint, 'none of the three is taken');
select is(tests.dropped('n2', '3', 'moved_in'), 'no longer signed up', 'Cy took his sign-up back');
select is(tests.dropped('n2', '5', 'moved_in'), 'back on the waitlist', 'Eli is waiting again');
select is(tests.dropped('n2', '8', 'moved_in'), 'already checked in', 'Hal is already in the room');

-- A cancellation drops it -----------------------------------------------------------------------------------------

select tests.night('n3', interval '4 days', 1);
select tests.signs_up('n3', '1');
select tests.signs_up('n3', '3');
update public.events set spaces = 2 where id = tests.id('n3');
select is(tests.youre_in_queued('n3'), 1::bigint, 'Cy moves in on a third night');
select tests.login_as(tests.id('o1'));
update public.events set status = 'cancelled' where id = tests.id('n3');
select tests.logout();
select is(tests.dropped('n3', '3', 'moved_in'), 'the night was cancelled', 'the night is called off, and his "You''re in" is dropped');
select is(tests.youre_in_queued('n3'), 0::bigint, 'so nothing says he is in');
select is(tests.queued('3', 'cancelled'), 1::bigint, 'he hears it is cancelled instead');

select * from finish();
rollback;
