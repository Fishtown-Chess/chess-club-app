-- A player hides their rating.
--
-- With the switch on, another player can read none of the hidden player's club rating, rating
-- history or outside rating, by any table or function; the player reads their own; organizers,
-- admins and the service role read everything. Only the player can turn it on or off, an
-- organizer's other edits to the profile still go through and are audited, and a removed player's
-- number stays hidden under their placeholder. Every count is scoped to this file's own players.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- What the caller can read of one player's numbers, as one line: their ratings rows, their
-- rating_history rows, and outside_rating()'s rows. Runs as whoever calls it.
create or replace function tests.numbers_of(p_player uuid)
returns text language sql as $$
  select 'ratings ' || (select count(*) from public.ratings where user_id = p_player)
      || ', history ' || (select count(*) from public.rating_history where user_id = p_player)
      || ', outside ' || (select count(*) from public.outside_rating(p_player));
$$;
grant execute on function tests.numbers_of(uuid) to authenticated, service_role;

-- Ana hides her rating. Bo plays her; Cy plays Bo and keeps hers showing; Olu organizes; Mo is an
-- admin. All three players gave an outside rating.
select tests.create_user('30000000-0000-4000-8000-000000000001', 'Ana Hidden');
select tests.create_user('30000000-0000-4000-8000-000000000002', 'Bo');
select tests.create_user('30000000-0000-4000-8000-000000000003', 'Cy');
select tests.create_user('30000000-0000-4000-8000-000000000011', 'Olu', 'organizer');
select tests.create_user('30000000-0000-4000-8000-000000000021', 'Mo', 'admin');
-- They have agreed to the rules and terms already: a player's own first save of their profile
-- is refused without it, which 35_players_agree_to_the_rules_and_terms.sql tests.
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '30000000-%';
update public.profiles set external_rating = 1500, external_rating_source = 'uscf' where id = '30000000-0000-4000-8000-000000000001';
update public.profiles set external_rating = 1300, external_rating_source = 'lichess_rapid' where id = '30000000-0000-4000-8000-000000000002';
update public.profiles set external_rating = 1100, external_rating_source = 'other' where id = '30000000-0000-4000-8000-000000000003';

-- A closed night: Ana beat Bo, and Bo drew with Cy. Both games move ratings and write history.
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  ('30000000-0000-4000-8000-00000000e001', 'Hidden night', 'swiss', 'closed', now() - interval '1 day', now() - interval '1 day 1 hour', now() - interval '1 day', '{"rounds": 2}');
insert into public.rounds (id, event_id, number, status) values
  ('30000000-0000-4000-8000-0000000000a1', '30000000-0000-4000-8000-00000000e001', 1, 'complete'),
  ('30000000-0000-4000-8000-0000000000a2', '30000000-0000-4000-8000-00000000e001', 2, 'complete');
insert into public.games (id, round_id, board, white_id, black_id, result, result_status) values
  ('30000000-0000-4000-8000-000000000101', '30000000-0000-4000-8000-0000000000a1', 1, '30000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000002', '1-0', 'final'),
  ('30000000-0000-4000-8000-000000000102', '30000000-0000-4000-8000-0000000000a2', 1, '30000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000003', '1/2-1/2', 'final');

-- The column ----------------------------------------------------------------------------------

select col_not_null('public', 'profiles', 'rating_hidden', 'profiles.rating_hidden is never null');
select col_default_is('public', 'profiles', 'rating_hidden', 'false', 'a rating shows unless the player hides it');
select is(
  (select rating_hidden from public.profiles where id = '30000000-0000-4000-8000-000000000001'),
  false, 'a new account''s rating is not hidden');
select is(
  (select count(*)::int from public.rating_history where user_id in ('30000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000002')),
  3, 'the night wrote history for Ana once and for Bo twice');

