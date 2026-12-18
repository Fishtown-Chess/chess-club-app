-- Each rating section moves on its own:
--   - a round of a Swiss night in sections is one section's (rounds.section_id), numbered in its
--     section, and every other night's rounds have none; a section's games are in it;
--   - write_paired_round() writes round 1 as one round for each section, and from round 2 pairs one
--     section (p_section), the round after that section's latest, without waiting for the other;
--   - each section's next round is ready by itself (section_round_ready()), held and let go with
--     hold_section_round() through the events policies, and named, with its section, by
--     round_ready_to_pair() for the function that pairs it;
--   - requested byes, sending a game back and swapping boards ask the player's own section;
--   - unpair_round() takes back one section's latest round, and round 1 only while neither section
--     has paired round 2;
--   - closing still waits for every game of both sections.
-- Test 70 covers the sections themselves; the functions' half is supabase/functions/tests/sections.test.ts.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.seen78(p_event uuid)
returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_array(g.id, g.result)), '[]'::jsonb)
    from public.games g join public.rounds r on r.id = g.round_id
   where r.event_id = p_event;
$$;
grant execute on function tests.seen78(uuid) to service_role;

create or replace function tests.b78(p_board integer, p_white text, p_black text, p_section integer, p_requested boolean default false)
returns jsonb language sql as $$
  select jsonb_build_object('board', p_board, 'white', ('78000000-0000-4000-8000-0000000000' || p_white)::uuid,
                            'black', case when p_black is null then null else ('78000000-0000-4000-8000-0000000000' || p_black)::uuid end,
                            'section', p_section)
      || case when p_requested then '{"requested": true}'::jsonb else '{}'::jsonb end;
$$;
grant execute on function tests.b78(integer, text, text, integer, boolean) to service_role;

-- The game on a board of a section's round.
create or replace function tests.g78(p_section integer, p_round integer, p_board integer)
returns uuid language sql as $$
  select g.id from public.games g
    join public.rounds r on r.id = g.round_id
    join public.event_sections s on s.id = r.section_id
   where r.event_id = '78000000-0000-4000-8000-00000000e001' and s.number = p_section and r.number = p_round and g.board = p_board;
$$;
grant execute on function tests.g78(integer, integer, integer) to authenticated, service_role;

create or replace function tests.ready78(p_section integer)
returns boolean language sql security definer set search_path = '' as $$
  select public.section_round_ready(s.id) from public.event_sections s
   where s.event_id = '78000000-0000-4000-8000-00000000e001' and s.number = p_section;
$$;

-- Open: An 1600, Bea 1500, Cal 1400, Dov 1300. Under 1000: Eli 900, Fay 800, Gus 700, Hal 600.
select tests.create_user('78000000-0000-4000-8000-000000000001', 'An');
select tests.create_user('78000000-0000-4000-8000-000000000002', 'Bea');
select tests.create_user('78000000-0000-4000-8000-000000000003', 'Cal');
select tests.create_user('78000000-0000-4000-8000-000000000004', 'Dov');
select tests.create_user('78000000-0000-4000-8000-000000000005', 'Eli');
select tests.create_user('78000000-0000-4000-8000-000000000006', 'Fay');
select tests.create_user('78000000-0000-4000-8000-000000000007', 'Gus');
select tests.create_user('78000000-0000-4000-8000-000000000008', 'Hal');
select tests.create_user('78000000-0000-4000-8000-000000000011', 'Ola', 'organizer');
insert into public.ratings (user_id, rating, initial_rating)
select ('78000000-0000-4000-8000-00000000000' || n)::uuid, 1700 - 100 * n, 1700 - 100 * n
  from generate_series(1, 4) n
union all
select ('78000000-0000-4000-8000-00000000000' || n)::uuid, 1300 - 100 * n, 1300 - 100 * n
  from generate_series(5, 8) n
on conflict (user_id) do update set rating = excluded.rating, initial_rating = excluded.initial_rating;

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  ('78000000-0000-4000-8000-00000000e001', 'In sections', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour',
   '{"rounds": 3, "split_rating": 1000}'),
  ('78000000-0000-4000-8000-00000000e002', 'One section', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour',
   '{"rounds": 3}');
