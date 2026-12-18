-- Closing a night and working its results out again: close_night() and
-- rewrite_night_results(), which the close-night and recompute-standings edge functions call with
-- the service role. The results themselves are worked out in packages/rules and tested there and
-- in supabase/functions/tests; here they are given, and the test checks what is done with them.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- Every game of a night and its result, as the edge function sends them.
create or replace function tests.seen(p_event uuid)
returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_array(g.id, g.result)), '[]'::jsonb)
    from public.games g join public.rounds r on r.id = g.round_id
   where r.event_id = p_event;
$$;
grant execute on function tests.seen(uuid) to service_role;

select tests.create_user('75000000-0000-4000-8000-000000000001', 'Ana');
select tests.create_user('75000000-0000-4000-8000-000000000002', 'Bo');
select tests.create_user('75000000-0000-4000-8000-000000000003', 'Cy');
select tests.create_user('75000000-0000-4000-8000-000000000004', 'Di');
select tests.create_user('75000000-0000-4000-8000-000000000011', 'Olu', 'organizer');
select tests.create_user('75000000-0000-4000-8000-000000000012', 'Pat');

insert into public.seasons (id, name, starts_on, ends_on) values ('75000000-0000-4000-8000-00000000c001', 'Test season', current_date - 30, current_date + 30);
insert into public.events (id, season_id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  ('75000000-0000-4000-8000-00000000e001', '75000000-0000-4000-8000-00000000c001', 'Night one', 'swiss', 'open', now() - interval '3 hours', now() - interval '4 hours', now() - interval '3 hours', '{"rounds": 5}'),
  ('75000000-0000-4000-8000-00000000e002', '75000000-0000-4000-8000-00000000c001', 'Night two', 'swiss', 'open', now() - interval '2 hours', now() - interval '3 hours', now() - interval '2 hours', '{"rounds": 5}'),
  ('75000000-0000-4000-8000-00000000e003', '75000000-0000-4000-8000-00000000c001', 'Night three', 'swiss', 'open', now() - interval '1 hour', now() - interval '2 hours', now() - interval '1 hour', '{"rounds": 5}'),
  ('75000000-0000-4000-8000-00000000e004', '75000000-0000-4000-8000-00000000c001', 'A Ladder night', 'ladder', 'open', now(), now() - interval '1 hour', now(), '{}');
insert into public.rounds (id, event_id, number, status) values
  ('75000000-0000-4000-8000-000000000001', '75000000-0000-4000-8000-00000000e001', 1, 'complete'),
  ('75000000-0000-4000-8000-000000000002', '75000000-0000-4000-8000-00000000e001', 2, 'in_progress'),
  ('75000000-0000-4000-8000-000000000003', '75000000-0000-4000-8000-00000000e003', 1, 'in_progress');
-- Night one, two rounds of a planned five: round 1 is final but for a draw nobody confirmed, and
-- round 2's second board has no result yet.
insert into public.games (round_id, board, white_id, black_id, result, result_status, result_submitted_at) values
  ('75000000-0000-4000-8000-000000000001', 1, '75000000-0000-4000-8000-000000000001', '75000000-0000-4000-8000-000000000002', '1-0', 'final', now()),
  ('75000000-0000-4000-8000-000000000001', 2, '75000000-0000-4000-8000-000000000003', '75000000-0000-4000-8000-000000000004', '1/2-1/2', 'submitted', now()),
  ('75000000-0000-4000-8000-000000000002', 1, '75000000-0000-4000-8000-000000000001', '75000000-0000-4000-8000-000000000003', '1-0', 'final', now()),
  ('75000000-0000-4000-8000-000000000002', 2, '75000000-0000-4000-8000-000000000004', '75000000-0000-4000-8000-000000000002', null, 'pending', null),
  ('75000000-0000-4000-8000-000000000003', 1, '75000000-0000-4000-8000-000000000002', '75000000-0000-4000-8000-000000000001', '1-0', 'final', now());

-- Who may call them --------------------------------------------------------------------------------
select tests.login_as('75000000-0000-4000-8000-000000000011');
select throws_ok($$ select public.close_night('75000000-0000-4000-8000-00000000e001', '[]', '[]', '75000000-0000-4000-8000-000000000011') $$, '42501', null,
  'an organizer cannot call close_night() through the API');
select throws_ok($$ select public.rewrite_night_results('75000000-0000-4000-8000-00000000e001', '[]', '[]', '75000000-0000-4000-8000-000000000011') $$, '42501', null,
  'nor rewrite_night_results()');
select throws_ok($$ select public.rebuild_season_standings('75000000-0000-4000-8000-00000000c001') $$, '42501', null,
  'nor the helpers behind them');
select tests.login_anon();
select throws_ok($$ select public.close_night('75000000-0000-4000-8000-00000000e001', '[]', '[]', '75000000-0000-4000-8000-000000000011') $$, '42501', null,
  'nor can an anonymous visitor');
select tests.login_service_role();
select throws_ok($$ select public.close_night('75000000-0000-4000-8000-00000000e001', '[]', tests.seen('75000000-0000-4000-8000-00000000e001'), '75000000-0000-4000-8000-000000000012') $$, '42501',
  'only an organizer or an admin can close a night', 'the service role cannot close a night for a player');
select throws_ok($$ select public.close_night('75000000-0000-4000-8000-00000000eeee', '[]', '[]', '75000000-0000-4000-8000-000000000011') $$,
  'P0002', null, 'a night that does not exist is not found');

-- What holds closing up ------------------------------------------------------------------------------
select throws_ok($$ select public.close_night('75000000-0000-4000-8000-00000000e001', jsonb_build_array(jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000001', 'place', 1, 'games_played', 2, 'game_points', 2, 'season_points', 20, 'wins', 2, 'draws', 0, 'losses', 0, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000002', 'place', 2, 'games_played', 2, 'game_points', 1, 'season_points', 12, 'wins', 1, 'draws', 0, 'losses', 1, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000003', 'place', 3, 'games_played', 2, 'game_points', 0.5, 'season_points', 8, 'wins', 0, 'draws', 1, 'losses', 1, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000004', 'place', 3, 'games_played', 2, 'game_points', 0.5, 'season_points', 8, 'wins', 0, 'draws', 1, 'losses', 1, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0)), '[]', '75000000-0000-4000-8000-000000000011') $$,
  'FSC01', 'the night changed while its results were being worked out', 'results worked out from an old view are refused');
