-- A Ladder night seated and closed by the server:
-- seat_quads(), unseat_quads() and close_ladder_night() are the
-- service role's alone and check the actor; seating writes the quads, their members in seat order,
-- every game of every round with its section, and tonight's newcomers on the season's ladder;
-- players report a ladder game as any other; the seating is taken back only while nobody has
-- played, and unpair_round() leaves a Ladder night's rounds alone; closing settles the night and
-- writes its results with the quad, the armageddon winner, the whole ladder with missed weeks, and
-- the season with quads won; and every refusal the edge functions read the night again on.
-- Players read the new columns; nobody writes them through the API.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('64000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

-- Every game of a night and its result, as the edge functions send it.
create or replace function tests.seen(p_event uuid)
returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_array(g.id, g.result::text)), '[]'::jsonb)
    from public.games g join public.rounds r on r.id = g.round_id where r.event_id = p_event;
$$;
grant execute on function tests.seen(uuid) to service_role;

create or replace function tests.game(p_event uuid, p_round integer, p_board integer)
returns uuid language sql as $$
  select g.id from public.games g join public.rounds r on r.id = g.round_id
   where r.event_id = p_event and r.number = p_round and g.board = p_board;
$$;
grant execute on function tests.game(uuid, integer, integer) to authenticated, service_role;

-- The ladder of the season, top first, as the functions read it.
create or replace function tests.ladder(p_season uuid)
returns jsonb language sql as $$
  select coalesce(jsonb_agg(to_jsonb(user_id::text) order by rank, user_id), '[]'::jsonb)
    from public.ladder_positions where season_id = p_season;
$$;
grant execute on function tests.ladder(uuid) to service_role;

select tests.create_user(tests.id('1'), 'Ana Sixtyfour');
select tests.create_user(tests.id('2'), 'Ben Sixtyfour');
select tests.create_user(tests.id('3'), 'Cy Sixtyfour');
select tests.create_user(tests.id('4'), 'Di Sixtyfour');
select tests.create_user(tests.id('5'), 'Eli Sixtyfour');
select tests.create_user(tests.id('8'), 'Org Sixtyfour', 'organizer');

insert into public.seasons (id, name, starts_on, ends_on, format)
values (tests.id('c1'), 'Ladder Sixtyfour', current_date - 30, current_date + 30, 'ladder');
insert into public.events (id, season_id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
values
  (tests.id('e1'), tests.id('c1'), 'Week 1', 'ladder', 'open', now(), now() - interval '1 hour', now() + interval '1 hour'),
  (tests.id('e2'), tests.id('c1'), 'Week 2', 'ladder', 'open', now() + interval '7 days', now() - interval '1 hour', now() + interval '8 days'),
  (tests.id('e3'), null, 'A Swiss', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour');
insert into public.event_checkins (event_id, user_id)
select tests.id('e1'), tests.id(n::text) from generate_series(1, 4) n;

-- What seat-quads sends for Week 1: one quad of the four, first night, so they are all new.
create or replace function tests.quads() returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('number', 1, 'label', 'Quad 1', 'players',
    jsonb_build_array(tests.id('1'), tests.id('2'), tests.id('3'), tests.id('4'))));
$$;
create or replace function tests.boards() returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('quad', 1, 'round', r, 'board', b, 'white', tests.id(w), 'black', tests.id(k)))
    from (values (1, 1, '1', '4'), (1, 2, '3', '2'), (2, 1, '3', '1'), (2, 2, '2', '4'), (3, 1, '1', '2'), (3, 2, '4', '3'))
      as x(r, b, w, k);
$$;
create or replace function tests.everyone() returns jsonb language sql as $$
  select jsonb_build_array(tests.id('1'), tests.id('2'), tests.id('3'), tests.id('4'));
$$;
grant execute on function tests.quads(), tests.boards(), tests.everyone() to service_role;

-- 1. Who may call them ------------------------------------------------------------------------------

select ok(not has_function_privilege('authenticated', 'public.seat_quads(uuid, jsonb, jsonb, jsonb, jsonb, jsonb, uuid)', 'execute')
      and not has_function_privilege('anon', 'public.seat_quads(uuid, jsonb, jsonb, jsonb, jsonb, jsonb, uuid)', 'execute')
      and has_function_privilege('service_role', 'public.seat_quads(uuid, jsonb, jsonb, jsonb, jsonb, jsonb, uuid)', 'execute'),
  'seat_quads() is the service role''s alone');
