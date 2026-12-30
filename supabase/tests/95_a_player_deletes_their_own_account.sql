-- A player deletes their own account: who may ask and what asking is refused
-- for (a wrong name, an organizer or an admin, a banned player, a player in a meetup that is still
-- open); what asking takes back; who reads account_removals, and that nobody writes it through the
-- API; what a marked account reads and what is refused for it during the 30 days; keeping the
-- account; a ban or a role cancelling the removal; remove_player() for the player themselves only
-- once it is due and never through the API; and the daily job, which removes what is due, leaves an
-- account it is refused whole with the refusal on its row, and removes it on a later day.
--
-- Every player here is this file's own.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_suffix text)
returns uuid language sql immutable as $$ select ('94000000-0000-4000-8000-' || lpad(encode(convert_to(p_suffix, 'UTF8'), 'hex'), 12, '0'))::uuid $$;
-- The rows of account_removals the caller can see, counted as the caller.
create or replace function tests.removals_seen() returns integer language sql as $$
  select count(*)::integer from public.account_removals where user_id::text like '94000000-%';
$$;
-- A player's row, read as the database owner, whoever is signed in.
create or replace function tests.removal_of(p_player uuid) returns public.account_removals
language sql security definer set search_path = '' as $$
  select r from public.account_removals r where r.user_id = p_player;
$$;
-- Thirty-one days go by for one account.
create or replace function tests.a_month_passes(p_player uuid) returns void
language sql security definer set search_path = '' as $$
  update public.account_removals
     set asked_at = asked_at - interval '31 days', remove_after = remove_after - interval '31 days'
   where user_id = p_player;
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- Ana leaves. Bo plays beside her. Cy is banned, Di is at tonight's meetup, Eve is paired in it,
-- Fay is made an organizer, Gus waits for Ana's space. Olu organizes and Mo is the admin.
select tests.create_user(tests.id('1'), 'Ana Able');
select tests.create_user(tests.id('2'), 'Bo Baker');
select tests.create_user(tests.id('3'), 'Cy Cole');
select tests.create_user(tests.id('4'), 'Di Dunn');
select tests.create_user(tests.id('5'), 'Eve Eads');
select tests.create_user(tests.id('6'), 'Fay Finn');
select tests.create_user(tests.id('7'), 'Gus Gray');
select tests.create_user(tests.id('o1'), 'Olu Organizer', 'organizer');
select tests.create_user(tests.id('a1'), 'Mo Admin', 'admin');
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now(), confirmed_at = now()
 where id::text like '94000000-%';

-- A season that is on, with last week's closed meetup and one in three weeks; tonight, with check-in
-- open; next week, with one space; and a draft.
insert into public.seasons (id, name, starts_on, ends_on) values
  (tests.id('c1'), 'The season', (now() - interval '30 days')::date, (now() + interval '60 days')::date);
insert into public.events (id, season_id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, spaces) values
  (tests.id('e1'), tests.id('c1'), 'Last week', 'swiss', 'closed', now() - interval '7 days', now() - interval '7 days 1 hour', now() - interval '7 days', null),
  (tests.id('e2'), null, 'Tonight', 'swiss', 'open', now() - interval '30 minutes', now() - interval '1 hour', now() + interval '1 hour', null),
  (tests.id('e3'), null, 'Next week', 'swiss', 'open', now() + interval '7 days', now() + interval '7 days', now() + interval '7 days 2 hours', 1),
  (tests.id('e4'), null, 'A draft', 'swiss', 'draft', now() + interval '14 days', now() + interval '14 days', now() + interval '14 days 2 hours', null),
  (tests.id('e5'), tests.id('c1'), 'In three weeks', 'swiss', 'open', now() + interval '21 days', now() + interval '21 days', now() + interval '21 days 2 hours', null);
insert into public.event_signups (event_id, user_id) values
  (tests.id('e1'), tests.id('1')), (tests.id('e1'), tests.id('2')), (tests.id('e1'), tests.id('5'));
insert into public.event_checkins (event_id, user_id) values
  (tests.id('e1'), tests.id('1')), (tests.id('e1'), tests.id('2')), (tests.id('e1'), tests.id('5')),
  (tests.id('e2'), tests.id('4'));
insert into public.rounds (id, event_id, number, status) values (tests.id('r1'), tests.id('e1'), 1, 'complete');
insert into public.games (id, round_id, board, white_id, black_id, result, result_status) values
  (tests.id('g1'), tests.id('r1'), 1, tests.id('1'), tests.id('2'), '1-0', 'final'),
  (tests.id('g2'), tests.id('r1'), 2, tests.id('5'), null, '1-0', 'final');
