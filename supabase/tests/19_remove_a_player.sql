-- Removing a player's account on request and keeping their games:
-- remove_player(). Who may run it, what it refuses, and what is left afterwards: no email, no
-- name, the games under a placeholder, and every opponent's rating, rating history, night results
-- and season standing exactly as they were.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- Ana asks to be removed. Bo, Cy and Di played her; Pat is checked in to tonight's open night; Olu
-- organizes; Mo and Max are admins.
select tests.create_user('49000000-0000-4000-8000-000000000001', 'Ana Removed');
select tests.create_user('49000000-0000-4000-8000-000000000002', 'Bo');
select tests.create_user('49000000-0000-4000-8000-000000000003', 'Cy');
select tests.create_user('49000000-0000-4000-8000-000000000004', 'Di');
select tests.create_user('49000000-0000-4000-8000-000000000005', 'Pat');
select tests.create_user('49000000-0000-4000-8000-000000000011', 'Olu', 'organizer');
select tests.create_user('49000000-0000-4000-8000-000000000021', 'Mo', 'admin');
select tests.create_user('49000000-0000-4000-8000-000000000022', 'Max', 'admin');
-- They have agreed to the rules and terms already: a player's own first save of their profile
-- is refused without it, which 35_players_agree_to_the_rules_and_terms.sql tests.
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '49000000-%';
update public.profiles set external_rating = 1500, external_rating_source = 'uscf' where id = '49000000-0000-4000-8000-000000000001';

