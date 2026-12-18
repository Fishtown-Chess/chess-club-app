-- Seasons carry a format; a new night defaults to five rounds of Swiss at ten minutes each.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

select tests.create_user('c1000000-0000-4000-8000-000000000001', 'Pat Player');
select tests.create_user('c1000000-0000-4000-8000-000000000002', 'Olive Organizer', 'organizer');

select has_column('public', 'seasons', 'format', 'seasons has a format column');
select col_default_is('public', 'seasons', 'format', 'swiss', 'a season is Swiss unless told otherwise');
select col_default_is('public', 'seasons', 'scoring_rule', 'per_game', 'a season scores per game unless told otherwise');
select has_column('public', 'events', 'time_control_minutes', 'events has time_control_minutes');
select has_column('public', 'events', 'time_control_increment', 'events has time_control_increment');
select ok(
  not has_function_privilege('anon', 'public.events_fill_defaults()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.events_fill_defaults()', 'EXECUTE'),
  'no API role can execute the defaults trigger function'
);

-- An organizer sets up seasons and nights --------------------------------------------
select tests.login_as('c1000000-0000-4000-8000-000000000002');

insert into public.seasons (id, name, starts_on, ends_on)
values ('c1000000-0000-4000-8000-00000000a001', 'Winter', current_date, current_date + 56);
select is(
  (select format::text || ' ' || scoring_rule from public.seasons where id = 'c1000000-0000-4000-8000-00000000a001'),
  'swiss per_game',
  'an organizer creates a season without naming a format: it is Swiss, scored per game'
);

insert into public.seasons (id, name, starts_on, ends_on, format)
values ('c1000000-0000-4000-8000-00000000a002', 'Ladder later', current_date, current_date + 56, 'ladder');
select is(
  (select format from public.seasons where id = 'c1000000-0000-4000-8000-00000000a002'),
  'ladder'::public.event_format,
  'an organizer can pick the Ladder for a season'
);

-- A night with nothing said takes everything from its season and the defaults.
insert into public.events (id, season_id, name, starts_at, checkin_opens_at, checkin_closes_at)
values ('c1000000-0000-4000-8000-00000000b001', 'c1000000-0000-4000-8000-00000000a001', 'Night 1', now() + interval '1 day', now(), now() + interval '1 day');
select is(
  (select format from public.events where id = 'c1000000-0000-4000-8000-00000000b001'),
  'swiss'::public.event_format,
  'a night in a Swiss season is Swiss'
);
select is(
  (select settings -> 'rounds' from public.events where id = 'c1000000-0000-4000-8000-00000000b001'),
  '5'::jsonb,
  'a Swiss night has five rounds unless told otherwise'
);
select is(
  (select (time_control_minutes, time_control_increment) from public.events where id = 'c1000000-0000-4000-8000-00000000b001'),
  (10::smallint, 0::smallint),
  'a night is ten minutes each with no increment unless told otherwise'
);
select is(
  (select result_confirm_window from public.events where id = 'c1000000-0000-4000-8000-00000000b001'),
  interval '3 minutes',
  'an unconfirmed result waits three minutes unless told otherwise'
);

insert into public.events (id, season_id, name, starts_at, checkin_opens_at, checkin_closes_at)
values ('c1000000-0000-4000-8000-00000000b002', 'c1000000-0000-4000-8000-00000000a002', 'Ladder night', now() + interval '1 day', now(), now() + interval '1 day');
select is(
  (select format from public.events where id = 'c1000000-0000-4000-8000-00000000b002'),
  'ladder'::public.event_format,
  'a night in a Ladder season is a Ladder night'
);
select is(
  (select settings from public.events where id = 'c1000000-0000-4000-8000-00000000b002'),
  '{}'::jsonb,
  'a Ladder night is not given a number of rounds'
);

insert into public.events (id, name, starts_at, checkin_opens_at, checkin_closes_at)
values ('c1000000-0000-4000-8000-00000000b003', 'One-off', now() + interval '1 day', now(), now() + interval '1 day');
select is(
  (select format from public.events where id = 'c1000000-0000-4000-8000-00000000b003'),
  'swiss'::public.event_format,
  'a night with no season is Swiss'
);

-- The organizer can say otherwise.
insert into public.events (id, season_id, name, format, settings, time_control_minutes, time_control_increment, starts_at, checkin_opens_at, checkin_closes_at)
values ('c1000000-0000-4000-8000-00000000b004', 'c1000000-0000-4000-8000-00000000a002', 'Swiss in a Ladder season', 'swiss', '{"rounds": 7}', 5, 3, now() + interval '1 day', now(), now() + interval '1 day');
select is(
  (select format::text || ' ' || (settings ->> 'rounds') || ' ' || time_control_minutes || '+' || time_control_increment
     from public.events where id = 'c1000000-0000-4000-8000-00000000b004'),
  'swiss 7 5+3',
  'a format, a number of rounds and a time control the organizer gives are kept, including a blitz one'
);