-- Ana is coming next week, has the one space, and Gus waits behind her; she is on the draft, and
-- signed up for the season, which signed her up for its meetup in three weeks.
insert into public.event_signups (event_id, user_id) values (tests.id('e3'), tests.id('1'));
insert into public.event_signups (event_id, user_id) values (tests.id('e3'), tests.id('7'));
insert into public.event_signups (event_id, user_id) values (tests.id('e4'), tests.id('1'));
insert into public.season_signups (season_id, user_id) values (tests.id('c1'), tests.id('1'));
select is((select place::text from public.event_signups where event_id = tests.id('e3') and user_id = tests.id('7')), 'waiting',
  'before: Gus waits for a space next week');
select is((select count(*)::integer from public.event_signups where user_id = tests.id('1')), 4,
  'before: Ana is signed up for last week, next week, the draft and the season''s next meetup');
-- Cy is banned.
insert into public.player_bans (player_id, banned_by, reason) values (tests.id('3'), tests.id('a1'), 'Rude');

-- Who calls what, and who reads the table --------------------------------------------------------------------

select ok(
  not has_function_privilege('authenticated', 'public.ask_to_remove_account_as(uuid, text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.keep_account_as(uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.remove_accounts_due()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.removal_asked(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.ask_to_remove_account_as(uuid, text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.keep_account_as(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.remove_accounts_due()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.removal_asked(uuid)', 'EXECUTE'),
  'no API role asks, keeps or runs the job');
select ok(
  has_function_privilege('service_role', 'public.ask_to_remove_account_as(uuid, text)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.keep_account_as(uuid)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.remove_accounts_due()', 'EXECUTE'),
  'the service role does, for the account function');
select is(
  (select coalesce(string_agg(grantee || ':' || privilege_type, ', ' order by grantee, privilege_type), 'none')
     from information_schema.role_table_grants
    where table_schema = 'public' and table_name = 'account_removals' and grantee in ('anon', 'authenticated')),
  'authenticated:SELECT',
  'a signed-in member may only read account_removals, and a visitor nothing');
select is((select count(*)::integer from cron.job where jobname = 'remove-accounts-due' and schedule = '23 8 * * *'), 1,
  'the job runs once a day');

-- Asking is refused ------------------------------------------------------------------------------------------

select tests.login_service_role();
select throws_ok($$ select public.ask_to_remove_account_as(tests.id('1'), 'Ana') $$, '22023', 'the name does not match the account',
  'a name that is not theirs is refused');
select throws_ok($$ select public.ask_to_remove_account_as(tests.id('1'), null) $$, '22023', 'the name does not match the account',
  'and so is no name');
select throws_ok($$ select public.ask_to_remove_account_as(null, 'Ana Able') $$, '22023', 'say whose account it is',
  'nobody asks for nobody');
select throws_ok($$ select public.ask_to_remove_account_as(tests.id('o1'), 'Olu Organizer') $$, 'FSA01', null,
  'an organizer cannot delete their own account');
select throws_ok($$ select public.ask_to_remove_account_as(tests.id('a1'), 'Mo Admin') $$, 'FSA01', null,
  'nor an admin');
select throws_ok($$ select public.ask_to_remove_account_as(tests.id('3'), 'Cy Cole') $$, 'FSA02', null,
  'a banned player cannot delete their way out of a ban');
select throws_ok($$ select public.ask_to_remove_account_as(tests.id('4'), 'Di Dunn') $$, 'FSC05', null,
  'a player checked in to a meetup that is still open is refused until it closes');
select throws_ok($$ select public.ask_to_remove_account_as(gen_random_uuid(), 'Nobody') $$, 'P0002', null,
  'an account that is not there is not marked');
select tests.logout();
select is((select count(*)::integer from public.account_removals where user_id::text like '94000000-%'), 0, 'none of those marked anyone');
select is((select count(*)::integer from public.event_signups where user_id = tests.id('1')), 4, 'and Ana''s sign-ups are as they were');

-- Asking ---------------------------------------------------------------------------------------------------

select tests.login_service_role();
select is((public.ask_to_remove_account_as(tests.id('1'), ' Ana Able '))->>'changed', 'true', 'Ana asks, typing her name');
select tests.logout();
select ok((tests.removal_of(tests.id('1'))).remove_after between now() + interval '29 days 23 hours' and now() + interval '30 days 1 hour',
  'her account is marked for removal in 30 days');