select throws_ok($$ select public.close_night('75000000-0000-4000-8000-00000000e001', jsonb_build_array(jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000001', 'place', 1, 'games_played', 2, 'game_points', 2, 'season_points', 20, 'wins', 2, 'draws', 0, 'losses', 0, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000002', 'place', 2, 'games_played', 2, 'game_points', 1, 'season_points', 12, 'wins', 1, 'draws', 0, 'losses', 1, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000003', 'place', 3, 'games_played', 2, 'game_points', 0.5, 'season_points', 8, 'wins', 0, 'draws', 1, 'losses', 1, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000004', 'place', 3, 'games_played', 2, 'game_points', 0.5, 'season_points', 8, 'wins', 0, 'draws', 1, 'losses', 1, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0)), tests.seen('75000000-0000-4000-8000-00000000e001'), '75000000-0000-4000-8000-000000000011') $$,
  'FSC02', 'the night has games that are not settled: round 2 board 2', 'a game with no result holds it up, by round and board');
select tests.logout();
update public.games set result = '0-1', result_status = 'flagged', result_submitted_at = now()
 where round_id = '75000000-0000-4000-8000-000000000002' and board = 2;
select tests.login_service_role();
select throws_ok($$ select public.close_night('75000000-0000-4000-8000-00000000e001', jsonb_build_array(jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000001', 'place', 1, 'games_played', 2, 'game_points', 2, 'season_points', 20, 'wins', 2, 'draws', 0, 'losses', 0, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000002', 'place', 2, 'games_played', 2, 'game_points', 1, 'season_points', 12, 'wins', 1, 'draws', 0, 'losses', 1, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000003', 'place', 3, 'games_played', 2, 'game_points', 0.5, 'season_points', 8, 'wins', 0, 'draws', 1, 'losses', 1, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000004', 'place', 3, 'games_played', 2, 'game_points', 0.5, 'season_points', 8, 'wins', 0, 'draws', 1, 'losses', 1, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0)), tests.seen('75000000-0000-4000-8000-00000000e001'), '75000000-0000-4000-8000-000000000011') $$,
  'FSC02', 'the night has games that are not settled: round 2 board 2', 'so does a disputed one');
select throws_ok($$ select public.close_night('75000000-0000-4000-8000-00000000e002', '[]', tests.seen('75000000-0000-4000-8000-00000000e002'), '75000000-0000-4000-8000-000000000011') $$,
  'FSC02', 'nothing was paired tonight', 'a night with no rounds is not closed');
