-- A seated Ladder night stays in its season:
-- once a night has quads, moving it
-- to another season or to none is refused with FSN01 and words the night form shows, for an
-- organizer, an admin and the service role alike; any other change to the night goes through; a
-- night with no quads, or whose seating was taken back, moves freely; a closed Ladder night keeps
-- its quads and stays; and the trigger's function is no API role's to call.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('71000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

select tests.create_user(tests.id('1'), 'Org Seventyone', 'organizer');
select tests.create_user(tests.id('2'), 'Adm Seventyone', 'admin');

insert into public.seasons (id, name, starts_on, ends_on, format)
values
  (tests.id('c1'), 'Ladder Seventyone', current_date - 30, current_date + 30, 'ladder'),
  (tests.id('c2'), 'Other Ladder Seventyone', current_date - 30, current_date + 30, 'ladder');
insert into public.events (id, season_id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
values
  (tests.id('e1'), tests.id('c1'), 'Seated Seventyone', 'ladder', 'open', now(), now() - interval '1 hour', now() + interval '1 hour'),
  (tests.id('e2'), tests.id('c1'), 'Not seated Seventyone', 'ladder', 'open', now() + interval '1 day', now() - interval '1 hour', now() + interval '1 day 1 hour'),
  (tests.id('e3'), tests.id('c1'), 'Closed Seventyone', 'ladder', 'closed', now() - interval '7 days', now() - interval '7 days 1 hour', now() - interval '6 days 23 hours');
-- Seated as seat_quads() leaves a night: a quad. Its games and members don't matter to the check.
insert into public.event_sections (event_id, number, label)
values (tests.id('e1'), 1, 'Quad 1'), (tests.id('e3'), 1, 'Quad 1');

-- 1. The trigger -------------------------------------------------------------------------------------

select has_trigger('public', 'events', 'events_seated_ladder_night_keeps_its_season', 'events has the trigger');
select ok(not has_function_privilege('authenticated', 'public.events_seated_ladder_night_keeps_its_season()', 'execute')
      and not has_function_privilege('anon', 'public.events_seated_ladder_night_keeps_its_season()', 'execute'),
  'no API role calls the trigger''s function');

-- 2. An organizer ------------------------------------------------------------------------------------

select tests.login_as(tests.id('1'));
select throws_ok(
  format($$ update public.events set season_id = %L where id = %L $$, tests.id('c2'), tests.id('e1')),
  'FSN01',
  'Seated Seventyone has its quads seated, so it stays in its season: the seating read that season''s ladder. Take the seating back first, while nobody has played.',
  'an organizer cannot move a seated Ladder night to another season, and is told why');
select throws_ok(
  format($$ update public.events set season_id = null where id = %L $$, tests.id('e1')),
  'FSN01', null,
  'nor to no season');
select lives_ok(
  format($$ update public.events set name = 'Seated Seventyone, renamed', location = 'The back room' where id = %L $$, tests.id('e1')),
  'any other change to a seated Ladder night goes through');
select lives_ok(
  format($$ update public.events set season_id = %L, name = name where id = %L $$, tests.id('c1'), tests.id('e1')),
  'saving it with the season it already has goes through');
select lives_ok(
  format($$ update public.events set season_id = %L where id = %L $$, tests.id('c2'), tests.id('e2')),
  'a Ladder night with no quads moves to another season');
select tests.logout();
select is((select season_id from public.events where id = tests.id('e1')), tests.id('c1'), 'the seated night is still in its season');
select is((select name from public.events where id = tests.id('e1')), 'Seated Seventyone, renamed', 'and has its new name');
select is((select season_id from public.events where id = tests.id('e2')), tests.id('c2'), 'the night with no quads moved');

-- 3. An admin and the service role -------------------------------------------------------------------

select tests.login_as(tests.id('2'));
select throws_ok(
  format($$ update public.events set season_id = %L where id = %L $$, tests.id('c2'), tests.id('e1')),
  'FSN01', null,
  'an admin cannot move it either');
select tests.login_service_role();
select throws_ok(
  format($$ update public.events set season_id = %L where id = %L $$, tests.id('c2'), tests.id('e1')),
  'FSN01', null,
  'nor the service role');
-- The policies keep a closed night from staff; the service role reaches it, and is refused.
select throws_ok(
  format($$ update public.events set season_id = %L where id = %L $$, tests.id('c2'), tests.id('e3')),
  'FSN01', null,
  'nor a closed Ladder night, which keeps its quads');
select tests.logout();

-- 4. Once the seating is taken back -------------------------------------------------------------------

-- As unseat_quads() takes it back: the quads go.
delete from public.event_sections where event_id = tests.id('e1');
select tests.login_as(tests.id('1'));
select lives_ok(
  format($$ update public.events set season_id = %L where id = %L $$, tests.id('c2'), tests.id('e1')),
  'once the seating is taken back, the night moves');
select tests.logout();
select is((select season_id from public.events where id = tests.id('e1')), tests.id('c2'), 'and is in the other season');

select * from finish();
rollback;