select is((select array_agg(e.name order by e.name) from public.event_signups s join public.events e on e.id = s.event_id where s.user_id = tests.id('1')),
  array['Last week'], 'her sign-ups for meetups to come are taken back, the draft''s and the season''s too; last week''s is history');
select is((select count(*)::integer from public.season_signups where user_id = tests.id('1')), 0, 'she is off the season');
select is((select place::text from public.event_signups where event_id = tests.id('e3') and user_id = tests.id('7')), 'in',
  'and Gus has her space next week');
select is((select count(*)::integer from public.event_checkins where user_id = tests.id('1')), 1, 'her check-in last week stays');
select is((select count(*)::integer from auth.users where id = tests.id('1')), 1, 'the account is still there');
select is((select count(*)::integer from public.audit_log where actor_id = tests.id('1') or row_id like '%' || tests.id('1')::text || '%'), 0,
  'nothing of it is in the audit log: it was her own doing');

select tests.login_service_role();
select is(public.ask_to_remove_account_as(tests.id('1'), 'whoever'),
  jsonb_build_object('changed', false, 'removeAfter', (tests.removal_of(tests.id('1'))).remove_after),
  'asking again changes nothing and answers the date there was');
select tests.logout();

-- Who reads account_removals -----------------------------------------------------------------------------------

select tests.login_as(tests.id('1'));
select is(tests.removals_seen(), 1, 'Ana reads her own row');
select throws_ok($$ delete from public.account_removals where user_id = tests.id('1') $$, '42501', null,
  'and cannot delete it herself: keeping the account goes through the function');
select throws_ok($$ update public.account_removals set remove_after = now() where user_id = tests.id('1') $$, '42501', null,
  'or bring the day forward');
select tests.login_as(tests.id('2'));
select is(tests.removals_seen(), 0, 'another player reads nothing');
select throws_ok($$ insert into public.account_removals (user_id) values (tests.id('2')) $$, '42501', null,
  'and cannot mark an account, their own included');
select tests.login_as(tests.id('o1'));
select is(tests.removals_seen(), 0, 'an organizer reads nothing');
select tests.login_as(tests.id('a1'));
select is(tests.removals_seen(), 1, 'an admin reads every row');
select throws_ok($$ delete from public.account_removals where user_id = tests.id('1') $$, '42501', null, 'and writes none');
select tests.login_anon();
select throws_ok($$ select count(*) from public.account_removals $$, '42501', null, 'a visitor cannot read the table');
select tests.logout();

-- A marked account, for the 30 days --------------------------------------------------------------------------

select tests.login_as(tests.id('1'));
select is(public.sees_members(), false, 'Ana no longer reads other members'' data');
select is((select count(*)::integer from public.profiles where id::text like '94000000-%'), 1, 'she reads her own profile and nobody else''s');
select is((select count(*)::integer from public.event_signups where event_id = tests.id('e3')), 0, 'not who is coming next week');
select is((select count(*)::integer from public.events where id = tests.id('e3')), 1, 'the meetups themselves, as a new account does');
select throws_ok($$ insert into public.event_signups (event_id, user_id) values (tests.id('e3'), tests.id('1')) $$, 'FSA03', null,
  'she cannot say she is coming');
select throws_ok($$ insert into public.event_checkins (event_id, user_id) values (tests.id('e2'), tests.id('1')) $$, 'FSA03', null,
  'or check in');
select throws_ok($$ insert into public.season_signups (season_id, user_id) values (tests.id('c1'), tests.id('1')) $$, 'FSA03', null,
  'or sign up for the season');
select throws_ok($$ select public.remove_player(tests.id('1'), 'Ana Able', tests.id('1')) $$, '42501', 'only an admin can remove a player',
  'and she cannot run the removal herself to skip the 30 days');
select tests.login_as(tests.id('o1'));
select throws_ok($$ insert into public.event_checkins (event_id, user_id) values (tests.id('e2'), tests.id('1')) $$, 'FSA03', null,
  'an organizer cannot check her in either: she keeps the account first');
select throws_ok($$ insert into public.event_signups (event_id, user_id) values (tests.id('e3'), tests.id('1')) $$, 'FSA03', null,
  'or sign her up');
