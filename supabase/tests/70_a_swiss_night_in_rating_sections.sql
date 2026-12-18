-- A Swiss night in two rating sections:
--   - settings.split_rating is a whole club rating from 100 to 3000, only on a Swiss night, and
--     fixed once the night has a round, for everyone;
--   - write_paired_round() writes the two sections with round 1, places everyone paired for the
--     first time in the section their club rating gives (a newcomer at 400), writes each game with
--     its section, keeps a player in their section all night, and refuses a board without a section
--     on a night in sections and one with a section on a night of one section;
--   - unpair_round() takes back the places a round gave, and the sections with round 1;
--   - replace_night_results() keeps each row in its player's section, and the season counts no
--     quads won for a Swiss night's first places;
--   - swap_players() still refuses two games of different sections, which
--     are in rounds of their own (test 78 covers each section moving on its own);
--   - the sections and who is in them are read by signed-in players, never by anon, and written
--     by the functions alone (which test 73 covers for staff).
-- The pairing itself is packages/rules/src/swiss/sections.ts, and the functions' half is in
-- supabase/functions/tests/sections.test.ts.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.seen70(p_event uuid)
returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_array(g.id, g.result)), '[]'::jsonb)
    from public.games g join public.rounds r on r.id = g.round_id
   where r.event_id = p_event;
$$;
grant execute on function tests.seen70(uuid) to service_role;

create or replace function tests.sboard(p_board integer, p_white uuid, p_black uuid, p_section integer)
returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('board', p_board, 'white', p_white, 'black', p_black, 'section', p_section))
      || case when p_black is null then jsonb_build_object('black', null) else '{}'::jsonb end;
$$;
grant execute on function tests.sboard(integer, uuid, uuid, integer) to service_role;

-- Result rows for close_night(): [player suffix, section, place]. First and second place score 10
-- season points (a win, or a first bye), third 2 (a loss), so the season can be read.
create or replace function tests.result70(p_rows jsonb)
returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object(
           'user_id', ('70000000-0000-4000-8000-0000000000' || (x ->> 0))::uuid,
           'section', (x -> 1), 'place', (x ->> 2)::integer, 'games_played', case when (x ->> 2) = '2' then 0 else 1 end,
           'game_points', case when (x ->> 2) = '3' then 0 else 1 end,
           'season_points', case when (x ->> 2) = '3' then 2 else 10 end,
           'wins', case when (x ->> 2) = '1' then 1 else 0 end, 'draws', 0,
           'losses', case when (x ->> 2) = '3' then 1 else 0 end,
           'byes', case when (x ->> 2) = '2' then 1 else 0 end, 'forfeit_wins', 0, 'forfeit_losses', 0))
    from jsonb_array_elements(p_rows) x;
$$;
grant execute on function tests.result70(jsonb) to service_role;

-- Ana 1500 and Bo 1200 are Open on a 1000 split; Cy 900 and Di, a newcomer at 400,
-- are Under 1000; Eve 1000, exactly on the line, is Open. Fi arrives late at 800.
select tests.create_user('70000000-0000-4000-8000-000000000001', 'Ana');
select tests.create_user('70000000-0000-4000-8000-000000000002', 'Bo');
select tests.create_user('70000000-0000-4000-8000-000000000003', 'Cy');
select tests.create_user('70000000-0000-4000-8000-000000000004', 'Di');
select tests.create_user('70000000-0000-4000-8000-000000000005', 'Eve');
select tests.create_user('70000000-0000-4000-8000-000000000006', 'Fi');
select tests.create_user('70000000-0000-4000-8000-000000000011', 'Olu', 'organizer');
select tests.create_user('70000000-0000-4000-8000-000000000012', 'Ada', 'admin');
insert into public.ratings (user_id, rating, initial_rating) values
  ('70000000-0000-4000-8000-000000000001', 1500, 1500),
  ('70000000-0000-4000-8000-000000000002', 1200, 1200),
  ('70000000-0000-4000-8000-000000000003', 900, 900),
  ('70000000-0000-4000-8000-000000000005', 1000, 1000),
  ('70000000-0000-4000-8000-000000000006', 800, 800)
on conflict (user_id) do update set rating = excluded.rating, initial_rating = excluded.initial_rating;

create function pg_temp.night(p_id uuid, p_format public.event_format, p_settings jsonb) returns void language sql as $$
  insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings)
  values (p_id, 'A night', p_format, 'open', now(), now() - interval '1 hour', now() + interval '1 hour', p_settings);
