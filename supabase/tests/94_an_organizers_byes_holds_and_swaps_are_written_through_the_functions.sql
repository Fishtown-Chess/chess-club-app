-- An organizer's taps during a round are written through the functions: a bye given to a player or
-- taken back, the next round held or let go, and two players' boards swapped.
--
-- The four writes for the functions: request_bye_as(), withdraw_bye_as(), hold_next_round_as() and
-- swap_players_as(), each the service role's alone, each asked as the person so the database decides
-- as it did (who runs the night, which round a bye may be for, an open night only) and the audit log
-- names them. The browser's own version is refused, an admin's too: request_bye() and withdraw_bye()
-- for somebody else, swap_players(), and a change to a night's next_round_held or held_sections,
-- hold_section_round()'s included. A player's own bye is still the browser's call.
--
-- Its people and nights are this file's own.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_suffix text)
returns uuid language sql immutable as $$ select ('94000000-0000-4000-8000-' || lpad(encode(convert_to(p_suffix, 'UTF8'), 'hex'), 12, '0'))::uuid $$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

select tests.create_user(tests.id('o1'), 'Olu Ninetyfour', 'organizer');
select tests.create_user(tests.id('o2'), 'Uma Ninetyfour', 'organizer', false);
select tests.create_user(tests.id('a1'), 'Mo Ninetyfour', 'admin');
select tests.create_user(tests.id('p1'), 'Ann Ninetyfour');
select tests.create_user(tests.id('p2'), 'Ben Ninetyfour');
select tests.create_user(tests.id('p3'), 'Cal Ninetyfour');
select tests.create_user(tests.id('p4'), 'Dee Ninetyfour');

-- Tonight: four checked in, round 1 paired, Ann v Ben on board 1 and Cal v Dee on board 2. A second
-- night in rating sections, for a section's own hold, and a draft, which is not held.
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  (tests.id('n1'), 'Ninetyfour tonight', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 4}'),
  (tests.id('n2'), 'Ninetyfour in sections', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 4, "split_rating": 1000}'),
  (tests.id('n3'), 'Ninetyfour draft', 'swiss', 'draft', now() + interval '7 days', now() + interval '7 days' - interval '1 hour', now() + interval '7 days', '{"rounds": 4}');
insert into public.event_checkins (event_id, user_id)
select tests.id('n1'), id from public.profiles where id in (tests.id('p1'), tests.id('p2'), tests.id('p3'), tests.id('p4'));
insert into public.rounds (id, event_id, number, status) values (tests.id('r1'), tests.id('n1'), 1, 'in_progress');
insert into public.games (id, round_id, board, white_id, black_id, result, result_status) values
  (tests.id('g1'), tests.id('r1'), 1, tests.id('p1'), tests.id('p2'), null, 'pending'),
  (tests.id('g2'), tests.id('r1'), 2, tests.id('p3'), tests.id('p4'), null, 'pending');

-- Who sits where in round 1, and who has asked for a bye in round 2.
create or replace function tests.seats()
returns text language sql stable as $$
  select string_agg(split_part(w.display_name, ' ', 1) || ' v ' || split_part(b.display_name, ' ', 1), ', ' order by g.board)
    from public.games g join public.profiles w on w.id = g.white_id join public.profiles b on b.id = g.black_id
   where g.round_id = tests.id('r1')
$$;
create or replace function tests.byes()
returns text language sql stable as $$
  select coalesce(string_agg(split_part(p.display_name, ' ', 1), ', ' order by p.display_name), '')
    from public.bye_requests q join public.profiles p on p.id = q.user_id
   where q.event_id = tests.id('n1') and q.round = 2
$$;
grant execute on function tests.seats(), tests.byes() to anon, authenticated, service_role;

-- Who calls what -------------------------------------------------------------------------------------------

