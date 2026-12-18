-- The outside rating is fixed after the first rated game.
--
-- A player changes their own outside rating and its source until their first rated game, and not
-- after it: the trigger refuses either one changing (42501), and lets the same values through, and
-- every other column. Organizers and admins still correct anyone's, their own included, and that is
-- audited; the service role and the database owner still set it directly. A player whose rated
-- games are all taken away (a replay) can change it again. The trigger is a security definer no API
-- role can call. Every check is scoped to this file's own players.
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

\ir helpers.psql

-- Pia has played a rated game; Nell has not. Gus is their opponent. Olu organizes and has played;
-- Ada is an admin. Read as the database owner: the column has no select grant.
create or replace function tests.outside_of(p_player uuid)
returns text language sql as $$
  select coalesce(p.external_rating::text, 'none') || ' ' || coalesce(p.external_rating_source::text, 'none')
    from public.profiles p where p.id = p_player;
$$;

select tests.create_user('50000000-0000-4000-8000-000000002151', 'Pia Played');
select tests.create_user('50000000-0000-4000-8000-000000002152', 'Nell New');
select tests.create_user('50000000-0000-4000-8000-000000002153', 'Gus Opponent');
select tests.create_user('50000000-0000-4000-8000-000000002154', 'Olu Organizer', 'organizer');
select tests.create_user('50000000-0000-4000-8000-000000002155', 'Ada Admin', 'admin');
-- They have agreed to the rules and terms already: a player's own first save of their profile
-- is refused without it, which 35_players_agree_to_the_rules_and_terms.sql tests.
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '50000000-0000-4000-8000-00000000215%';
update public.profiles set external_rating = 1180, external_rating_source = 'lichess_rapid' where id::text like '50000000-0000-4000-8000-00000000215%';

-- A closed night: Pia beat Gus, and Olu drew with Gus. Both games are rated.
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  ('50000000-0000-4000-8000-00000000e215', 'Fixed night', 'swiss', 'closed', now() - interval '1 day', now() - interval '1 day 1 hour', now() - interval '1 day', '{"rounds": 2}');
insert into public.rounds (id, event_id, number, status) values
  ('50000000-0000-4000-8000-0000000215a1', '50000000-0000-4000-8000-00000000e215', 1, 'complete'),
  ('50000000-0000-4000-8000-0000000215a2', '50000000-0000-4000-8000-00000000e215', 2, 'complete');
insert into public.games (id, round_id, board, white_id, black_id, result, result_status) values
  ('50000000-0000-4000-8000-000000215101', '50000000-0000-4000-8000-0000000215a1', 1, '50000000-0000-4000-8000-000000002151', '50000000-0000-4000-8000-000000002153', '1-0', 'final'),
  ('50000000-0000-4000-8000-000000215102', '50000000-0000-4000-8000-0000000215a2', 1, '50000000-0000-4000-8000-000000002154', '50000000-0000-4000-8000-000000002153', '1/2-1/2', 'final');

-- 1
select is(
  (select array_agg(games_played order by user_id) from public.ratings
    where user_id in ('50000000-0000-4000-8000-000000002151', '50000000-0000-4000-8000-000000002152', '50000000-0000-4000-8000-000000002154')),
  array[1, 0, 1], 'Pia and Olu have a rated game behind them, and Nell has none');

-- Before the first rated game, as before ------------------------------------------------------

select tests.login_as('50000000-0000-4000-8000-000000002152');
-- 2
select lives_ok(
  $$ update public.profiles set external_rating = 1500, external_rating_source = 'uscf' where id = '50000000-0000-4000-8000-000000002152' $$,
  'Nell, who has not played, changes her own outside rating and its source');
-- 3
select lives_ok(
  $$ update public.profiles set external_rating = null, external_rating_source = null where id = '50000000-0000-4000-8000-000000002152' $$,
  'and clears them');
select tests.logout();
-- 4
select is(tests.outside_of('50000000-0000-4000-8000-000000002152'), 'none none', 'Nell''s outside rating is cleared');
-- 5
select is(
  (select initial_rating from public.ratings where user_id = '50000000-0000-4000-8000-000000002152'), 400,
  'and her club rating still starts where it says, at 400 without one');

-- After it, the player's own change is refused --------------------------------------------------

select tests.login_as('50000000-0000-4000-8000-000000002151');
-- 6
select throws_ok(
  $$ update public.profiles set external_rating = 1500 where id = '50000000-0000-4000-8000-000000002151' $$,
  '42501', 'the outside rating is fixed after the first rated game; an organizer can correct it',
  'Pia, who has played, cannot change her own outside rating');
-- 7
select throws_ok(
  $$ update public.profiles set external_rating_source = 'uscf' where id = '50000000-0000-4000-8000-000000002151' $$,
  '42501', null, 'nor where it is from');