$$;

-- 1. What the setting may be ---------------------------------------------------------------------------
select lives_ok($$ select pg_temp.night('70000000-0000-4000-8000-00000000e001', 'swiss', '{"rounds": 3, "split_rating": 1000}') $$,
  'a Swiss night split at 1000');
select lives_ok($$ select pg_temp.night('70000000-0000-4000-8000-00000000e002', 'swiss', '{"rounds": 3}') $$,
  'and one of one section, with no split');
select lives_ok($$ select pg_temp.night('70000000-0000-4000-8000-00000000e003', 'swiss', '{"split_rating": 100}') $$,
  'the lowest split is 100');
select lives_ok($$ select pg_temp.night('70000000-0000-4000-8000-00000000e004', 'swiss', '{"split_rating": 3000}') $$,
  'and the highest 3000');
select throws_ok($$ select pg_temp.night('70000000-0000-4000-8000-00000000e009', 'swiss', '{"split_rating": 99}') $$,
  '23514', 'new row for relation "events" violates check constraint "events_split_rating_is_a_rating"', 'not under 100');
select throws_ok($$ select pg_temp.night('70000000-0000-4000-8000-00000000e009', 'swiss', '{"split_rating": 3001}') $$,
  '23514', 'new row for relation "events" violates check constraint "events_split_rating_is_a_rating"', 'nor over 3000');
select throws_ok($$ select pg_temp.night('70000000-0000-4000-8000-00000000e009', 'swiss', '{"split_rating": 1000.5}') $$,
  '23514', 'new row for relation "events" violates check constraint "events_split_rating_is_a_rating"', 'nor a fraction');
select throws_ok($$ select pg_temp.night('70000000-0000-4000-8000-00000000e009', 'swiss', '{"split_rating": "1000"}') $$,
  '23514', 'new row for relation "events" violates check constraint "events_split_rating_is_a_rating"', 'nor a string');
select throws_ok($$ select pg_temp.night('70000000-0000-4000-8000-00000000e009', 'swiss', '{"split_rating": null}') $$,
  '23514', 'new row for relation "events" violates check constraint "events_split_rating_is_a_rating"', 'nor a JSON null');
select throws_ok($$ select pg_temp.night('70000000-0000-4000-8000-00000000e009', 'casual', '{"split_rating": 1000}') $$,
  '23514', 'new row for relation "events" violates check constraint "events_split_rating_is_for_swiss"', 'a casual night has no sections');
select throws_ok($$ select pg_temp.night('70000000-0000-4000-8000-00000000e009', 'ladder', '{"split_rating": 1000}') $$,
  '23514', 'new row for relation "events" violates check constraint "events_split_rating_is_for_swiss"', 'nor does a Ladder night, whose sections are its quads');

-- Before round 1 an organizer changes it freely.
select tests.login_as('70000000-0000-4000-8000-000000000011');
update public.events set settings = '{"rounds": 3}' where id = '70000000-0000-4000-8000-00000000e003';
update public.events set settings = '{"rounds": 3, "split_rating": 1200}' where id = '70000000-0000-4000-8000-00000000e003';
select tests.logout();
select is((select settings -> 'split_rating' from public.events where id = '70000000-0000-4000-8000-00000000e003'), '1200'::jsonb,
  'an organizer takes the split away and puts another back before round 1');

insert into public.event_checkins (event_id, user_id)
select '70000000-0000-4000-8000-00000000e001', id from (values
  ('70000000-0000-4000-8000-000000000001'::uuid), ('70000000-0000-4000-8000-000000000002'), ('70000000-0000-4000-8000-000000000003'),
  ('70000000-0000-4000-8000-000000000004'), ('70000000-0000-4000-8000-000000000005')) p(id);
insert into public.event_checkins (event_id, user_id)
select '70000000-0000-4000-8000-00000000e002', id from (values
  ('70000000-0000-4000-8000-000000000001'::uuid), ('70000000-0000-4000-8000-000000000002')) p(id);

-- 2. Pairing round 1 writes the sections ----------------------------------------------------------------
select tests.login_service_role();
select throws_ok(
  $$ select public.write_paired_round('70000000-0000-4000-8000-00000000e001', 1,
       jsonb_build_array(jsonb_build_object('board', 1, 'white', '70000000-0000-4000-8000-000000000001', 'black', '70000000-0000-4000-8000-000000000002')),
       '[]', '70000000-0000-4000-8000-000000000011') $$,
  '22023', 'every board of a night in sections names its section, 1 or 2',
  'a night in sections refuses a board that names no section');