select throws_ok($$ select public.close_night('75000000-0000-4000-8000-00000000e004', '[]', tests.seen('75000000-0000-4000-8000-00000000e004'), '75000000-0000-4000-8000-000000000011') $$,
  'FSC04', 'the event is not an open Swiss night', 'a Ladder night is not closed here');
select tests.logout();
update public.games set result_status = 'submitted' where round_id = '75000000-0000-4000-8000-000000000002' and board = 2;
select tests.login_service_role();
select throws_ok(
  $$ select public.close_night('75000000-0000-4000-8000-00000000e001', jsonb_build_array(jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000012', 'place', 1)), tests.seen('75000000-0000-4000-8000-00000000e001'), '75000000-0000-4000-8000-000000000011') $$,
  '22023', 'a result is for someone who did not play tonight', 'a result for someone who did not play is refused');

-- Close ------------------------------------------------------------------------------------------------
select is(public.close_night('75000000-0000-4000-8000-00000000e001', jsonb_build_array(jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000001', 'place', 1, 'games_played', 2, 'game_points', 2, 'season_points', 20, 'wins', 2, 'draws', 0, 'losses', 0, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000002', 'place', 2, 'games_played', 2, 'game_points', 1, 'season_points', 12, 'wins', 1, 'draws', 0, 'losses', 1, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000003', 'place', 3, 'games_played', 2, 'game_points', 0.5, 'season_points', 8, 'wins', 0, 'draws', 1, 'losses', 1, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000004', 'place', 3, 'games_played', 2, 'game_points', 0.5, 'season_points', 8, 'wins', 0, 'draws', 1, 'losses', 1, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0)), tests.seen('75000000-0000-4000-8000-00000000e001'), '75000000-0000-4000-8000-000000000011') ->> 'closed', 'true',
  'night one closes after two of its five rounds');
select tests.logout();
select is((select status::text from public.events where id = '75000000-0000-4000-8000-00000000e001'), 'closed', 'the night is closed');
select results_eq(
  $$ select r.number::integer, g.board::integer, g.result_status::text
       from public.games g join public.rounds r on r.id = g.round_id
      where r.event_id = '75000000-0000-4000-8000-00000000e001' order by r.number, g.board $$,
  $$ values (1, 1, 'final'::text), (1, 2, 'final'), (2, 1, 'final'), (2, 2, 'final') $$,
  'every reported result of every round is final, the unconfirmed draw of round 1 too'
);
select is((select array_agg(status::text order by number) from public.rounds where event_id = '75000000-0000-4000-8000-00000000e001'),
  array['complete', 'complete'], 'and every round is complete');
select results_eq(
  $$ select user_id, place::integer, games_played, game_points, season_points, wins, draws, losses
       from public.event_results where event_id = '75000000-0000-4000-8000-00000000e001' order by place, user_id $$,
  $$ values ('75000000-0000-4000-8000-000000000001'::uuid, 1, 2, 2.0, 20.0, 2, 0, 0),
            ('75000000-0000-4000-8000-000000000002'::uuid, 2, 2, 1.0, 12.0, 1, 0, 1),
            ('75000000-0000-4000-8000-000000000003'::uuid, 3, 2, 0.5, 8.0, 0, 1, 1),
            ('75000000-0000-4000-8000-000000000004'::uuid, 3, 2, 0.5, 8.0, 0, 1, 1) $$,
  'the night''s results are written as given'
);
select results_eq(
  $$ select user_id, points, nights_played, wins, draws, losses
       from public.season_standings where season_id = '75000000-0000-4000-8000-00000000c001' order by user_id $$,
  $$ values ('75000000-0000-4000-8000-000000000001'::uuid, 20.0, 1, 2, 0, 0), ('75000000-0000-4000-8000-000000000002'::uuid, 12.0, 1, 1, 0, 1),
            ('75000000-0000-4000-8000-000000000003'::uuid, 8.0, 1, 0, 1, 1), ('75000000-0000-4000-8000-000000000004'::uuid, 8.0, 1, 0, 1, 1) $$,
  'and the season is the sum of its closed nights: this one'
);
select results_eq(
  $$ select table_name, action, count(*)::integer from public.audit_log
      where actor_id = '75000000-0000-4000-8000-000000000011' group by table_name, action order by table_name, action $$,
  $$ values ('event_results'::text, 'INSERT'::text, 1), ('events', 'UPDATE', 1), ('games', 'UPDATE', 2), ('rounds', 'UPDATE', 1) $$,
  'closing is audited against the organizer: the results, the night, two games made final, round 2 completed'
);
select is(
  (select (old_value ->> 'status') || '>' || (new_value ->> 'status') from public.audit_log
    where actor_id = '75000000-0000-4000-8000-000000000011' and table_name = 'events'),
  'open>closed', 'with the night before and after'
);
select tests.login_service_role();
select is(public.close_night('75000000-0000-4000-8000-00000000e001', '[]', '[]', '75000000-0000-4000-8000-000000000011') ->> 'closed', 'false',
  'closing it again is not a failure, and needs nothing');
select tests.logout();
select is((select count(*)::integer from public.event_results where event_id = '75000000-0000-4000-8000-00000000e001'), 4, 'and changes nothing');

-- A second closed night adds to the season --------------------------------------------------------------
select tests.login_service_role();
select is(public.close_night('75000000-0000-4000-8000-00000000e003', jsonb_build_array(jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000002', 'place', 1, 'games_played', 1, 'game_points', 1, 'season_points', 10, 'wins', 1, 'draws', 0, 'losses', 0, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000001', 'place', 2, 'games_played', 1, 'game_points', 0, 'season_points', 2, 'wins', 0, 'draws', 0, 'losses', 1, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0)), tests.seen('75000000-0000-4000-8000-00000000e003'), '75000000-0000-4000-8000-000000000011') ->> 'closed', 'true', 'night three closes');
select tests.logout();
select results_eq(
  $$ select user_id, points, nights_played, wins, losses from public.season_standings
      where season_id = '75000000-0000-4000-8000-00000000c001' order by user_id $$,
  $$ values ('75000000-0000-4000-8000-000000000001'::uuid, 22.0, 2, 2, 1), ('75000000-0000-4000-8000-000000000002'::uuid, 22.0, 2, 2, 1), ('75000000-0000-4000-8000-000000000003'::uuid, 8.0, 1, 0, 1), ('75000000-0000-4000-8000-000000000004'::uuid, 8.0, 1, 0, 1) $$,
  'the season adds the two closed nights up; night two, still open, counts for nothing'
);