select ok(
  not has_function_privilege('authenticated', 'public.request_bye_as(uuid, uuid, integer, uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.withdraw_bye_as(uuid, uuid, integer, uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.hold_next_round_as(uuid, uuid, boolean, integer)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.swap_players_as(uuid, uuid, uuid, uuid, uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.request_bye_as(uuid, uuid, integer, uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.withdraw_bye_as(uuid, uuid, integer, uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.hold_next_round_as(uuid, uuid, boolean, integer)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.swap_players_as(uuid, uuid, uuid, uuid, uuid)', 'EXECUTE'),
  'no API role writes as someone else');
select ok(
  has_function_privilege('service_role', 'public.request_bye_as(uuid, uuid, integer, uuid)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.withdraw_bye_as(uuid, uuid, integer, uuid)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.hold_next_round_as(uuid, uuid, boolean, integer)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.swap_players_as(uuid, uuid, uuid, uuid, uuid)', 'EXECUTE'),
  'the service role does, for the functions');
select has_trigger('public', 'events', 'events_a_hold_through_the_functions', 'a night refuses a hold that is not the functions''');
select ok(
  not has_function_privilege('authenticated', 'public.events_a_hold_through_the_functions()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.events_a_hold_through_the_functions()', 'EXECUTE'),
  'which no API role calls');

-- The browser's own version is refused, an admin's too ---------------------------------------------------------

select tests.login_as_browser(tests.id('o1'));
select throws_ok($$ select public.request_bye(tests.id('n1'), 2, tests.id('p1')) $$,
  '42501', 'This is written through the club''s functions, not directly (request_bye).', 'an organizer''s browser cannot give a player a bye');
select throws_ok($$ select public.swap_players(tests.id('g1'), tests.id('p1'), tests.id('g2'), tests.id('p3')) $$,
  '42501', 'This is written through the club''s functions, not directly (swap_players).', 'or swap two players'' boards');
select throws_ok($$ update public.events set next_round_held = true where id = tests.id('n1') $$,
  '42501', 'This is written through the club''s functions, not directly (events).', 'or hold the next round');
select throws_ok($$ select public.hold_section_round(tests.id('n2'), 1, true) $$,
  '42501', 'This is written through the club''s functions, not directly (events).', 'or hold a section''s');
select tests.login_as_browser(tests.id('a1'));
select throws_ok($$ select public.request_bye(tests.id('n1'), 2, tests.id('p1')) $$,
  '42501', 'This is written through the club''s functions, not directly (request_bye).', 'nor can an admin''s');
select throws_ok($$ select public.swap_players(tests.id('g1'), tests.id('p1'), tests.id('g1'), tests.id('p2')) $$,
  '42501', 'This is written through the club''s functions, not directly (swap_players).', 'and it cannot flip a board''s colours');
select throws_ok($$ update public.events set held_sections = '{1}' where id = tests.id('n2') $$,
  '42501', 'This is written through the club''s functions, not directly (events).', 'or write a section''s hold by itself');
-- What a hold is not: the rest of a night's form is as it was for the browser.
select lives_ok($$ update public.events set time_control_minutes = 12 where id = tests.id('n1') $$,
  'a change to a night that is not a hold is not this group''s');
select tests.logout();
select is(tests.byes(), '', 'nobody was given a bye');
select is(tests.seats(), 'Ann v Ben, Cal v Dee', 'the boards are as they were');
select results_eq(
  $$ select next_round_held, held_sections from public.events where id in (tests.id('n1'), tests.id('n2')) order by name $$,
  $$ values (false, '{}'::smallint[]), (false, '{}'::smallint[]) $$,
  'and nothing is held');

-- A player's own bye is still the browser's -------------------------------------------------------------------

select tests.login_as_browser(tests.id('p1'));
select is(public.request_bye(tests.id('n1'), 2), '{"created": true}'::jsonb, 'a player asks for their own bye from the browser, as before');
select is(public.request_bye(tests.id('n1'), 2, tests.id('p1')), '{"created": false}'::jsonb, 'naming themselves is the same thing');
select throws_ok($$ select public.request_bye(tests.id('n1'), 2, tests.id('p2')) $$,
  '42501', null, 'they cannot ask for somebody else''s');