insert into public.event_checkins (event_id, user_id)
select '78000000-0000-4000-8000-00000000e001', ('78000000-0000-4000-8000-00000000000' || n)::uuid from generate_series(1, 8) n;
insert into public.event_checkins (event_id, user_id)
select '78000000-0000-4000-8000-00000000e002', ('78000000-0000-4000-8000-00000000000' || n)::uuid from generate_series(1, 2) n;

-- 1. Which rounds a night has --------------------------------------------------------------------------
select has_column('public', 'rounds', 'section_id', 'a round can be one section''s');
select throws_ok(
  $$ insert into public.rounds (event_id, number, status) values ('78000000-0000-4000-8000-00000000e001', 1, 'in_progress') $$,
  '23514', 'Each round of a night in sections is one section''s.',
  'and every round of a night in sections is one section''s');

-- 2. Round 1 is the whole room's, one round for each section -----------------------------------------------
select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round('78000000-0000-4000-8000-00000000e002', 1,
       jsonb_build_array(tests.b78(1, '01', '02', null)), '[]', '78000000-0000-4000-8000-000000000011', 'swiss', null, 1) $$,
  '22023', 'a night of one section has no sections to pair in',
  'a night of one section is never paired by section');
select is(
  public.write_paired_round('78000000-0000-4000-8000-00000000e001', 1,
    jsonb_build_array(
      tests.b78(1, '01', '03', 1), tests.b78(2, '02', '04', 1),
      tests.b78(1, '05', '07', 2), tests.b78(2, '06', '08', 2)),
    '[]', '78000000-0000-4000-8000-000000000011', 'swiss',
    (select jsonb_agg(('78000000-0000-4000-8000-00000000000' || n)) from generate_series(1, 8) n)) ->> 'created',
  'true', 'round 1 is paired for the whole room, each section''s boards from 1');
select tests.logout();
select results_eq(
  $$ select s.number::integer, r.number::integer, count(g.id)::integer
       from public.rounds r join public.event_sections s on s.id = r.section_id join public.games g on g.round_id = r.id
      where r.event_id = '78000000-0000-4000-8000-00000000e001' group by s.number, r.number order by s.number $$,
  $$ values (1, 1, 2), (2, 1, 2) $$,
  'round 1 is one round for each section, each holding its own games');
select throws_ok(
  $$ insert into public.rounds (event_id, number, status, section_id)
     select '78000000-0000-4000-8000-00000000e002', 1, 'in_progress', s.id
       from public.event_sections s where s.event_id = '78000000-0000-4000-8000-00000000e001' and s.number = 1 $$,
  '23514', 'Only a Swiss night in sections has a round for each section.',
  'a round of a night of one section is no section''s');
select throws_ok(
  $$ update public.games set section_id = (select id from public.event_sections where event_id = '78000000-0000-4000-8000-00000000e001' and number = 2)
      where id = tests.g78(1, 1, 1) $$,
  '23514', 'A game of a section''s round is in that section.',
  'a game of Open''s round stays in Open');

-- 3. Open settles first, and its next round is due without waiting for Under 1000 -------------------------
update public.games set result = '1-0', result_status = 'final' where id in (tests.g78(1, 1, 1), tests.g78(1, 1, 2));
select ok(tests.ready78(1), 'with every game of Open settled, Open''s round 2 is due');
select ok(not tests.ready78(2), 'while Under 1000, still playing, has nothing due');
select ok(not public.next_round_ready('78000000-0000-4000-8000-00000000e001'),
  'and the night as a whole is never ready of its own');

select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round('78000000-0000-4000-8000-00000000e001', 2,
       jsonb_build_array(tests.b78(1, '01', '04', 1), tests.b78(2, '02', '03', 1)),
       tests.seen78('78000000-0000-4000-8000-00000000e001'), '78000000-0000-4000-8000-000000000011') $$,
  '22023', 'from round 2 each section of a night in sections pairs its own rounds: name the section',
  'from round 2 a pairing names its section');
