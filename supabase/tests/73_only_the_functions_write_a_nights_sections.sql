-- Only the functions write a night's sections:
-- event_sections and
-- event_section_members have no write policy and no write grant for a signed-in user, so an
-- organizer and an admin are refused every insert, update and delete through the API, as a player
-- always was; everyone signed in still reads them; and the functions that write them still do:
-- write_paired_round() and unpair_round() for a Swiss night's rating sections, seat_quads() and
-- unseat_quads() for a Ladder night's quads, remove_player() for a removed player's seat, and the
-- cascade when an admin deletes a night. A ban clearing a seat is in test 37, closing a Ladder night
-- (won_armageddon) in test 64.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('73000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

select tests.create_user(tests.id('1'), 'Ana Seventythree');
select tests.create_user(tests.id('2'), 'Bo Seventythree');
select tests.create_user(tests.id('3'), 'Cy Seventythree');
select tests.create_user(tests.id('4'), 'Di Seventythree');
select tests.create_user(tests.id('5'), 'Eli Seventythree');
select tests.create_user(tests.id('11'), 'Org Seventythree', 'organizer');
select tests.create_user(tests.id('12'), 'Adm Seventythree', 'admin');
-- Ana and Bo are Open on a 1000 split, Cy and Di Under 1000.
insert into public.ratings (user_id, rating, initial_rating) values
  (tests.id('1'), 1500, 1500), (tests.id('2'), 1200, 1200), (tests.id('3'), 900, 900), (tests.id('4'), 600, 600)
on conflict (user_id) do update set rating = excluded.rating, initial_rating = excluded.initial_rating;

insert into public.seasons (id, name, starts_on, ends_on, format)
values (tests.id('c1'), 'Ladder Seventythree', current_date - 30, current_date + 30, 'ladder');
insert into public.events (id, season_id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings)
values
  (tests.id('e1'), null, 'Sections Seventythree', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour',
   '{"rounds": 3, "split_rating": 1000}'),
  (tests.id('e2'), tests.id('c1'), 'Ladder Seventythree', 'ladder', 'open', now() + interval '1 day', now() - interval '1 hour', now() + interval '1 day', '{}'),
  (tests.id('e3'), null, 'Draft Seventythree', 'swiss', 'draft', now() + interval '7 days', now() + interval '7 days', now() + interval '8 days', '{}');
insert into public.event_checkins (event_id, user_id)
select e, tests.id(n::text) from unnest(array[tests.id('e1'), tests.id('e2')]) e, generate_series(1, 4) n;

-- A section and a member on the draft, as a function would leave them, for staff to try to change.
insert into public.event_sections (id, event_id, number, label) values (tests.id('5e3'), tests.id('e3'), 1, 'Open');
insert into public.event_section_members (event_id, section_id, user_id) values (tests.id('e3'), tests.id('5e3'), tests.id('5'));

-- 1. Nothing to allow a write ---------------------------------------------------------------------------

select is(
  (select array_agg(tablename || ' ' || cmd || ' ' || array_to_string(roles, ',') order by tablename::text)
     from pg_policies where schemaname = 'public' and tablename in ('event_sections', 'event_section_members')),
  array['event_section_members SELECT authenticated', 'event_sections SELECT authenticated'],
'each table has one policy, for signed-in players to read it');
select is(
  (select count(*)::integer from information_schema.role_table_grants
    where table_schema = 'public' and table_name in ('event_sections', 'event_section_members')
      and grantee in ('authenticated', 'anon') and privilege_type <> 'SELECT'),
  0, 'and no signed-in user or visitor has a grant to write either');

-- 2. Staff are refused, as players always were ---------------------------------------------------------

create function pg_temp.refused(p_who text) returns setof text language plpgsql as $f$
begin
  return next throws_ok(
    format($$ insert into public.event_sections (event_id, number, label) values (%L, 2, 'Mine') $$, tests.id('e3')),
    '42501', null, p_who || ' cannot add a section');
  return next throws_ok(
    format($$ insert into public.event_section_members (event_id, section_id, user_id) values (%L, %L, %L) $$,
           tests.id('e3'), tests.id('5e3'), tests.id('2')),
    '42501', null, p_who || ' cannot put a player in one');
  return next throws_ok(
    format($$ update public.event_sections set label = 'Renamed' where id = %L $$, tests.id('5e3')),
    '42501', null, p_who || ' cannot rename a section');
  return next throws_ok(
    format($$ update public.event_section_members set user_id = %L where section_id = %L $$, tests.id('2'), tests.id('5e3')),
    '42501', null, p_who || ' cannot move a player');
  return next throws_ok(
    format($$ delete from public.event_section_members where section_id = %L $$, tests.id('5e3')),
    '42501', null, p_who || ' cannot take a player out');
  return next throws_ok(
    format($$ delete from public.event_sections where id = %L $$, tests.id('5e3')),
    '42501', null, p_who || ' cannot delete a section');
end $f$;

select tests.login_as(tests.id('11'));
select * from pg_temp.refused('an organizer');
select tests.login_as(tests.id('12'));
select * from pg_temp.refused('an admin');
select tests.login_as(tests.id('3'));
select * from pg_temp.refused('a player');
select is((select count(*)::integer from public.event_section_members where event_id = tests.id('e3')), 1,
  'a signed-in player still reads who is in a section');
select tests.login_anon();
select throws_ok($$ select 1 from public.event_sections $$, '42501', null, 'an anonymous visitor reads no sections');
select tests.logout();
select is((select label from public.event_sections where id = tests.id('5e3')), 'Open', 'and the section is as it was');

-- 3. The functions still write them ------------------------------------------------------------------

-- A Swiss night in two sections: round 1 writes them, taking it back takes them away.
select tests.login_service_role();
select is(
  public.write_paired_round(tests.id('e1'), 1,
    jsonb_build_array(
      jsonb_build_object('board', 1, 'white', tests.id('1'), 'black', tests.id('2'), 'section', 1),
      jsonb_build_object('board', 2, 'white', tests.id('3'), 'black', tests.id('4'), 'section', 2)),
    '[]', tests.id('11')) ->> 'created',
  'true', 'write_paired_round() pairs round 1 of a night in sections');
select tests.logout();
select results_eq(
  format($$ select s.label, m.user_id from public.event_section_members m join public.event_sections s on s.id = m.section_id
             where m.event_id = %L order by s.number, m.user_id $$, tests.id('e1')),
  format($$ values ('Open'::text, %L::uuid), ('Open', %L::uuid), ('Under 1000', %L::uuid), ('Under 1000', %L::uuid) $$,
         tests.id('1'), tests.id('2'), tests.id('3'), tests.id('4')),
  'and writes both sections and who is in each');
select tests.login_service_role();
select is(public.unpair_round(tests.id('e1'), 1, tests.id('11')) ->> 'deleted', 'true', 'unpair_round() takes round 1 back');
select tests.logout();
select is((select count(*)::integer from public.event_sections where event_id = tests.id('e1')), 0, 'and the sections with it');

-- A Ladder night: seating writes the quad, taking it back removes it.
select tests.login_service_role();
select is(
  public.seat_quads(tests.id('e2'),
    jsonb_build_array(jsonb_build_object('number', 1, 'label', 'Quad 1', 'players',
      jsonb_build_array(tests.id('1'), tests.id('2'), tests.id('3'), tests.id('4')))),
    (select jsonb_agg(jsonb_build_object('quad', 1, 'round', r, 'board', b, 'white', tests.id(w), 'black', tests.id(k)))
       from (values (1, 1, '1', '4'), (1, 2, '3', '2'), (2, 1, '3', '1'), (2, 2, '2', '4'), (3, 1, '1', '2'), (3, 2, '4', '3'))
         as x(r, b, w, k)),
    jsonb_build_array(tests.id('1'), tests.id('2'), tests.id('3'), tests.id('4')), '[]',
    jsonb_build_array(tests.id('1'), tests.id('2'), tests.id('3'), tests.id('4')), tests.id('11')),
  '{"created": true}'::jsonb, 'seat_quads() seats a Ladder night');
select tests.logout();
select is((select count(*)::integer from public.event_section_members where event_id = tests.id('e2')), 4, 'its quad has four');
select tests.login_service_role();
select is(public.unseat_quads(tests.id('e2'), tests.id('11')), '{"deleted": true}'::jsonb, 'unseat_quads() takes the seating back');
select tests.logout();
select is((select count(*)::integer from public.event_sections where event_id = tests.id('e2')), 0, 'and the quad is gone');

-- Removing a player moves their seat to the placeholder; deleting a night takes its sections.
select tests.login_as(tests.id('12'));
select lives_ok(format($$ select public.remove_player(%L, 'Eli Seventythree') $$, tests.id('5')), 'an admin removes Eli');
select tests.logout();
select is(
  (select p.removed_at is not null from public.event_section_members m join public.profiles p on p.id = m.user_id
    where m.section_id = tests.id('5e3')),
  true, 'remove_player() moves his seat to the placeholder');
select tests.login_as(tests.id('12'));
select lives_ok(format($$ delete from public.events where id = %L $$, tests.id('e3')), 'an admin deletes the draft night');
select tests.logout();
select is((select count(*)::integer from public.event_sections where event_id = tests.id('e3')), 0, 'and its section goes with it');

select * from finish();
rollback;