select ok(not has_function_privilege('authenticated', 'public.unseat_quads(uuid, uuid)', 'execute')
      and has_function_privilege('service_role', 'public.unseat_quads(uuid, uuid)', 'execute'),
  'unseat_quads() is the service role''s alone');
select ok(not has_function_privilege('authenticated', 'public.close_ladder_night(uuid, jsonb, jsonb, jsonb, jsonb, jsonb, uuid)', 'execute')
      and has_function_privilege('service_role', 'public.close_ladder_night(uuid, jsonb, jsonb, jsonb, jsonb, jsonb, uuid)', 'execute'),
  'close_ladder_night() is the service role''s alone');
select ok(not has_function_privilege('authenticated', 'public.hold_the_ladder(uuid, jsonb)', 'execute')
      and not has_function_privilege('anon', 'public.hold_the_ladder(uuid, jsonb)', 'execute')
      and not has_function_privilege('authenticated', 'public.ladder_snapshot(uuid)', 'execute')
      and not has_function_privilege('authenticated', 'public.renumber_the_ladder(uuid)', 'execute'),
  'the ladder''s helpers are not for the API''s users');

select tests.login_service_role();
select throws_ok(
  format($$ select public.seat_quads(%L, %L, %L, %L, '[]', %L, %L) $$,
         tests.id('e1'), tests.quads(), tests.boards(), tests.everyone(), tests.everyone(), tests.id('1')),
  '42501', null, 'a player cannot seat the quads');

-- 2. What seating refuses ---------------------------------------------------------------------------

select throws_ok(
  format($$ select public.seat_quads(%L, %L, %L, %L, '[]', '[]', %L) $$,
         tests.id('e3'), tests.quads(), tests.boards(), tests.everyone(), tests.id('8')),
  'FSC04', null, 'a Swiss night is not seated');
select throws_ok(
  format($$ select public.seat_quads(%L, %L, %L, %L, '[]', %L, %L) $$,
         tests.id('e1'), tests.quads(), tests.boards(), tests.everyone(),
         jsonb_build_array(tests.id('1'), tests.id('2'), tests.id('3')), tests.id('8')),
  'FSC01', null, 'seating worked out from other players than those checked in is read again');
select throws_ok(
  format($$ select public.seat_quads(%L, %L, %L, %L, %L, %L, %L) $$,
         tests.id('e1'), tests.quads(), tests.boards(), tests.everyone(), jsonb_build_array(tests.id('5')),
         tests.everyone(), tests.id('8')),
  'FSC01', null, 'seating worked out from another ladder than the season''s is read again');
select throws_ok(
  format($$ select public.seat_quads(%L, %L, %L, %L, '[]', %L, %L) $$,
         tests.id('e1'), tests.quads(),
         jsonb_build_array(jsonb_build_object('quad', 1, 'round', 1, 'board', 1, 'white', tests.id('1'), 'black', tests.id('5'))),
         tests.everyone(), tests.everyone(), tests.id('8')),
  '22023', null, 'a game with a player from outside the quad is refused');
select throws_ok(
  format($$ select public.seat_quads(%L, %L, %L, %L, '[]', %L, %L) $$,
         tests.id('e1'), tests.quads(), tests.boards(), jsonb_build_array(tests.id('1')), tests.everyone(), tests.id('8')),
  '22023', null, 'a ladder that leaves someone seated off it is refused');

-- 3. Seating ----------------------------------------------------------------------------------------

select is(
  public.seat_quads(tests.id('e1'), tests.quads(), tests.boards(), tests.everyone(), '[]', tests.everyone(), tests.id('8')),
  '{"created": true}'::jsonb, 'an open Ladder night is seated');
select is(
  public.seat_quads(tests.id('e1'), tests.quads(), tests.boards(), tests.everyone(), '[]', tests.everyone(), tests.id('8')),
  '{"created": false}'::jsonb, 'seating it again changes nothing');
select tests.logout();

select is((select array_agg(label order by number) from public.event_sections where event_id = tests.id('e1')),
  array['Quad 1'], 'one quad');
select is((select array_agg(user_id order by seat) from public.event_section_members where event_id = tests.id('e1')),
  array[tests.id('1'), tests.id('2'), tests.id('3'), tests.id('4')], 'its players in seat order');