select tests.logout();
-- A meetup added to a season: its season sign-ups become sign-ups. Ana left the season when she
-- asked, so put an old row back as it would be for a season that was over then, and see the meetup made.
alter table public.season_signups disable trigger season_signups_not_while_leaving;
insert into public.season_signups (season_id, user_id) values (tests.id('c1'), tests.id('1')), (tests.id('c1'), tests.id('2'));
alter table public.season_signups enable trigger season_signups_not_while_leaving;
select lives_ok($$ insert into public.events (id, season_id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
  values (tests.id('e6'), tests.id('c1'), 'In four weeks', 'swiss', 'open', now() + interval '28 days', now() + interval '28 days', now() + interval '28 days 2 hours') $$,
  'a meetup added to a season she once signed up for is still made');
select is((select array_agg(user_id order by user_id) from public.event_signups where event_id = tests.id('e6')), array[tests.id('2')],
  'with Bo signed up for it and Ana left out');
delete from public.season_signups where season_id = tests.id('c1') and user_id = tests.id('1');

-- The removal is the player's own only once it is due ------------------------------------------------------------

select tests.login_service_role();
select throws_ok($$ select public.remove_player(tests.id('1'), 'Ana Able', tests.id('1')) $$, 'FSA04', null,
  'the removal does not run for the player before the 30 days are up');
select throws_ok($$ select public.remove_player(tests.id('2'), 'Bo Baker', tests.id('2')) $$, '42501', 'the player has not asked for their account to be removed',
  'or for a player who never asked');
select is(public.remove_accounts_due(), '{"removed": 0, "refused": 0}'::jsonb, 'the job leaves an account that is not due');
select tests.logout();
select is((select count(*)::integer from public.profiles where id = tests.id('1') and removed_at is null), 1, 'Ana is still Ana');

-- Keeping the account ------------------------------------------------------------------------------------------

select tests.login_service_role();
select is(public.keep_account_as(tests.id('1')), '{"changed": true}'::jsonb, 'Ana keeps her account');
select is(public.keep_account_as(tests.id('1')), '{"changed": false}'::jsonb, 'a second tap finds nothing to keep');
select tests.login_as(tests.id('1'));
select is(tests.removals_seen(), 0, 'she is no longer marked');
select is(public.sees_members(), true, 'she reads other members again');
select lives_ok($$ insert into public.event_signups (event_id, user_id) values (tests.id('e3'), tests.id('1')) $$,
  'and can say she is coming again');
select tests.logout();
select is((select place::text from public.event_signups where event_id = tests.id('e3') and user_id = tests.id('1')), 'waiting',
  'the space she gave up is Gus''s now: she waits behind him');

-- A ban or a role cancels the removal ----------------------------------------------------------------------------

select tests.login_service_role();
select is((public.ask_to_remove_account_as(tests.id('2'), 'Bo Baker'))->>'changed', 'true', 'Bo asks');
select is((public.ask_to_remove_account_as(tests.id('6'), 'Fay Finn'))->>'changed', 'true', 'Fay asks');
select is((public.ban_player_as(tests.id('a1'), tests.id('2'), 'Abuse at the board', null, null))->>'changed', 'true', 'Mo bans Bo during his 30 days');
select is((public.set_organizer_as(tests.id('a1'), tests.id('6'), true))->>'changed', 'true', 'and makes Fay an organizer during hers');
select tests.logout();
select is((select count(*)::integer from public.account_removals where user_id in (tests.id('2'), tests.id('6'))), 0,
  'neither account is marked for removal any more');
select is(public.ban_in_force(tests.id('2')), true, 'the ban is on an account that stays');

-- The daily job ---------------------------------------------------------------------------------------------------

-- Ana and Eve ask, and 31 days go by. Eve was paired into tonight's meetup meanwhile, which is still open.
select tests.login_service_role();
select is((public.ask_to_remove_account_as(tests.id('1'), 'Ana Able'))->>'changed', 'true', 'Ana asks again');
select is((public.ask_to_remove_account_as(tests.id('5'), 'Eve Eads'))->>'changed', 'true', 'Eve asks');
select is((public.ask_to_remove_account_as(tests.id('7'), 'Gus Gray'))->>'changed', 'true', 'Gus asks today');
select tests.logout();
select tests.a_month_passes(tests.id('1'));
select tests.a_month_passes(tests.id('5'));
insert into public.rounds (id, event_id, number, status) values (tests.id('r2'), tests.id('e2'), 1, 'pending');
insert into public.games (id, round_id, board, white_id, black_id) values (tests.id('g3'), tests.id('r2'), 1, tests.id('5'), tests.id('4'));
create temp table eve_before as
  select (select count(*) from public.games where tests.id('5') in (white_id, black_id)) as games,
         (select count(*) from public.event_checkins where user_id = tests.id('5')) as checkins,
         (select count(*) from public.rating_history where user_id = tests.id('5')) as history,
         (select count(*) from public.profiles where removed_at is not null) as placeholders;

select tests.login_service_role();
select is(public.remove_accounts_due(), '{"removed": 1, "refused": 1}'::jsonb, 'the job removes Ana and is refused for Eve');
select tests.logout();

-- Ana is gone, as an admin's removal would leave her.
select is((select count(*)::integer from auth.users where id = tests.id('1')), 0, 'Ana''s account and email are gone');
select is((select count(*)::integer from public.profiles where id = tests.id('1')), 0, 'and her profile');
select is((select count(*)::integer from public.account_removals where user_id = tests.id('1')), 0, 'and her row here');
select is(
  (select p.display_name ~ '^Former player [0-9]+$' and p.removed_at is not null
     from public.games g join public.profiles p on p.id = g.white_id where g.id = tests.id('g1')),
  true, 'her game with Bo stays, under a placeholder');
select is((select black_id from public.games where id = tests.id('g1')), tests.id('2'), 'with Bo on the other side as before');
select is(
  (select jsonb_build_object('role', a.actor_role, 'own', a.new_value -> 'by_the_player', 'by_the_placeholder', a.actor_id::text = a.new_value ->> 'placeholder',
                             'name', a.new_value ->> 'display_name' ~ '^Former player [0-9]+$')
     from public.audit_log a
    where a.table_name = 'profiles' and a.action = 'DELETE' and a.new_value ->> 'account_removed' = 'true'
    order by a.id desc limit 1),
  '{"role": "player", "own": true, "by_the_placeholder": true, "name": true}'::jsonb,
  'the audit log says the former player removed their own account, and names nobody');
select is((select count(*)::integer from public.audit_log where actor_id = tests.id('1') or row_id like '%' || tests.id('1')::text || '%'
             or old_value::text like '%' || tests.id('1')::text || '%' or new_value::text like '%' || tests.id('1')::text || '%'), 0,
  'her id is nowhere in the audit log');

-- Eve is whole, and the refusal is written down.
select is((select count(*)::integer from auth.users where id = tests.id('5')), 1, 'Eve''s account is still there');
select is(
  (select row((select count(*) from public.games where tests.id('5') in (white_id, black_id)),
              (select count(*) from public.event_checkins where user_id = tests.id('5')),
              (select count(*) from public.rating_history where user_id = tests.id('5')),
              (select count(*) from public.profiles where removed_at is not null) - 1)::text),
  (select row(games, checkins, history, placeholders)::text from eve_before),
  'nothing of hers moved: her games, check-ins and rating history are hers, and the one new placeholder is Ana''s');
select is((select display_name from public.profiles where id = tests.id('5')), 'Eve Eads', 'her name is hers');
select is(
  (select row(r.tries, r.last_refusal, r.last_refusal_message, r.last_tried_at is not null)::text from public.account_removals r where r.user_id = tests.id('5')),
  row(1, 'FSC05', 'the player is in a night that is still open', true)::text,
  'her row says the job tried once and why it was refused');
select tests.login_as(tests.id('a1'));
select is((select last_refusal from public.account_removals where user_id = tests.id('5')), 'FSC05', 'which an admin can read');
select tests.logout();
select is((select tries from public.account_removals where user_id = tests.id('7')), 0, 'Gus, who asked today, was not tried');

-- The next day it is tried again, and refused again; once the meetup is over, it goes through.
select tests.login_service_role();
select is(public.remove_accounts_due(), '{"removed": 0, "refused": 1}'::jsonb, 'the next day Eve is tried again');
select tests.logout();
select is((select tries from public.account_removals where user_id = tests.id('5')), 2, 'and the row counts it');
delete from public.games where id = tests.id('g3');
select tests.login_service_role();
select is(public.remove_accounts_due(), '{"removed": 1, "refused": 0}'::jsonb, 'with the meetup behind her, Eve is removed');
select tests.logout();
select is((select count(*)::integer from auth.users where id = tests.id('5')), 0, 'her account is gone');
select is((select count(*)::integer from public.account_removals where user_id::text like '94000000-%'), 1, 'and only Gus is still waiting out his 30 days');

-- An admin can still remove a marked account by hand, without waiting.
select tests.login_as(tests.id('a1'));
select lives_ok($$ select public.remove_player(tests.id('7'), 'Gus Gray') $$, 'an admin removes Gus by hand before his 30 days are up');
select tests.logout();
select is((select count(*)::integer from public.account_removals where user_id::text like '94000000-%'), 0, 'and his row goes with the account');

select * from finish();
rollback;
