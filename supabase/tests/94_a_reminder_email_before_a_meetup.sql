-- A reminder email some hours before a meetup, for a club that turns it on.
--
-- Off until the club sets `reminder_hours` on its settings row. On, the meetup-reminders job queues
-- one `reminder` email for each player who has had a space on an open night since before those
-- hours began, once the night is that close: not for a player on the waitlist, with calendar
-- emails off or already checked in, not for one who signed up or was moved in inside the hours,
-- and never twice, whatever became of the first. A night that moves closer is reminded at its new
-- time; one that moves after its reminder went is not reminded again. The job then asks emails-due
-- for the send, at the club's `functions_url`, with a key the database makes for itself. What
-- takes the emails hands a reminder over after a confirmation and drops one that should no longer
-- go, and a cancellation drops it.
--
-- Every night and player here is this file's own, and every count is of this file's rows: a
-- database that has been used may have other nights close enough to remind.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_suffix text)
returns uuid language sql immutable as $$ select ('94000000-0000-4000-8000-' || lpad(encode(convert_to(p_suffix, 'UTF8'), 'hex'), 12, '0'))::uuid $$;

-- An open night of this file's, starting p_starts from now.
create or replace function tests.night(p_id text, p_starts interval)
returns uuid language sql as $$
  insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, location, settings)
  values (tests.id(p_id), 'Night ' || p_id, 'swiss', 'open',
          now() + p_starts, now() + p_starts - interval '30 minutes', now() + p_starts + interval '1 hour', 'The Back Room',
          '{"rounds": 4}')
  returning id;
$$;

-- A sign-up as the player, made p_ago ago, with its confirmation counted as sent.
create or replace function tests.signed_up(p_event text, p_player text, p_ago interval default interval '2 days')
returns void language plpgsql as $$
begin
  perform tests.login_as(tests.id(p_player));
  insert into public.event_signups (event_id, user_id) values (tests.id(p_event), tests.id(p_player));
  perform tests.logout();
  update public.event_signups set created_at = now() - p_ago where event_id = tests.id(p_event) and user_id = tests.id(p_player);
  update public.email_outbox set sent_at = now() where user_id = tests.id(p_player) and event_id = tests.id(p_event) and kind = 'signup';
end;
$$;

-- This file's reminders about one night: every one, or only those still queued.
create or replace function tests.reminders(p_event text, p_queued boolean default false)
returns bigint language sql security definer set search_path = '' as $$
  select count(*) from public.email_outbox o
   where o.event_id = tests.id(p_event) and o.kind = 'reminder' and (not p_queued or public.email_is_queued(o));
$$;

-- Who has a reminder about one night, by the last letter of their id, in order.
create or replace function tests.reminded(p_event text)
returns text language sql security definer set search_path = '' as $$
  select coalesce(string_agg(convert_from(decode(right(o.user_id::text, 2), 'hex'), 'UTF8'), ',' order by o.user_id), '')
    from public.email_outbox o where o.event_id = tests.id(p_event) and o.kind = 'reminder';
$$;

-- Why a reminder of this file's was dropped, or null while it is queued or sent.
create or replace function tests.dropped(p_event text, p_player text)
returns text language sql security definer set search_path = '' as $$
  select o.error from public.email_outbox o
   where o.event_id = tests.id(p_event) and o.user_id = tests.id(p_player) and o.kind = 'reminder' and o.skipped_at is not null;
$$;

-- The asks the job has left for emails-due.
create or replace function tests.asks()
returns setof jsonb language sql security definer set search_path = '' as $$
  select jsonb_build_object('url', q.url, 'body', convert_from(q.body, 'UTF8')::jsonb, 'method', q.method)
    from net.http_request_queue q where q.url like 'https://functions.rookwood.example.com/%';
$$;

-- Players 1 to 9 and an organizer (o1).
select tests.create_user(tests.id('1'), 'Ana Early');
select tests.create_user(tests.id('2'), 'Bo Early');
select tests.create_user(tests.id('3'), 'Cy Waiting');
select tests.create_user(tests.id('4'), 'Di Quiet');
select tests.create_user(tests.id('5'), 'Eli Late');
select tests.create_user(tests.id('6'), 'Flo Moved In Late');
select tests.create_user(tests.id('7'), 'Gus In The Room');
select tests.create_user(tests.id('8'), 'Hal Moved In Early');
select tests.create_user(tests.id('9'), 'Ivy Just Now');
select tests.create_user(tests.id('o1'), 'Olu Organizer', 'organizer');
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '94000000-%';
update public.profiles set calendar_emails = false where id = tests.id('4');
-- A database that has been used may have the switch on already: this file starts with it off.
update public.club_settings set reminder_hours = null, functions_url = null where true;

-- What was added -------------------------------------------------------------------------------------------