select is((select array_agg(number || ' ' || status || ' ' || pairing order by number) from public.rounds where event_id = tests.id('e1')),
  array['1 in_progress round_robin', '2 in_progress round_robin', '3 in_progress round_robin'],
  'every round is written at once, each under way');
select is((select count(*)::integer from public.games g join public.rounds r on r.id = g.round_id
            where r.event_id = tests.id('e1') and g.section_id = (select id from public.event_sections where event_id = tests.id('e1'))
              and g.kind = 'regular' and g.result_status = 'pending'),
  6, 'six rated games, each naming its quad, none with a result');
select is((select jsonb_agg(jsonb_build_array(user_id, rank, quad, missed_weeks, as_of_event_id) order by rank)
             from public.ladder_positions where season_id = tests.id('c1')),
  jsonb_build_array(
    jsonb_build_array(tests.id('1'), 1, 1, 0, tests.id('e1')), jsonb_build_array(tests.id('2'), 2, 1, 0, tests.id('e1')),
    jsonb_build_array(tests.id('3'), 3, 1, 0, tests.id('e1')), jsonb_build_array(tests.id('4'), 4, 1, 0, tests.id('e1'))),
  'the newcomers are on the season''s ladder, as of the night that seated them');
select is((select array_agg(table_name || ' ' || action order by table_name, action) from (
             select distinct table_name, action from public.audit_log where actor_id = tests.id('8')) a),
  array['event_section_members INSERT', 'event_sections INSERT', 'games INSERT', 'ladder_positions INSERT', 'rounds INSERT'],
  'all of it is audited against the organizer');

-- Week 2 of the season cannot be seated while Week 1 is.
insert into public.event_checkins (event_id, user_id) values (tests.id('e2'), tests.id('5')), (tests.id('e2'), tests.id('1'));
select tests.login_service_role();
select throws_ok(
  format($$ select public.seat_quads(%L, %L, %L, %L, %L, %L, %L) $$,
         tests.id('e2'),
         jsonb_build_array(jsonb_build_object('number', 1, 'label', 'Quad 1', 'players', jsonb_build_array(tests.id('1'), tests.id('5')))),
         jsonb_build_array(jsonb_build_object('quad', 1, 'round', 1, 'board', 1, 'white', tests.id('1'), 'black', tests.id('5'))),
         tests.ladder(tests.id('c1')) || jsonb_build_array(tests.id('5')), tests.ladder(tests.id('c1')),
         jsonb_build_array(tests.id('1'), tests.id('5')), tests.id('8')),
  'FSC01', null, 'a night is not seated while another of its season is seated and open');
-- A Ladder night's rounds are not unpaired one by one.
select throws_ok(format($$ select public.unpair_round(%L, 3, %L) $$, tests.id('e1'), tests.id('8')),
  'FSC04', null, 'unpair_round() leaves a Ladder night''s rounds to its seating');
select tests.logout();

-- 4. Players play it as any night --------------------------------------------------------------------

select tests.login_as(tests.id('2'));
select is((select count(*)::integer from public.event_section_members where event_id = tests.id('e1')), 4,
  'a player reads the quads');
select is((select array_agg(missed_weeks) from public.ladder_positions where season_id = tests.id('c1')),
  array[0, 0, 0, 0]::smallint[], 'a player reads the ladder and its missed weeks');
select is((select bool_or(won_armageddon) from public.event_section_members where event_id = tests.id('e1')), false,
  'and who won an armageddon');
select throws_ok(format($$ update public.ladder_positions set missed_weeks = 3 where season_id = %L $$, tests.id('c1')),
  '42501', null, 'a player cannot write the ladder');
-- Round 2 before round 1: quads play at their own pace.
insert into public.result_submissions (game_id, submitted_by, result) values (tests.game(tests.id('e1'), 2, 2), tests.id('2'), '1-0');
select tests.logout();
select is((select result_status::text || ' ' || result::text from public.games where id = tests.game(tests.id('e1'), 2, 2)),
  'final 1-0', 'a reported ladder game stands at once, in any round');

select tests.login_as(tests.id('8'));
select throws_ok(format($$ update public.ladder_positions set rank = 9 where season_id = %L $$, tests.id('c1')),
  '42501', null, 'nor can an organizer, but through the functions');