insert into public.seasons (id, name, starts_on, ends_on) values ('49000000-0000-4000-8000-00000000c001', 'Test season', current_date - 30, current_date + 30);
insert into public.events (id, season_id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  ('49000000-0000-4000-8000-00000000e001', '49000000-0000-4000-8000-00000000c001', 'Night one', 'swiss', 'closed', now() - interval '2 days', now() - interval '2 days 1 hour', now() - interval '2 days', '{"rounds": 2}'),
  ('49000000-0000-4000-8000-00000000e002', '49000000-0000-4000-8000-00000000c001', 'Night two', 'swiss', 'closed', now() - interval '1 day', now() - interval '1 day 1 hour', now() - interval '1 day', '{"rounds": 1}'),
  ('49000000-0000-4000-8000-00000000e003', '49000000-0000-4000-8000-00000000c001', 'Tonight', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 5}'),
  ('49000000-0000-4000-8000-00000000e004', '49000000-0000-4000-8000-00000000c001', 'Next week', 'swiss', 'draft', now() + interval '7 days', now() + interval '7 days', now() + interval '7 days 1 hour', '{"rounds": 5}');
insert into public.rounds (id, event_id, number, status) values
  ('49000000-0000-4000-8000-0000000000a1', '49000000-0000-4000-8000-00000000e001', 1, 'complete'),
  ('49000000-0000-4000-8000-0000000000a2', '49000000-0000-4000-8000-00000000e001', 2, 'complete'),
  ('49000000-0000-4000-8000-0000000000b1', '49000000-0000-4000-8000-00000000e002', 1, 'complete');
insert into public.event_sections (id, event_id, number) values ('49000000-0000-4000-8000-0000000000f1', '49000000-0000-4000-8000-00000000e001', 1);
insert into public.event_section_members (event_id, section_id, user_id) values
  ('49000000-0000-4000-8000-00000000e001', '49000000-0000-4000-8000-0000000000f1', '49000000-0000-4000-8000-000000000001');
insert into public.event_checkins (event_id, user_id)
select '49000000-0000-4000-8000-00000000e001', id from public.profiles where id::text like '49000000-0000-4000-8000-00000000000_' and id::text < '49000000-0000-4000-8000-000000000005';
insert into public.event_checkins (event_id, user_id) values ('49000000-0000-4000-8000-00000000e003', '49000000-0000-4000-8000-000000000005');
insert into public.event_signups (event_id, user_id) values
  ('49000000-0000-4000-8000-00000000e001', '49000000-0000-4000-8000-000000000001'),
  ('49000000-0000-4000-8000-00000000e004', '49000000-0000-4000-8000-000000000001');

insert into public.games (id, round_id, board, white_id, black_id, result, result_status) values
  ('49000000-0000-4000-8000-000000000101', '49000000-0000-4000-8000-0000000000a1', 1, '49000000-0000-4000-8000-000000000001', '49000000-0000-4000-8000-000000000002', null, 'pending'),
  ('49000000-0000-4000-8000-000000000102', '49000000-0000-4000-8000-0000000000a1', 2, '49000000-0000-4000-8000-000000000003', '49000000-0000-4000-8000-000000000004', '1/2-1/2', 'final'),
  ('49000000-0000-4000-8000-000000000103', '49000000-0000-4000-8000-0000000000a2', 1, '49000000-0000-4000-8000-000000000003', '49000000-0000-4000-8000-000000000001', null, 'pending'),
  ('49000000-0000-4000-8000-000000000104', '49000000-0000-4000-8000-0000000000a2', 2, '49000000-0000-4000-8000-000000000002', '49000000-0000-4000-8000-000000000004', '0-1', 'final'),
  ('49000000-0000-4000-8000-000000000105', '49000000-0000-4000-8000-0000000000b1', 1, '49000000-0000-4000-8000-000000000001', '49000000-0000-4000-8000-000000000004', null, 'pending'),
  ('49000000-0000-4000-8000-000000000106', '49000000-0000-4000-8000-0000000000b1', 2, '49000000-0000-4000-8000-000000000002', '49000000-0000-4000-8000-000000000003', '1/2-1/2', 'final');
-- Ana reports her first game, which stands. She claims Cy never came to the second,
-- which is rejected, and Cy wins it. On night two she reports a win that Di disputes, and Olu settles it.
insert into public.result_submissions (game_id, submitted_by, result) values ('49000000-0000-4000-8000-000000000101', '49000000-0000-4000-8000-000000000001', '1-0');
insert into public.no_show_claims (id, game_id, claimed_by, absent_user_id) values
  ('49000000-0000-4000-8000-000000000201', '49000000-0000-4000-8000-000000000103', '49000000-0000-4000-8000-000000000001', '49000000-0000-4000-8000-000000000003');
update public.no_show_claims set status = 'rejected' where id = '49000000-0000-4000-8000-000000000201';
update public.games set result = '1-0', result_status = 'final' where id = '49000000-0000-4000-8000-000000000103';
insert into public.result_submissions (game_id, submitted_by, result) values ('49000000-0000-4000-8000-000000000105', '49000000-0000-4000-8000-000000000001', '1-0');
insert into public.result_flags (game_id, flagged_by, reason) values ('49000000-0000-4000-8000-000000000105', '49000000-0000-4000-8000-000000000004', 'I won');
-- Olu settles the dispute and corrects Ana's name: both are audited, and both name her.
select tests.login_as('49000000-0000-4000-8000-000000000011');
update public.games set result = '1-0', result_status = 'final' where id = '49000000-0000-4000-8000-000000000105';
select public.settle_dispute('49000000-0000-4000-8000-000000000105');
update public.profiles set display_name = 'Ana Quinn' where id = '49000000-0000-4000-8000-000000000001';
select tests.logout();
-- The nights' tables and the season, as close-night would have written them.
insert into public.event_results (event_id, user_id, place, games_played, game_points, season_points, wins, draws, losses) values
  ('49000000-0000-4000-8000-00000000e001', '49000000-0000-4000-8000-000000000003', 1, 2, 1.5, 15, 1, 1, 0),
  ('49000000-0000-4000-8000-00000000e001', '49000000-0000-4000-8000-000000000004', 1, 2, 1.5, 15, 1, 1, 0),
  ('49000000-0000-4000-8000-00000000e001', '49000000-0000-4000-8000-000000000001', 3, 2, 1, 10, 1, 0, 1),
  ('49000000-0000-4000-8000-00000000e001', '49000000-0000-4000-8000-000000000002', 4, 2, 0, 2, 0, 0, 2),
  ('49000000-0000-4000-8000-00000000e002', '49000000-0000-4000-8000-000000000001', 1, 1, 1, 10, 1, 0, 0),
  ('49000000-0000-4000-8000-00000000e002', '49000000-0000-4000-8000-000000000002', 2, 1, 0.5, 6, 0, 1, 0),
  ('49000000-0000-4000-8000-00000000e002', '49000000-0000-4000-8000-000000000003', 2, 1, 0.5, 6, 0, 1, 0),
  ('49000000-0000-4000-8000-00000000e002', '49000000-0000-4000-8000-000000000004', 4, 1, 0, 2, 0, 0, 1);
select public.rebuild_season_standings('49000000-0000-4000-8000-00000000c001');
-- Supabase Auth's own log of a sign-in names the account.
insert into auth.audit_log_entries (instance_id, id, payload, created_at, ip_address) values
  ('00000000-0000-0000-0000-000000000000', gen_random_uuid(),
   '{"action": "login", "actor_id": "49000000-0000-4000-8000-000000000001", "actor_username": "ana@test.local"}', now(), '');

select is((select count(*)::integer from public.rating_history where user_id = '49000000-0000-4000-8000-000000000001'), 3,
  'before: Ana has three rated games');
select isnt_empty($$ select 1 from public.audit_log where old_value::text like '%Ana Removed%' $$,
  'before: the audit log holds her old name');

-- Everything about everyone else, and Ana's own record, as it stands. The whole Glicko-2 rating,
-- to the last digit: a replay that started the placeholder anywhere else would move these.
create temp table before_ratings as
  select user_id, rating, initial_rating, games_played, rating_exact, deviation, volatility, initial_deviation, last_rated_at
    from public.ratings where user_id::text like '49000000-%';
create temp table before_history as
  select user_id, game_id, rating_before, rating_after, deviation_before, deviation_after
    from public.rating_history where user_id::text like '49000000-%';
create temp table before_results as
  select event_id, user_id, place, games_played, game_points, season_points, wins, draws, losses from public.event_results where event_id::text like '49000000-%';
create temp table before_standings as
  select user_id, points, nights_played, wins, draws, losses from public.season_standings where season_id = '49000000-0000-4000-8000-00000000c001';
grant select on before_ratings, before_history, before_results, before_standings to authenticated, service_role;

-- Who may run it ------------------------------------------------------------------------------------
select tests.login_as('49000000-0000-4000-8000-000000000005');
select throws_ok($$ select public.remove_player('49000000-0000-4000-8000-000000000002', 'Bo') $$, '42501', 'only an admin can remove a player',
  'a player cannot remove someone else');
select tests.login_as('49000000-0000-4000-8000-000000000001');
select throws_ok($$ select public.remove_player('49000000-0000-4000-8000-000000000001', 'Ana Quinn') $$, '42501', 'only an admin can remove a player',
  'nor themselves: a player asks, and an admin acts on it');
select tests.login_as('49000000-0000-4000-8000-000000000011');
select throws_ok($$ select public.remove_player('49000000-0000-4000-8000-000000000001', 'Ana Quinn') $$, '42501', 'only an admin can remove a player',
  'an organizer cannot remove a player');
select tests.login_as('49000000-0000-4000-8000-000000000021');
select throws_ok($$ select public.remove_player('49000000-0000-4000-8000-000000000001', 'Ana Quinn', '49000000-0000-4000-8000-000000000022') $$, '42501', 'p_actor must be the caller',
  'an admin cannot name another admin as the one who did it');
select tests.login_anon();
select throws_ok($$ select public.remove_player('49000000-0000-4000-8000-000000000001', 'Ana Quinn') $$, '42501', null,
  'an anonymous visitor cannot call it');
select tests.login_service_role();
select throws_ok($$ select public.remove_player('49000000-0000-4000-8000-000000000001', 'Ana Quinn') $$, '42501', 'only an admin can remove a player',
  'the service role must name the admin who took the request');
select throws_ok($$ select public.remove_player('49000000-0000-4000-8000-000000000001', 'Ana Quinn', '49000000-0000-4000-8000-000000000011') $$, '42501', 'only an admin can remove a player',
  'and an organizer will not do');
select tests.logout();
select ok(not has_function_privilege('anon', 'public.remove_player(uuid, text, uuid)', 'EXECUTE'), 'anon has no grant on remove_player()');

-- What it refuses -----------------------------------------------------------------------------------
select tests.login_as('49000000-0000-4000-8000-000000000021');
select throws_ok($$ select public.remove_player('49000000-0000-4000-8000-000000000001', 'Ana Removed') $$, '22023', null,
  'the name has to match the player as they are now, so a mistyped id removes nobody');
select throws_ok($$ select public.remove_player('49000000-0000-4000-8000-000000000001', null) $$, '22023', null,
  'and it has to be given');
select throws_ok($$ select public.remove_player('49000000-0000-4000-8000-0000000000ff', 'Nobody') $$, 'P0002', null,
  'a player who does not exist is not found');
select throws_ok($$ select public.remove_player('49000000-0000-4000-8000-000000000021', 'Mo') $$, 'FSC06', 'an admin cannot be removed; make them a player first',
  'an admin cannot remove themselves');
select throws_ok($$ select public.remove_player('49000000-0000-4000-8000-000000000022', 'Max') $$, 'FSC06', 'an admin cannot be removed; make them a player first',
  'nor another admin');
select throws_ok($$ select public.remove_player('49000000-0000-4000-8000-000000000005', 'Pat') $$, 'FSC05', 'the player is in a night that is still open',
  'a player checked in to an open night waits until it is closed');
select tests.logout();
select is((select count(*)::integer from public.profiles where id::text like '49000000-%' and removed_at is null), 8, 'nobody was removed by any of that');

-- Ana is removed ----------------------------------------------------------------------------------------
select tests.login_as('49000000-0000-4000-8000-000000000021');
create temp table removed as
  select public.remove_player('49000000-0000-4000-8000-000000000001', 'Ana Quinn') as answer;
select tests.logout();
create temp table former as select (answer ->> 'placeholderId')::uuid as id, answer ->> 'displayName' as name from removed;
grant select on removed, former to authenticated, service_role;

select is((select answer ->> 'games' from removed), '3', 'it answers with the games it moved');
select ok((select name ~ '^Former player [0-9]+$' from former), 'and the placeholder''s name, "Former player" and a number');
select is_empty($$ select 1 from auth.users where id = '49000000-0000-4000-8000-000000000001' $$, 'the account is gone, and its email with it');
select is_empty($$ select 1 from auth.identities where user_id = '49000000-0000-4000-8000-000000000001' $$, 'and its sign-in methods');
select is_empty($$ select 1 from auth.audit_log_entries where payload ->> 'actor_id' = '49000000-0000-4000-8000-000000000001' $$,
  'and Supabase Auth''s log of its sign-ins');
select is_empty($$ select 1 from public.profiles where id = '49000000-0000-4000-8000-000000000001' $$, 'her profile is gone');
select is_empty($$ select 1 from public.roles where user_id = '49000000-0000-4000-8000-000000000001' $$, 'her role is gone');
select is_empty($$ select 1 from public.ratings where user_id = '49000000-0000-4000-8000-000000000001' $$, 'her rating row is gone');
select is_empty($$ select 1 from public.profiles where display_name like 'Ana%' $$, 'no profile carries her name');
select results_eq(
  $$ select p.display_name, p.removed_at is not null, p.external_rating, p.external_rating_source::text from public.profiles p join former f on f.id = p.id $$,
  $$ select name, true, null::integer, null::text from former $$,
  'the placeholder has the placeholder''s name, says it stands for a removed account, and keeps no outside rating'
);

-- The placeholder shows where she was ------------------------------------------------------------------------
select results_eq(
  $$ select g.id from public.games g join former f on f.id in (g.white_id, g.black_id) order by g.id $$,
  $$ values ('49000000-0000-4000-8000-000000000101'::uuid), ('49000000-0000-4000-8000-000000000103'), ('49000000-0000-4000-8000-000000000105') $$,
  'her three games are the placeholder''s'
);
select results_eq(
  $$ select g.id, g.result::text, g.result_status::text from public.games g where g.id::text like '49000000-%' order by g.id $$,
  $$ values ('49000000-0000-4000-8000-000000000101'::uuid, '1-0', 'final'), ('49000000-0000-4000-8000-000000000102', '1/2-1/2', 'final'),
            ('49000000-0000-4000-8000-000000000103', '1-0', 'final'), ('49000000-0000-4000-8000-000000000104', '0-1', 'final'),
            ('49000000-0000-4000-8000-000000000105', '1-0', 'final'), ('49000000-0000-4000-8000-000000000106', '1/2-1/2', 'final') $$,
  'every game and its result is still there'
);
select is((select count(*)::integer from public.result_submissions s join former f on f.id = s.submitted_by), 2, 'her two reports stay with their games');
select is((select count(*)::integer from public.no_show_claims c join former f on f.id = c.claimed_by), 1, 'and her rejected claim');
select is((select count(*)::integer from public.event_section_members m join former f on f.id = m.user_id), 1, 'and her seat in the section');
select is((select count(*)::integer from public.event_checkins c join former f on f.id = c.user_id), 1, 'her check-in to a closed night moves');
select results_eq(
  $$ select s.event_id from public.event_signups s join former f on f.id = s.user_id $$,
  $$ values ('49000000-0000-4000-8000-00000000e001'::uuid) $$,
  'her sign-up for a closed night moves, and the one for next week is gone'
);
select is_empty($$ select 1 from public.event_signups where event_id = '49000000-0000-4000-8000-00000000e004' $$, 'nobody is signed up for next week');

-- Everyone else is where they were ----------------------------------------------------------------------------------
select results_eq(
  $$ select user_id, rating, initial_rating, games_played, rating_exact, deviation, volatility, initial_deviation, last_rated_at
       from public.ratings where user_id::text like '49000000-%' order by user_id $$,
  $$ select * from before_ratings where user_id <> '49000000-0000-4000-8000-000000000001' order by user_id $$,
  'every opponent''s rating is the same as before: the number, the deviation and the volatility'
);
select results_eq(
  $$ select r.rating, r.initial_rating, r.games_played, r.rating_exact, r.deviation, r.volatility, r.initial_deviation, r.last_rated_at
       from public.ratings r join former f on f.id = r.user_id $$,
  $$ select rating, initial_rating, games_played, rating_exact, deviation, volatility, initial_deviation, last_rated_at
       from before_ratings where user_id = '49000000-0000-4000-8000-000000000001' $$,
  'and the placeholder''s is Ana''s, with the deviation her outside rating started her on'
);
select results_eq(
  $$ select case when h.user_id = (select id from former) then '49000000-0000-4000-8000-000000000001'::uuid else h.user_id end,
            h.game_id, h.rating_before, h.rating_after, h.deviation_before, h.deviation_after
       from public.rating_history h where h.user_id::text like '49000000-%' or h.user_id = (select id from former)
      order by 1, 2 $$,
  $$ select * from before_history order by 1, 2 $$,
  'rating history is the same game by game, with the placeholder in her place'
);
select results_eq(
  $$ select r.event_id, case when r.user_id = (select id from former) then '49000000-0000-4000-8000-000000000001'::uuid else r.user_id end,
            r.place, r.games_played, r.game_points, r.season_points, r.wins, r.draws, r.losses
       from public.event_results r where r.event_id::text like '49000000-%' order by 1, 2 $$,
  $$ select * from before_results order by 1, 2 $$,
  'both nights'' tables are the same, places and points, with the placeholder in her place'
);
select results_eq(
  $$ select case when s.user_id = (select id from former) then '49000000-0000-4000-8000-000000000001'::uuid else s.user_id end,
            s.points, s.nights_played, s.wins, s.draws, s.losses
       from public.season_standings s where s.season_id = '49000000-0000-4000-8000-00000000c001' order by 1 $$,
  $$ select * from before_standings order by 1 $$,
  'and so is the season'
);
select public.rebuild_season_standings('49000000-0000-4000-8000-00000000c001');
select results_eq(
  $$ select case when s.user_id = (select id from former) then '49000000-0000-4000-8000-000000000001'::uuid else s.user_id end, s.points, s.nights_played
       from public.season_standings s where s.season_id = '49000000-0000-4000-8000-00000000c001' order by 1 $$,
  $$ select user_id, points, nights_played from before_standings order by 1 $$,
  'rebuilding the season from its nights gives it again'
);
select public.recompute_ratings();
select results_eq(
  $$ select user_id, rating, games_played, rating_exact, deviation, volatility from public.ratings where user_id::text like '49000000-%' order by user_id $$,
  $$ select user_id, rating, games_played, rating_exact, deviation, volatility from before_ratings where user_id <> '49000000-0000-4000-8000-000000000001' order by user_id $$,
  'and the ratings are still a full replay of the games: replaying them changes nothing'
);

-- The audit log -------------------------------------------------------------------------------------------------
select is_empty(
  $$ select 1 from public.audit_log
      where actor_id = '49000000-0000-4000-8000-000000000001'
         or row_id like '%49000000-0000-4000-8000-000000000001%'
         or coalesce(old_value::text, '') like '%49000000-0000-4000-8000-000000000001%'
         or coalesce(new_value::text, '') like '%49000000-0000-4000-8000-000000000001%' $$,
  'no audit row carries her id'
);
-- Her name and rating came into the audit log in this file's transaction only, the rows written at
-- now(): on a database that has been used, an older row can hold "1500" by chance, inside an id.
select is_empty(
  $$ select 1 from public.audit_log
      where created_at >= now()
        and coalesce(old_value::text, '') || coalesce(new_value::text, '') ~ '(Ana|1500|uscf)' $$,
  'nor her name, old or new, nor her outside rating'
);
select results_eq(
  $$ select a.old_value ->> 'display_name', a.new_value ->> 'display_name' from public.audit_log a join former f on a.row_id = f.id::text
      where a.table_name = 'profiles' and a.action = 'UPDATE' $$,
  $$ select name, name from former $$,
  'Olu''s correction of her name is still there, about the placeholder'
);
select results_eq(
  $$ select a.actor_id, a.new_value ->> 'white_id' from public.audit_log a where a.table_name = 'games' and a.row_id = '49000000-0000-4000-8000-000000000105' $$,
  $$ select '49000000-0000-4000-8000-000000000011'::uuid, (select id::text from former) $$,
  'and so is Olu settling her disputed game, with the placeholder playing White'
);
select results_eq(
  $$ select a.actor_id, a.actor_role::text, a.table_name, a.action, a.new_value ->> 'account_removed', a.new_value ->> 'display_name', a.new_value ->> 'games'
       from public.audit_log a join former f on a.row_id = f.id::text where a.action = 'DELETE' $$,
  $$ select '49000000-0000-4000-8000-000000000021'::uuid, 'admin', 'profiles', 'DELETE', 'true', name, '3' from former $$,
  'one row says an account was removed, by which admin, and where its games went'
);
select is((select count(*)::integer from public.audit_log where actor_id = '49000000-0000-4000-8000-000000000021'), 1,
  'and it is the only row the removal wrote');

-- A placeholder is nobody's to change ---------------------------------------------------------------------
select tests.login_as('49000000-0000-4000-8000-000000000005');
select results_eq($$ select display_name from public.profiles where removed_at is not null and id = (select id from former) $$,
  $$ select name from former $$, 'a signed-in player reads the placeholder''s name, as on any game');
select tests.login_as('49000000-0000-4000-8000-000000000011');
select throws_ok($$ update public.profiles set display_name = 'Ana Quinn' where id = (select id from former) $$, '42501',
  'a former player''s profile cannot be changed', 'an organizer cannot put the name back');
select tests.login_as('49000000-0000-4000-8000-000000000005');
update public.profiles set removed_at = now() where id = '49000000-0000-4000-8000-000000000005';
select tests.logout();
select is((select removed_at from public.profiles where id = '49000000-0000-4000-8000-000000000005'), null, 'a player cannot make themselves a placeholder');
select throws_ok(
  $$ insert into public.games (round_id, board, white_id, black_id) select '49000000-0000-4000-8000-0000000000b1', 3, id, '49000000-0000-4000-8000-000000000002' from former $$,
  '23514', 'a former player cannot be paired', 'no new game is paired against a placeholder');
select throws_ok($$ insert into public.profiles (id, display_name) values ('49000000-0000-4000-8000-0000000000ee', 'Nobody') $$,
  '23503', null, 'a profile with no account and no removed_at is refused, as the reference to auth.users did');
select tests.create_user('49000000-0000-4000-8000-000000000006', 'Eli');
delete from auth.users where id = '49000000-0000-4000-8000-000000000006';
select is_empty($$ select 1 from public.profiles where id = '49000000-0000-4000-8000-000000000006' $$,
  'deleting an account that never played still deletes its profile');
select tests.login_as('49000000-0000-4000-8000-000000000021');
select throws_ok($$ select public.remove_player((select id from former), (select name from former)) $$, '22023', null,
  'a placeholder cannot be removed again');
select tests.logout();

-- Bo is removed too, through the service role ---------------------------------------------------------------------
select tests.login_service_role();
create temp table removed_too as
  select public.remove_player('49000000-0000-4000-8000-000000000002', 'Bo', '49000000-0000-4000-8000-000000000021') as answer;
select tests.logout();

select ok((select (r.answer ->> 'placeholderId')::uuid <> f.id and r.answer ->> 'displayName' <> f.name from removed_too r, former f),
  'Bo gets a placeholder of his own, with its own number');
select results_eq(
  $$ select white_id, black_id from public.games where id = '49000000-0000-4000-8000-000000000101' $$,
  $$ select f.id, (r.answer ->> 'placeholderId')::uuid from former f, removed_too r $$,
  'so the game Ana and Bo played is between two former players, still two people'
);
select results_eq(
  $$ select user_id, rating, games_played from public.ratings where user_id::text like '49000000-%' order by user_id $$,
  $$ select user_id, rating, games_played from before_ratings where user_id::text > '49000000-0000-4000-8000-000000000002' order by user_id $$,
  'Cy''s and Di''s ratings are still the same'
);
select is((select actor_id from public.audit_log where row_id = (select answer ->> 'placeholderId' from removed_too) and action = 'DELETE'),
  '49000000-0000-4000-8000-000000000021'::uuid, 'the audit row names the admin the service role acted for');

select * from finish();
rollback;
