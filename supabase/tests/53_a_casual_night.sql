-- A casual night: one round,
-- paired by pair_casual_night() for everyone checked in, by club rating as neighbours, the lower
-- rated White and the last to check in waiting when the room is odd; unrated games, no reports, no
-- season; closed by close_casual_night() with nothing derived written. The same eight players as
-- packages/rules/src/casual.test.ts, so the two pairings are tested against each other.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('54000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

-- The boards of a night, as "board: white v black" with the players' numbers.
create or replace function tests.boards(p_event uuid)
returns text[] language sql security definer set search_path = '' as $$
  select coalesce(array_agg(format('%s: %s v %s', g.board, right(g.white_id::text, 1), right(g.black_id::text, 1)) order by g.board), '{}')
    from public.games g join public.rounds r on r.id = g.round_id
   where r.event_id = p_event;
$$;
grant execute on function tests.boards(uuid) to authenticated;

-- Eight players: two level on 1200 and two on 400, checked in a minute apart; Olu organizes.
select tests.create_user(tests.id(n::text), 'Casual ' || n) from generate_series(1, 8) n;
select tests.create_user(tests.id('9'), 'Olu Fiftythree', 'organizer');
update public.ratings r set rating = x.rating
  from (values (1, 1500), (2, 1200), (3, 1200), (4, 900), (5, 800), (6, 700), (7, 400), (8, 400)) as x(n, rating)
 where r.user_id = tests.id(x.n::text);

insert into public.seasons (id, name, starts_on, ends_on) values (tests.id('5e'), 'Fiftythree season', current_date - 30, current_date + 30);

-- What a casual night is -------------------------------------------------------------------------------
select tests.login_as(tests.id('9'));
select lives_ok(
  format($$ insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
            values (%L, 'Casual even', 'casual', 'open', now(), now() - interval '1 hour', now() + interval '3 hours'),
                   (%L, 'Casual odd', 'casual', 'open', now(), now() - interval '1 hour', now() + interval '3 hours') $$,
         tests.id('e1'), tests.id('e2')),
  'an organizer makes a casual night'
);
select results_eq(
  format('select format::text, season_id is null, settings ? %L from public.events where id = %L', 'rounds', tests.id('e1')),
  $$ values ('casual', true, false) $$,
  'a casual night has no season and no planned rounds'
);
select throws_ok(
  format($$ insert into public.events (name, format, season_id, starts_at, checkin_opens_at, checkin_closes_at)
            values ('Casual in a season', 'casual', %L, now(), now() - interval '1 hour', now() + interval '1 hour') $$, tests.id('5e')),
  '23514', null, 'a casual night belongs to no season'
);
select throws_ok(
  $$ insert into public.events (name, format, settings, starts_at, checkin_opens_at, checkin_closes_at)
     values ('Casual with rounds', 'casual', '{"rounds": 3}', now(), now() - interval '1 hour', now() + interval '1 hour') $$,
  '23514', null, 'and has no rounds to plan'
);
select tests.logout();

insert into public.event_checkins (event_id, user_id, checked_in_at)
select tests.id('e1'), tests.id(n::text), now() - interval '1 hour' + n * interval '1 minute' from generate_series(1, 8) n;
-- The odd room: players 1 to 7, and player 3 checks in last.
insert into public.event_checkins (event_id, user_id, checked_in_at)
select tests.id('e2'), tests.id(n::text), now() - interval '1 hour' + (case when n = 3 then 30 else n end) * interval '1 minute'
  from generate_series(1, 7) n;

-- Who pairs it --------------------------------------------------------------------------------------------
-- Through the casual-night function: pair_casual_night_as() writes as the
-- person, so the function itself still checks they run the night. No browser calls it.
select tests.logout();
select throws_ok(format('select public.pair_casual_night_as(%L, %L)', tests.id('1'), tests.id('e1')), '42501', 'only an organizer or an admin pairs a night',
  'a player cannot pair a casual night');
select ok(
  not has_function_privilege('authenticated', 'public.pair_casual_night(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.pair_casual_night(uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.close_casual_night(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.close_casual_night(uuid)', 'EXECUTE'),
  'neither the browser nor an anonymous visitor calls pair_casual_night() or close_casual_night()');
select ok(
  not has_function_privilege('authenticated', 'public.pair_casual_night_as(uuid, uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.close_casual_night_as(uuid, uuid)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.pair_casual_night_as(uuid, uuid)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.close_casual_night_as(uuid, uuid)', 'EXECUTE'),
  'and writing as someone is the service role''s alone');
select tests.login_as_browser(tests.id('9'));
select throws_ok(format('select public.pair_casual_night(%L)', tests.id('e1')), '42501', null, 'an organizer''s own browser is refused too');
select tests.logout();

-- The pairing ---------------------------------------------------------------------------------------------
select is(
  (public.pair_casual_night_as(tests.id('9'), tests.id('e1')) - 'round'),
  '{"paired": true, "boards": 4, "waiting": null}'::jsonb,
  'Olu pairs the even room: four boards, nobody waiting'
);
select is(tests.boards(tests.id('e1')), array['1: 2 v 1', '2: 4 v 3', '3: 6 v 5', '4: 8 v 7'],
  'neighbours by club rating, the lower rated White, a tie broken by id (as pairCasualNight() pairs them)');
select is(public.pair_casual_night_as(tests.id('9'), tests.id('e1')), '{"paired": false}'::jsonb, 'pairing it again pairs nothing');
select is(
  (public.pair_casual_night_as(tests.id('9'), tests.id('e2')) - 'round'),
  jsonb_build_object('paired', true, 'boards', 3, 'waiting', tests.id('3')),
  'the odd room: three boards, and the last to check in waits'
);
select is(tests.boards(tests.id('e2')), array['1: 2 v 1', '2: 5 v 4', '3: 7 v 6'], 'and the rest are paired as neighbours');
select tests.logout();
select results_eq(
  format($$ select r.number::integer, r.pairing::text, count(*)::integer, bool_and(g.kind = 'casual'), bool_or(g.rated)
              from public.rounds r join public.games g on g.round_id = r.id
             where r.event_id = %L group by r.number, r.pairing $$, tests.id('e1')),
  $$ values (1, 'casual', 4, true, false) $$,
  'one round, paired as casual, its games casual and unrated'
);

-- A night that isn't one, and too few to pair -----------------------------------------------------------------
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at) values
  (tests.id('e3'), 'Swiss', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour'),
  (tests.id('e4'), 'Casual draft', 'casual', 'draft', now(), now() - interval '1 hour', now() + interval '1 hour'),
  (tests.id('e5'), 'Casual alone', 'casual', 'open', now(), now() - interval '1 hour', now() + interval '1 hour');
insert into public.event_checkins (event_id, user_id) values (tests.id('e5'), tests.id('1'));
select throws_ok(format('select public.pair_casual_night_as(%L, %L)', tests.id('9'), tests.id('e3')), 'FSK01', null, 'a Swiss night is not paired this way');
select throws_ok(format('select public.pair_casual_night_as(%L, %L)', tests.id('9'), tests.id('e4')), 'FSK01', null, 'nor a draft');
select throws_ok(format('select public.pair_casual_night_as(%L, %L)', tests.id('9'), tests.id('e5')), 'FSK02', null, 'one player checked in is too few');
select throws_ok(format('select public.pair_casual_night_as(%L, %L)', tests.id('9'), tests.id('ffff')), 'P0002', null, 'a night that does not exist is named as such');
select tests.logout();

-- Nobody reports ---------------------------------------------------------------------------------------------
select tests.login_as(tests.id('2'));
select throws_ok(
  format($$ insert into public.result_submissions (game_id, submitted_by, result)
            select g.id, %L, '1-0' from public.games g join public.rounds r on r.id = g.round_id where r.event_id = %L and g.board = 1 $$,
         tests.id('2'), tests.id('e1')),
  '23514', null, 'a player cannot report a casual game'
);
select throws_ok(
  format($$ insert into public.no_show_claims (game_id, claimed_by, absent_user_id)
            select g.id, %L, %L from public.games g join public.rounds r on r.id = g.round_id where r.event_id = %L and g.board = 1 $$,
         tests.id('2'), tests.id('1'), tests.id('e1')),
  '23514', null, 'nor say the opponent isn''t here'
);
select tests.logout();
select is((select count(*)::integer from public.rating_history h join public.games g on g.id = h.game_id join public.rounds r on r.id = g.round_id
            where r.event_id in (tests.id('e1'), tests.id('e2'))), 0, 'no rating history for a casual night');

-- Its format stays ---------------------------------------------------------------------------------------------
select tests.login_as(tests.id('9'));
select throws_ok(format($$ update public.events set format = 'swiss', settings = '{"rounds": 3}' where id = %L $$, tests.id('e1')),
  '23514', 'A night that has had a round paired keeps its format.', 'a paired casual night cannot become a Swiss one');
select lives_ok(format($$ update public.events set format = 'swiss', settings = '{"rounds": 3}' where id = %L $$, tests.id('e4')),
  'a casual draft with no round can');

-- Closing it ---------------------------------------------------------------------------------------------------
select tests.logout();
select throws_ok(format('select public.close_casual_night_as(%L, %L)', tests.id('1'), tests.id('e1')), '42501', 'only an organizer or an admin closes a night', 'a player cannot close it');
select throws_ok(format('select public.close_casual_night_as(%L, %L)', tests.id('9'), tests.id('e3')), 'FSK01', null, 'a Swiss night is not closed this way');
select is(public.close_casual_night_as(tests.id('9'), tests.id('e1')), '{"closed": true}'::jsonb, 'Olu closes the casual night');
select is(public.close_casual_night_as(tests.id('9'), tests.id('e1')), '{"closed": false}'::jsonb, 'a second time changes nothing');
select results_eq(
  format($$ select e.status::text, (select bool_and(r.status = 'complete') from public.rounds r where r.event_id = e.id),
                   (select count(*)::integer from public.event_results x where x.event_id = e.id)
              from public.events e where e.id = %L $$, tests.id('e1')),
  $$ values ('closed', true, 0) $$,
  'closed, its round complete, and no table written'
);
select tests.login_as(tests.id('9'));
select ok(
  exists (select 1 from public.came_back_nights() c where c.event_id = tests.id('e1')),
  'turning up counts as a night played: the came-back board counts it'
);
select tests.logout();

select * from finish();
rollback;
