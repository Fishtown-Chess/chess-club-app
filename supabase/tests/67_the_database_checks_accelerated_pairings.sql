-- The database checks accelerated pairings' setting:
-- settings.accelerated is a boolean
-- when it is there, only a Swiss night has it, and it is turned on or off only before the night's
-- first round (events_accelerated_stays_once_paired), for an organizer and an admin alike. The rest
-- of a paired night's settings still save.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

select tests.create_user('67000000-0000-4000-8000-000000000001', 'Olive Organizer', 'organizer');
select tests.create_user('67000000-0000-4000-8000-000000000002', 'Ada Admin', 'admin');

create function pg_temp.night(p_id uuid, p_format public.event_format, p_settings jsonb) returns void language sql as $$
  insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings)
  values (p_id, 'A night', p_format, 'open', now() + interval '1 day', now(), now() + interval '1 day', p_settings);
$$;

-- What the setting may be ------------------------------------------------------------------------------
select lives_ok($$ select pg_temp.night('67000000-0000-4000-8000-00000000e001', 'swiss', '{"rounds": 4, "accelerated": true}') $$,
  'a Swiss night with accelerated pairings on');
select lives_ok($$ select pg_temp.night('67000000-0000-4000-8000-00000000e002', 'swiss', '{"rounds": 4, "accelerated": false}') $$,
  'or off, written as false');
select lives_ok($$ select pg_temp.night('67000000-0000-4000-8000-00000000e003', 'swiss', '{"rounds": 4}') $$,
  'or left out, as the form saves it off');
select throws_ok($$ select pg_temp.night('67000000-0000-4000-8000-00000000e004', 'swiss', '{"rounds": 4, "accelerated": "true"}') $$,
  '23514', 'new row for relation "events" violates check constraint "events_accelerated_is_a_boolean"', 'a string is not a boolean');
select throws_ok($$ select pg_temp.night('67000000-0000-4000-8000-00000000e004', 'swiss', '{"rounds": 4, "accelerated": 1}') $$,
  '23514', 'new row for relation "events" violates check constraint "events_accelerated_is_a_boolean"', 'nor is a number');
select throws_ok($$ select pg_temp.night('67000000-0000-4000-8000-00000000e004', 'swiss', '{"rounds": 4, "accelerated": null}') $$,
  '23514', 'new row for relation "events" violates check constraint "events_accelerated_is_a_boolean"', 'nor a JSON null');
select throws_ok($$ select pg_temp.night('67000000-0000-4000-8000-00000000e004', 'casual', '{"accelerated": true}') $$,
  '23514', 'new row for relation "events" violates check constraint "events_accelerated_is_for_swiss"', 'a casual night has no accelerated pairings');
select throws_ok($$ select pg_temp.night('67000000-0000-4000-8000-00000000e004', 'casual', '{"accelerated": false}') $$,
  '23514', 'new row for relation "events" violates check constraint "events_accelerated_is_for_swiss"', 'nor the key at all');
select throws_ok($$ select pg_temp.night('67000000-0000-4000-8000-00000000e004', 'ladder', '{"accelerated": true}') $$,
  '23514', 'new row for relation "events" violates check constraint "events_accelerated_is_for_swiss"', 'nor does a Ladder night');
select throws_ok($$ update public.events set format = 'casual', settings = '{"accelerated": true}' where id = '67000000-0000-4000-8000-00000000e003' $$,
  '23514', 'new row for relation "events" violates check constraint "events_accelerated_is_for_swiss"', 'a Swiss night with the setting cannot become casual with it');

-- Before round 1, an organizer changes it freely ------------------------------------------------------------
select tests.login_as('67000000-0000-4000-8000-000000000001');
update public.events set settings = '{"rounds": 4}' where id = '67000000-0000-4000-8000-00000000e001';
update public.events set settings = '{"rounds": 4, "accelerated": true}' where id = '67000000-0000-4000-8000-00000000e001';
select tests.logout();
select is((select settings -> 'accelerated' from public.events where id = '67000000-0000-4000-8000-00000000e001'), 'true'::jsonb,
  'an organizer turns it off and on again before round 1');

-- Once round 1 is paired, nobody does ------------------------------------------------------------------
insert into public.rounds (event_id, number, status) values
  ('67000000-0000-4000-8000-00000000e001', 1, 'in_progress'),
  ('67000000-0000-4000-8000-00000000e003', 1, 'in_progress');
select tests.login_as('67000000-0000-4000-8000-000000000001');
select throws_ok($$ update public.events set settings = '{"rounds": 4}' where id = '67000000-0000-4000-8000-00000000e001' $$,
  '23514', 'A night that has had a round paired keeps its accelerated pairings as they were.',
  'an organizer cannot turn it off once round 1 is paired');
select throws_ok($$ update public.events set settings = '{"rounds": 4, "accelerated": false}' where id = '67000000-0000-4000-8000-00000000e001' $$,
  '23514', 'A night that has had a round paired keeps its accelerated pairings as they were.',
  'nor by writing false');
select throws_ok($$ update public.events set settings = '{"rounds": 4, "accelerated": true}' where id = '67000000-0000-4000-8000-00000000e003' $$,
  '23514', 'A night that has had a round paired keeps its accelerated pairings as they were.',
  'nor turn it on for a night paired without it');
select lives_ok($$ update public.events set settings = '{"rounds": 5, "accelerated": true}' where id = '67000000-0000-4000-8000-00000000e001' $$,
  'the rest of the settings still change, the setting saved as it was');
select lives_ok($$ update public.events set settings = '{"rounds": 4, "accelerated": false}' where id = '67000000-0000-4000-8000-00000000e003' $$,
  'and false over no key is still off, so it is let through');
select lives_ok($$ update public.events set name = 'Renamed' where id = '67000000-0000-4000-8000-00000000e001' $$,
  'as does anything else about the night');
select tests.login_as('67000000-0000-4000-8000-000000000002');
select throws_ok($$ update public.events set settings = '{"rounds": 5}' where id = '67000000-0000-4000-8000-00000000e001' $$,
  '23514', 'A night that has had a round paired keeps its accelerated pairings as they were.',
  'an admin cannot either');
select tests.logout();
select throws_ok($$ update public.events set settings = '{"rounds": 5}' where id = '67000000-0000-4000-8000-00000000e001' $$,
  '23514', 'A night that has had a round paired keeps its accelerated pairings as they were.',
  'nor the database owner');
select is((select settings from public.events where id = '67000000-0000-4000-8000-00000000e001'), '{"rounds": 5, "accelerated": true}'::jsonb,
  'the night is as the last allowed save left it');

select ok(not has_function_privilege('authenticated', 'public.events_accelerated_stays_once_paired()', 'EXECUTE'),
  'the trigger''s function is not for calling through the API');

select * from finish();
rollback;