select tests.logout();
select tests.login_anon();
select throws_ok('select 1 from public.ladder_positions', '42501', null, 'an anonymous visitor reads no ladder');
select tests.logout();

-- 5. Taking the seating back -------------------------------------------------------------------------

select tests.login_service_role();
select throws_ok(format($$ select public.unseat_quads(%L, %L) $$, tests.id('e1'), tests.id('8')),
  'FSC02', null, 'a night where someone has played keeps its seating');
select throws_ok(format($$ select public.unseat_quads(%L, %L) $$, tests.id('e1'), tests.id('3')),
  '42501', null, 'a player cannot take the seating back');
select is(public.unseat_quads(tests.id('e2'), tests.id('8')), '{"deleted": false}'::jsonb,
  'a night with no seating has nothing to take back');
select tests.logout();

-- 6. Closing -----------------------------------------------------------------------------------------

-- The results the edge function would send: every game a draw except 2's win, so 2 wins the quad.
create or replace function tests.results() returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('user_id', tests.id(u), 'section', 1, 'place', p, 'games_played', 3,
         'game_points', gp, 'season_points', sp, 'wins', w, 'draws', d, 'losses', l, 'byes', 0,
         'forfeit_wins', 0, 'forfeit_losses', 0))
    from (values ('2', 1, 2.0, 22, 1, 2, 0), ('1', 2, 1.0, 18, 0, 3, 0), ('3', 3, 1.0, 18, 0, 3, 0), ('4', 4, 0.5, 14, 0, 2, 1))
      as x(u, p, gp, sp, w, d, l);
$$;
create or replace function tests.after() returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('user_id', tests.id(u), 'rank', r, 'quad', 1, 'missed_weeks', 0))
    from (values ('2', 1), ('1', 2), ('3', 3), ('4', 4)) as x(u, r);
$$;
grant execute on function tests.results(), tests.after() to service_role;

select tests.login_service_role();
select throws_ok(
  format($$ select public.close_ladder_night(%L, %L, %L, %L, '[]', %L, %L) $$,
         tests.id('e1'), tests.results(), tests.after(), tests.ladder(tests.id('c1')), tests.seen(tests.id('e1')), tests.id('8')),
  'FSC02', null, 'a night with games to play is not closed');
select tests.logout();

update public.games g set result = case when g.id = tests.game(tests.id('e1'), 2, 2) then '1-0' else '1/2-1/2' end::public.game_result,
       result_status = 'submitted', result_submitted_at = now()
  from public.rounds r
 where r.id = g.round_id and r.event_id = tests.id('e1') and g.result_status = 'pending';

select tests.login_service_role();
select throws_ok(
  format($$ select public.close_ladder_night(%L, %L, %L, %L, '[]', '[]', %L) $$,
         tests.id('e1'), tests.results(), tests.after(), tests.ladder(tests.id('c1')), tests.id('8')),
  'FSC01', null, 'a table worked out from other results is read again');
select throws_ok(
  format($$ select public.close_ladder_night(%L, %L, %L, '[]', '[]', %L, %L) $$,
         tests.id('e1'), tests.results(), tests.after(), tests.seen(tests.id('e1')), tests.id('8')),
  'FSC01', null, 'a ladder worked out from another ladder is read again');
select throws_ok(
  format($$ select public.close_ladder_night(%L, %L, %L, %L, %L, %L, %L) $$,
         tests.id('e1'), tests.results(), tests.after(), tests.ladder(tests.id('c1')),
         jsonb_build_array(jsonb_build_object('section', (select id from public.event_sections where event_id = tests.id('e1')), 'winner', tests.id('5'))),
         tests.seen(tests.id('e1')), tests.id('8')),
  '22023', null, 'an armageddon winner from outside the quad is refused');
select throws_ok(
  format($$ select public.close_ladder_night(%L, %L, %L, %L, '[]', %L, %L) $$,
         tests.id('e1'), tests.results(), tests.after() - 0, tests.ladder(tests.id('c1')), tests.seen(tests.id('e1')), tests.id('8')),
  '22023', null, 'a ladder after the night that leaves a player off it is refused');
select is(
  public.close_ladder_night(tests.id('e1'), tests.results(), tests.after(), tests.ladder(tests.id('c1')),
    jsonb_build_array(jsonb_build_object('section', (select id from public.event_sections where event_id = tests.id('e1')), 'winner', tests.id('2'))),
    tests.seen(tests.id('e1')), tests.id('8')),
  '{"closed": true}'::jsonb, 'the night closes');
