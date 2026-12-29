-- "How was the meetup?" after a social meetup. A social meetup writes no results, so its players
-- are the ones who were given a board there. One of them is asked and answers once; someone who
-- checked in and never got a game is not asked and is refused; and a night with results asks as
-- it did before.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

delete from public.night_feedback_done where true;
delete from public.night_feedback where true;

-- Uma and Vic had a board at the social meetup. Wes checked in and never got a game. Xan played
-- the Swiss night the week before and was not at the social meetup.
select tests.create_user('19300000-0000-4000-8000-000000000001', 'Uma');
select tests.create_user('19300000-0000-4000-8000-000000000002', 'Vic');
select tests.create_user('19300000-0000-4000-8000-000000000003', 'Wes');
select tests.create_user('19300000-0000-4000-8000-000000000004', 'Xan');

-- As in the first feedback test: the social meetup started a moment ago, so no night already in
-- the database started after it, and a night to come whose check-in is open is moved out of the way.
update public.events
   set checkin_opens_at = starts_at, checkin_closes_at = greatest(checkin_closes_at, starts_at + interval '1 minute')
 where starts_at > now() and checkin_opens_at <= now();
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at) values
  ('19300000-0000-4000-8000-0000000000e0', 'The Swiss night before', 'swiss', 'closed',
   now() - interval '7 days', now() - interval '7 days 1 hour', now() - interval '7 days'),
  ('19300000-0000-4000-8000-0000000000e1', 'The social meetup', 'casual', 'closed',
   now() - interval '2 microseconds', now() - interval '1 hour', now() - interval '1 minute');
insert into public.event_results (event_id, user_id, place, games_played, game_points) values
  ('19300000-0000-4000-8000-0000000000e0', '19300000-0000-4000-8000-000000000004', 1, 1, 1);
insert into public.event_checkins (event_id, user_id)
select '19300000-0000-4000-8000-0000000000e1', id from public.profiles where id::text like '19300000-%' and display_name <> 'Xan';
insert into public.rounds (id, event_id, number, status, pairing, started_at) values
  ('19300000-0000-4000-8000-0000000000a1', '19300000-0000-4000-8000-0000000000e1', 1, 'complete', 'casual', now() - interval '1 hour');
insert into public.games (round_id, board, white_id, black_id, kind) values
  ('19300000-0000-4000-8000-0000000000a1', 1, '19300000-0000-4000-8000-000000000001', '19300000-0000-4000-8000-000000000002', 'casual');
select is(
  (select count(*)::integer from public.event_results where event_id = '19300000-0000-4000-8000-0000000000e1'),
  0, 'a social meetup has no results'
);

-- Who is asked -----------------------------------------------------------------------------------------
select tests.login_as('19300000-0000-4000-8000-000000000001');
select results_eq(
  $$ select event_id, name from public.night_feedback_due() $$,
  $$ values ('19300000-0000-4000-8000-0000000000e1'::uuid, 'The social meetup'::text) $$,
  'a player who had a board at a social meetup is asked about it'
);
select tests.login_as('19300000-0000-4000-8000-000000000002');
select isnt_empty($$ select 1 from public.night_feedback_due() $$, 'and so is their opponent');
select tests.login_as('19300000-0000-4000-8000-000000000003');
select is_empty($$ select 1 from public.night_feedback_due() $$, 'someone who checked in and never got a game is not asked');
select throws_ok(
  $$ select public.answer_night_feedback('19300000-0000-4000-8000-0000000000e1', 'great') $$,
  '42501', 'only someone who played a night that has closed can say how it went',
  'and cannot answer'
);
select throws_ok($$ select public.skip_night_feedback('19300000-0000-4000-8000-0000000000e1') $$, '42501', null, 'or skip');
select tests.login_as('19300000-0000-4000-8000-000000000004');
select throws_ok(
  $$ select public.answer_night_feedback('19300000-0000-4000-8000-0000000000e1', 'great') $$,
  '42501', null, 'nor can someone who was not there'
);
select lives_ok(
  $$ select public.answer_night_feedback('19300000-0000-4000-8000-0000000000e0', 'fine') $$,
  'a night with results takes its player''s answer as before'
);

-- One turn ---------------------------------------------------------------------------------------------
select tests.login_as('19300000-0000-4000-8000-000000000001');
select lives_ok(
  $$ select public.answer_night_feedback('19300000-0000-4000-8000-0000000000e1', 'great') $$,
  'the social meetup''s player answers'
);
select throws_ok(
  $$ select public.skip_night_feedback('19300000-0000-4000-8000-0000000000e1') $$,
  '23505', null, 'once'
);
select is_empty($$ select 1 from public.night_feedback_due() $$, 'and is not asked again');
select tests.login_as('19300000-0000-4000-8000-000000000002');
select lives_ok($$ select public.skip_night_feedback('19300000-0000-4000-8000-0000000000e1') $$, 'their opponent may skip');

-- Who may ask the helper ----------------------------------------------------------------------------------
select is(public.played_night('19300000-0000-4000-8000-0000000000e1'), true, 'played_night answers for the caller');
select tests.login_as('19300000-0000-4000-8000-000000000003');
select is(public.played_night('19300000-0000-4000-8000-0000000000e1'), false, 'and says no for someone with no game');
select tests.login_anon();
select throws_ok($$ select public.played_night('19300000-0000-4000-8000-0000000000e1') $$, '42501', null, 'an anonymous visitor cannot call it');
select tests.logout();

select * from finish();
rollback;
