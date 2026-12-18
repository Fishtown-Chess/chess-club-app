-- The counts on the organizer's list of nights: coming_count(), here_count() and
-- played_count(), computed fields on events.
--
-- Who may call them, that they open nothing (security invoker), what each counts, that they come
-- back in the list's own select as columns do, and that a player reads no more through them than
-- through the tables. Scoped to the file's own nights: the database may hold others.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- The three counts of each of this file's nights, as the list's select gives them: "name: coming,
-- here, played", by name. Runs as whoever calls it, so it sees the nights they can read.
create or replace function tests.counts()
returns text[] language sql as $$
  select coalesce(array_agg(e.name || ': ' || e.coming_count || ', ' || e.here_count || ', ' || e.played_count order by e.name), '{}')
    from public.events e
   where e.id::text like '34000000-%';
$$;

-- Ana, Bo, Cy and Di play; Olu organizes.
select tests.create_user('34000000-0000-4000-8000-000000000001', 'Ana');
select tests.create_user('34000000-0000-4000-8000-000000000002', 'Bo');
select tests.create_user('34000000-0000-4000-8000-000000000003', 'Cy');
select tests.create_user('34000000-0000-4000-8000-000000000004', 'Di');
select tests.create_user('34000000-0000-4000-8000-000000000011', 'Olu', 'organizer');

-- Next week's night, whose check-in hasn't opened; tonight's, under way; last week's, closed; a draft.
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  ('34000000-0000-4000-8000-00000000e001', 'A next week', 'swiss', 'open', now() + interval '7 days', now() + interval '7 days' - interval '1 hour', now() + interval '7 days', '{"rounds": 3}'),
  ('34000000-0000-4000-8000-00000000e002', 'B tonight', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 3}'),
  ('34000000-0000-4000-8000-00000000e003', 'C last week', 'swiss', 'closed', now() - interval '7 days', now() - interval '7 days' - interval '1 hour', now() - interval '7 days', '{"rounds": 3}'),
  ('34000000-0000-4000-8000-00000000e004', 'D a draft', 'swiss', 'draft', now() + interval '14 days', now() + interval '14 days' - interval '1 hour', now() + interval '14 days', '{"rounds": 3}');
-- Next week: Ana and Bo said they're coming, and an organizer checked Cy in early.
insert into public.event_signups (event_id, user_id) values
  ('34000000-0000-4000-8000-00000000e001', '34000000-0000-4000-8000-000000000001'),
  ('34000000-0000-4000-8000-00000000e001', '34000000-0000-4000-8000-000000000002');
insert into public.event_checkins (event_id, user_id) values
  ('34000000-0000-4000-8000-00000000e001', '34000000-0000-4000-8000-000000000003');
-- Tonight: Ana and Bo said they're coming and are here; Cy is here without having said so; Di said
-- so and hasn't come.
insert into public.event_signups (event_id, user_id) values
  ('34000000-0000-4000-8000-00000000e002', '34000000-0000-4000-8000-000000000001'),
  ('34000000-0000-4000-8000-00000000e002', '34000000-0000-4000-8000-000000000002'),
  ('34000000-0000-4000-8000-00000000e002', '34000000-0000-4000-8000-000000000004');
insert into public.event_checkins (event_id, user_id) values
  ('34000000-0000-4000-8000-00000000e002', '34000000-0000-4000-8000-000000000001'),
  ('34000000-0000-4000-8000-00000000e002', '34000000-0000-4000-8000-000000000002'),
  ('34000000-0000-4000-8000-00000000e002', '34000000-0000-4000-8000-000000000003');
-- Last week: four checked in, and the final table has the four of them.
insert into public.event_checkins (event_id, user_id) values
  ('34000000-0000-4000-8000-00000000e003', '34000000-0000-4000-8000-000000000001'),
  ('34000000-0000-4000-8000-00000000e003', '34000000-0000-4000-8000-000000000002'),
  ('34000000-0000-4000-8000-00000000e003', '34000000-0000-4000-8000-000000000003'),
  ('34000000-0000-4000-8000-00000000e003', '34000000-0000-4000-8000-000000000004');