-- A Swiss night always has a sensible number of rounds.
select throws_ok(
  $$ insert into public.events (name, format, settings, starts_at, checkin_opens_at, checkin_closes_at)
     values ('No rounds', 'swiss', '{"rounds": 0}', now() + interval '1 day', now(), now() + interval '1 day') $$,
  '23514', null, 'a Swiss night of 0 rounds is refused'
);
select throws_ok(
  $$ insert into public.events (name, format, settings, starts_at, checkin_opens_at, checkin_closes_at)
     values ('Too many', 'swiss', '{"rounds": 10}', now() + interval '1 day', now(), now() + interval '1 day') $$,
  '23514', null, 'a Swiss night of 10 rounds is refused'
);
select throws_ok(
  $$ insert into public.events (name, format, settings, starts_at, checkin_opens_at, checkin_closes_at)
     values ('Words', 'swiss', '{"rounds": "five"}', now() + interval '1 day', now(), now() + interval '1 day') $$,
  '23514', null, 'a Swiss night of "five" rounds is refused'
);
select throws_ok(
  $$ insert into public.events (name, format, settings, starts_at, checkin_opens_at, checkin_closes_at)
     values ('Half', 'swiss', '{"rounds": 2.5}', now() + interval '1 day', now(), now() + interval '1 day') $$,
  '23514', null, 'a Swiss night of two and a half rounds is refused'
);
select throws_ok(
  $$ update public.events set settings = '{}' where id = 'c1000000-0000-4000-8000-00000000b001' $$,
  '23514', null, 'the rounds cannot be taken away from a Swiss night afterwards'
);
select throws_ok(
  $$ update public.events set format = 'swiss' where id = 'c1000000-0000-4000-8000-00000000b002' $$,
  '23514', null, 'a Ladder night cannot become Swiss without being given its rounds'
);
select lives_ok(
  $$ update public.events set format = 'swiss', settings = '{"rounds": 4}' where id = 'c1000000-0000-4000-8000-00000000b002' $$,
  'a Ladder night can become Swiss when it is given its rounds'
);
select lives_ok(
  $$ update public.events set settings = settings || '{"rounds": 9, "note": "long night"}' where id = 'c1000000-0000-4000-8000-00000000b001' $$,
  'nine rounds are allowed, and other settings can sit beside them'
);

-- A time control has to be a real one.
select throws_ok(
  $$ update public.events set time_control_minutes = 0 where id = 'c1000000-0000-4000-8000-00000000b001' $$,
  '23514', null, 'a time control of 0 minutes is refused'
);
select throws_ok(
  $$ update public.events set time_control_increment = -1 where id = 'c1000000-0000-4000-8000-00000000b001' $$,
  '23514', null, 'a negative increment is refused'
);
select lives_ok(
  $$ update public.events set time_control_minutes = 45, time_control_increment = 15 where id = 'c1000000-0000-4000-8000-00000000b001' $$,
  'a slow time control outside the 10 to 30 band is stored; the app warns, the database does not refuse'
);

update public.events set status = 'open' where id = 'c1000000-0000-4000-8000-00000000b001';

-- A player still cannot write either table -------------------------------------------
select tests.login_as('c1000000-0000-4000-8000-000000000001');

select throws_ok(
  $$ insert into public.seasons (name, starts_on, ends_on, format) values ('Mine', current_date, current_date + 7, 'ladder') $$,
  '42501', null, 'a player cannot create a season'
);
select throws_ok(
  $$ insert into public.events (name, starts_at, checkin_opens_at, checkin_closes_at)
     values ('Mine', now() + interval '1 day', now(), now() + interval '1 day') $$,
  '42501', null, 'a player cannot create a night, with or without a format'
);
update public.seasons set format = 'ladder' where id = 'c1000000-0000-4000-8000-00000000a001';
update public.events set time_control_minutes = 1, settings = '{"rounds": 1}' where id = 'c1000000-0000-4000-8000-00000000b001';
select is(
  (select format from public.seasons where id = 'c1000000-0000-4000-8000-00000000a001'),
  'swiss'::public.event_format,
  'a player cannot change a season''s format'
);
select is(
  (select time_control_minutes || ' ' || (settings ->> 'rounds') from public.events where id = 'c1000000-0000-4000-8000-00000000b001'),
  '45 9',
  'a player cannot change a night''s time control or rounds'
);
select is(
  (select time_control_minutes::text || '+' || time_control_increment from public.events where id = 'c1000000-0000-4000-8000-00000000b001'),
  '45+15',
  'a player can read a night''s time control'
);

select * from finish();
rollback;