-- Before the switch, Bo reads Ana's numbers as every member reads every member's.
select tests.login_as('30000000-0000-4000-8000-000000000002');
select is(tests.numbers_of('30000000-0000-4000-8000-000000000001'), 'ratings 1, history 1, outside 1',
  'before Ana hides it, Bo reads her rating, her history and her outside rating');

-- Only the player sets it --------------------------------------------------------------------

select tests.login_as('30000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ update public.profiles set rating_hidden = true where id = '30000000-0000-4000-8000-000000000001' $$,
  'Ana hides her own rating');
select tests.logout();
select is(
  (select rating_hidden from public.profiles where id = '30000000-0000-4000-8000-000000000001'),
  true, 'Ana''s rating is hidden');
select is(
  (select count(*)::int from public.audit_log where table_name = 'profiles' and row_id = '30000000-0000-4000-8000-000000000001'),
  0, 'a player''s own switch is not audited, as a player''s own edits never are');

select tests.login_as('30000000-0000-4000-8000-000000000002');
select is_empty(
  $$ update public.profiles set rating_hidden = false where id = '30000000-0000-4000-8000-000000000001' returning id $$,
  'Bo cannot show Ana''s rating: the policy gives him no row');
select tests.login_as('30000000-0000-4000-8000-000000000011');
select throws_ok(
  $$ update public.profiles set rating_hidden = false where id = '30000000-0000-4000-8000-000000000001' $$,
  '42501', 'only the player can hide or show their own rating', 'an organizer cannot show Ana''s rating');
select throws_ok(
  $$ update public.profiles set rating_hidden = true where id = '30000000-0000-4000-8000-000000000003' $$,
  '42501', 'only the player can hide or show their own rating', 'nor hide Cy''s');
select lives_ok(
  $$ update public.profiles set display_name = 'Ana H' where id = '30000000-0000-4000-8000-000000000001' $$,
  'an organizer can still correct a hidden player''s name');
select lives_ok(
  $$ update public.profiles set display_name = 'Ana H', rating_hidden = true where id = '30000000-0000-4000-8000-000000000001' $$,
  'and may send the switch back as it is');
select tests.login_as('30000000-0000-4000-8000-000000000021');
select throws_ok(
  $$ update public.profiles set rating_hidden = false where id = '30000000-0000-4000-8000-000000000001' $$,
  '42501', 'only the player can hide or show their own rating', 'an admin cannot show Ana''s rating either');
select tests.logout();
select is(
  (select rating_hidden from public.profiles where id = '30000000-0000-4000-8000-000000000001'),
  true, 'Ana''s rating is still hidden');
select is(
  (select array_agg((new_value ->> 'rating_hidden') || ' ' || (new_value ->> 'display_name') order by id) from public.audit_log
    where table_name = 'profiles' and row_id = '30000000-0000-4000-8000-000000000001'),
  array['true Ana H', 'true Ana H'], 'the organizer''s two edits are audited, with the switch as it stood');

-- What another player reads ---------------------------------------------------------------------

select tests.login_as('30000000-0000-4000-8000-000000000002');
select is(tests.numbers_of('30000000-0000-4000-8000-000000000001'), 'ratings 0, history 0, outside 0',
  'Bo reads none of Ana''s rating, history or outside rating');
select is(tests.numbers_of('30000000-0000-4000-8000-000000000003'), 'ratings 1, history 1, outside 1',
  'Bo still reads Cy''s, which is not hidden');
select is(tests.numbers_of('30000000-0000-4000-8000-000000000002'), 'ratings 1, history 2, outside 1',
  'Bo reads all of his own');
select is(
  (select count(*)::int from public.rating_history where game_id = '30000000-0000-4000-8000-000000000101'),
  1, 'of the game Ana and Bo played, Bo reads only his own row');
select throws_ok(
  $$ select external_rating from public.profiles where id = '30000000-0000-4000-8000-000000000001' $$,
  '42501', null, 'the outside rating is no longer a column anyone reads through the API');