select throws_ok(
  $$ select public.write_paired_round('70000000-0000-4000-8000-00000000e002', 1,
       jsonb_build_array(tests.sboard(1, '70000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000002', 1)),
       '[]', '70000000-0000-4000-8000-000000000011') $$,
  '22023', 'a night of one section has no sections to pair in',
  'and a night of one section refuses a board that names one');
select throws_ok(
  $$ select public.write_paired_round('70000000-0000-4000-8000-00000000e001', 1,
       jsonb_build_array(
         tests.sboard(1, '70000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000003', 1),
         tests.sboard(2, '70000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000004', 1),
         tests.sboard(3, '70000000-0000-4000-8000-000000000005', null, 1)),
       '[]', '70000000-0000-4000-8000-000000000011') $$,
  'FSC01', 'a player''s club rating puts them in the other section: the ratings moved while the round was being paired',
  'a player is placed by their club rating: Cy at 900 is not Open on a 1000 split');
select throws_ok(
  $$ select public.write_paired_round('70000000-0000-4000-8000-00000000e001', 1,
       jsonb_build_array(tests.sboard(1, '70000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000002', 1)),
       '[]', '70000000-0000-4000-8000-000000000011', 'round_robin') $$,
  '22023', 'a night in sections is paired as a Swiss in each section',
  'a night in sections is never a round robin');
select is(
  public.write_paired_round('70000000-0000-4000-8000-00000000e001', 1,
    jsonb_build_array(
      tests.sboard(1, '70000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000002', 1),
      tests.sboard(2, '70000000-0000-4000-8000-000000000003', '70000000-0000-4000-8000-000000000004', 2),
      tests.sboard(3, '70000000-0000-4000-8000-000000000005', null, 1)),
    '[]', '70000000-0000-4000-8000-000000000011', 'swiss',
    '["70000000-0000-4000-8000-000000000001", "70000000-0000-4000-8000-000000000002", "70000000-0000-4000-8000-000000000003",
      "70000000-0000-4000-8000-000000000004", "70000000-0000-4000-8000-000000000005"]') ->> 'created',
  'true', 'round 1 is written: Ana and Bo in Open, Eve (exactly 1000) has its bye, Cy and Di in Under 1000');
select tests.logout();

select results_eq(
  $$ select number::integer, label from public.event_sections where event_id = '70000000-0000-4000-8000-00000000e001' order by number $$,
  $$ values (1, 'Open'), (2, 'Under 1000') $$,
  'the night has its two sections, Open and Under the split');
select results_eq(
  $$ select p.display_name, s.number::integer
       from public.event_section_members m join public.event_sections s on s.id = m.section_id
       join public.profiles p on p.id = m.user_id
      where m.event_id = '70000000-0000-4000-8000-00000000e001' order by s.number, p.display_name $$,
  $$ values ('Ana', 1), ('Bo', 1), ('Eve', 1), ('Cy', 2), ('Di', 2) $$,
  'everyone paired is placed in their section, the newcomer with no rating in the lower one');
select results_eq(
  $$ select g.board::integer, s.number::integer
       from public.games g join public.rounds r on r.id = g.round_id join public.event_sections s on s.id = g.section_id
      where r.event_id = '70000000-0000-4000-8000-00000000e001' order by g.board $$,
  $$ values (1, 1), (2, 2), (3, 1) $$,
  'each game, the bye too, carries its section');
select is(
  (select count(*)::integer from public.audit_log where table_name in ('event_sections', 'event_section_members')
      and actor_id = '70000000-0000-4000-8000-000000000011'
      and (new_value ->> 'event_id') = '70000000-0000-4000-8000-00000000e001'),
  7, 'the sections and the places are audited against the organizer');

-- 3. The split is fixed once paired --------------------------------------------------------------------
select tests.login_as('70000000-0000-4000-8000-000000000011');
select throws_ok($$ update public.events set settings = '{"rounds": 3, "split_rating": 1200}' where id = '70000000-0000-4000-8000-00000000e001' $$,
  '23514', 'A night that has had a round paired keeps its sections as they were.',
  'an organizer cannot move the split once round 1 is paired');
select throws_ok($$ update public.events set settings = '{"rounds": 3}' where id = '70000000-0000-4000-8000-00000000e001' $$,
  '23514', 'A night that has had a round paired keeps its sections as they were.',
  'nor make it one section');
