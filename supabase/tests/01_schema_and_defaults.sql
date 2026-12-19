-- Schema shape and the deny-by-default posture.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- Every table the app relies on exists.
select has_table('public', t, 'table ' || t || ' exists')
  from unnest(array[
    'profiles', 'roles', 'audit_log', 'seasons', 'events', 'event_signups', 'event_checkins',
    'event_sections', 'event_section_members',
    'rounds', 'games', 'result_submissions', 'result_confirmations', 'result_flags', 'no_show_claims',
    'ratings', 'rating_history', 'ladder_positions', 'season_standings', 'event_results',
    'night_feedback', 'night_feedback_done', 'club_notes', 'club_note_dismissals', 'how_they_heard',
    'bye_requests', 'player_bans', 'player_concerns', 'event_declines',
    'season_signups', 'calendar_tokens', 'email_outbox', 'leagues', 'league_organizers', 'first_checkins',
    'club_settings', 'casual_waits', 'casual_boards_in_use', 'casual_taps'
  ]) as t;

select is(
  (select count(*) from pg_tables where schemaname = 'public'),
  39::bigint,
  'no tables beyond the thirty-nine documented in the README'
);

-- Row-level security is on everywhere.
select is(
  (select count(*)
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
  0::bigint,
  'every public table has row-level security enabled'
);

select is(
  (select count(*)
     from pg_tables t
    where t.schemaname = 'public'
      and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t.tablename)),
  0::bigint,
  'every public table has at least one policy'
);

-- Anonymous visitors can do nothing with any table: players' data is for signed-in members.
select is(
  (select count(*)
     from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'anon'),
  0::bigint,
  'anon holds no privilege of any kind on any table'
);
-- A grant can also name single columns, as night_feedback's does, and those are listed apart.
select is(
  (select count(*)
     from information_schema.column_privileges
    where table_schema = 'public' and grantee = 'anon'),
  0::bigint,
  'or on any column of one'
);
select is(
  (select count(*) from pg_policies where schemaname = 'public' and 'anon' = any(roles)),
  0::bigint,
  'no policy names anon'
);
select is(
  (select count(*) from pg_policies where schemaname = 'public' and 'public' = any(roles)),
  0::bigint,
  'no policy applies to every role, which would include anon'
);

-- A new function is executable by everyone unless that is revoked, so this catches the next one.
select is(
  (select coalesce(string_agg(p.proname, ', ' order by p.proname), '')
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'EXECUTE')),
  'club_identity, keepalive, upcoming_nights',
  'the only functions an anonymous visitor can run are keepalive(), upcoming_nights(), the homepage''s next nights, and club_identity(), the club''s name and clock'
);

-- Derived data and the audit log have no write grants for signed-in users at all,
-- so there is nothing for a policy to even allow.
select is(
  (select count(*)
     from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'authenticated'
      and table_name in ('ratings', 'rating_history', 'ladder_positions', 'season_standings', 'event_results', 'audit_log')
      and privilege_type in ('INSERT', 'UPDATE', 'DELETE')),
  0::bigint,
  'authenticated holds no write privilege on derived tables or the audit log'
);

select is(
  (select count(*)
     from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'authenticated'
      and privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER')),
  0::bigint,
  'authenticated holds no TRUNCATE, REFERENCES or TRIGGER privilege anywhere (TRUNCATE ignores RLS)'
);

-- Privileged functions are not callable over the API.
select ok(not has_function_privilege('anon', 'public.recompute_ratings()', 'EXECUTE'), 'anon cannot execute recompute_ratings()');
select ok(not has_function_privilege('authenticated', 'public.recompute_ratings()', 'EXECUTE'), 'authenticated cannot execute recompute_ratings()');
select ok(not has_function_privilege('authenticated', 'public.finalize_due_results()', 'EXECUTE'), 'authenticated cannot execute finalize_due_results()');
select ok(not has_function_privilege('authenticated', 'public.apply_game_rating(public.games)', 'EXECUTE'), 'authenticated cannot execute apply_game_rating()');
select ok(has_function_privilege('service_role', 'public.recompute_ratings()', 'EXECUTE'), 'service_role can execute recompute_ratings()');
select ok(has_function_privilege('service_role', 'public.finalize_due_results()', 'EXECUTE'), 'service_role can execute finalize_due_results()');
select ok(not has_function_privilege('authenticated', 'public.user_role(uuid)', 'EXECUTE'), 'authenticated cannot execute user_role(), which would answer for any user');
select ok(not has_function_privilege('anon', 'public.user_role(uuid)', 'EXECUTE'), 'anon cannot execute user_role()');

-- The keepalive ping is the one thing that works without signing in.
select tests.login_anon();
select is(public.keepalive(), true, 'an anonymous caller can run keepalive()');
select throws_ok($$ select public.is_admin() $$, '42501', null, 'an anonymous caller cannot run the policy helpers');
select tests.logout();

-- Email never leaves auth.users.
select hasnt_column('public', 'profiles', 'email', 'profiles has no email column');
-- profiles.calendar_emails is a yes or no, whether to send them, and holds no address. The two in
-- club_settings are the club's own: the address people write to and the one its emails come from.
select is(
  (select count(*) from information_schema.columns
    where table_schema = 'public' and column_name ilike '%email%'
      and not (table_name = 'profiles' and column_name = 'calendar_emails' and data_type = 'boolean')
      and not (table_name = 'club_settings' and column_name in ('contact_email', 'sender_email'))),
  0::bigint,
  'no public table has a person''s email in a column'
);

-- A new auth user gets a profile, a player role and a rating automatically.
select tests.create_user('10000000-0000-4000-8000-000000000001', 'Fresh Face');
select is((select display_name from public.profiles where id = '10000000-0000-4000-8000-000000000001'), 'Fresh Face', 'new user gets a profile with their name');
select is((select role from public.roles where user_id = '10000000-0000-4000-8000-000000000001'), 'player'::public.app_role, 'new user starts as a player');
select is((select rating from public.ratings where user_id = '10000000-0000-4000-8000-000000000001'), 400, 'new user without an external rating starts at 400');
select is((select initial_rating from public.ratings where user_id = '10000000-0000-4000-8000-000000000001'), 400, 'and that is recorded as their starting point');

select * from finish();
rollback;
