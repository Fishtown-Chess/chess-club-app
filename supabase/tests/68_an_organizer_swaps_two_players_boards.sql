-- An organizer swaps two players' boards, or flips a board's colours, before the round's games have
-- results:
-- swap_players(). Who may call it; the swap, each player in the other's seat and colour, and the
-- flip; the audit rows; and each refusal: a game with a result, a report, a dispute or a claim, a
-- player no longer where the screen saw them, a round that is not the latest, a closed night, a
-- round robin's round, a casual night, a bye and boards of different rounds.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

select tests.create_user('68000000-0000-4000-8000-000000000001', 'Olive Organizer', 'organizer');
select tests.create_user('68000000-0000-4000-8000-000000000002', 'Ada Admin', 'admin');
select tests.create_user('68000000-0000-4000-8000-000000000011', 'Ann');
select tests.create_user('68000000-0000-4000-8000-000000000012', 'Ben');
select tests.create_user('68000000-0000-4000-8000-000000000013', 'Cal');
select tests.create_user('68000000-0000-4000-8000-000000000014', 'Dee');
select tests.create_user('68000000-0000-4000-8000-000000000015', 'Eli');
select tests.create_user('68000000-0000-4000-8000-000000000016', 'Fay');
select tests.create_user('68000000-0000-4000-8000-000000000017', 'Gus');

-- Tonight, round 2 is paired: Ann v Ben on board 1, Cal v Dee on 2, Eli v Fay on 3, and Gus has the bye.
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  ('68000000-0000-4000-8000-00000000e001', 'Tonight', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 4}');
insert into public.event_checkins (event_id, user_id)
select '68000000-0000-4000-8000-00000000e001', id from public.profiles where id::text like '68000000-0000-4000-8000-00000000001_';
insert into public.rounds (id, event_id, number, status) values
  ('68000000-0000-4000-8000-00000000f001', '68000000-0000-4000-8000-00000000e001', 1, 'complete'),
  ('68000000-0000-4000-8000-00000000f002', '68000000-0000-4000-8000-00000000e001', 2, 'in_progress');
insert into public.games (id, round_id, board, white_id, black_id, result, result_status) values
  ('68000000-0000-4000-8000-00000000a101', '68000000-0000-4000-8000-00000000f001', 1, '68000000-0000-4000-8000-000000000011', '68000000-0000-4000-8000-000000000013', '1-0', 'final'),
  ('68000000-0000-4000-8000-00000000a102', '68000000-0000-4000-8000-00000000f001', 2, '68000000-0000-4000-8000-000000000012', '68000000-0000-4000-8000-000000000014', null, 'pending'),
  ('68000000-0000-4000-8000-00000000a201', '68000000-0000-4000-8000-00000000f002', 1, '68000000-0000-4000-8000-000000000011', '68000000-0000-4000-8000-000000000012', null, 'pending'),
  ('68000000-0000-4000-8000-00000000a202', '68000000-0000-4000-8000-00000000f002', 2, '68000000-0000-4000-8000-000000000013', '68000000-0000-4000-8000-000000000014', null, 'pending'),
  ('68000000-0000-4000-8000-00000000a203', '68000000-0000-4000-8000-00000000f002', 3, '68000000-0000-4000-8000-000000000015', '68000000-0000-4000-8000-000000000016', null, 'pending'),
  ('68000000-0000-4000-8000-00000000a204', '68000000-0000-4000-8000-00000000f002', 4, '68000000-0000-4000-8000-000000000017', null, '1-0', 'final');

create function pg_temp.seats() returns table (board integer, white text, black text) language sql as $$
  select g.board::integer, w.display_name, b.display_name
    from public.games g join public.profiles w on w.id = g.white_id left join public.profiles b on b.id = g.black_id
   where g.round_id = '68000000-0000-4000-8000-00000000f002' order by g.board;
$$;
grant execute on function pg_temp.seats() to authenticated, service_role;

-- Who may call it ------------------------------------------------------------------------------------
select tests.login_as('68000000-0000-4000-8000-000000000011');
select throws_ok($$ select public.swap_players('68000000-0000-4000-8000-00000000a201', '68000000-0000-4000-8000-000000000011',
                                              '68000000-0000-4000-8000-00000000a202', '68000000-0000-4000-8000-000000000013') $$,
  '42501', 'only an organizer or an admin can swap players', 'a player cannot swap boards, their own included');