select throws_ok(
  $$ select public.write_paired_round('78000000-0000-4000-8000-00000000e001', 2,
       jsonb_build_array(tests.b78(1, '05', '08', 2), tests.b78(2, '06', '07', 2)),
       tests.seen78('78000000-0000-4000-8000-00000000e001'), '78000000-0000-4000-8000-000000000011', 'swiss', null, 2) $$,
  'FSC02', null, 'Under 1000 cannot pair its round 2 while its round 1 is being played');
select throws_ok(
  $$ select public.write_paired_round('78000000-0000-4000-8000-00000000e001', 2,
       jsonb_build_array(tests.b78(1, '01', '04', 1), tests.b78(1, '05', '08', 2)),
       tests.seen78('78000000-0000-4000-8000-00000000e001'), '78000000-0000-4000-8000-000000000011', 'swiss', null, 1) $$,
  '22023', 'every board of a section''s round is in that section',
  'a section''s round holds its own boards alone');
select throws_ok(
  $$ select public.write_paired_round('78000000-0000-4000-8000-00000000e001', 3,
       jsonb_build_array(tests.b78(1, '01', '04', 1), tests.b78(2, '02', '03', 1)),
       tests.seen78('78000000-0000-4000-8000-00000000e001'), '78000000-0000-4000-8000-000000000011', 'swiss', null, 1) $$,
  'FSC03', 'round 3 is not the next round of this night',
  'Open''s next round is its round 2');
select is(
  public.write_paired_round('78000000-0000-4000-8000-00000000e001', 2,
    jsonb_build_array(tests.b78(1, '01', '04', 1), tests.b78(2, '02', '03', 1)),
    tests.seen78('78000000-0000-4000-8000-00000000e001'), '78000000-0000-4000-8000-000000000011', 'swiss', null, 1) ->> 'created',
  'true', 'Open pairs its round 2 while Under 1000 is still on round 1');
select is(
  public.write_paired_round('78000000-0000-4000-8000-00000000e001', 2,
    jsonb_build_array(tests.b78(1, '01', '04', 1), tests.b78(2, '02', '03', 1)),
    tests.seen78('78000000-0000-4000-8000-00000000e001'), '78000000-0000-4000-8000-000000000011', 'swiss', null, 1) ->> 'created',
  'false', 'asked again, it changes nothing');
select tests.logout();
select results_eq(
  $$ select s.number::integer, r.number::integer, r.status::text
       from public.rounds r join public.event_sections s on s.id = r.section_id
      where r.event_id = '78000000-0000-4000-8000-00000000e001' order by s.number, r.number $$,
  $$ values (1, 1, 'complete'), (1, 2, 'in_progress'), (2, 1, 'in_progress') $$,
  'Open''s round 1 is complete and its round 2 under way; Under 1000''s round 1 is still being played');
select ok(not tests.ready78(1), 'Open''s round 2 paired, nothing of Open''s is due');

-- 4. Byes, sending back and swapping ask the player's own section --------------------------------------
select tests.login_as('78000000-0000-4000-8000-000000000005');
select throws_ok($$ select public.request_bye('78000000-0000-4000-8000-00000000e001', 1) $$,
  'FSC03', 'round 1 is paired already', 'Eli cannot ask to sit out round 1, which is paired');
select is(public.request_bye('78000000-0000-4000-8000-00000000e001', 2) ->> 'created', 'true',
  'but asks for round 2: Open has paired its round 2, Under 1000 has not');
select tests.login_as('78000000-0000-4000-8000-000000000001');
select throws_ok($$ select public.request_bye('78000000-0000-4000-8000-00000000e001', 2) $$,
  'FSC03', 'round 2 is paired already', 'while An, in Open, finds round 2 paired');
select tests.logout();

select tests.login_as('78000000-0000-4000-8000-000000000011');
select lives_ok(
  $$ update public.games set result = '1-0', result_status = 'final' where id = tests.g78(2, 1, 1) $$,
  'an organizer sets a result in Under 1000''s round 1');