select lives_ok($$ update public.events set settings = '{"rounds": 4, "split_rating": 1000}' where id = '70000000-0000-4000-8000-00000000e001' $$,
  'the rest of the settings still change');
select tests.login_as('70000000-0000-4000-8000-000000000012');
select throws_ok($$ update public.events set settings = '{"rounds": 4, "split_rating": 900}' where id = '70000000-0000-4000-8000-00000000e001' $$,
  '23514', 'A night that has had a round paired keeps its sections as they were.',
  'an admin cannot either');
select tests.logout();
select throws_ok($$ update public.events set settings = '{"rounds": 4}' where id = '70000000-0000-4000-8000-00000000e001' $$,
  '23514', 'A night that has had a round paired keeps its sections as they were.',
  'nor the database owner');

-- 4. Who reads and writes the sections -------------------------------------------------------------------
select tests.login_as('70000000-0000-4000-8000-000000000003');
select is((select count(*)::integer from public.event_sections where event_id = '70000000-0000-4000-8000-00000000e001'), 2,
  'a signed-in player reads the night''s sections');
select is((select count(*)::integer from public.event_section_members where event_id = '70000000-0000-4000-8000-00000000e001'), 5,
  'and who is in them');
select throws_ok($$ insert into public.event_sections (event_id, number, label) values ('70000000-0000-4000-8000-00000000e001', 3, 'Mine') $$,
  '42501', null, 'a player cannot add a section');
-- Nor can staff: test 73.
select throws_ok($$ update public.event_section_members set section_id = section_id where event_id = '70000000-0000-4000-8000-00000000e001' $$,
  '42501', null, 'nor move anyone between them');
select throws_ok($$ delete from public.event_section_members where event_id = '70000000-0000-4000-8000-00000000e001' $$,
  '42501', null, 'nor take anyone out');
select tests.login_anon();
select throws_ok($$ select * from public.event_sections $$, '42501', null, 'an anonymous visitor reads no sections');
select throws_ok($$ select * from public.event_section_members $$, '42501', null, 'nor who is in them');
select tests.logout();

-- 5. A later round keeps everyone in their section, and places a late arrival ---------------------------
update public.games g set result = '1-0', result_status = 'final'
  from public.rounds r where r.id = g.round_id and r.event_id = '70000000-0000-4000-8000-00000000e001' and g.black_id is not null;
insert into public.event_checkins (event_id, user_id) values ('70000000-0000-4000-8000-00000000e001', '70000000-0000-4000-8000-000000000006');

select tests.login_service_role();
-- Each section pairs its own rounds from round 2 (test 78).
select throws_ok(
  $$ select public.write_paired_round('70000000-0000-4000-8000-00000000e001', 2,
       jsonb_build_array(
         tests.sboard(1, '70000000-0000-4000-8000-000000000005', '70000000-0000-4000-8000-000000000003', 1),
         tests.sboard(2, '70000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000002', 1)),
       tests.seen70('70000000-0000-4000-8000-00000000e001'), '70000000-0000-4000-8000-000000000011', 'swiss', null, 1) $$,
  '22023', 'a player stays in the section they have played in tonight',
  'a player who played in Under 1000 cannot be paired in Open');
select is(
  public.write_paired_round('70000000-0000-4000-8000-00000000e001', 2,
    jsonb_build_array(
      tests.sboard(1, '70000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000005', 1),
      tests.sboard(2, '70000000-0000-4000-8000-000000000001', null, 1)),
    tests.seen70('70000000-0000-4000-8000-00000000e001'), '70000000-0000-4000-8000-000000000011', 'swiss', null, 1) ->> 'created',
  'true', 'Open''s round 2 is written, with its bye');
select is(
  public.write_paired_round('70000000-0000-4000-8000-00000000e001', 2,
    jsonb_build_array(
      tests.sboard(1, '70000000-0000-4000-8000-000000000003', '70000000-0000-4000-8000-000000000006', 2),
      tests.sboard(2, '70000000-0000-4000-8000-000000000004', null, 2)),
    tests.seen70('70000000-0000-4000-8000-00000000e001'), '70000000-0000-4000-8000-000000000011', 'swiss', null, 2) ->> 'created',
  'true', 'and Under 1000''s, with Fi, who arrived late at 800, and a bye of its own');
select tests.logout();
select is(
  (select s.number::integer from public.event_section_members m join public.event_sections s on s.id = m.section_id
    where m.event_id = '70000000-0000-4000-8000-00000000e001' and m.user_id = '70000000-0000-4000-8000-000000000006'),
  2, 'the late arrival is placed by their rating when first paired');

