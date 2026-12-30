-- Calendar emails go when they are queued: every write that
-- can queue a calendar email is refused from the browser (a sign-up for a night, a season sign-up, a
-- night made, opened, cancelled or moved) and made by the edge functions through a service-role
-- function that writes as the person, so the policies and triggers decide as they did, queueing the
-- same emails (63 has which); the functions then send what is due. Taking a sign-up back, leaving a
-- season, a hold and any other change to a night stay the browser's. The job that sent them is gone.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('81000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

create or replace function tests.queued(p_player uuid, p_kind public.calendar_email_kind)
returns integer language sql security definer set search_path = '' as $$
  select count(*)::integer from public.email_outbox o
   where o.user_id = p_player and o.kind = p_kind and public.email_is_queued(o);
$$;

select tests.create_user(tests.id('1'), 'Ana Eightyone');
select tests.create_user(tests.id('2'), 'Bo Eightyone');
select tests.create_user(tests.id('9'), 'Ola Eightyone', 'organizer');
select tests.create_user(tests.id('8'), 'Una Unlisted', 'organizer', false);

insert into public.seasons (id, name, starts_on, ends_on)
values (tests.id('51'), 'Eightyone season', public.club_day(now()), public.club_day(now()) + 60);
insert into public.events (id, season_id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, location, settings)
values (tests.id('e1'), tests.id('51'), 'Eightyone night', 'swiss', 'open', now() + interval '3 days',
        now() + interval '3 days' - interval '30 minutes', now() + interval '3 days' + interval '1 hour', 'The Back Room', '{"rounds": 4}');

-- 1. The browser cannot make these writes itself -------------------------------------------------------------
select tests.login_as_browser(tests.id('1'));
select throws_ok(
  format($$ insert into public.event_signups (event_id, user_id) values (%L, %L) $$, tests.id('e1'), tests.id('1')),
  '42501', 'This is written through the club''s functions, not directly (event_signups).',
  'a sign-up straight from the browser is refused');
select throws_ok(
  format($$ insert into public.season_signups (season_id, user_id) values (%L, %L) $$, tests.id('51'), tests.id('1')),
  '42501', 'This is written through the club''s functions, not directly (season_signups).',
  'and a season sign-up');
select tests.login_as_browser(tests.id('9'));
select throws_ok(
  $$ insert into public.events (name, format, starts_at, checkin_opens_at, checkin_closes_at, settings)
     values ('Made in the browser', 'swiss', now() + interval '5 days', now() + interval '5 days', now() + interval '5 days 2 hours', '{"rounds": 4}') $$,
  '42501', 'This is written through the club''s functions, not directly (events).', 'and a night made');
select throws_ok(format($$ update public.events set starts_at = starts_at + interval '1 hour' where id = %L $$, tests.id('e1')),
  '42501', 'A night is opened, cancelled or moved through the club''s functions, not directly.', 'or moved');
select throws_ok(format($$ update public.events set location = 'Upstairs' where id = %L $$, tests.id('e1')),
  '42501', null, 'to another place');
select throws_ok(format($$ update public.events set status = 'cancelled' where id = %L $$, tests.id('e1')),
  '42501', null, 'or cancelled');
select lives_ok(format($$ update public.events set name = 'Eightyone, renamed' where id = %L $$, tests.id('e1')),
  'a change that queues no email is still the browser''s: a name');
-- A hold queues no email either, but it is an organizer's tap during a round, which goes through
-- the functions too (pgTAP 94).
select throws_ok(format($$ update public.events set next_round_held = true where id = %L $$, tests.id('e1')),
  '42501', 'This is written through the club''s functions, not directly (events).', 'a hold is not');
select lives_ok(format($$ update public.events set starts_at = starts_at where id = %L $$, tests.id('e1')),
  'and so is sending the start back as it is');
select tests.logout();

-- 2. Signing up through the function ----------------------------------------------------------------------------
select tests.login_service_role();
select is(public.sign_up_as(tests.id('1'), tests.id('e1'), tests.id('1')), '{"created": true}'::jsonb, 'Ana signs up');
select is(public.sign_up_as(tests.id('1'), tests.id('e1'), tests.id('1')), '{"created": false}'::jsonb, 'twice is no failure');
select throws_ok(format($$ select public.sign_up_as(%L, %L, %L) $$, tests.id('1'), tests.id('e1'), tests.id('2')),
  '42501', null, 'a player signs only themselves up, as the policy has it');
select is(public.sign_up_as(tests.id('9'), tests.id('e1'), tests.id('2')), '{"created": true}'::jsonb, 'an organizer signs Bo up');
select tests.logout();
select is(tests.queued(tests.id('1'), 'signup'), 1, 'Ana''s confirmation is queued, as for a tap in the browser');
select is(tests.queued(tests.id('2'), 'signup'), 1, 'and Bo''s');