select lives_ok(
  $$ update public.games set result = null, result_status = 'pending' where id = tests.g78(2, 1, 1) $$,
  'and sends it back to no result: Open''s round 2 was not paired on it');
select throws_ok(
  $$ update public.games set result = null, result_status = 'pending' where id = tests.g78(1, 1, 1) $$,
  'FSR01', 'Round 2 has been paired on this result since, so it can''t go back to no result.',
  'while a result Open''s round 2 was paired on stays');
select lives_ok(
  $$ select public.swap_players(tests.g78(1, 2, 1), '78000000-0000-4000-8000-000000000004',
                                tests.g78(1, 2, 2), '78000000-0000-4000-8000-000000000003') $$,
  'an organizer swaps two players of Open''s round 2');
select lives_ok(
  $$ select public.swap_players(tests.g78(2, 1, 1), '78000000-0000-4000-8000-000000000007',
                                tests.g78(2, 1, 2), '78000000-0000-4000-8000-000000000008') $$,
  'and two of Under 1000''s round 1, its latest, though Open is on round 2');
select tests.logout();

-- 5. Hold, per section ----------------------------------------------------------------------------------
update public.games set result = '0-1', result_status = 'final' where id in (tests.g78(2, 1, 1), tests.g78(2, 1, 2));
select ok(tests.ready78(2), 'with Under 1000''s round 1 settled, its round 2 is due');
select tests.login_as('78000000-0000-4000-8000-000000000005');
select is(public.hold_section_round('78000000-0000-4000-8000-00000000e001', 2, true), false,
  'a player cannot hold a section''s round: the events policies let them write nothing');
select tests.login_as('78000000-0000-4000-8000-000000000011');
select is(public.hold_section_round('78000000-0000-4000-8000-00000000e001', 2, true), true, 'an organizer holds Under 1000''s round 2');
select is(public.hold_section_round('78000000-0000-4000-8000-00000000e001', 2, true), true, 'holding it twice is holding it');
select throws_ok($$ select public.hold_section_round('78000000-0000-4000-8000-00000000e001', 3, true) $$,
  '22023', 'name section 1 or 2, and whether to hold it', 'a night in sections has sections 1 and 2');
select is(public.hold_section_round('78000000-0000-4000-8000-00000000e002', 1, true), false,
  'and a night of one section holds with next_round_held');
select tests.logout();
select is((select held_sections from public.events where id = '78000000-0000-4000-8000-00000000e001'), '{2}'::smallint[],
  'the night keeps which section is held');
select ok(not tests.ready78(2), 'and the held section has nothing due');

select tests.login_as('78000000-0000-4000-8000-000000000011');
select is(public.hold_section_round('78000000-0000-4000-8000-00000000e001', 2, false), true, 'the organizer lets it go');
select tests.logout();
select ok(tests.ready78(2), 'and it is due again');
select tests.login_as('78000000-0000-4000-8000-000000000011');
select is(public.hold_section_round('78000000-0000-4000-8000-00000000e001', 2, true), true, 'held once more');
select tests.logout();

-- 6. What is ready names the section, for the function that pairs it -----------------------------------------
select tests.login_as('78000000-0000-4000-8000-000000000011');
select is(public.hold_section_round('78000000-0000-4000-8000-00000000e001', 2, false), true, 'let go');
select tests.logout();
select is(public.round_ready_to_pair(tests.g78(2, 1, 1)),
  jsonb_build_object('eventId', '78000000-0000-4000-8000-00000000e001', 'round', 2, 'section', 2),
  'a game of Under 1000 names its section''s round 2 as ready to pair');

-- 7. Under 1000's round 2, with its requested bye -------------------------------------------------------------
select tests.login_as('78000000-0000-4000-8000-000000000011');
select is(public.hold_section_round('78000000-0000-4000-8000-00000000e001', 2, true), true, 'held, to see the pairing clear it');
select tests.logout();
select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round('78000000-0000-4000-8000-00000000e001', 2,
       jsonb_build_array(tests.b78(1, '05', '08', 2), tests.b78(2, '06', '07', 2)),
       tests.seen78('78000000-0000-4000-8000-00000000e001'), '78000000-0000-4000-8000-000000000011', 'swiss', null, 2) $$,
  'FSC01', 'the requested byes for round 2 changed while it was being paired',
  'Under 1000''s round 2 has Eli''s requested bye in it');
