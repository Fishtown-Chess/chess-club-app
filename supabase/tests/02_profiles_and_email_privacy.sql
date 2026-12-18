-- Profiles: public names, private emails, players edit only themselves.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

select tests.create_user('20000000-0000-4000-8000-000000000001', 'Alice');
select tests.create_user('20000000-0000-4000-8000-000000000002', 'Bob');
select tests.create_user('20000000-0000-4000-8000-000000000003', 'Olive Organizer', 'organizer');
-- They have agreed to the rules and terms already: a player's own first save of their profile
-- is refused without it, which 35_players_agree_to_the_rules_and_terms.sql tests.
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '20000000-%';

-- Alice, a player ---------------------------------------------------------------------
select tests.login_as('20000000-0000-4000-8000-000000000001');

select is(
  (select display_name from public.profiles where id = '20000000-0000-4000-8000-000000000002'),
  'Bob',
  'a player can read another player''s display name'
);

select throws_ok(
  $$ select email from auth.users where id = '20000000-0000-4000-8000-000000000002' $$,
  '42501', null,
  'a player cannot read another player''s email from auth.users'
);

select throws_ok(
  $$ select email from auth.users $$,
  '42501', null,
  'a player cannot read auth.users at all'
);

select lives_ok(
  $$ update public.profiles set display_name = 'Alice B.' where id = '20000000-0000-4000-8000-000000000001' $$,
  'a player can update their own profile'
);
select is(
  (select display_name from public.profiles where id = '20000000-0000-4000-8000-000000000001'),
  'Alice B.',
  'the update to her own profile stuck'
);

select lives_ok(
  $$ update public.profiles set external_rating = 1500, external_rating_source = 'lichess_rapid' where id = '20000000-0000-4000-8000-000000000001' $$,
  'a player can set their own external rating'
);

update public.profiles set display_name = 'Hacked' where id = '20000000-0000-4000-8000-000000000002';
select is(
  (select display_name from public.profiles where id = '20000000-0000-4000-8000-000000000002'),
  'Bob',
  'a player updating another player''s profile changes nothing'
);

select throws_ok(
  $$ insert into public.profiles (id, display_name) values ('20000000-0000-4000-8000-000000000099', 'Ghost') $$,
  '42501', null,
  'a player cannot insert a profile for another id'
);

select throws_ok(
  $$ delete from public.profiles where id = '20000000-0000-4000-8000-000000000001' $$,
  '42501', null,
  'a player cannot delete a profile, even their own'
);

select throws_ok(
  $$ update public.profiles set external_rating = 1500, external_rating_source = null where id = '20000000-0000-4000-8000-000000000001' $$,
  '23514', null,
  'an external rating must come with its source'
);

-- Anonymous -------------------------------------------------------------------------------
select tests.login_anon();

select throws_ok(
  $$ select * from public.profiles $$,
  '42501', null,
  'anonymous visitors cannot read profiles (names and ratings are for signed-in members)'
);

select throws_ok(
  $$ select email from auth.users $$,
  '42501', null,
  'anonymous visitors cannot read auth.users'
);

select throws_ok(
  $$ update public.profiles set display_name = 'x' where id = '20000000-0000-4000-8000-000000000002' $$,
  '42501', null,
  'anonymous visitors cannot write profiles'
);

-- Olive, an organizer -------------------------------------------------------------------
select tests.login_as('20000000-0000-4000-8000-000000000003');

select lives_ok(
  $$ update public.profiles set display_name = 'Robert' where id = '20000000-0000-4000-8000-000000000002' $$,
  'an organizer can update another player''s profile'
);
select is(
  (select display_name from public.profiles where id = '20000000-0000-4000-8000-000000000002'),
  'Robert',
  'the organizer''s correction stuck'
);

select throws_ok(
  $$ select email from auth.users $$,
  '42501', null,
  'an organizer cannot read emails from auth.users either'
);

-- Audit trail -----------------------------------------------------------------------------
select tests.logout();

select is(
  (select count(*) from public.audit_log where table_name = 'profiles' and actor_id = '20000000-0000-4000-8000-000000000001'),
  0::bigint,
  'a player editing their own profile is not audited'
);

select is(
  (select count(*) from public.audit_log
    where table_name = 'profiles' and actor_id = '20000000-0000-4000-8000-000000000003'
      and row_id = '20000000-0000-4000-8000-000000000002'
      and old_value ->> 'display_name' = 'Bob' and new_value ->> 'display_name' = 'Robert'),
  1::bigint,
  'the organizer''s profile edit is audited with before and after values'
);

select * from finish();
rollback;