-- 6. Taking a round back takes back the places it gave ----------------------------------------------------
select tests.login_service_role();
select is(public.unpair_round('70000000-0000-4000-8000-00000000e001', 2, '70000000-0000-4000-8000-000000000011', 2) ->> 'deleted', 'true',
  'Under 1000''s round 2 is taken back');
select is(
  (select count(*)::integer from public.event_section_members where event_id = '70000000-0000-4000-8000-00000000e001'
      and user_id = '70000000-0000-4000-8000-000000000006'),
  0, 'the late arrival has no place until they are paired again');
select is((select count(*)::integer from public.event_section_members where event_id = '70000000-0000-4000-8000-00000000e001'), 5,
  'everyone who played round 1 keeps theirs');
select is(public.unpair_round('70000000-0000-4000-8000-00000000e001', 2, '70000000-0000-4000-8000-000000000011', 1) ->> 'deleted', 'true',
  'and so is Open''s');
select tests.logout();
update public.games g set result = null, result_status = 'pending'
  from public.rounds r where r.id = g.round_id and r.event_id = '70000000-0000-4000-8000-00000000e001' and g.black_id is not null;
select tests.login_service_role();
select is(public.unpair_round('70000000-0000-4000-8000-00000000e001', 1, '70000000-0000-4000-8000-000000000011') ->> 'deleted', 'true',
  'round 1 is taken back');
select is((select count(*)::integer from public.event_sections where event_id = '70000000-0000-4000-8000-00000000e001'), 0,
  'and with it the sections');
select is((select count(*)::integer from public.event_section_members where event_id = '70000000-0000-4000-8000-00000000e001'), 0,
  'and every place');
select tests.logout();
select tests.login_as('70000000-0000-4000-8000-000000000011');
select lives_ok($$ update public.events set settings = '{"rounds": 3, "split_rating": 1250}' where id = '70000000-0000-4000-8000-00000000e001' $$,
  'with no round left, the split can be moved again');
select tests.logout();

-- 7. A night of one section is paired as before ---------------------------------------------------------
select tests.login_service_role();
select is(
  public.write_paired_round('70000000-0000-4000-8000-00000000e002', 1,
    jsonb_build_array(jsonb_build_object('board', 1, 'white', '70000000-0000-4000-8000-000000000001', 'black', '70000000-0000-4000-8000-000000000002')),
    '[]', '70000000-0000-4000-8000-000000000011') ->> 'created',
  'true', 'a night of one section is paired with no section');
select tests.logout();
select is((select count(*)::integer from public.event_sections where event_id = '70000000-0000-4000-8000-00000000e002'), 0,
  'and has none');
select is((select g.section_id from public.games g join public.rounds r on r.id = g.round_id
            where r.event_id = '70000000-0000-4000-8000-00000000e002'), null::uuid,
  'nor do its games');

-- 8. The table keeps each player in their section, and the season counts no quads ------------------------
insert into public.seasons (id, name, starts_on, ends_on, format)
values ('70000000-0000-4000-8000-0000000000a1', 'Sections Sixtynine', current_date - 30, current_date + 30, 'swiss');
update public.events set season_id = '70000000-0000-4000-8000-0000000000a1', settings = '{"rounds": 3, "split_rating": 1000}'
 where id = '70000000-0000-4000-8000-00000000e001';
select tests.login_service_role();
select is(
  public.write_paired_round('70000000-0000-4000-8000-00000000e001', 1,
    jsonb_build_array(
      tests.sboard(1, '70000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000002', 1),
      tests.sboard(2, '70000000-0000-4000-8000-000000000003', '70000000-0000-4000-8000-000000000006', 2),
      tests.sboard(3, '70000000-0000-4000-8000-000000000005', null, 1),
      tests.sboard(4, '70000000-0000-4000-8000-000000000004', null, 2)),
    '[]', '70000000-0000-4000-8000-000000000011') ->> 'created',
  'true', 'round 1 is paired again, Fi now in it from the start');
select tests.logout();
update public.games g set result = '1-0', result_status = 'final'
  from public.rounds r where r.id = g.round_id and r.event_id = '70000000-0000-4000-8000-00000000e001' and g.black_id is not null;