select is(
  public.write_paired_round('78000000-0000-4000-8000-00000000e001', 2,
    jsonb_build_array(tests.b78(1, '06', '07', 2), tests.b78(2, '08', null, 2), tests.b78(3, '05', null, 2, true)),
    tests.seen78('78000000-0000-4000-8000-00000000e001'), '78000000-0000-4000-8000-000000000011', 'swiss', null, 2) ->> 'created',
  'true', 'Under 1000 pairs its round 2, with its own bye and Eli sitting it out by request');
select tests.logout();
select is((select held_sections from public.events where id = '78000000-0000-4000-8000-00000000e001'), '{}'::smallint[],
  'pairing the held section''s round lets go of its hold');

-- 8. Taking rounds back, per section ---------------------------------------------------------------------------
select tests.login_service_role();
select throws_ok(
  $$ select public.unpair_round('78000000-0000-4000-8000-00000000e001', 2, '78000000-0000-4000-8000-000000000011') $$,
  '22023', 'from round 2 each section of a night in sections takes back its own rounds: name the section',
  'from round 2 taking a round back names its section');
select throws_ok(
  $$ select public.unpair_round('78000000-0000-4000-8000-00000000e001', 1, '78000000-0000-4000-8000-000000000011') $$,
  'FSC03', 'round 1 of a night in sections is taken back only while neither section has paired round 2',
  'round 1 waits until neither section has paired round 2');
select is(public.unpair_round('78000000-0000-4000-8000-00000000e001', 2, '78000000-0000-4000-8000-000000000011', 2) ->> 'deleted', 'true',
  'Under 1000''s round 2 is taken back');
select tests.logout();
select results_eq(
  $$ select s.number::integer, r.number::integer, r.status::text
       from public.rounds r join public.event_sections s on s.id = r.section_id
      where r.event_id = '78000000-0000-4000-8000-00000000e001' order by s.number, r.number $$,
  $$ values (1, 1, 'complete'), (1, 2, 'in_progress'), (2, 1, 'in_progress') $$,
  'Open''s rounds are left as they were, and Under 1000''s round 1 is being played again');

-- 9. Closing waits for both sections ------------------------------------------------------------------------
select tests.login_service_role();
select throws_ok(
  $$ select public.close_night('78000000-0000-4000-8000-00000000e001', '[]', tests.seen78('78000000-0000-4000-8000-00000000e001'),
       '78000000-0000-4000-8000-000000000011') $$,
  'FSC02', null, 'the night cannot close while Open''s round 2 is being played, though Under 1000 is settled');
select tests.logout();

-- 10. Who may read and run it ----------------------------------------------------------------------------------
select tests.login_as('78000000-0000-4000-8000-000000000005');
select is((select count(*)::integer from public.event_sections where event_id = '78000000-0000-4000-8000-00000000e001'), 2,
  'a signed-in player reads the night''s sections');
select tests.logout();
select ok(not has_function_privilege('anon', 'public.hold_section_round(uuid, integer, boolean)', 'EXECUTE'),
  'an anonymous visitor cannot hold a section''s round');
select ok(
  not has_function_privilege('authenticated', 'public.night_section_of(uuid, uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.rounds_paired_for(uuid, uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.section_round_ready(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.night_section_of(uuid, uuid)', 'EXECUTE'),
  'the helpers are internal');
select ok(
  has_function_privilege('service_role', 'public.write_paired_round(uuid, integer, jsonb, jsonb, uuid, public.round_pairing, jsonb, integer)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.write_paired_round(uuid, integer, jsonb, jsonb, uuid, public.round_pairing, jsonb, integer)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.unpair_round(uuid, integer, uuid, integer)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.unpair_round(uuid, integer, uuid, integer)', 'EXECUTE'),
  'only the service role pairs and takes back');

select * from finish();
rollback;