-- Work the results out again after a correction -----------------------------------------------------------
select tests.login_service_role();
select throws_ok($$ select public.rewrite_night_results('75000000-0000-4000-8000-00000000e002', '[]', tests.seen('75000000-0000-4000-8000-00000000e002'), '75000000-0000-4000-8000-000000000011') $$,
  'FSC04', 'only a closed night''s results are worked out again', 'an open night''s results are not rewritten');
select tests.logout();
-- The organizer corrects round 2's second board: Di beat Bo, it turns out, not the other way.
update public.games set result = '1-0' where round_id = '75000000-0000-4000-8000-000000000002' and board = 2;
select tests.login_service_role();
select throws_ok($$ select public.rewrite_night_results('75000000-0000-4000-8000-00000000e001', jsonb_build_array(jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000001', 'place', 1, 'games_played', 2, 'game_points', 2, 'season_points', 20, 'wins', 2, 'draws', 0, 'losses', 0, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000003', 'place', 2, 'games_played', 2, 'game_points', 1.5, 'season_points', 16, 'wins', 1, 'draws', 1, 'losses', 0, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000004', 'place', 3, 'games_played', 2, 'game_points', 0.5, 'season_points', 8, 'wins', 0, 'draws', 1, 'losses', 1, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000002', 'place', 4, 'games_played', 2, 'game_points', 0, 'season_points', 4, 'wins', 0, 'draws', 0, 'losses', 2, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0)), '[]', '75000000-0000-4000-8000-000000000011') $$,
  'FSC01', 'the night changed while its results were being worked out', 'results worked out from an old view are refused here too');
select is(public.rewrite_night_results('75000000-0000-4000-8000-00000000e001', jsonb_build_array(jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000001', 'place', 1, 'games_played', 2, 'game_points', 2, 'season_points', 20, 'wins', 2, 'draws', 0, 'losses', 0, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000003', 'place', 2, 'games_played', 2, 'game_points', 1.5, 'season_points', 16, 'wins', 1, 'draws', 1, 'losses', 0, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000004', 'place', 3, 'games_played', 2, 'game_points', 0.5, 'season_points', 8, 'wins', 0, 'draws', 1, 'losses', 1, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000002', 'place', 4, 'games_played', 2, 'game_points', 0, 'season_points', 4, 'wins', 0, 'draws', 0, 'losses', 2, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0)), tests.seen('75000000-0000-4000-8000-00000000e001'), '75000000-0000-4000-8000-000000000011') ->> 'changed', 'true',
  'the corrected night is written again');