-- 8
select throws_ok(
  $$ update public.profiles set external_rating = null, external_rating_source = null where id = '50000000-0000-4000-8000-000000002151' $$,
  '42501', null, 'nor clear it');
-- 9
select throws_ok(
  $$ update public.profiles set display_name = 'Pia P.', external_rating = 1181, external_rating_source = 'lichess_rapid' where id = '50000000-0000-4000-8000-000000002151' $$,
  '42501', null, 'nor change it along with her name, which then is not saved either');
-- 10
select lives_ok(
  $$ update public.profiles set display_name = 'Pia P.', external_rating = 1180, external_rating_source = 'lichess_rapid', rating_hidden = true
      where id = '50000000-0000-4000-8000-000000002151' $$,
  'she can send it back as it is, with her name and her switch');
-- 11
select lives_ok(
  $$ update public.profiles set display_name = 'Pia Q.', rating_hidden = false where id = '50000000-0000-4000-8000-000000002151' $$,
  'and save her name and her switch without it, as the app does');
select tests.logout();
-- 12
select is(
  (select display_name || ', hidden ' || rating_hidden::text || ', ' || tests.outside_of(id) from public.profiles where id = '50000000-0000-4000-8000-000000002151'),
  'Pia Q., hidden false, 1180 lichess_rapid', 'her name and switch are saved, and her outside rating is as it was');
-- 13
select is(
  (select initial_rating from public.ratings where user_id = '50000000-0000-4000-8000-000000002151'), 1180,
  'and her club rating still starts from it');

-- Organizers and admins still correct it ------------------------------------------------------

select tests.login_as('50000000-0000-4000-8000-000000002154');
-- 14
select lives_ok(
  $$ update public.profiles set external_rating = 1250, external_rating_source = 'uscf' where id = '50000000-0000-4000-8000-000000002151' $$,
  'an organizer corrects Pia''s outside rating after her first rated game');
-- 15
select lives_ok(
  $$ update public.profiles set external_rating = 1300 where id = '50000000-0000-4000-8000-000000002154' $$,
  'and their own, though they have played too');
select tests.login_as('50000000-0000-4000-8000-000000002155');
-- 16
select lives_ok(
  $$ update public.profiles set external_rating = 1260, external_rating_source = 'chesscom_rapid' where id = '50000000-0000-4000-8000-000000002151' $$,
  'an admin corrects it too');
select tests.logout();
-- 17
select is(tests.outside_of('50000000-0000-4000-8000-000000002151'), '1260 chesscom_rapid', 'Pia''s outside rating is the admin''s');
-- 18
select is(tests.outside_of('50000000-0000-4000-8000-000000002154'), '1300 lichess_rapid', 'and the organizer''s own is theirs');
-- 19
select is(
  (select array_agg((new_value ->> 'external_rating') || ' ' || actor_role::text order by id) from public.audit_log
    where table_name = 'profiles' and row_id = '50000000-0000-4000-8000-000000002151'),
  array['1250 organizer', '1260 admin'], 'both corrections of Pia''s are audited, and none of her own edits');

-- The service role and the database owner ----------------------------------------------------

select tests.login_service_role();
-- 20
select lives_ok(
  $$ update public.profiles set external_rating = 1270 where id = '50000000-0000-4000-8000-000000002151' $$,
  'the service role, which has no user behind it, sets it directly');
select tests.logout();
-- 21
select lives_ok(
  $$ update public.profiles set external_rating = 1280 where id = '50000000-0000-4000-8000-000000002151' $$,
  'and so does the database owner, as the seed does');
-- 22
select is(tests.outside_of('50000000-0000-4000-8000-000000002151'), '1280 chesscom_rapid', 'Pia''s outside rating is the owner''s');

-- A player whose rated games are all taken away can change it again -----------------------------

update public.ratings set games_played = 0, established_at = null where user_id = '50000000-0000-4000-8000-000000002151';
select tests.login_as('50000000-0000-4000-8000-000000002151');
-- 23
select lives_ok(
  $$ update public.profiles set external_rating = 1190 where id = '50000000-0000-4000-8000-000000002151' $$,
  'with no rated game behind her any more, Pia changes it herself again');
select tests.logout();
-- 24
select is(tests.outside_of('50000000-0000-4000-8000-000000002151'), '1190 chesscom_rapid', 'and it is hers');

-- The trigger ------------------------------------------------------------------------------------

-- 25
select ok(
  (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = 'public.profiles_keep_outside_rating()'::regprocedure),
  'the trigger is a security definer with its own search_path');
-- 26
select ok(
  not has_function_privilege('authenticated', 'public.profiles_keep_outside_rating()', 'execute')
    and not has_function_privilege('anon', 'public.profiles_keep_outside_rating()', 'execute'),
  'no API role can call it');

select * from finish();
rollback;
