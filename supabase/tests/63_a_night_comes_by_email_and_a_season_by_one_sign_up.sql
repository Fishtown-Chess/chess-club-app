-- Calendar emails, season sign-ups and the calendar feed.
--
-- The "Send me calendar emails" switch is the player's alone. Each member has a feed token and a link
-- token that only they read, and rotating the feed gives a new one and closes the old. A night's
-- calendar_sequence goes up when it changes in a way a calendar shows, whatever a request sends. A
-- season sign-up signs the player up for each open night of the season still to come, through the one
-- sign-up insert (a full night puts them on its waitlist, a night they said no to is left), with one
-- email; banned, removed and other players, and a season that is over, are refused. Dropping a night
-- is a plain sign-up taken back, which nothing puts back; a night opened in the season later signs up
-- everyone with a season sign-up, in the order they signed up, skipping a banned player; leaving the
-- season takes the player off the nights still to come. The outbox: a confirmation for a sign-up, an
-- email when a night moves or is cancelled, the rules that keep them few, nothing readable through the
-- API, and the functions send-emails, the feed and the unsubscribe link use, service role only, with
-- the limits and the retries. Nothing sends on a schedule any more: what is due is
-- counted for the functions that send after the write (81 has the rest).
--
-- Every night, season and player here is this file's own.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_suffix text)
returns uuid language sql immutable as $$ select ('63000000-0000-4000-8000-' || lpad(encode(convert_to(p_suffix, 'UTF8'), 'hex'), 12, '0'))::uuid $$;

-- A night of this file's, starting p_starts from now, in a season or none.
create or replace function tests.night(p_id text, p_starts interval, p_season text default null,
                                       p_status public.event_status default 'open', p_spaces integer default null)