select throws_ok(
  $$ select * from public.profiles where id = '30000000-0000-4000-8000-000000000001' $$,
  '42501', null, 'not even by asking for every column');
select results_eq(
  $$ select display_name, rating_hidden, outside_rating_given from public.profiles where id = '30000000-0000-4000-8000-000000000001' $$,
  $$ values ('Ana H'::text, true, true) $$,
  'Bo reads Ana''s name, that her rating is hidden, and that she gave an outside rating, but no number');
select is(
  (select array_agg(rating || ' ' || source order by rating) from public.outside_rating('30000000-0000-4000-8000-000000000003')),
  array['1100 other'], 'outside_rating() gives Bo Cy''s outside rating');
select is(
  (select count(*)::int from public.my_game_history() where game_id = '30000000-0000-4000-8000-000000000101' and rating_before is not null and rating_after is not null),
  1, 'Bo''s own history still says what the game against Ana did to his rating');
select ok(public.rating_is_hidden('30000000-0000-4000-8000-000000000001'), 'rating_is_hidden() says Ana''s is hidden');
select ok(not public.rating_is_hidden('30000000-0000-4000-8000-000000000003'), 'and Cy''s is not');
select ok(not public.rating_is_hidden('30000000-0000-4000-8000-0000000000ff'), 'and nobody''s is, for an id with no profile');

-- What the player, staff and the service role read ----------------------------------------------

select tests.login_as('30000000-0000-4000-8000-000000000001');
select is(tests.numbers_of('30000000-0000-4000-8000-000000000001'), 'ratings 1, history 1, outside 1',
  'Ana reads all of her own');
select results_eq(
  $$ select rating, source::text from public.outside_rating('30000000-0000-4000-8000-000000000001') $$,
  $$ values (1500, 'uscf') $$, 'Ana reads her own outside rating');
select is(
  (select count(*)::int from public.my_game_history() where rating_before is not null),
  1, 'Ana''s own history carries her rating change');
select tests.login_as('30000000-0000-4000-8000-000000000011');
select is(tests.numbers_of('30000000-0000-4000-8000-000000000001'), 'ratings 1, history 1, outside 1',
  'an organizer reads Ana''s rating, history and outside rating');
select tests.login_as('30000000-0000-4000-8000-000000000021');
select is(tests.numbers_of('30000000-0000-4000-8000-000000000001'), 'ratings 1, history 1, outside 1',
  'an admin reads them too');
select tests.login_service_role();
select is(tests.numbers_of('30000000-0000-4000-8000-000000000001'), 'ratings 1, history 1, outside 0',
  'the service role, which pairs the night, reads her rating and history; outside_rating() is for signed-in callers');
select is((select external_rating from public.profiles where id = '30000000-0000-4000-8000-000000000001'), 1500,
  'and it reads her outside rating from the table itself');
select is(
  (select rating from public.ratings where user_id = '30000000-0000-4000-8000-000000000001'),
  (select rating_after from public.rating_history where user_id = '30000000-0000-4000-8000-000000000001'),
  'and the number it pairs by is the one her game left');

-- Anonymous visitors read nothing, as before --------------------------------------------------

select tests.logout();
select ok(not has_function_privilege('anon', 'public.outside_rating(uuid)', 'execute'), 'an anonymous visitor cannot call outside_rating()');
select ok(not has_function_privilege('anon', 'public.rating_is_hidden(uuid)', 'execute'), 'nor rating_is_hidden()');
select ok(not has_function_privilege('authenticated', 'public.profiles_keep_rating_hidden()', 'execute'), 'no API role can call the switch''s trigger');
select ok(not has_function_privilege('anon', 'public.profiles_keep_rating_hidden()', 'execute'), 'not even anon');
select ok(not has_column_privilege('anon', 'public.profiles', 'rating_hidden', 'select'), 'an anonymous visitor cannot read the switch');
select ok(not has_column_privilege('authenticated', 'public.profiles', 'external_rating', 'select'), 'no member reads external_rating directly');
select ok(not has_column_privilege('authenticated', 'public.profiles', 'external_rating_source', 'select'), 'nor its source');
select ok(has_column_privilege('authenticated', 'public.profiles', 'external_rating', 'update'), 'a player still saves their outside rating');
select tests.login_anon();
select throws_ok($$ select * from public.ratings $$, '42501', null, 'an anonymous visitor cannot read ratings');
select throws_ok($$ select * from public.rating_history $$, '42501', null, 'nor rating history');
select throws_ok($$ select * from public.outside_rating('30000000-0000-4000-8000-000000000001') $$, '42501', null, 'nor call outside_rating()');