select tests.logout();
select results_eq(
  $$ select user_id, place::integer, season_points from public.event_results where event_id = '75000000-0000-4000-8000-00000000e001' order by place $$,
  $$ values ('75000000-0000-4000-8000-000000000001'::uuid, 1, 20.0), ('75000000-0000-4000-8000-000000000003'::uuid, 2, 16.0), ('75000000-0000-4000-8000-000000000004'::uuid, 3, 8.0), ('75000000-0000-4000-8000-000000000002'::uuid, 4, 4.0) $$,
  'the night''s table follows the correction'
);
select results_eq(
  $$ select user_id, points from public.season_standings where season_id = '75000000-0000-4000-8000-00000000c001' order by user_id $$,
  $$ values ('75000000-0000-4000-8000-000000000001'::uuid, 22.0), ('75000000-0000-4000-8000-000000000002'::uuid, 14.0), ('75000000-0000-4000-8000-000000000003'::uuid, 16.0), ('75000000-0000-4000-8000-000000000004'::uuid, 8.0) $$,
  'and so does the season'
);
select is(
  (select (old_value -> 1 ->> 'user_id') || ' > ' || (new_value -> 1 ->> 'user_id') from public.audit_log
    where actor_id = '75000000-0000-4000-8000-000000000011' and table_name = 'event_results' and action = 'UPDATE'),
  '75000000-0000-4000-8000-000000000002' || ' > ' || '75000000-0000-4000-8000-000000000003',
  'the rewrite is audited with the table before and after'
);
select tests.login_service_role();
select is(public.rewrite_night_results('75000000-0000-4000-8000-00000000e001', jsonb_build_array(jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000001', 'place', 1, 'games_played', 2, 'game_points', 2, 'season_points', 20, 'wins', 2, 'draws', 0, 'losses', 0, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000003', 'place', 2, 'games_played', 2, 'game_points', 1.5, 'season_points', 16, 'wins', 1, 'draws', 1, 'losses', 0, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000004', 'place', 3, 'games_played', 2, 'game_points', 0.5, 'season_points', 8, 'wins', 0, 'draws', 1, 'losses', 1, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000002', 'place', 4, 'games_played', 2, 'game_points', 0, 'season_points', 4, 'wins', 0, 'draws', 0, 'losses', 2, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0)), tests.seen('75000000-0000-4000-8000-00000000e001'), '75000000-0000-4000-8000-000000000011') ->> 'changed', 'false',
  'writing the same results again changes nothing');
select tests.logout();
select is((select count(*)::integer from public.audit_log where actor_id = '75000000-0000-4000-8000-000000000011' and table_name = 'event_results' and action = 'UPDATE'), 1,
  'and audits nothing new');
-- A game sent back to no result holds the rewrite up until it is settled.
update public.games set result_status = 'pending' where round_id = '75000000-0000-4000-8000-000000000002' and board = 2;
select tests.login_service_role();
select throws_ok($$ select public.rewrite_night_results('75000000-0000-4000-8000-00000000e001', jsonb_build_array(jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000001', 'place', 1, 'games_played', 2, 'game_points', 2, 'season_points', 20, 'wins', 2, 'draws', 0, 'losses', 0, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000003', 'place', 2, 'games_played', 2, 'game_points', 1.5, 'season_points', 16, 'wins', 1, 'draws', 1, 'losses', 0, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000004', 'place', 3, 'games_played', 2, 'game_points', 0.5, 'season_points', 8, 'wins', 0, 'draws', 1, 'losses', 1, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0), jsonb_build_object('user_id', '75000000-0000-4000-8000-000000000002', 'place', 4, 'games_played', 2, 'game_points', 0, 'season_points', 4, 'wins', 0, 'draws', 0, 'losses', 2, 'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0)), tests.seen('75000000-0000-4000-8000-00000000e001'), '75000000-0000-4000-8000-000000000011') $$,
  'FSC02', 'the night has games that are not settled: round 2 board 2', 'a game sent back to no result holds the rewrite up');
select tests.logout();

select * from finish();
rollback;