returns uuid language sql as $$
  insert into public.events (id, season_id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, location, settings, spaces)
  values (tests.id(p_id), case when p_season is null then null else tests.id(p_season) end, 'Night ' || p_id, 'swiss', p_status,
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

-- Players 1 to 6, an organizer (o1) and an admin (a1).
select tests.create_user(tests.id('1'), 'Ana Season');
select tests.create_user(tests.id('2'), 'Bo Season');
select tests.create_user(tests.id('3'), 'Cy Single');
select tests.create_user(tests.id('4'), 'Di Quiet');
select tests.create_user(tests.id('5'), 'Eli Banned');
select tests.create_user(tests.id('6'), 'Flo Late');
select tests.create_user(tests.id('a1'), 'Olu Organizer', 'organizer');
select tests.create_user(tests.id('a2'), 'Mo Admin', 'admin');
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '63000000-%';

-- The switch -----------------------------------------------------------------------------------------

select col_not_null('public', 'profiles', 'calendar_emails', 'profiles.calendar_emails is never null');
select col_default_is('public', 'profiles', 'calendar_emails', 'true', 'calendar emails are on unless the player turns them off');
select ok(has_column_privilege('authenticated', 'public.profiles', 'calendar_emails', 'select'), 'a member reads the switch, as the end-of-night card''s');
select ok(not has_column_privilege('anon', 'public.profiles', 'calendar_emails', 'select'), 'an anonymous visitor cannot');

select tests.login_as(tests.id('4'));
select lives_ok($$ update public.profiles set calendar_emails = false where id = tests.id('4') $$, 'Di turns her calendar emails off');
select tests.login_as(tests.id('1'));
select is_empty($$ update public.profiles set calendar_emails = true where id = tests.id('4') returning id $$,
  'another player cannot turn them back on: the policy gives him no row');
select tests.login_as(tests.id('a1'));
select throws_ok($$ update public.profiles set calendar_emails = true where id = tests.id('4') $$,
  '42501', 'only the player can turn their calendar emails on or off', 'an organizer cannot either');
select lives_ok($$ update public.profiles set display_name = 'Di Q', calendar_emails = false where id = tests.id('4') $$,
  'but can still correct her name, sending the switch back as it is');
select tests.logout();
select is((select calendar_emails from public.profiles where id = tests.id('4')), false, 'Di''s calendar emails are off');

-- The tokens -----------------------------------------------------------------------------------------

select is((select count(*) from public.calendar_tokens where user_id::text like '63000000-%'), 8::bigint,
  'every new member has a feed token and a link token');
select ok((select feed_token ~ '^[0-9a-f]{64}$' and link_token ~ '^[0-9a-f]{64}$' and feed_token <> link_token
             from public.calendar_tokens where user_id = tests.id('1')), 'each is 64 hex digits, and the two differ');
select ok(not has_table_privilege('anon', 'public.calendar_tokens', 'select'), 'an anonymous visitor reads no token');
select ok(not has_table_privilege('authenticated', 'public.calendar_tokens', 'insert')
          and not has_table_privilege('authenticated', 'public.calendar_tokens', 'update')
          and not has_table_privilege('authenticated', 'public.calendar_tokens', 'delete'),
  'nobody writes a token through the API but by rotating');

create temporary table old_tokens on commit drop as select * from public.calendar_tokens where user_id = tests.id('1');
grant select on old_tokens to authenticated;
select tests.login_as(tests.id('1'));
select results_eq($$ select user_id from public.calendar_tokens $$, $$ values (tests.id('1')) $$, 'a player reads their own tokens and nobody else''s');
select isnt((select public.rotate_calendar_feed()), (select feed_token from old_tokens), 'rotating the feed gives a new token');
select results_eq($$ select feed_token = public.rotate_calendar_feed() from public.calendar_tokens $$, $$ values (false) $$,
  'each time');
select is((select link_token from public.calendar_tokens), (select link_token from old_tokens), 'and keeps the link token, so old emails'' links work');
select tests.login_as(tests.id('a2'));
select is_empty($$ select 1 from public.calendar_tokens where user_id = tests.id('1') $$, 'an admin reads no other player''s tokens');
select tests.login_anon();
select throws_ok($$ select public.rotate_calendar_feed() $$, '42501', null, 'an anonymous visitor cannot rotate a feed');
select tests.logout();
select is(public.calendar_feed((select feed_token from old_tokens)), null, 'the old feed address opens nothing');
select isnt(public.calendar_feed((select feed_token from public.calendar_tokens where user_id = tests.id('1'))), null, 'the new one opens the feed');

-- A night's version ---------------------------------------------------------------------------------------

select tests.night('e1', interval '3 days');
select is((select calendar_sequence from public.events where id = tests.id('e1')), 0, 'a new night is version 0');
update public.events set starts_at = starts_at + interval '1 hour' where id = tests.id('e1');
select is((select calendar_sequence from public.events where id = tests.id('e1')), 1, 'moving its start is version 1');
update public.events set spaces = 20, auto_rounds = false where id = tests.id('e1');
select is((select calendar_sequence from public.events where id = tests.id('e1')), 1, 'its limit and other settings no calendar shows leave it');
update public.events set location = 'The Front Room', name = 'Night e1 again' where id = tests.id('e1');
select is((select calendar_sequence from public.events where id = tests.id('e1')), 2, 'a new place and name, in one save, is one more');
select tests.login_as(tests.id('a1'));
update public.events set calendar_sequence = 99 where id = tests.id('e1');
update public.events set settings = settings || '{"rounds": 5}' where id = tests.id('e1');
select tests.logout();
select is((select calendar_sequence from public.events where id = tests.id('e1')), 3,
  'what a request sends is ignored, and a change to the rounds counts');
select tests.login_as(tests.id('a1'));
update public.events set status = 'cancelled' where id = tests.id('e1');
select tests.logout();
select is((select calendar_sequence from public.events where id = tests.id('e1')), 4, 'and so does calling it off');

-- The outbox is nobody's through the API --------------------------------------------------------------

select ok(not has_table_privilege('authenticated', 'public.email_outbox', 'select')
          and not has_table_privilege('anon', 'public.email_outbox', 'select')
          and not has_table_privilege('authenticated', 'public.email_outbox', 'insert'),
  'no API role reads or writes the outbox');
select tests.login_as(tests.id('a2'));
select throws_ok($$ select * from public.email_outbox $$, '42501', null, 'not even an admin');
select tests.logout();
select ok(
  not has_function_privilege('authenticated', 'public.claim_calendar_emails(integer)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.finish_calendar_email(bigint, text, boolean)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.calendar_feed(text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.calendar_night_for_token(text, uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.unsubscribe_calendar_emails(text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.calendar_emails_due()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.calendar_night(uuid, uuid)', 'EXECUTE'),
  'what send-emails, the feed and the unsubscribe link call is not callable by a member');
select ok(
  has_function_privilege('service_role', 'public.claim_calendar_emails(integer)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.finish_calendar_email(bigint, text, boolean)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.calendar_feed(text)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.calendar_night_for_token(text, uuid)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.unsubscribe_calendar_emails(text)', 'EXECUTE'),
  'and is the service role''s');

-- A sign-up for one night: one confirmation -------------------------------------------------------------

select tests.night('n1', interval '2 days');
select tests.login_as(tests.id('3'));
insert into public.event_signups (event_id, user_id) values (tests.id('n1'), tests.id('3'));
select is(tests.queued('3', 'signup'), 1::bigint, 'Cy signs up for a night and a confirmation is queued');
delete from public.event_signups where event_id = tests.id('n1') and user_id = tests.id('3');
select is(tests.queued('3'), 1::bigint, 'taking himself off queues nothing');
insert into public.event_signups (event_id, user_id) values (tests.id('n1'), tests.id('3'));
select is(tests.queued('3', 'signup'), 1::bigint, 'and signing up again does not queue a second');
select tests.login_as(tests.id('4'));
insert into public.event_signups (event_id, user_id) values (tests.id('n1'), tests.id('4'));
select is(tests.queued('4'), 0::bigint, 'Di, with calendar emails off, gets none');
select tests.logout();
insert into public.event_signups (event_id, user_id) values (tests.id('n1'), tests.id('6'));
select is(tests.queued('6'), 0::bigint, 'a sign-up written with nobody signed in, as the seed''s, queues none');
select tests.night('n0', interval '-10 minutes');
select tests.login_as(tests.id('2'));
insert into public.event_signups (event_id, user_id) values (tests.id('n0'), tests.id('2'));
select is(tests.queued('2'), 0::bigint, 'nor a sign-up for a night that has started');
select tests.login_as(tests.id('a1'));
insert into public.event_signups (event_id, user_id) values (tests.id('n1'), tests.id('2'));
select is(tests.queued('2', 'signup'), 1::bigint, 'an organizer signing Bo up queues his confirmation');

-- A night moves, or is cancelled --------------------------------------------------------------------------

-- Bo's and Cy's confirmations go first, as if sent.
select tests.logout();
update public.email_outbox set sent_at = now() where user_id in (tests.id('2'), tests.id('3'));
select tests.login_as(tests.id('a1'));
update public.events set spaces = 3, name = 'Night n1 renamed' where id = tests.id('n1');
select tests.logout();
select is((select count(*) from public.email_outbox where event_id = tests.id('n1') and kind = 'moved'), 0::bigint,
  'a new name or limit is not a move');
insert into public.event_signups (event_id, user_id) values (tests.id('n1'), tests.id('1'));
select is(tests.place_of('n1', '1'), 'waiting', 'Ana, signed up by the database owner, waits for a space on the full night');
select tests.login_as(tests.id('a1'));
update public.events set starts_at = starts_at + interval '1 day' where id = tests.id('n1');
select tests.logout();
select results_eq(
  $$ select user_id, (payload #>> '{was,location}') from public.email_outbox
      where event_id = tests.id('n1') and kind = 'moved' order by user_id $$,
  $$ values (tests.id('1'), 'The Back Room'), (tests.id('2'), 'The Back Room'), (tests.id('3'), 'The Back Room'), (tests.id('6'), 'The Back Room') $$,
  'a new start: everyone signed up hears, waiting or not, with where it was; Di, with emails off, does not');
select tests.login_as(tests.id('a1'));
update public.events set location = 'The Front Room' where id = tests.id('n1');
select tests.logout();
select is((select count(*) from public.email_outbox where event_id = tests.id('n1') and kind = 'moved'), 4::bigint,
  'a second change before the first is sent keeps one email each, still saying where it first was');

select tests.login_as(tests.id('a1'));
update public.events set status = 'cancelled' where id = tests.id('n1');
select tests.logout();
select is((select count(*) from public.email_outbox o where event_id = tests.id('n1') and kind = 'moved' and public.email_is_queued(o)), 0::bigint,
  'calling the night off drops the move emails not yet sent');
select results_eq(
  $$ select user_id from public.email_outbox where event_id = tests.id('n1') and kind = 'cancelled' order by user_id $$,
  $$ values (tests.id('1')), (tests.id('2')), (tests.id('3')), (tests.id('6')) $$,
  'and everyone signed up with emails on hears it is cancelled');

-- A season sign-up ------------------------------------------------------------------------------------

insert into public.seasons (id, name, starts_on, ends_on, scoring_rule) values
  (tests.id('s1'), 'Season 63', current_date - 1, current_date + 60, 'swiss_v1'),
  (tests.id('s0'), 'Season 63 past', current_date - 90, current_date - 30, 'swiss_v1');
select tests.night('w1', interval '1 day', 's1');
select tests.night('w2', interval '8 days', 's1', 'open', 1);
select tests.night('w3', interval '15 days', 's1');
select tests.night('w4', interval '22 days', 's1', 'draft');
select tests.night('w0', interval '-1 hour', 's1');
select tests.night('x1', interval '3 days');
-- Cy has the one space on w2; Ana said she can't make w3.
select tests.login_as(tests.id('3'));
insert into public.event_signups (event_id, user_id) values (tests.id('w2'), tests.id('3'));
select tests.login_as(tests.id('1'));
insert into public.event_declines (event_id, user_id) values (tests.id('w3'), tests.id('1'));
select tests.logout();
update public.email_outbox set sent_at = now() where user_id = tests.id('3');

select tests.login_as(tests.id('1'));
select lives_ok($$ insert into public.season_signups (season_id, user_id) values (tests.id('s1'), tests.id('1')) $$,
  'Ana signs up for the season');
select tests.logout();
select results_eq(
  $$ select e.name, s.place::text from public.event_signups s join public.events e on e.id = s.event_id
      where s.user_id = tests.id('1') and e.season_id = tests.id('s1') order by e.starts_at $$,
  $$ values ('Night w1', 'in'), ('Night w2', 'waiting') $$,
  'she is signed up for each open night of the season still to come, waiting where it is full; not the draft, not the one under way, not the one she said no to');
select is(tests.place_of('x1', '1'), null, 'nor a night in no season');
select is(tests.queued('1', 'season'), 1::bigint, 'one email for the season');
select is(tests.queued('1', 'signup'), 0::bigint, 'and none for each night');
select ok((select created_at > now() - interval '1 minute' from public.season_signups where user_id = tests.id('1')),
  'when she signed up is the database''s');

select tests.login_as(tests.id('2'));
select throws_ok($$ insert into public.season_signups (season_id, user_id) values (tests.id('s1'), tests.id('1')) $$,
  '42501', null, 'Bo cannot sign anyone else up');
select throws_ok($$ insert into public.season_signups (season_id, user_id) values (tests.id('s0'), tests.id('2')) $$,
  '42501', null, 'nor himself for a season that is over');
select lives_ok($$ insert into public.season_signups (season_id, user_id) values (tests.id('s1'), tests.id('2')) $$,
  'Bo signs up for the season after Ana');
select results_eq($$ select user_id from public.season_signups where season_id = tests.id('s1') order by created_at $$,
  $$ values (tests.id('1')), (tests.id('2')) $$, 'and members read who signed up for it, in order');
select tests.login_anon();
select throws_ok($$ select * from public.season_signups $$, '42501', null, 'an anonymous visitor reads none');
select tests.logout();

insert into public.player_bans (player_id, reason, banned_by) values (tests.id('5'), 'Testing', tests.id('a2'));
select tests.login_as(tests.id('5'));
select throws_ok($$ insert into public.season_signups (season_id, user_id) values (tests.id('s1'), tests.id('5')) $$,
  'FSB01', null, 'a banned player cannot sign up for a season');
select tests.logout();
update public.profiles set removed_at = now() where id = tests.id('6');
select throws_ok($$ insert into public.season_signups (season_id, user_id) values (tests.id('s1'), tests.id('6')) $$,
  '23514', null, 'nor can a removed player''s placeholder');
update public.profiles set removed_at = null where id = tests.id('6');
-- Eli was signed up for the season before his ban, by the database owner.
delete from public.player_bans where player_id = tests.id('5');
insert into public.season_signups (season_id, user_id) values (tests.id('s1'), tests.id('5'));
insert into public.player_bans (player_id, reason, banned_by) values (tests.id('5'), 'Testing', tests.id('a2'));
select is((select count(*) from public.event_signups s join public.events e on e.id = s.event_id
            where s.user_id = tests.id('5') and e.season_id = tests.id('s1')), 0::bigint,
  'a ban takes his nights, and the season sign-up stays');

-- Dropping one night ----------------------------------------------------------------------------------

select tests.login_as(tests.id('2'));
delete from public.event_signups where event_id = tests.id('w1') and user_id = tests.id('2');
select tests.login_as(tests.id('a1'));
update public.events set name = 'Night w1 renamed', starts_at = starts_at + interval '1 hour' where id = tests.id('w1');
update public.events set spaces = 30 where id = tests.id('w1');
select tests.logout();
select is(tests.place_of('w1', '2'), null, 'Bo drops one night, and no later change to it signs him up again');
select is(tests.place_of('w2', '2'), 'waiting', 'he is still on the rest');

-- A night opened later --------------------------------------------------------------------------------

select tests.login_as(tests.id('a1'));
update public.events set spaces = 1 where id = tests.id('w4');
update public.events set status = 'open' where id = tests.id('w4');
select tests.logout();
select results_eq(
  $$ select user_id, place::text from public.event_signups where event_id = tests.id('w4') order by created_at $$,
  $$ values (tests.id('1'), 'in'), (tests.id('2'), 'waiting') $$,
  'opening a night in the season signs everyone up, in the order they signed up for the season: Ana gets the space, Bo waits; Eli, banned, is skipped');
select is(tests.queued('1', 'signup') + tests.queued('2', 'signup'), 0::bigint, 'with no email for each');
select tests.login_as(tests.id('1'));
delete from public.event_signups where event_id = tests.id('w4') and user_id = tests.id('1');
select tests.login_as(tests.id('a1'));
update public.events set status = 'cancelled' where id = tests.id('w4');
update public.events set status = 'open' where id = tests.id('w4');
select tests.logout();
select is(tests.place_of('w4', '1'), null, 'a night opened again does not put back a player who took themselves off');
select is(tests.place_of('w4', '2'), 'in', 'and Bo moved into the space she left');
select tests.login_as(tests.id('a1'));
insert into public.events (id, season_id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
values (tests.id('w5'), tests.id('s1'), 'Night w5', 'swiss', 'open', now() + interval '30 days', now() + interval '29 days', now() + interval '31 days');
select tests.logout();
select results_eq($$ select user_id from public.event_signups where event_id = tests.id('w5') order by created_at $$,
  $$ values (tests.id('1')), (tests.id('2')) $$, 'a night made open in the season at once does the same');

-- Leaving the season ----------------------------------------------------------------------------------

insert into public.event_signups (event_id, user_id) values (tests.id('w0'), tests.id('2'));
select tests.login_as(tests.id('2'));
select lives_ok($$ delete from public.season_signups where season_id = tests.id('s1') and user_id = tests.id('2') $$, 'Bo leaves the season');
select tests.logout();
select results_eq(
  $$ select e.name from public.event_signups s join public.events e on e.id = s.event_id
      where s.user_id = tests.id('2') and e.season_id = tests.id('s1') $$,
  $$ values ('Night w0') $$,
  'he is off every night of it still to come, and kept on the one under way');
select is(tests.place_of('w2', '1'), 'waiting', 'Ana still waits on w2');
select tests.login_as(tests.id('1'));
select is_empty($$ delete from public.season_signups where user_id = tests.id('2') returning 1 $$, 'nobody leaves a season for anyone else');
select tests.logout();

-- send-emails' side ---------------------------------------------------------------------------------

-- The outbox from here on: only this file's rows, and only some of them.
update public.email_outbox o set skipped_at = now() where public.email_is_queued(o) and o.user_id::text not like '63000000-%';
update public.email_outbox o set skipped_at = now() where public.email_is_queued(o) and o.kind = 'cancelled';
select tests.night('m1', interval '5 days');
select tests.login_as(tests.id('3'));
insert into public.event_signups (event_id, user_id) values (tests.id('m1'), tests.id('3'));
select tests.login_as(tests.id('4'));
update public.profiles set calendar_emails = true where id = tests.id('4');
insert into public.event_signups (event_id, user_id) values (tests.id('m1'), tests.id('4'));
update public.profiles set calendar_emails = false where id = tests.id('4');
select tests.logout();

select tests.login_service_role();
create temporary table claimed on commit drop as select * from public.claim_calendar_emails(10) as c(row);
select tests.logout();
select is((select o.error from public.email_outbox o where o.user_id = tests.id('4') and o.event_id = tests.id('m1')),
  'calendar emails are off', 'an email to a player who turned them off since is skipped');
select results_eq(
  $$ select row ->> 'kind', row #>> '{night,name}', row #>> '{night,place}', row ->> 'email' is not null, row ->> 'link_token' is not null
       from claimed where row #>> '{night,id}' = tests.id('m1')::text $$,
  $$ values ('signup', 'Night m1', 'in', true, true) $$,
  'a confirmation comes with the night as it stands, the player''s place, address and tokens');
select results_eq(
  $$ select jsonb_array_length(row #> '{season,nights}'), row #>> '{season,name}' from claimed where row ->> 'kind' = 'season' and row ->> 'display_name' = 'Ana Season' $$,
  $$ values (3, 'Season 63') $$,
  'the season email comes with every night of it the player is signed up for now');
select ok((select bool_and(attempts = 1 and next_attempt_at > now()) from public.email_outbox where id in (select (row ->> 'id')::bigint from claimed)),
  'a taken email waits before it can be taken again');
select is((select count(*) from public.claim_calendar_emails(10)), 0::bigint, 'so a second run takes none of them');

-- How each went.
select tests.login_service_role();
select public.finish_calendar_email((select (row ->> 'id')::bigint from claimed where row #>> '{night,id}' = tests.id('m1')::text), null);
select tests.logout();
select ok((select sent_at is not null from public.email_outbox where user_id = tests.id('3') and event_id = tests.id('m1')), 'a sent email is marked sent');
create temporary table retried on commit drop as
  select (row ->> 'id')::bigint as id from claimed where row ->> 'kind' = 'season' limit 1;
select public.finish_calendar_email((select id from retried), 'Resend answered 503', true);
select ok((select error = 'Resend answered 503' and next_attempt_at between now() + interval '4 minutes' and now() + interval '6 minutes' and failed_at is null
             from public.email_outbox where id = (select id from retried)),
  'a failure is tried again in five minutes');
update public.email_outbox set attempts = 2 where id = (select id from retried);
select public.finish_calendar_email((select id from retried), 'Resend answered 503', true);
select ok((select next_attempt_at between now() + interval '9 minutes' and now() + interval '11 minutes' from public.email_outbox where id = (select id from retried)),
  'then ten');
update public.email_outbox set attempts = 5 where id = (select id from retried);
select public.finish_calendar_email((select id from retried), 'Resend answered 503', true);
select ok((select failed_at is not null from public.email_outbox where id = (select id from retried)), 'and is given up after the fifth');
update public.email_outbox set failed_at = null, attempts = 1 where id = (select id from retried);
select public.finish_calendar_email((select id from retried), 'Resend answered 422: invalid address', false);
select ok((select failed_at is not null from public.email_outbox where id = (select id from retried)), 'a refusal that would not change is given up at once');

-- Skipped before they go.
select tests.night('m2', interval '6 days');
select tests.login_as(tests.id('3'));
insert into public.event_signups (event_id, user_id) values (tests.id('m2'), tests.id('3'));
delete from public.event_signups where event_id = tests.id('m2') and user_id = tests.id('3');
select tests.logout();
select tests.night('m3', interval '6 days');
insert into public.event_signups (event_id, user_id) values (tests.id('m3'), tests.id('3'));
insert into public.email_outbox (user_id, kind, event_id, payload)
select tests.id('3'), 'moved', tests.id('m3'),
       jsonb_build_object('was', jsonb_build_object('starts_at', starts_at, 'location', location, 'address', address))
  from public.events where id = tests.id('m3');
select is((select count(*) from public.claim_calendar_emails(10)), 0::bigint, 'nothing left to send');
select results_eq(
  $$ select event_id, error from public.email_outbox where event_id in (tests.id('m2'), tests.id('m3')) order by event_id $$,
  $$ values (tests.id('m2'), 'no longer signed up'), (tests.id('m3'), 'the night is back where it was') $$,
  'a confirmation for a sign-up taken back, and a move back to where the night was, are skipped');

-- The limits: 20 a run, 60 in any 24 hours.
select is((select per_day from public.calendar_email_limits()), 60, 'sixty calendar emails a day, leaving the rest of Resend''s 100 for signing in');
insert into public.email_outbox (user_id, kind, event_id) select tests.id('3'), 'signup', tests.id('m1') from generate_series(1, 25);
select is((select count(*) from public.claim_calendar_emails(50)), 20::bigint, 'one run takes twenty at most');
-- Fifty-five sent in the last 24 hours (yesterday's don't count), and ten waiting: five go.
update public.email_outbox o set skipped_at = now() where public.email_is_queued(o);
insert into public.email_outbox (user_id, kind, event_id, sent_at)
select tests.id('3'), 'signup', tests.id('m1'), now() - interval '1 hour'
  from generate_series(1, 55 - (select count(*)::integer from public.email_outbox where sent_at > now() - interval '24 hours'));
insert into public.email_outbox (user_id, kind, event_id, sent_at)
select tests.id('3'), 'signup', tests.id('m1'), now() - interval '25 hours' from generate_series(1, 30);
insert into public.email_outbox (user_id, kind, event_id) select tests.id('3'), 'signup', tests.id('m1') from generate_series(1, 10);
create temporary table last_run on commit drop as select * from public.claim_calendar_emails(50) as c(row);
select is((select count(*) from last_run), 5::bigint, 'and no more than is left of the sixty sent in the last 24 hours');
select public.finish_calendar_email((row ->> 'id')::bigint) from last_run;
select is((select count(*) from public.claim_calendar_emails(50)), 0::bigint, 'once they are sent, none, until the day''s first have aged out');

-- The feed and a night's .ics ------------------------------------------------------------------------

select results_eq(
  $$ select n ->> 'name' from jsonb_array_elements(public.calendar_feed((select feed_token from public.calendar_tokens where user_id = tests.id('1'))) -> 'nights') n $$,
  $$ values ('Night w1 renamed'), ('Night w5') $$,
  'Ana''s feed has the nights she holds a space on, not the one she waits on');
select is(public.calendar_feed('not-a-token'), null, 'an unknown token opens no feed');
select is(public.calendar_night_for_token((select link_token from public.calendar_tokens where user_id = tests.id('1')), tests.id('n1')) ->> 'status',
  'cancelled', 'an email''s link opens a night''s file, a cancelled one too');
select is(public.calendar_night_for_token((select link_token from public.calendar_tokens where user_id = tests.id('1')), tests.id('w4')) ->> 'calendar_sequence',
  '2', 'with its version');
select tests.night('d1', interval '9 days', null, 'draft');
select is(public.calendar_night_for_token((select link_token from public.calendar_tokens where user_id = tests.id('1')), tests.id('d1')), null, 'never a draft');
select is(public.calendar_night_for_token('not-a-token', tests.id('w1')), null, 'nor for an unknown token');

-- The unsubscribe link ---------------------------------------------------------------------------------

select is(public.unsubscribe_calendar_emails((select link_token from public.calendar_tokens where user_id = tests.id('2'))), true, 'Bo''s link is his');
select is((select calendar_emails from public.profiles where id = tests.id('2')), false, 'and turns his calendar emails off');
select is(public.unsubscribe_calendar_emails((select link_token from public.calendar_tokens where user_id = tests.id('2'))), true, 'twice is fine');
select is(public.unsubscribe_calendar_emails('not-a-token'), false, 'an unknown token turns nothing off');
select is(public.unsubscribe_calendar_emails((select feed_token from public.calendar_tokens where user_id = tests.id('1'))), false, 'nor does a feed token');

-- What is due, for the functions that send ------------------------------------------------------------

update public.email_outbox o set skipped_at = now() where public.email_is_queued(o);
select is(public.calendar_emails_due(), 0, 'with nothing queued, nothing is due');
insert into public.email_outbox (user_id, kind, event_id) values (tests.id('3'), 'signup', tests.id('m1'));
select is(public.calendar_emails_due(), 1, 'a queued email is due at once');
update public.email_outbox o set next_attempt_at = now() + interval '5 minutes' where public.email_is_queued(o);
select is(public.calendar_emails_due(), 0, 'and one waiting after a failure is not due until its time');
select is_empty($$ select 1 from cron.job where jobname = 'send-calendar-emails' $$, 'no job sends them');

-- Removing a player takes their season sign-up, tokens and emails with them -------------------------------

select public.remove_player(tests.id('1'), 'Ana Season', tests.id('a2'));
select is((select count(*) from public.season_signups where user_id = tests.id('1')), 0::bigint, 'a removed player''s season sign-up goes');
select is((select count(*) from public.calendar_tokens where user_id = tests.id('1')), 0::bigint, 'and their tokens');
select is((select count(*) from public.email_outbox where user_id = tests.id('1')), 0::bigint, 'and their emails');

select * from finish();
rollback;