insert into public.event_results (event_id, user_id, place, games_played, game_points, season_points) values
  ('34000000-0000-4000-8000-00000000e003', '34000000-0000-4000-8000-000000000001', 1, 3, 3, 0),
  ('34000000-0000-4000-8000-00000000e003', '34000000-0000-4000-8000-000000000002', 2, 3, 2, 0),
  ('34000000-0000-4000-8000-00000000e003', '34000000-0000-4000-8000-000000000003', 3, 3, 1, 0),
  ('34000000-0000-4000-8000-00000000e003', '34000000-0000-4000-8000-000000000004', 4, 3, 0, 0);

-- Who may call them ------------------------------------------------------------------------------

select ok(not has_function_privilege('anon', 'public.coming_count(public.events)', 'EXECUTE'), 'anon has no grant on coming_count()');
select ok(not has_function_privilege('anon', 'public.here_count(public.events)', 'EXECUTE'), 'anon has no grant on here_count()');
select ok(not has_function_privilege('anon', 'public.played_count(public.events)', 'EXECUTE'), 'anon has no grant on played_count()');
select ok(has_function_privilege('authenticated', 'public.coming_count(public.events)', 'EXECUTE'), 'a signed-in member can call coming_count()');
select ok(has_function_privilege('authenticated', 'public.here_count(public.events)', 'EXECUTE'), 'a signed-in member can call here_count()');
select ok(has_function_privilege('authenticated', 'public.played_count(public.events)', 'EXECUTE'), 'a signed-in member can call played_count()');
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p
    where p.oid in ('public.coming_count(public.events)'::regprocedure, 'public.here_count(public.events)'::regprocedure,
                    'public.played_count(public.events)'::regprocedure)
      and not p.prosecdef and p.provolatile = 's'),
  array['coming_count', 'here_count', 'played_count'],
  'all three are security invoker and stable: they count under the caller''s row-level security, and open nothing');

select tests.login_anon();
select throws_ok($$ select public.here_count(null::public.events) $$, '42501', null, 'an anonymous visitor cannot call them');
select tests.logout();

-- What each counts, in the list's own select ---------------------------------------------------------

select tests.login_as('34000000-0000-4000-8000-000000000011');
select is(
  tests.counts(),
  array['A next week: 3, 1, 0', 'B tonight: 4, 3, 0', 'C last week: 4, 4, 4', 'D a draft: 0, 0, 0'],
  'an organizer reads, beside each night: who is coming or here, each once; who is here; who is in the final table');

-- Bo leaves tonight's night: he takes his check-in away.
select tests.logout();
delete from public.event_checkins where event_id = '34000000-0000-4000-8000-00000000e002' and user_id = '34000000-0000-4000-8000-000000000002';
select tests.login_as('34000000-0000-4000-8000-000000000011');
select is(
  (select array[e.coming_count, e.here_count] from public.events e where e.id = '34000000-0000-4000-8000-00000000e002'),
  array[4, 2],
  'a player who left is no longer here; having said he was coming, he is still counted as coming');
select tests.logout();

-- A player reads no more through them than through the tables ------------------------------------------

select tests.login_as('34000000-0000-4000-8000-000000000004');
select is(
  tests.counts(),
  array['A next week: 3, 1, 0', 'B tonight: 4, 2, 0', 'C last week: 4, 4, 4'],
  'a player sees the same counts on the nights they can read, and no draft');
select is(
  (select count(*)::integer from public.event_signups where event_id = '34000000-0000-4000-8000-00000000e002'),
  (select e.coming_count - 1 from public.events e where e.id = '34000000-0000-4000-8000-00000000e002'),
  'which they could count from the sign-ups and check-ins they already read (three said so, and Cy came without saying)');
select tests.logout();

select * from finish();
rollback;