-- A player still saves their outside rating, and it still moves an unplayed rating -----------

select tests.logout();
select tests.create_user('30000000-0000-4000-8000-000000000004', 'Di New');
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id = '30000000-0000-4000-8000-000000000004';
select tests.login_as('30000000-0000-4000-8000-000000000004');
select lives_ok(
  $$ update public.profiles set external_rating = 1250, external_rating_source = 'uscf', rating_hidden = true
      where id = '30000000-0000-4000-8000-000000000004' $$,
  'a new player saves an outside rating and hides it in one go');
select results_eq(
  $$ select rating from public.ratings where user_id = '30000000-0000-4000-8000-000000000004' $$,
  $$ values (1250) $$, 'their club rating starts from it, and they read it');
select tests.login_as('30000000-0000-4000-8000-000000000002');
select is(tests.numbers_of('30000000-0000-4000-8000-000000000004'), 'ratings 0, history 0, outside 0',
  'Bo cannot read a hidden newcomer''s starting rating, which is their outside rating');

-- Showing it again ----------------------------------------------------------------------------

select tests.login_as('30000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ update public.profiles set rating_hidden = false where id = '30000000-0000-4000-8000-000000000001' $$,
  'Ana shows her rating again');
select tests.login_as('30000000-0000-4000-8000-000000000002');
select is(tests.numbers_of('30000000-0000-4000-8000-000000000001'), 'ratings 1, history 1, outside 1',
  'and Bo reads it again');
select tests.login_as('30000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ update public.profiles set rating_hidden = true where id = '30000000-0000-4000-8000-000000000001' $$,
  'Ana hides it once more');

-- A removed player's number stays hidden under their placeholder ------------------

select tests.login_as('30000000-0000-4000-8000-000000000021');
create temp table former on commit drop as
  select (public.remove_player('30000000-0000-4000-8000-000000000001', 'Ana H') ->> 'placeholderId')::uuid as id;
grant select on former to authenticated;
select tests.logout();
select is((select rating_hidden from public.profiles where id = (select id from former)), true,
  'the placeholder keeps Ana''s switch');
select is(
  (select count(*)::int from public.rating_history where user_id = (select id from former)),
  1, 'and her history, as before');
select is(
  (select count(*)::int from public.audit_log
    where table_name = 'profiles' and row_id = (select id::text from former)
      and (old_value ? 'outside_rating_given' or new_value ? 'outside_rating_given')),
  0, 'no audit row about her profile says whether she gave an outside rating');
select is(
  (select count(*)::int from public.audit_log
    where table_name = 'profiles' and row_id = (select id::text from former)
      and (old_value ->> 'external_rating' is not null or new_value ->> 'external_rating' is not null)),
  0, 'nor what it was');
select tests.login_as('30000000-0000-4000-8000-000000000002');
select is(tests.numbers_of((select id from former)), 'ratings 0, history 0, outside 0',
  'Bo cannot read the placeholder''s rating or history');
select tests.login_as('30000000-0000-4000-8000-000000000011');
select is(tests.numbers_of((select id from former)), 'ratings 1, history 1, outside 0',
  'an organizer reads the placeholder''s rating and history, and there is no outside rating left');

select * from finish();
rollback;