select throws_ok($$ select public.withdraw_bye(tests.id('n1'), 2, tests.id('p2')) $$,
  '42501', null, 'or take somebody else''s back');
select tests.logout();
select is(tests.byes(), 'Ann', 'Ann sits round 2 out');

-- An organizer cannot take it back from the browser, and the organizer's own bye is their own.
select tests.login_as_browser(tests.id('o1'));
select throws_ok($$ select public.withdraw_bye(tests.id('n1'), 2, tests.id('p1')) $$,
  '42501', 'This is written through the club''s functions, not directly (withdraw_bye).', 'an organizer''s browser cannot take a player''s bye back');
select tests.login_as_browser(tests.id('p1'));
select is(public.withdraw_bye(tests.id('n1'), 2), '{"deleted": true}'::jsonb, 'the player takes their own back from the browser, as before');
select tests.logout();
select is(tests.byes(), '', 'and it is gone');

-- A bye, through the functions ------------------------------------------------------------------------------

select is(public.request_bye_as(tests.id('o1'), tests.id('n1'), 2, tests.id('p2')), '{"created": true}'::jsonb,
  'the night''s organizer gives Ben a bye in round 2');
select is(public.request_bye_as(tests.id('o1'), tests.id('n1'), 2, tests.id('p2')), '{"created": false}'::jsonb,
  'twice is once');
select is(tests.byes(), 'Ben', 'Ben sits round 2 out');
select is(
  (select count(*) from public.audit_log where table_name = 'bye_requests' and action = 'INSERT' and actor_id = tests.id('o1')), 1::bigint,
  'and the audit log has it in the organizer''s name');
select is(coalesce(current_setting('fscc.through_the_functions', true), ''), '', 'the function stops speaking for them when it is done');
select throws_ok($$ select public.request_bye_as(tests.id('o2'), tests.id('n1'), 2, tests.id('p3')) $$,
  '42501', 'only an organizer or an admin can ask for a bye for someone else', 'an organizer who does not run the night is refused as before');
select throws_ok($$ select public.request_bye_as(tests.id('p1'), tests.id('n1'), 2, tests.id('p3')) $$,
  '42501', 'only an organizer or an admin can ask for a bye for someone else', 'and so is a player');
select throws_ok($$ select public.request_bye_as(tests.id('o1'), tests.id('n1'), 1, tests.id('p3')) $$,
  'FSC03', null, 'a round that is paired is refused with the database''s own code');
select throws_ok($$ select public.request_bye_as(null, tests.id('n1'), 2, tests.id('p3')) $$,
  '22023', 'say who the write is for', 'it has to say who it is for');
select throws_ok($$ select public.withdraw_bye_as(tests.id('o2'), tests.id('n1'), 2, tests.id('p2')) $$,
  '42501', 'only an organizer or an admin can take back someone else''s bye', 'taking it back is the night''s organizer''s too');
select is(public.withdraw_bye_as(tests.id('a1'), tests.id('n1'), 2, tests.id('p2')), '{"deleted": true}'::jsonb,
  'an admin takes Ben''s bye back');
select is(public.withdraw_bye_as(tests.id('a1'), tests.id('n1'), 2, tests.id('p2')), '{"deleted": false}'::jsonb,
  'and there is none to take back a second time');
select is(tests.byes(), '', 'nobody sits round 2 out');

-- A hold, through the functions -----------------------------------------------------------------------------

select is(public.hold_next_round_as(tests.id('o1'), tests.id('n1'), true, null), '{"changed": true}'::jsonb,
  'the night''s organizer holds the next round');
select is((select next_round_held from public.events where id = tests.id('n1')), true, 'and it is held');
select is(
  (select actor_id from public.audit_log where table_name = 'events' and row_id = tests.id('n1')::text order by id desc limit 1), tests.id('o1'),
  'in the organizer''s name');
select is(public.hold_next_round_as(tests.id('o2'), tests.id('n1'), false, null), '{"changed": false}'::jsonb,
  'an organizer who does not run the night changes nothing: the policy gives them no row');
