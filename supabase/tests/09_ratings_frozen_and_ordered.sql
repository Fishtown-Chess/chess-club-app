-- Ratings start from a frozen seed and replay in one fixed order.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

select tests.create_user('90000000-0000-4000-8000-000000000001', 'Alice');
select tests.create_user('90000000-0000-4000-8000-000000000002', 'Bob');
select tests.create_user('90000000-0000-4000-8000-000000000003', 'Carol');
-- They have agreed to the rules and terms already: a player's own first save of their profile
-- is refused without it, which 35_players_agree_to_the_rules_and_terms.sql tests.
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '90000000-%';

-- Before any game the starting point follows the profile -----------------------------------------
select tests.login_as('90000000-0000-4000-8000-000000000001');
update public.profiles set external_rating = 1500, external_rating_source = 'lichess_rapid' where id = '90000000-0000-4000-8000-000000000001';
update public.profiles set external_rating = 1600 where id = '90000000-0000-4000-8000-000000000001';
select tests.login_as('90000000-0000-4000-8000-000000000003');
update public.profiles set external_rating = 900, external_rating_source = 'chesscom_rapid' where id = '90000000-0000-4000-8000-000000000003';
select tests.logout();

select is(
  (select (rating, initial_rating, established_at is null)::text from public.ratings where user_id = '90000000-0000-4000-8000-000000000001'),
  '(1600,1600,t)',
  'until the first rated game, editing the external rating moves the starting point'
);

-- Two games finalized in one pass -----------------------------------------------------------------
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, result_confirm_window)
values ('90000000-0000-4000-8000-00000000e001', 'Tonight', 'ladder', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', interval '15 minutes');
insert into public.rounds (id, event_id, number, status)
values ('90000000-0000-4000-8000-00000000f001', '90000000-0000-4000-8000-00000000e001', 1, 'complete'),
       ('90000000-0000-4000-8000-00000000f002', '90000000-0000-4000-8000-00000000e001', 2, 'in_progress');
-- Round 1: Alice (1600) beats Bob (1200). Round 2: Carol (900) draws Alice.
insert into public.games (id, round_id, board, white_id, black_id, result, result_status, result_submitted_at)
values ('90000000-0000-4000-8000-00000000a001', '90000000-0000-4000-8000-00000000f001', 1, '90000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000002', '1-0', 'submitted', now() - interval '1 hour'),
       ('90000000-0000-4000-8000-00000000a002', '90000000-0000-4000-8000-00000000f002', 1, '90000000-0000-4000-8000-000000000003', '90000000-0000-4000-8000-000000000001', '1/2-1/2', 'submitted', now() - interval '1 hour');

select tests.login_service_role();
select is(public.finalize_due_results(), 2, 'both due games are finalized in one pass');
select tests.logout();

create temporary table after_incremental as
select user_id, rating, initial_rating, games_played from public.ratings
 where user_id in ('90000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000002', '90000000-0000-4000-8000-000000000003');

select is(
  (select (initial_rating, games_played, established_at is not null)::text from public.ratings where user_id = '90000000-0000-4000-8000-000000000001'),
  '(1600,2,t)',
  'Alice''s starting point is now frozen at 1600 with two rated games'
);
select isnt(
  (select rating from public.ratings where user_id = '90000000-0000-4000-8000-000000000001'),
  1600,
  'and her rating has moved'
);

-- After the first rated game the external rating is history ---------------------------------------
-- Her own change is refused; a correction from the club's side goes through, and moves nothing.
select tests.login_as('90000000-0000-4000-8000-000000000001');
select throws_ok(
  $$ update public.profiles set external_rating = 2400 where id = '90000000-0000-4000-8000-000000000001' $$,
  '42501', null,
  'she cannot change it herself once she has a rated game'
);
select tests.logout();
update public.profiles set external_rating = 2400 where id = '90000000-0000-4000-8000-000000000001';
select is(
  (select external_rating from public.profiles where id = '90000000-0000-4000-8000-000000000001'),
  2400,
  'a correction from the club''s side went through'
);
select results_eq(
  $$ select user_id, rating, initial_rating, games_played from public.ratings
      where user_id in ('90000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000002', '90000000-0000-4000-8000-000000000003') order by user_id $$,
  $$ select user_id, rating, initial_rating, games_played from after_incremental order by user_id $$,
  'but no rating or starting point changed'
);

-- A full replay reproduces the incremental result exactly ------------------------------------------
select is(public.recompute_ratings(), (select count(*)::integer from public.rated_games_in_order()), 'replay covers every rated game');
select results_eq(
  $$ select user_id, rating, initial_rating, games_played from public.ratings
      where user_id in ('90000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000002', '90000000-0000-4000-8000-000000000003') order by user_id $$,
  $$ select user_id, rating, initial_rating, games_played from after_incremental order by user_id $$,
  'the replay lands on the same numbers as the incremental pass'
);
select is(
  (select initial_rating from public.ratings where user_id = '90000000-0000-4000-8000-000000000001'),
  1600,
  'the replay started from the frozen 1600, not the profile''s 2400'
);

-- A player with no rated games keeps following their profile, even across a replay.
select tests.create_user('90000000-0000-4000-8000-000000000004', 'Dan');
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id = '90000000-0000-4000-8000-000000000004';
select tests.login_as('90000000-0000-4000-8000-000000000004');
update public.profiles set external_rating = 1300, external_rating_source = 'uscf' where id = '90000000-0000-4000-8000-000000000004';
select tests.logout();
select lives_ok($$ select public.recompute_ratings() $$, 'another replay');
select is(
  (select (rating, initial_rating)::text from public.ratings where user_id = '90000000-0000-4000-8000-000000000004'),
  '(1300,1300)',
  'a player with no rated games still takes their starting point from the profile after a replay'
);

select * from finish();
rollback;