select ok('reminder' = any (enum_range(null::public.calendar_email_kind)::text[]), 'the emails have a kind for a reminder');
select has_column('public', 'club_settings', 'reminder_hours', 'the settings row says how many hours ahead');
select has_column('public', 'club_settings', 'functions_url', 'and where the functions answer');
select is(
  (select row(column_default is null, is_nullable)::text from information_schema.columns
    where table_schema = 'public' and table_name = 'club_settings' and column_name = 'reminder_hours'),
  '(t,YES)', 'a club that sets nothing has no reminder');
select has_function('public', 'remind_of_meetups', 'the job''s function is there');
select is((select schedule from cron.job where jobname = 'meetup-reminders'), '*/5 * * * *', 'and runs every five minutes');
select ok(
  not has_function_privilege('anon', 'public.remind_of_meetups()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.remind_of_meetups()', 'EXECUTE'),
  'nobody runs the job through the API');
select ok(
  not has_function_privilege('anon', 'public.email_timer_key()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.email_timer_key()', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.email_timer_key()', 'EXECUTE'),
  'nobody is handed the job''s key, the service role included');
select ok(
  not has_function_privilege('anon', 'public.email_timer_key_is(text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.email_timer_key_is(text)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.email_timer_key_is(text)', 'EXECUTE'),
  'and only the functions ask whether a key is the job''s');
select ok(
  not has_table_privilege('anon', 'public.club_settings', 'SELECT')
  and not has_table_privilege('authenticated', 'public.club_settings', 'UPDATE'),
  'the settings row is still no API role''s to read or change');

select throws_ok($$ update public.club_settings set reminder_hours = 0 where true $$, '23514', null, 'no hours at all is not a reminder: leave it empty');
select throws_ok($$ update public.club_settings set reminder_hours = 169 where true $$, '23514', null, 'nor more than a week ahead');
select throws_ok($$ update public.club_settings set functions_url = 'functions.rookwood.example.com' where true $$, '23514', null,
  'the functions'' address is an address');
select throws_ok($$ update public.club_settings set functions_url = 'https://functions.rookwood.example.com/functions/v1/' where true $$, '23514', null,
  'with no slash at its end');

-- Off -------------------------------------------------------------------------------------------------------

-- A night seven hours away. Ana and Bo signed up two days ago.
select tests.night('n1', interval '7 hours');
select tests.signed_up('n1', '1');
select tests.signed_up('n1', '2');
select is(public.remind_of_meetups(), 0, 'with no hours set the job queues nothing');
select is(tests.reminders('n1'), 0::bigint, 'so nobody is reminded');
select is((select count(*) from tests.asks()), 0::bigint, 'and nothing is asked of the functions');

-- On: who is reminded ---------------------------------------------------------------------------------------

select lives_ok($$ update public.club_settings set reminder_hours = 8 where true $$, 'the club sets eight hours');

-- The rest of the night's sign-ups. The eight hours began an hour ago. Cy waits; Di has calendar
-- emails off; Eli signed up half an hour ago, inside the eight hours; Flo signed up long ago and was
-- moved in from the waitlist half an hour ago; Gus is already checked in; Hal was moved in from the
-- waitlist a day ago.
select tests.signed_up('n1', '3');
update public.event_signups set place = 'waiting' where event_id = tests.id('n1') and user_id = tests.id('3');
select tests.signed_up('n1', '4');
select tests.signed_up('n1', '5', interval '30 minutes');
select tests.signed_up('n1', '6');
update public.event_signups set moved_in_at = now() - interval '30 minutes' where event_id = tests.id('n1') and user_id = tests.id('6');
select tests.signed_up('n1', '7');
insert into public.event_checkins (event_id, user_id) values (tests.id('n1'), tests.id('7'));
select tests.signed_up('n1', '8');
update public.event_signups set moved_in_at = now() - interval '1 day' where event_id = tests.id('n1') and user_id = tests.id('8');
-- Nights the job should pass over: one a minute too far off, one cancelled, one already under way.
select tests.night('far', interval '8 hours 1 minute');
select tests.signed_up('far', '1');
select tests.night('off', interval '7 hours');
select tests.signed_up('off', '1');
update public.events set status = 'cancelled' where id = tests.id('off');
update public.email_outbox set sent_at = now() where event_id = tests.id('off');
select tests.night('on', interval '7 hours');
select tests.signed_up('on', '1');
update public.events set starts_at = now() - interval '1 minute', checkin_opens_at = now() - interval '31 minutes' where id = tests.id('on');
-- And one exactly eight hours off, with a sign-up made exactly as the eight hours began.
select tests.night('edge', interval '8 hours');
select tests.signed_up('edge', '2', interval '0');

select cmp_ok(public.remind_of_meetups(), '>=', 4, 'the job queues this file''s four, and says how many it queued');
select is(tests.reminded('n1'), '1,2,8', 'Ana, Bo and Hal, who have had a space since before the eight hours, are reminded');
select is(tests.reminders('n1', true), 3::bigint, 'each with one reminder, queued');
select is(tests.reminded('edge'), '2', 'a night exactly eight hours off is close enough, for a sign-up made as the hours began');
select is(tests.reminders('far') + tests.reminders('off') + tests.reminders('on'), 0::bigint,
  'a night a minute too far off, a cancelled one and one under way are passed over');
select is((select count(*) from public.email_outbox where event_id = tests.id('n1') and user_id = tests.id('3') and kind = 'reminder'), 0::bigint,
  'Cy, on the waitlist, is not reminded');
select is((select count(*) from public.email_outbox where event_id = tests.id('n1') and user_id = tests.id('4') and kind = 'reminder'), 0::bigint,
  'nor Di, who has calendar emails off');
select is((select count(*) from public.email_outbox where event_id = tests.id('n1') and user_id = tests.id('5') and kind = 'reminder'), 0::bigint,
  'nor Eli, who signed up inside the eight hours and has just had his confirmation');
select is((select count(*) from public.email_outbox where event_id = tests.id('n1') and user_id = tests.id('6') and kind = 'reminder'), 0::bigint,
  'nor Flo, moved in from the waitlist inside the eight hours, who has just had her "You''re in"');
select is((select count(*) from public.email_outbox where event_id = tests.id('n1') and user_id = tests.id('7') and kind = 'reminder'), 0::bigint,
  'nor Gus, who is already in the room');

-- Once -------------------------------------------------------------------------------------------------------

select lives_ok($$ select public.remind_of_meetups() $$, 'the job runs again five minutes on');
select is(tests.reminders('n1') + tests.reminders('edge'), 4::bigint, 'and reminds nobody twice');
select throws_ok(
  format($$ insert into public.email_outbox (user_id, kind, event_id) values (%L, 'reminder', %L) $$, tests.id('1'), tests.id('n1')),
  '23505', null, 'the table itself holds one reminder a player a night');
update public.email_outbox set sent_at = now() where event_id = tests.id('n1') and user_id = tests.id('1') and kind = 'reminder';
update public.email_outbox set skipped_at = now(), error = 'calendar emails are off' where event_id = tests.id('n1') and user_id = tests.id('2') and kind = 'reminder';
select lives_ok($$ select public.remind_of_meetups() $$, 'Ana''s reminder goes and Bo''s is dropped, and the job runs again');
select is(tests.reminders('n1'), 3::bigint, 'neither is queued a second time');

-- The ask for the send -----------------------------------------------------------------------------------------

select is((select count(*) from tests.asks()), 0::bigint, 'with no address for the functions the job asks nothing: the reminders wait for the next send');
select lives_ok(
  $$ update public.club_settings set functions_url = 'https://functions.rookwood.example.com/functions/v1' where true $$,
  'the club says where its functions answer');
select lives_ok($$ select public.remind_of_meetups() $$, 'the job runs, with Hal''s reminder still due');
select is((select count(*) from tests.asks()), 1::bigint, 'and asks once');
select is(
  (select ask ->> 'method' || ' ' || (ask ->> 'url') from tests.asks() as a(ask)),
  'POST https://functions.rookwood.example.com/functions/v1/emails-due', 'it asks emails-due');
select ok(
  (select public.email_timer_key_is(ask #>> '{body,timer_key}') from tests.asks() as a(ask)),
  'showing the key the database made for itself');
select ok(
  (select length(ask #>> '{body,timer_key}') = 64 from tests.asks() as a(ask)),
  'which is long enough not to be guessed');
select ok(not public.email_timer_key_is('a-guess') and not public.email_timer_key_is('') and not public.email_timer_key_is(null),
  'a guess, an empty key and no key are not it');
select is((select count(*) from vault.secrets where name = 'email_timer_key'), 1::bigint, 'the key is kept once, in Vault');

-- What is handed over, and in what order --------------------------------------------------------------------

-- Ivy signs up for the same night just now: her confirmation is queued beside the reminders.
select tests.login_as(tests.id('9'));
insert into public.event_signups (event_id, user_id) values (tests.id('n1'), tests.id('9'));
select tests.logout();
create temporary table claimed on commit drop as
  select mail, row_number() over () as n from public.claim_calendar_emails(20) as c(mail) where mail #>> '{night,id}' like '94000000-%';
select results_eq(
  $$ select array_agg(mail ->> 'kind' order by n) from claimed $$,
  $$ values (array['signup', 'reminder', 'reminder']) $$,
  'what is due is taken, a confirmation before the reminders (Hal''s, and the one on the night eight hours off)');
select is(
  (select mail #>> '{night,place}' from claimed where mail ->> 'kind' = 'reminder' and mail #>> '{night,id}' = tests.id('n1')::text), 'in',
  'a reminder comes with the night and the player''s place on it');
select lives_ok($$ select public.remind_of_meetups() $$, 'the job runs while those are being sent');
select is((select count(*) from tests.asks()), 1::bigint, 'and does not ask again: nothing is due until a send fails');

-- What should no longer go ----------------------------------------------------------------------------------

-- A second night, where three of four reminders are undone before they are sent.
select tests.night('n2', interval '6 hours');
select tests.signed_up('n2', '1');
select tests.signed_up('n2', '2');
select tests.signed_up('n2', '8');
select tests.signed_up('n2', '9');
select lives_ok($$ select public.remind_of_meetups() $$, 'the job runs for a second night');
select is(tests.reminders('n2', true), 4::bigint, 'and four are reminded');
select is((select count(*) from tests.asks()), 2::bigint, 'with a second ask for the send');
delete from public.event_signups where event_id = tests.id('n2') and user_id = tests.id('1');
update public.event_signups set place = 'waiting' where event_id = tests.id('n2') and user_id = tests.id('2');
insert into public.event_checkins (event_id, user_id) values (tests.id('n2'), tests.id('8'));
select is(
  (select count(*) from public.claim_calendar_emails(20) as c(mail) where mail #>> '{night,id}' = tests.id('n2')::text), 1::bigint,
  'only Ivy''s is taken');
select is(tests.dropped('n2', '1'), 'no longer signed up', 'Ana took her sign-up back');
select is(tests.dropped('n2', '2'), 'back on the waitlist', 'Bo is waiting again');
select is(tests.dropped('n2', '8'), 'already checked in', 'Hal is already in the room');

-- A cancellation drops it ------------------------------------------------------------------------------------

select tests.night('n3', interval '5 hours');
select tests.signed_up('n3', '1');
select lives_ok($$ select public.remind_of_meetups() $$, 'the job runs for a third night');
select is(tests.reminders('n3', true), 1::bigint, 'and Ana is reminded');
select tests.login_as(tests.id('o1'));
update public.events set status = 'cancelled' where id = tests.id('n3');
select tests.logout();
select is(tests.dropped('n3', '1'), 'the night was cancelled', 'the night is called off, and her reminder is dropped');
select is(
  (select count(*) from public.email_outbox o where o.event_id = tests.id('n3') and o.user_id = tests.id('1') and o.kind = 'cancelled' and public.email_is_queued(o)),
  1::bigint, 'she hears it is cancelled instead');

-- A night that moves ----------------------------------------------------------------------------------------

-- Two days off, so not yet reminded; the organizer brings it forward to four hours from now.
select tests.night('n4', interval '2 days');
select tests.signed_up('n4', '1', interval '3 days');
select lives_ok($$ select public.remind_of_meetups() $$, 'the job runs with a night two days off');
select is(tests.reminders('n4'), 0::bigint, 'and passes it over');
select tests.login_as(tests.id('o1'));
update public.events
   set starts_at = now() + interval '4 hours', checkin_opens_at = now() + interval '3 hours 30 minutes', checkin_closes_at = now() + interval '5 hours'
 where id = tests.id('n4');
select tests.logout();
select lives_ok($$ select public.remind_of_meetups() $$, 'the night is brought forward to four hours from now, and the job runs');
select is(tests.reminders('n4', true), 1::bigint, 'the reminder follows the new time');
select is(
  (select count(*) from public.email_outbox o where o.event_id = tests.id('n4') and o.user_id = tests.id('1') and o.kind = 'moved' and public.email_is_queued(o)),
  1::bigint, 'beside the email that says it moved');

-- Its reminder goes; then the night is put back two days, and later comes round again.
update public.email_outbox set sent_at = now() where event_id = tests.id('n4') and kind = 'reminder';
select tests.login_as(tests.id('o1'));
update public.events
   set starts_at = now() + interval '6 hours', checkin_opens_at = now() + interval '5 hours 30 minutes', checkin_closes_at = now() + interval '7 hours'
 where id = tests.id('n4');
select tests.logout();
select lives_ok($$ select public.remind_of_meetups() $$, 'the night moves again after its reminder went, and the job runs');
select is(tests.reminders('n4'), 1::bigint, 'it is not sent again');

-- Off again ---------------------------------------------------------------------------------------------------

update public.club_settings set reminder_hours = null where true;
select tests.night('n5', interval '3 hours');
select tests.signed_up('n5', '1');
select is(public.remind_of_meetups(), 0, 'the club empties the hours, and the job queues nothing');
select is(tests.reminders('n5'), 0::bigint, 'for a night that would have been reminded');

select * from finish();
rollback;