select is(
  public.close_ladder_night(tests.id('e1'), tests.results(), tests.after(), tests.ladder(tests.id('c1')), '[]', tests.seen(tests.id('e1')), tests.id('8')),
  '{"closed": false}'::jsonb, 'closing again changes nothing');
select tests.logout();

select is((select status::text from public.events where id = tests.id('e1')), 'closed', 'the night is closed');
select is((select count(*)::integer from public.games g join public.rounds r on r.id = g.round_id
            where r.event_id = tests.id('e1') and g.result_status <> 'final'), 0, 'every game is final');
select is((select array_agg(user_id || ' ' || section || ' ' || place order by place) from public.event_results where event_id = tests.id('e1')),
  array[tests.id('2') || ' 1 1', tests.id('1') || ' 1 2', tests.id('3') || ' 1 3', tests.id('4') || ' 1 4'],
  'the results say the quad and the place in it');
select is((select array_agg(user_id order by seat) from public.event_section_members where event_id = tests.id('e1') and won_armageddon),
  array[tests.id('2')], 'the armageddon winner is kept');
select is((select array_agg(user_id::text || ' ' || rank || ' ' || (as_of_event_id = tests.id('e1')) order by rank)
             from public.ladder_positions where season_id = tests.id('c1')),
  array[tests.id('2') || ' 1 true', tests.id('1') || ' 2 true', tests.id('3') || ' 3 true', tests.id('4') || ' 4 true'],
  'the season''s ladder is the one after the night');
select is((select array_agg(user_id::text || ' ' || points || ' ' || quad_wins || ' ' || nights_played order by points desc, user_id)
             from public.season_standings where season_id = tests.id('c1')),
  array[tests.id('2') || ' 22.0 1 1', tests.id('1') || ' 18.0 0 1', tests.id('3') || ' 18.0 0 1', tests.id('4') || ' 14.0 0 1'],
  'the season adds the night up, with the quad won');
select is((select array_agg(distinct table_name order by table_name) from public.audit_log
            where actor_id = tests.id('8') and action = 'UPDATE'),
  array['event_section_members', 'events', 'games', 'ladder_positions', 'rounds'],
  'closing is audited against the organizer');

-- Week 2 can be seated now, and its seating taken back: the newcomer leaves the ladder again.
select tests.login_service_role();
select is(
  public.seat_quads(tests.id('e2'),
    jsonb_build_array(jsonb_build_object('number', 1, 'label', 'Quad 1', 'players', jsonb_build_array(tests.id('1'), tests.id('5')))),
    jsonb_build_array(jsonb_build_object('quad', 1, 'round', 1, 'board', 1, 'white', tests.id('1'), 'black', tests.id('5')),
                      jsonb_build_object('quad', 1, 'round', 2, 'board', 1, 'white', tests.id('5'), 'black', tests.id('1'))),
    jsonb_build_array(tests.id('2'), tests.id('1'), tests.id('5'), tests.id('3'), tests.id('4')), tests.ladder(tests.id('c1')),
    jsonb_build_array(tests.id('1'), tests.id('5')), tests.id('8')),
  '{"created": true}'::jsonb, 'the next night of the season is seated once the last is closed');
select is(tests.ladder(tests.id('c1')),
  jsonb_build_array(tests.id('2'), tests.id('1'), tests.id('5'), tests.id('3'), tests.id('4')),
  'with its newcomer on the ladder where the function put them');
select is(public.unseat_quads(tests.id('e2'), tests.id('8')), '{"deleted": true}'::jsonb, 'the seating is taken back');
select is(tests.ladder(tests.id('c1')), jsonb_build_array(tests.id('2'), tests.id('1'), tests.id('3'), tests.id('4')),
  'the newcomer is off the ladder again');
select tests.logout();
select is((select array_agg(rank || ' ' || quad order by rank) from public.ladder_positions where season_id = tests.id('c1')),
  array['1 1', '2 1', '3 1', '4 1'], 'and the ladder is ranked again');
select is((select count(*)::integer from public.rounds where event_id = tests.id('e2'))
          + (select count(*)::integer from public.event_sections where event_id = tests.id('e2')), 0,
  'its rounds, games and quads are gone');

select * from finish();
rollback;
