-- A role, a ban and a concern are written through the people function.
--
-- The four writes for the function: set_organizer_as(), ban_player_as(), lift_ban_as() and
-- raise_concern_as(), each the service role's alone, each written as the person so the policies
-- and triggers decide as they did (an admin changes a role and bans, an organizer cannot; an
-- organizer raises a concern, a player cannot; who did it is the database's to write). And the
-- browser's own write to roles, player_bans and player_concerns is refused, an admin's too.
--
-- Every player here is this file's own.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_suffix text)
returns uuid language sql immutable as $$ select ('87000000-0000-4000-8000-' || lpad(encode(convert_to(p_suffix, 'UTF8'), 'hex'), 12, '0'))::uuid $$;

select tests.create_user(tests.id('1'), 'Ana Player');
select tests.create_user(tests.id('2'), 'Bo Player');
select tests.create_user(tests.id('o1'), 'Olu Organizer', 'organizer');
select tests.create_user(tests.id('a1'), 'Mo Admin', 'admin');
select tests.create_user(tests.id('a2'), 'Ada Admin', 'admin');
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '87000000-%';

-- Who calls what -------------------------------------------------------------------------------------------

select ok(
  not has_function_privilege('authenticated', 'public.set_organizer_as(uuid, uuid, boolean)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.ban_player_as(uuid, uuid, text, text, timestamptz)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.lift_ban_as(uuid, uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.raise_concern_as(uuid, uuid, text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.set_organizer_as(uuid, uuid, boolean)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.ban_player_as(uuid, uuid, text, text, timestamptz)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.lift_ban_as(uuid, uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.raise_concern_as(uuid, uuid, text)', 'EXECUTE'),
  'no API role writes as someone else');
select ok(
  has_function_privilege('service_role', 'public.set_organizer_as(uuid, uuid, boolean)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.ban_player_as(uuid, uuid, text, text, timestamptz)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.lift_ban_as(uuid, uuid)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.raise_concern_as(uuid, uuid, text)', 'EXECUTE'),
  'the service role does, for the people function');
select has_trigger('public', 'roles', 'roles_a_write_through_the_functions', 'roles refuse a write that is not the functions''');
select has_trigger('public', 'player_bans', 'player_bans_a_write_through_the_functions', 'so do bans');
select has_trigger('public', 'player_concerns', 'player_concerns_a_write_through_the_functions', 'and concerns');

-- The browser's own write is refused, an admin's too ---------------------------------------------------------

select tests.login_as_browser(tests.id('a1'));
select throws_ok($$ update public.roles set role = 'organizer' where user_id = tests.id('1') $$,
  '42501', 'This is written through the club''s functions, not directly (roles).', 'an admin''s browser cannot change a role');
select throws_ok($$ insert into public.player_bans (player_id, reason) values (tests.id('2'), 'No') $$,
  '42501', 'This is written through the club''s functions, not directly (player_bans).', 'or ban a player');
select throws_ok($$ insert into public.player_concerns (player_id, note) values (tests.id('2'), 'Loud') $$,
  '42501', 'This is written through the club''s functions, not directly (player_concerns).', 'or raise a concern');
select tests.logout();
select is((select role::text from public.roles where user_id = tests.id('1')), 'player', 'the role is as it was');
select is((select count(*) from public.player_bans where player_id = tests.id('2')), 0::bigint, 'and nobody is banned');

-- A role -----------------------------------------------------------------------------------------------------

select is(public.set_organizer_as(tests.id('a1'), tests.id('1'), true), '{"changed": true}'::jsonb, 'an admin makes Ana an organizer');
select results_eq(
  $$ select role::text, granted_by from public.roles where user_id = tests.id('1') $$,
  $$ values ('organizer', tests.id('a1')) $$,
  'she is one, and the row says who made her so');
select is(public.set_organizer_as(tests.id('a1'), tests.id('1'), true), '{"changed": false}'::jsonb, 'a second time changes nothing: she is not a player any more');
select is(public.set_organizer_as(tests.id('a1'), tests.id('a2'), false), '{"changed": false}'::jsonb, 'an admin''s own role is never changed this way');
select is((select role::text from public.roles where user_id = tests.id('a2')), 'admin', 'Ada is still an admin');
select is(public.set_organizer_as(tests.id('o1'), tests.id('2'), true), '{"changed": false}'::jsonb, 'an organizer cannot: the policy gives them no row to change');
select is((select role::text from public.roles where user_id = tests.id('2')), 'player', 'Bo is still a player');
select is(public.set_organizer_as(tests.id('a1'), tests.id('1'), false), '{"changed": true}'::jsonb, 'the admin makes Ana a player again');
select is(
  (select count(*) from public.audit_log where table_name = 'roles' and row_id = tests.id('1')::text and actor_id = tests.id('a1')), 2::bigint,
  'both changes are in the audit log, in the admin''s name');
select throws_ok($$ select public.set_organizer_as(null, tests.id('1'), true) $$, '22023', 'say who the write is for', 'it has to say who it is for');

-- A ban, and lifting it -----------------------------------------------------------------------------------------

select throws_ok($$ select public.ban_player_as(tests.id('o1'), tests.id('2'), 'No', null, null) $$, '42501', null, 'an organizer cannot ban');
select throws_ok($$ select public.ban_player_as(tests.id('1'), tests.id('2'), 'No', null, null) $$, '42501', null, 'nor a player');
select is(public.ban_player_as(tests.id('a1'), tests.id('2'), 'Kept coaching the next board', 'no-outside-help', now() + interval '14 days'),
  '{"changed": true}'::jsonb, 'an admin bans Bo for two weeks');
select results_eq(
  $$ select banned_by, reason, rule, lifted_at is null from public.player_bans where player_id = tests.id('2') $$,
  $$ values (tests.id('a1'), 'Kept coaching the next board', 'no-outside-help', true) $$,
  'the ban says who made it, why, and under which rule');
select throws_ok($$ select public.ban_player_as(tests.id('a1'), tests.id('2'), 'Again', null, null) $$, 'FSB03', null, 'banned already is the database''s refusal, with its code');
select is(
  public.lift_ban_as(tests.id('o1'), (select id from public.player_bans where player_id = tests.id('2'))),
  '{"changed": false}'::jsonb, 'an organizer cannot lift it');
select is(
  public.lift_ban_as(tests.id('a2'), (select id from public.player_bans where player_id = tests.id('2'))),
  '{"changed": true}'::jsonb, 'another admin lifts it');
select results_eq(
  $$ select lifted_by, lifted_at is not null from public.player_bans where player_id = tests.id('2') $$,
  $$ values (tests.id('a2'), true) $$,
  'the ban says who lifted it, and when is the database''s own time');
select is(public.lift_ban_as(tests.id('a1'), tests.id('ffff')), '{"changed": false}'::jsonb, 'a ban that does not exist changes nothing');

-- A concern ---------------------------------------------------------------------------------------------------

select throws_ok($$ select public.raise_concern_as(tests.id('1'), tests.id('2'), 'Loud') $$, '42501', null, 'a player cannot raise a concern');
select is(public.raise_concern_as(tests.id('o1'), tests.id('2'), 'Talked over the next board all evening'), '{"changed": true}'::jsonb, 'an organizer raises one about Bo');
select results_eq(
  $$ select raised_by, note from public.player_concerns where player_id = tests.id('2') $$,
  $$ values (tests.id('o1'), 'Talked over the next board all evening') $$,
  'it says who raised it');

-- Afterwards nobody is signed in ---------------------------------------------------------------------------------

select is(coalesce(current_setting('request.jwt.claims', true), ''), '', 'each write leaves nobody signed in behind it');
select is(coalesce(current_setting('fscc.through_the_functions', true), ''), '', 'and the next write is not the functions'' own');

select * from finish();
rollback;