select tests.login_anon();
select throws_ok($$ select public.swap_players('68000000-0000-4000-8000-00000000a201', '68000000-0000-4000-8000-000000000011',
                                              '68000000-0000-4000-8000-00000000a202', '68000000-0000-4000-8000-000000000013') $$,
  '42501', null, 'nor can anyone signed out');
select tests.login_service_role();
select throws_ok($$ select public.swap_players('68000000-0000-4000-8000-00000000a201', '68000000-0000-4000-8000-000000000011',
                                              '68000000-0000-4000-8000-00000000a202', '68000000-0000-4000-8000-000000000013') $$,
  '42501', null, 'nor the service role: it is an organizer''s own tap, under their name');
select tests.logout();
select ok(not has_function_privilege('anon', 'public.swap_players(uuid, uuid, uuid, uuid)', 'EXECUTE'), 'anon has no grant on it');

-- The swap -----------------------------------------------------------------------------------------------
-- Olive keeps Ann (White on board 1) apart from Ben: Ann swaps with Cal, White on board 2.
select tests.login_as('68000000-0000-4000-8000-000000000001');
select is(public.swap_players('68000000-0000-4000-8000-00000000a201', '68000000-0000-4000-8000-000000000011',
                              '68000000-0000-4000-8000-00000000a202', '68000000-0000-4000-8000-000000000013'),
  '{"swapped": true, "flipped": false}'::jsonb, 'an organizer swaps Ann and Cal');
select results_eq($$ select * from pg_temp.seats() $$,
  $$ values (1, 'Cal'::text, 'Ben'::text), (2, 'Ann', 'Dee'), (3, 'Eli', 'Fay'), (4, 'Gus', null) $$,
  'each takes the other''s board and colour; the other boards and the bye are as they were');
-- Then Dee, Black on board 2, swaps with Eli, White on board 3: colours go with the seat.
select public.swap_players('68000000-0000-4000-8000-00000000a202', '68000000-0000-4000-8000-000000000014',
                           '68000000-0000-4000-8000-00000000a203', '68000000-0000-4000-8000-000000000015');
select results_eq($$ select * from pg_temp.seats() $$,
  $$ values (1, 'Cal'::text, 'Ben'::text), (2, 'Ann', 'Eli'), (3, 'Dee', 'Fay'), (4, 'Gus', null) $$,
  'a Black and a White swap, and Dee now has White on board 3');

-- The flip: both players of one board.
select tests.login_as('68000000-0000-4000-8000-000000000002');
select is(public.swap_players('68000000-0000-4000-8000-00000000a201', '68000000-0000-4000-8000-000000000013',
                              '68000000-0000-4000-8000-00000000a201', '68000000-0000-4000-8000-000000000012'),
  '{"swapped": true, "flipped": true}'::jsonb, 'an admin flips board 1''s colours, naming its two players');
select results_eq($$ select * from pg_temp.seats() $$,
  $$ values (1, 'Ben'::text, 'Cal'::text), (2, 'Ann', 'Eli'), (3, 'Dee', 'Fay'), (4, 'Gus', null) $$,
  'Ben has White and Cal Black');
select tests.logout();
select results_eq(
  $$ select id, board::integer from public.games where round_id = '68000000-0000-4000-8000-00000000f002' order by board $$,
  $$ values ('68000000-0000-4000-8000-00000000a201'::uuid, 1), ('68000000-0000-4000-8000-00000000a202', 2),
            ('68000000-0000-4000-8000-00000000a203', 3), ('68000000-0000-4000-8000-00000000a204', 4) $$,
  'the games keep their ids and boards: only who sits at them changed'
);

-- What the audit log says
select results_eq(
  $$ select actor_id, row_id, old_value ->> 'white_id', new_value ->> 'white_id' from public.audit_log
      where table_name = 'games' and action = 'UPDATE' and row_id = '68000000-0000-4000-8000-00000000a201' order by id $$,
  $$ values ('68000000-0000-4000-8000-000000000001'::uuid, '68000000-0000-4000-8000-00000000a201'::text,
             '68000000-0000-4000-8000-000000000011'::text, '68000000-0000-4000-8000-000000000013'::text),
            ('68000000-0000-4000-8000-000000000002', '68000000-0000-4000-8000-00000000a201',
             '68000000-0000-4000-8000-000000000013', '68000000-0000-4000-8000-000000000012') $$,
  'each change is in the audit log, under who made it, with the seats before and after'
);
select is((select count(*)::integer from public.audit_log where table_name = 'games' and action = 'UPDATE'
            and row_id like '68000000-%'), 5, 'one row a game changed: two, two and one');

