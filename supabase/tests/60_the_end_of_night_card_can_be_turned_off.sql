-- A player turns the end-of-night card off.
--
-- The switch is on for every account until the player turns it off. Only the player turns it on
-- or off; an organizer's other edits to the profile still go through and are audited, with the
-- switch as it stood. Every signed-in member reads it, as they read whether a rating is hidden;
-- an anonymous visitor reads nothing. Every count is scoped to this file's own players.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- Ana turns her card off. Bo is another player; Olu organizes; Mo is an admin.
select tests.create_user('56000000-0000-4000-8000-000000000001', 'Ana Quiet');
select tests.create_user('56000000-0000-4000-8000-000000000002', 'Bo');
select tests.create_user('56000000-0000-4000-8000-000000000011', 'Olu', 'organizer');
select tests.create_user('56000000-0000-4000-8000-000000000021', 'Mo', 'admin');
-- They have agreed to the rules and terms already: a player's own first save of their profile
-- is refused without it, which 35_players_agree_to_the_rules_and_terms.sql tests.
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '56000000-%';

-- The column ----------------------------------------------------------------------------------

select col_not_null('public', 'profiles', 'end_of_night_card', 'profiles.end_of_night_card is never null');
select col_default_is('public', 'profiles', 'end_of_night_card', 'true', 'the card shows unless the player turns it off');
select is(
  (select end_of_night_card from public.profiles where id = '56000000-0000-4000-8000-000000000001'),
  true, 'a new account''s card is on');
select ok(has_column_privilege('authenticated', 'public.profiles', 'end_of_night_card', 'select'), 'a member reads the switch');
select ok(not has_column_privilege('anon', 'public.profiles', 'end_of_night_card', 'select'), 'an anonymous visitor cannot');
select ok(has_column_privilege('authenticated', 'public.profiles', 'end_of_night_card', 'update'), 'a player can save it');

-- Only the player sets it --------------------------------------------------------------------

select tests.login_as('56000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ update public.profiles set end_of_night_card = false where id = '56000000-0000-4000-8000-000000000001' $$,
  'Ana turns her own card off');
select results_eq(
  $$ select end_of_night_card from public.profiles where id = '56000000-0000-4000-8000-000000000001' $$,
  $$ values (false) $$,
  'Ana reads her own switch, off');
select tests.logout();
select is(
  (select end_of_night_card from public.profiles where id = '56000000-0000-4000-8000-000000000001'),
  false, 'Ana''s card is off');
select is(
  (select count(*)::int from public.audit_log where table_name = 'profiles' and row_id = '56000000-0000-4000-8000-000000000001'),
  0, 'a player''s own switch is not audited, as a player''s own edits never are');

select tests.login_as('56000000-0000-4000-8000-000000000002');
select is_empty(
  $$ update public.profiles set end_of_night_card = true where id = '56000000-0000-4000-8000-000000000001' returning id $$,
  'Bo cannot turn Ana''s card back on: the policy gives him no row');
select results_eq(
  $$ select display_name, end_of_night_card from public.profiles where id = '56000000-0000-4000-8000-000000000001' $$,
  $$ values ('Ana Quiet'::text, false) $$,
  'Bo reads Ana''s name and that her card is off');

select tests.login_as('56000000-0000-4000-8000-000000000011');
select throws_ok(
  $$ update public.profiles set end_of_night_card = true where id = '56000000-0000-4000-8000-000000000001' $$,
  '42501', 'only the player can turn their end-of-night card on or off', 'an organizer cannot turn Ana''s card back on');
select throws_ok(
  $$ update public.profiles set end_of_night_card = false where id = '56000000-0000-4000-8000-000000000002' $$,
  '42501', 'only the player can turn their end-of-night card on or off', 'nor turn Bo''s off');
select lives_ok(
  $$ update public.profiles set display_name = 'Ana Q' where id = '56000000-0000-4000-8000-000000000001' $$,
  'an organizer can still correct the name of a player whose card is off');
select lives_ok(
  $$ update public.profiles set display_name = 'Ana Q', end_of_night_card = false where id = '56000000-0000-4000-8000-000000000001' $$,
  'and may send the switch back as it is');

select tests.login_as('56000000-0000-4000-8000-000000000021');
select throws_ok(
  $$ update public.profiles set end_of_night_card = true where id = '56000000-0000-4000-8000-000000000001' $$,
  '42501', 'only the player can turn their end-of-night card on or off', 'an admin cannot turn Ana''s card back on either');

select tests.logout();
select is(
  (select end_of_night_card from public.profiles where id = '56000000-0000-4000-8000-000000000001'),
  false, 'Ana''s card is still off');
select is(
  (select end_of_night_card from public.profiles where id = '56000000-0000-4000-8000-000000000002'),
  true, 'and Bo''s still on');
select is(
  (select array_agg((new_value ->> 'end_of_night_card') || ' ' || (new_value ->> 'display_name') order by id) from public.audit_log
    where table_name = 'profiles' and row_id = '56000000-0000-4000-8000-000000000001'),
  array['false Ana Q', 'false Ana Q'], 'the organizer''s two edits are audited, with the switch as it stood');

-- The player turns it back on ----------------------------------------------------------------

select tests.login_as('56000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ update public.profiles set end_of_night_card = true where id = '56000000-0000-4000-8000-000000000001' $$,
  'Ana turns her card back on');
select tests.logout();
select is(
  (select end_of_night_card from public.profiles where id = '56000000-0000-4000-8000-000000000001'),
  true, 'Ana''s card is on again');

-- The database owner, which carries no user, may set it, as the seed does.
select lives_ok(
  $$ update public.profiles set end_of_night_card = false where id = '56000000-0000-4000-8000-000000000002' $$,
  'the database owner sets a switch directly');

select * from finish();
rollback;