select tests.login_service_role();
select is(public.sign_up_for_season_as(tests.id('1'), tests.id('51')), '{"created": true}'::jsonb, 'Ana signs up for the season');
select tests.logout();
select is(tests.queued(tests.id('1'), 'season'), 1, 'and the season''s email is queued');
select tests.login_as_browser(tests.id('1'));
select lives_ok(format($$ delete from public.season_signups where season_id = %L and user_id = %L $$, tests.id('51'), tests.id('1')),
  'leaving the season is still the browser''s');
select tests.logout();

-- 3. A night through the function ---------------------------------------------------------------------------------
select tests.login_service_role();
select throws_ok(format($$ select public.create_night_as(%L, '{"name": "Eightyone two", "created_by": null}') $$, tests.id('9')),
  '22023', 'a night''s form does not write created_by', 'only the form''s columns are written');
select throws_ok(format($$ select public.create_night_as(%L, '{"name": "By a player", "format": "swiss"}') $$, tests.id('1')),
  '42501', null, 'a player cannot make a night, as the policy has it');
create temporary table made on commit drop as
select public.create_night_as(tests.id('9'), jsonb_build_object(
  'name', 'Eightyone two', 'format', 'swiss', 'settings', '{"rounds": 4}'::jsonb, 'season_id', tests.id('51'),
  'starts_at', now() + interval '10 days', 'checkin_opens_at', now() + interval '10 days' - interval '30 minutes',
  'checkin_closes_at', now() + interval '10 days' + interval '1 hour')) as id;
select tests.logout();
select results_eq($$ select status::text, name from public.events where id = (select id from made) $$,
  $$ values ('draft', 'Eightyone two') $$,
  'the organizer makes a draft, as from the browser');
select is((select count(*)::integer from public.audit_log where table_name = 'events' and row_id = (select id from made)::text
            and action = 'INSERT' and actor_id = tests.id('9')), 1, 'audited in their name');

select tests.login_service_role();
select is(public.update_night_as(tests.id('8'), (select id from made), '{"status": "open"}', '{draft}'), '{"changed": false}'::jsonb,
  'an organizer who does not run the league opens nothing');
select is(public.update_night_as(tests.id('9'), (select id from made), '{"status": "open"}', '{cancelled}'), '{"changed": false}'::jsonb,
  'nor does one whose screen saw it in another state');
select is(public.update_night_as(tests.id('9'), (select id from made), '{"status": "open"}', '{draft}'), '{"changed": true}'::jsonb,
  'the organizer opens it');
select is(public.update_night_as(tests.id('9'), tests.id('e1'),
            jsonb_build_object('starts_at', now() + interval '4 days', 'location', 'Upstairs'), '{draft,open}'),
  '{"changed": true}'::jsonb, 'and moves the first night');
select tests.logout();
select is(tests.queued(tests.id('2'), 'moved'), 0, 'Bo, whose confirmation has not gone, gets no move email: the confirmation says it');
update public.email_outbox o set sent_at = now() where o.user_id = tests.id('2') and public.email_is_queued(o);
select tests.login_service_role();
select is(public.update_night_as(tests.id('9'), tests.id('e1'), '{"status": "cancelled"}', '{open}'), '{"changed": true}'::jsonb,
  'and cancels it');
select throws_ok(format($$ select public.update_night_as(%L, %L, '{"status": "open"}', '{}') $$, tests.id('9'), tests.id('e1')),
  '22023', 'say which states the night may be in', 'a change says what state it expects');
select tests.logout();
select is(tests.queued(tests.id('2'), 'cancelled'), 1, 'everyone signed up hears it is cancelled');

select ok(
  not has_function_privilege('authenticated', 'public.sign_up_as(uuid, uuid, uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.sign_up_for_season_as(uuid, uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.create_night_as(uuid, jsonb)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.update_night_as(uuid, uuid, jsonb, public.event_status[])', 'EXECUTE')
  and not has_function_privilege('anon', 'public.sign_up_as(uuid, uuid, uuid)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.update_night_as(uuid, uuid, jsonb, public.event_status[])', 'EXECUTE')
  and has_function_privilege('service_role', 'public.calendar_emails_due()', 'EXECUTE'),
  'only the service role writes as someone');

-- 4. No job sends them ---------------------------------------------------------------------------------------------
select is_empty($$ select 1 from cron.job where jobname = 'send-calendar-emails' $$, 'the send-calendar-emails job is gone');
select ok(to_regprocedure('public.send_calendar_emails()') is null, 'and what it called');
select isnt(public.calendar_emails_due(), 0, 'what is queued is due at once, for the next function that sends');

select * from finish();
rollback;