-- What it refuses -----------------------------------------------------------------------------------------
select tests.login_as('68000000-0000-4000-8000-000000000001');
select throws_ok($$ select public.swap_players('68000000-0000-4000-8000-00000000a201', '68000000-0000-4000-8000-000000000011',
                                              '68000000-0000-4000-8000-00000000a202', '68000000-0000-4000-8000-000000000011') $$,
  '22023', null, 'two different players');
select throws_ok($$ select public.swap_players('68000000-0000-4000-8000-00000000a201', '68000000-0000-4000-8000-000000000011',
                                              '68000000-0000-4000-8000-00000000a202', '68000000-0000-4000-8000-000000000014') $$,
  'FSC01', 'the boards changed: a player is no longer on the game named',
  'a player who has moved since the screen read the boards: Ann is on board 2 now, not board 1');
select throws_ok($$ select public.swap_players('68000000-0000-4000-8000-00000000a201', '68000000-0000-4000-8000-000000000012',
                                              '68000000-0000-4000-8000-00000000a204', '68000000-0000-4000-8000-000000000017') $$,
  'FSC04', 'a bye has no board to swap', 'the bye is not a board');
select throws_ok($$ select public.swap_players('68000000-0000-4000-8000-00000000a201', '68000000-0000-4000-8000-000000000012',
                                              '68000000-0000-4000-8000-00000000a102', '68000000-0000-4000-8000-000000000014') $$,
  '22023', 'the two boards are in different rounds', 'two boards of different rounds');
select throws_ok($$ select public.swap_players('68000000-0000-4000-8000-00000000a101', '68000000-0000-4000-8000-000000000011',
                                              '68000000-0000-4000-8000-00000000a102', '68000000-0000-4000-8000-000000000012') $$,
  'FSC03', 'only the latest round''s boards can be swapped', 'round 1, now that round 2 is paired');

-- A game that has started: a report, a claim, a result set by an organizer, a dispute.
select tests.login_as('68000000-0000-4000-8000-000000000016');
insert into public.result_submissions (game_id, submitted_by, result)
values ('68000000-0000-4000-8000-00000000a203', '68000000-0000-4000-8000-000000000016', '0-1');
select tests.login_as('68000000-0000-4000-8000-000000000001');
select throws_ok($$ select public.swap_players('68000000-0000-4000-8000-00000000a202', '68000000-0000-4000-8000-000000000011',
                                              '68000000-0000-4000-8000-00000000a203', '68000000-0000-4000-8000-000000000014') $$,
  'FSC02', 'board 3 has started', 'a board with a report');
select tests.paired_a_while_ago();
select tests.login_as('68000000-0000-4000-8000-000000000011');
insert into public.no_show_claims (game_id, claimed_by, absent_user_id)
values ('68000000-0000-4000-8000-00000000a202', '68000000-0000-4000-8000-000000000011', '68000000-0000-4000-8000-000000000015');
select tests.login_as('68000000-0000-4000-8000-000000000001');
select throws_ok($$ select public.swap_players('68000000-0000-4000-8000-00000000a201', '68000000-0000-4000-8000-000000000012',
                                              '68000000-0000-4000-8000-00000000a202', '68000000-0000-4000-8000-000000000011') $$,
  'FSC02', 'board 2 has started', 'a board with a no-show claim');
-- Olive rejects it by setting the result; the game is final and the claim settled, and still started.
update public.games set result = '1-0', result_status = 'final' where id = '68000000-0000-4000-8000-00000000a202';
update public.games set result = null, result_status = 'pending' where id = '68000000-0000-4000-8000-00000000a202';
select throws_ok($$ select public.swap_players('68000000-0000-4000-8000-00000000a201', '68000000-0000-4000-8000-000000000012',
                                              '68000000-0000-4000-8000-00000000a202', '68000000-0000-4000-8000-000000000011') $$,
  'FSC02', 'board 2 has started', 'sent back to no result, its settled claim still says someone played on it');
update public.games set result = '1/2-1/2', result_status = 'final' where id = '68000000-0000-4000-8000-00000000a201';
select throws_ok($$ select public.swap_players('68000000-0000-4000-8000-00000000a201', '68000000-0000-4000-8000-000000000012',
                                              '68000000-0000-4000-8000-00000000a201', '68000000-0000-4000-8000-000000000013') $$,
  'FSC02', 'board 1 has started', 'a board an organizer set a result on cannot have its colours flipped');
