-- Derived data: readable by anyone, writable by no user role.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

select tests.create_user('50000000-0000-4000-8000-000000000001', 'Ada Admin', 'admin');
select tests.create_user('50000000-0000-4000-8000-000000000002', 'Olive Organizer', 'organizer');
select tests.create_user('50000000-0000-4000-8000-000000000003', 'Alice');

insert into public.seasons (id, name, starts_on, ends_on, scoring_rule)
values ('50000000-0000-4000-8000-00000000a001', 'Test season', current_date, current_date + 56, 'ladder_v1');
insert into public.season_standings (season_id, user_id, points, nights_played)
values ('50000000-0000-4000-8000-00000000a001', '50000000-0000-4000-8000-000000000003', 3, 1);
insert into public.ladder_positions (season_id, user_id, quad)
values ('50000000-0000-4000-8000-00000000a001', '50000000-0000-4000-8000-000000000003', 2);
insert into public.events (id, season_id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
values ('50000000-0000-4000-8000-00000000e001', '50000000-0000-4000-8000-00000000a001', 'Night 1', 'ladder', 'closed', now() - interval '7 days', now() - interval '7 days', now() - interval '6 days');
insert into public.event_results (event_id, user_id, section, place, games_played, game_points, season_points)
values ('50000000-0000-4000-8000-00000000e001', '50000000-0000-4000-8000-000000000003', 2, 1, 3, 2.5, 3);

-- The same attempts, as a player, an organizer and an admin ------------------------------
create or replace function tests.attempt_writes(p_user uuid, p_label text) returns setof text
language plpgsql as $$
begin
  perform tests.login_as(p_user);
  return next throws_ok(
    $sql$ update public.ratings set rating = 2800 where user_id = '50000000-0000-4000-8000-000000000003' $sql$,
    '42501', null, p_label || ' cannot update a rating');
  return next throws_ok(
    $sql$ insert into public.ratings (user_id, rating) values ('50000000-0000-4000-8000-000000000003', 2800) $sql$,
    '42501', null, p_label || ' cannot insert a rating');
  return next throws_ok(
    $sql$ delete from public.ratings where user_id = '50000000-0000-4000-8000-000000000003' $sql$,
    '42501', null, p_label || ' cannot delete a rating');
  return next throws_ok(
    $sql$ insert into public.rating_history (user_id, game_id, rating_before, rating_after)
          values ('50000000-0000-4000-8000-000000000003', gen_random_uuid(), 1, 2) $sql$,
    '42501', null, p_label || ' cannot write rating history');
  return next throws_ok(
    $sql$ update public.season_standings set points = 99 where user_id = '50000000-0000-4000-8000-000000000003' $sql$,
    '42501', null, p_label || ' cannot update season standings');
  return next throws_ok(
    $sql$ update public.ladder_positions set quad = 1 where user_id = '50000000-0000-4000-8000-000000000003' $sql$,
    '42501', null, p_label || ' cannot update ladder positions');
  return next throws_ok(
    $sql$ update public.event_results set season_points = 99 where user_id = '50000000-0000-4000-8000-000000000003' $sql$,
    '42501', null, p_label || ' cannot update event results');
  return next throws_ok(
    $sql$ select public.recompute_ratings() $sql$,
    '42501', null, p_label || ' cannot call recompute_ratings()');
  return next throws_ok(
    $sql$ select public.finalize_due_results() $sql$,
    '42501', null, p_label || ' cannot call finalize_due_results()');
  return next throws_ok(
    $sql$ truncate public.ratings $sql$,
    '42501', null, p_label || ' cannot truncate ratings');
  perform tests.logout();
end $$;

select tests.attempt_writes('50000000-0000-4000-8000-000000000003', 'a player');
select tests.attempt_writes('50000000-0000-4000-8000-000000000002', 'an organizer');
select tests.attempt_writes('50000000-0000-4000-8000-000000000001', 'an admin');

select is(
  (select rating from public.ratings where user_id = '50000000-0000-4000-8000-000000000003'),
  400,
  'the rating is untouched after all of that'
);

-- The service role (edge functions) can --------------------------------------------------------
select tests.login_service_role();
select lives_ok(
  $$ update public.season_standings set points = 4 where user_id = '50000000-0000-4000-8000-000000000003' $$,
  'the service role can write season standings'
);
select lives_ok(
  $$ update public.ladder_positions set quad = 1 where user_id = '50000000-0000-4000-8000-000000000003' $$,
  'the service role can write ladder positions'
);
select lives_ok($$ select public.recompute_ratings() $$, 'the service role can call recompute_ratings()');
select lives_ok($$ select public.finalize_due_results() $$, 'the service role can call finalize_due_results()');
select tests.logout();

-- A signed-in player reads all of it -----------------------------------------------------------------
select tests.login_as('50000000-0000-4000-8000-000000000003');
select is(
  (select points from public.season_standings where user_id = '50000000-0000-4000-8000-000000000003'),
  4.0::numeric,
  'a signed-in player can read season standings'
);
select is(
  (select quad from public.ladder_positions where user_id = '50000000-0000-4000-8000-000000000003'),
  1::smallint,
  'a signed-in player can read the ladder'
);
select is(
  (select rating from public.ratings where user_id = '50000000-0000-4000-8000-000000000003'),
  400,
  'a signed-in player can read ratings'
);
-- Its whole numbers: the exact ones are the player's and staff's, through exact_rating_history(), so
-- a select of every column is refused (tests/42).
select lives_ok($$ select id, user_id, game_id, rating_before, rating_after, created_at, games_played_after from public.rating_history $$,
  'a signed-in player can read rating history');
select is(
  (select season_points from public.event_results where user_id = '50000000-0000-4000-8000-000000000003'),
  3.0::numeric,
  'a signed-in player can read per-night event results'
);
select lives_ok($$ select * from public.games $$, 'a signed-in player can read games (results)');
select lives_ok($$ select * from public.rounds $$, 'a signed-in player can read rounds');
select lives_ok($$ select * from public.seasons $$, 'a signed-in player can read seasons');

-- Anonymous visitors read none of it -----------------------------------------------------
select tests.login_anon();
select throws_ok($$ select * from public.season_standings $$, '42501', null, 'anonymous visitors cannot read season standings');
select throws_ok($$ select * from public.ladder_positions $$, '42501', null, 'anonymous visitors cannot read the ladder');
select throws_ok($$ select * from public.ratings $$, '42501', null, 'anonymous visitors cannot read ratings');
select throws_ok($$ select * from public.rating_history $$, '42501', null, 'anonymous visitors cannot read rating history');
select throws_ok($$ select * from public.event_results $$, '42501', null, 'anonymous visitors cannot read per-night event results');
select throws_ok($$ select * from public.games $$, '42501', null, 'anonymous visitors cannot read games (results)');
select throws_ok($$ select * from public.rounds $$, '42501', null, 'anonymous visitors cannot read rounds');
select throws_ok($$ select * from public.seasons $$, '42501', null, 'anonymous visitors cannot read seasons');
select throws_ok($$ update public.ratings set rating = 1 $$, '42501', null, 'anonymous visitors cannot write ratings');

select * from finish();
rollback;