select is(public.hold_next_round_as(tests.id('p1'), tests.id('n1'), false, null), '{"changed": false}'::jsonb,
  'nor does a player');
select is((select next_round_held from public.events where id = tests.id('n1')), true, 'it is still held');
select is(public.hold_next_round_as(tests.id('a1'), tests.id('n1'), false, null), '{"changed": true}'::jsonb,
  'an admin lets it go');
select is((select next_round_held from public.events where id = tests.id('n1')), false, 'and it is not held');
select is(public.hold_next_round_as(tests.id('o1'), tests.id('n3'), true, null), '{"changed": false}'::jsonb,
  'a night that is not open is not held');
select throws_ok($$ select public.hold_next_round_as(tests.id('o1'), tests.id('n1'), null, null) $$,
  '22023', 'say whether to hold the next round', 'it has to say which way');

-- One section's, on a night in sections.
select is(public.hold_next_round_as(tests.id('o1'), tests.id('n2'), true, 2), '{"changed": true}'::jsonb,
  'the organizer holds section 2''s next round');
select is((select held_sections from public.events where id = tests.id('n2')), '{2}'::smallint[], 'and that section is held');
select is(public.hold_next_round_as(tests.id('o2'), tests.id('n2'), true, 1), '{"changed": false}'::jsonb,
  'an organizer who does not run the night holds neither');
select is(public.hold_next_round_as(tests.id('o1'), tests.id('n1'), true, 1), '{"changed": false}'::jsonb,
  'a night of one section has no section to hold');
select throws_ok($$ select public.hold_next_round_as(tests.id('o1'), tests.id('n2'), true, 3) $$,
  '22023', 'name section 1 or 2, and whether to hold it', 'a section is 1 or 2');
select is(public.hold_next_round_as(tests.id('o1'), tests.id('n2'), false, 2), '{"changed": true}'::jsonb, 'and lets it go');
select is((select held_sections from public.events where id = tests.id('n2')), '{}'::smallint[], 'no section is held');

-- A swap, through the functions -----------------------------------------------------------------------------

select throws_ok($$ select public.swap_players_as(tests.id('o2'), tests.id('g1'), tests.id('p1'), tests.id('g2'), tests.id('p3')) $$,
  '42501', 'only an admin, or an organizer listed for the night''s league, can swap players', 'an organizer who does not run the night is refused as before');
select throws_ok($$ select public.swap_players_as(tests.id('p1'), tests.id('g1'), tests.id('p1'), tests.id('g2'), tests.id('p3')) $$,
  '42501', 'only an organizer or an admin can swap players', 'and so is a player');
select is(tests.seats(), 'Ann v Ben, Cal v Dee', 'the boards are as they were');
select is(
  public.swap_players_as(tests.id('o1'), tests.id('g1'), tests.id('p1'), tests.id('g2'), tests.id('p3')),
  '{"swapped": true, "flipped": false}'::jsonb,
  'the night''s organizer swaps Ann and Cal');
select is(tests.seats(), 'Cal v Ben, Ann v Dee', 'each has the other''s seat');
select is(
  (select count(*) from public.audit_log
    where table_name = 'games' and action = 'UPDATE' and actor_id = tests.id('o1') and row_id in (tests.id('g1')::text, tests.id('g2')::text)), 2::bigint,
  'and the audit log has both boards in the organizer''s name');
select is(
  public.swap_players_as(tests.id('a1'), tests.id('g1'), tests.id('p3'), tests.id('g1'), tests.id('p2')),
  '{"swapped": true, "flipped": true}'::jsonb,
  'an admin flips board 1''s colours');
select is(tests.seats(), 'Ben v Cal, Ann v Dee', 'and they are flipped');
select throws_ok($$ select public.swap_players_as(tests.id('o1'), tests.id('g1'), tests.id('p1'), tests.id('g2'), tests.id('p3')) $$,
  'FSC01', null, 'a player no longer where the screen saw them is refused with the database''s own code');

select * from finish();
rollback;