select tests.logout();
select results_eq($$ select board, white, black from pg_temp.seats() $$,
  $$ values (1, 'Ben'::text, 'Cal'::text), (2, 'Ann', 'Eli'), (3, 'Dee', 'Fay'), (4, 'Gus', null) $$,
  'none of that moved anyone');

-- A closed night, a round robin's round, a casual night -------------------------------------------------------
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  ('68000000-0000-4000-8000-00000000e002', 'A round robin', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 3}'),
  ('68000000-0000-4000-8000-00000000e003', 'A casual night', 'casual', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{}'),
  ('68000000-0000-4000-8000-00000000e004', 'Last week', 'swiss', 'open', now() - interval '7 days', now() - interval '7 days 1 hour', now() - interval '7 days', '{"rounds": 1}');
insert into public.rounds (id, event_id, number, status, pairing) values
  ('68000000-0000-4000-8000-00000000f021', '68000000-0000-4000-8000-00000000e002', 1, 'in_progress', 'round_robin'),
  ('68000000-0000-4000-8000-00000000f031', '68000000-0000-4000-8000-00000000e003', 1, 'in_progress', 'casual'),
  ('68000000-0000-4000-8000-00000000f041', '68000000-0000-4000-8000-00000000e004', 1, 'in_progress', 'swiss');
insert into public.games (id, round_id, board, white_id, black_id, kind) values
  ('68000000-0000-4000-8000-00000000a211', '68000000-0000-4000-8000-00000000f021', 1, '68000000-0000-4000-8000-000000000011', '68000000-0000-4000-8000-000000000012', 'regular'),
  ('68000000-0000-4000-8000-00000000a212', '68000000-0000-4000-8000-00000000f021', 2, '68000000-0000-4000-8000-000000000013', '68000000-0000-4000-8000-000000000014', 'regular'),
  ('68000000-0000-4000-8000-00000000a311', '68000000-0000-4000-8000-00000000f031', 1, '68000000-0000-4000-8000-000000000011', '68000000-0000-4000-8000-000000000012', 'casual'),
  ('68000000-0000-4000-8000-00000000a312', '68000000-0000-4000-8000-00000000f031', 2, '68000000-0000-4000-8000-000000000013', '68000000-0000-4000-8000-000000000014', 'casual'),
  ('68000000-0000-4000-8000-00000000a411', '68000000-0000-4000-8000-00000000f041', 1, '68000000-0000-4000-8000-000000000011', '68000000-0000-4000-8000-000000000012', 'regular'),
  ('68000000-0000-4000-8000-00000000a412', '68000000-0000-4000-8000-00000000f041', 2, '68000000-0000-4000-8000-000000000013', '68000000-0000-4000-8000-000000000014', 'regular');
update public.events set status = 'closed' where id = '68000000-0000-4000-8000-00000000e004';

select tests.login_as('68000000-0000-4000-8000-000000000001');
select throws_ok($$ select public.swap_players('68000000-0000-4000-8000-00000000a411', '68000000-0000-4000-8000-000000000011',
                                              '68000000-0000-4000-8000-00000000a412', '68000000-0000-4000-8000-000000000013') $$,
  'FSC04', 'the night is not open', 'a closed night''s boards stay as they were played');
select throws_ok($$ select public.swap_players('68000000-0000-4000-8000-00000000a211', '68000000-0000-4000-8000-000000000011',
                                              '68000000-0000-4000-8000-00000000a212', '68000000-0000-4000-8000-000000000013') $$,
  'FSC04', 'only the boards of a round paired as a Swiss can be swapped', 'a round robin''s round is its schedule');
select throws_ok($$ select public.swap_players('68000000-0000-4000-8000-00000000a311', '68000000-0000-4000-8000-000000000011',
                                              '68000000-0000-4000-8000-00000000a312', '68000000-0000-4000-8000-000000000013') $$,
  'FSC04', 'only the boards of a round paired as a Swiss can be swapped', 'a casual night has its own pairing');
select throws_ok($$ select public.swap_players('68000000-0000-4000-8000-00000000a211', '68000000-0000-4000-8000-000000000011',
                                              '68000000-0000-4000-8000-0000000000ff', '68000000-0000-4000-8000-000000000013') $$,
  'FSC01', 'the boards changed: a game is gone', 'a game that is gone');
select tests.logout();

select * from finish();
rollback;