select tests.login_service_role();
select throws_ok(
  $$ select public.close_night('70000000-0000-4000-8000-00000000e001',
       tests.result70('[["01", 1, 1], ["05", 1, 2], ["02", 1, 3], ["03", 1, 1], ["04", 2, 2], ["06", 2, 3]]'),
       tests.seen70('70000000-0000-4000-8000-00000000e001'), '70000000-0000-4000-8000-000000000011') $$,
  '22023', 'a result is not in the section its player played in',
  'a row in a section the player did not play in is refused');
select throws_ok(
  $$ select public.close_night('70000000-0000-4000-8000-00000000e001',
       tests.result70('[["01", null, 1], ["05", 1, 2], ["02", 1, 3], ["03", 2, 1], ["04", 2, 2], ["06", 2, 3]]'),
       tests.seen70('70000000-0000-4000-8000-00000000e001'), '70000000-0000-4000-8000-000000000011') $$,
  '22023', 'a result is not in the section its player played in',
  'and so is a row with no section on a night in sections');
select is(
  public.close_night('70000000-0000-4000-8000-00000000e001',
    tests.result70('[["01", 1, 1], ["05", 1, 2], ["02", 1, 3], ["03", 2, 1], ["04", 2, 2], ["06", 2, 3]]'),
    tests.seen70('70000000-0000-4000-8000-00000000e001'), '70000000-0000-4000-8000-000000000011') ->> 'closed',
  'true', 'the night closes with a table for each section');
select tests.logout();
select results_eq(
  $$ select p.display_name, r.section::integer, r.place::integer
       from public.event_results r join public.profiles p on p.id = r.user_id
      where r.event_id = '70000000-0000-4000-8000-00000000e001' order by r.section, r.place $$,
  $$ values ('Ana', 1, 1), ('Eve', 1, 2), ('Bo', 1, 3), ('Cy', 2, 1), ('Di', 2, 2), ('Fi', 2, 3) $$,
  'each section has its own places, from 1');
select results_eq(
  $$ select p.display_name, s.points::integer, s.quad_wins::integer
       from public.season_standings s join public.profiles p on p.id = s.user_id
      where s.season_id = '70000000-0000-4000-8000-0000000000a1' and p.display_name in ('Ana', 'Cy') order by p.display_name $$,
  $$ values ('Ana', 10, 0), ('Cy', 10, 0) $$,
  'the season adds up season points the same way in either section, and first in a section is no quad won');

-- 9. A swap stays inside a section ----------------------------------------------------------------------
-- The nights above start at the same moment, so their games replay in an order their ids decide:
-- the ratings are set again here, so the sections below do not hang on it.
update public.ratings set rating = 1500 where user_id = '70000000-0000-4000-8000-000000000001';
update public.ratings set rating = 1200 where user_id = '70000000-0000-4000-8000-000000000002';
update public.ratings set rating = 900 where user_id = '70000000-0000-4000-8000-000000000003';
update public.ratings set rating = 400 where user_id = '70000000-0000-4000-8000-000000000004';
select pg_temp.night('70000000-0000-4000-8000-00000000e005', 'swiss', '{"rounds": 3, "split_rating": 1000}');
insert into public.event_checkins (event_id, user_id)
select '70000000-0000-4000-8000-00000000e005', id from (values
  ('70000000-0000-4000-8000-000000000001'::uuid), ('70000000-0000-4000-8000-000000000002'),
  ('70000000-0000-4000-8000-000000000003'), ('70000000-0000-4000-8000-000000000004')) p(id);
select tests.login_service_role();
select is(
  public.write_paired_round('70000000-0000-4000-8000-00000000e005', 1,
    jsonb_build_array(
      tests.sboard(1, '70000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000002', 1),
      tests.sboard(2, '70000000-0000-4000-8000-000000000003', '70000000-0000-4000-8000-000000000004', 2)),
    '[]', '70000000-0000-4000-8000-000000000011') ->> 'created',
  'true', 'another night in sections is paired');
select tests.logout();
select tests.login_as('70000000-0000-4000-8000-000000000011');
select throws_ok(
  $$ select public.swap_players(
       (select g.id from public.games g join public.rounds r on r.id = g.round_id where r.event_id = '70000000-0000-4000-8000-00000000e005' and g.board = 1),
       '70000000-0000-4000-8000-000000000002',
       (select g.id from public.games g join public.rounds r on r.id = g.round_id where r.event_id = '70000000-0000-4000-8000-00000000e005' and g.board = 2),
       '70000000-0000-4000-8000-000000000003') $$,
  '22023', 'the two boards are in different rounds',
  'an organizer cannot swap two players of different sections, whose rounds are their own');
select tests.logout();

select * from finish();
rollback;
