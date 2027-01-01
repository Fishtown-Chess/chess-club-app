-- Trophies for a season's top three: season_trophies, season_podium() and award_season().
--
-- Who may award them: an organizer listed for the season's league or an admin, and nobody else.
-- When: refused before the season's last day, while one of its meetups is not closed, a second
-- time, for a Ladder season and for a season with nobody in its table. Who gets which: most points,
-- then the more meetups played; players level on both share a place and the next is skipped; a season of
-- two awards two. Who reads them: members who read the season's table, a new account only its own,
-- a visitor nothing, and nobody writes them through the API. And that they stay: a table changed
-- afterwards moves no trophy, and a removed account's trophy goes to its placeholder with its row.
--
-- Every league, season, meetup and player here is this file's own, but for the club's league.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- Ids for this file's rows: tests.id('e1') is 94000000-0000-4000-8000-0000000000e1.
create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('94000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

create or replace function tests.club()
returns uuid language sql stable as $$
  select id from public.leagues where slug = 'rookwood-chess-club';
$$;

-- A season's trophies as "name place", in order.
create or replace function tests.trophies(p_season uuid)
returns text language sql as $$
  select coalesce(string_agg(p.display_name || ' ' || t.place, ', ' order by t.place, p.display_name), 'none')
    from public.season_trophies t join public.profiles p on p.id = t.user_id
   where t.season_id = p_season;
$$;
grant execute on function tests.trophies(uuid) to authenticated, service_role;

-- Ana to Eve play; Nia is a new account; Olu organizes the club's league, Una another one; Mo is an admin.
select tests.create_user(tests.id('1'), 'Ana Ninetyfour');
select tests.create_user(tests.id('2'), 'Bo Ninetyfour');
select tests.create_user(tests.id('3'), 'Cy Ninetyfour');
select tests.create_user(tests.id('4'), 'Di Ninetyfour');
select tests.create_user(tests.id('5'), 'Eve Ninetyfour');
select tests.create_user(tests.id('6'), 'Nia Ninetyfour');
select tests.never_checked_in(tests.id('6'));
select tests.create_user(tests.id('a1'), 'Olu Ninetyfour', 'organizer', false);
select tests.create_user(tests.id('a2'), 'Una Ninetyfour', 'organizer', false);
select tests.create_user(tests.id('a3'), 'Mo Ninetyfour', 'admin');
insert into public.leagues (id, name) values (tests.id('1a'), 'Ninetyfour juniors');
insert into public.league_organizers (league_id, user_id)
values (tests.club(), tests.id('a1')), (tests.id('1a'), tests.id('a2'));

-- The season under test, in the club's league: one closed meetup and one still open, and its last
-- day is tomorrow. Ana and Bo are level on points and meetups. Cy and Di are level on points, and
-- Cy played more meetups. Eve came and scored nothing.
insert into public.seasons (id, name, league_id, starts_on, ends_on)
values (tests.id('5a'), 'Ninetyfour autumn', tests.club(), public.club_day(now()) - 60, public.club_day(now()) + 1);
insert into public.events (id, season_id, league_id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings)
values
  (tests.id('e1'), tests.id('5a'), tests.club(), 'Ninetyfour night 1', 'swiss', 'closed', now() - interval '14 days', now() - interval '14 days 1 hour', now() - interval '14 days', '{"rounds": 3}'),
  (tests.id('e2'), tests.id('5a'), tests.club(), 'Ninetyfour night 2', 'swiss', 'open', now() - interval '2 hours', now() - interval '3 hours', now() - interval '2 hours', '{"rounds": 3}');
insert into public.season_standings (season_id, user_id, points, nights_played)
values
  (tests.id('5a'), tests.id('1'), 30, 3),
  (tests.id('5a'), tests.id('2'), 30, 3),
  (tests.id('5a'), tests.id('3'), 24, 3),
  (tests.id('5a'), tests.id('4'), 24, 2),
  (tests.id('5a'), tests.id('5'), 0, 1);

-- What was added ----------------------------------------------------------------------------------

select has_table('public', 'season_trophies', 'trophies have a table');
select ok((select relrowsecurity from pg_class where oid = 'public.season_trophies'::regclass), 'with row-level security on');
select ok(
  has_table_privilege('authenticated', 'public.season_trophies', 'SELECT')
  and not has_table_privilege('authenticated', 'public.season_trophies', 'INSERT')
  and not has_table_privilege('authenticated', 'public.season_trophies', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.season_trophies', 'DELETE')
  and not has_table_privilege('anon', 'public.season_trophies', 'SELECT'),
  'a signed-in member may read it and nothing more; a visitor nothing');
select ok(
  not has_function_privilege('anon', 'public.award_season(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.season_podium(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.season_podium_of(uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.season_podium_of(uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.trophies_follow_the_table()', 'EXECUTE'),
  'a visitor runs none of its functions, and no API role the internal ones');

-- Who would get which ------------------------------------------------------------------------------

select tests.login_as_browser(tests.id('1'));
select is(
  (select string_agg(p.display_name || ' ' || s.place || ' ' || s.points || ' ' || s.nights_played, ', ' order by s.place, p.display_name)
     from public.season_podium(tests.id('5a')) s join public.profiles p on p.id = s.user_id),
  'Ana Ninetyfour 1 30.0 3, Bo Ninetyfour 1 30.0 3, Cy Ninetyfour 3 24.0 3',
  'the podium: two level on points and meetups share first, second is skipped, and of two level on points the one who played more meetups is third');
select tests.login_as_browser(tests.id('6'));
select is((select count(*) from public.season_podium(tests.id('5a'))), 0::bigint, 'a new account is told nothing about who would get which');
select tests.login_anon();
select throws_ok($$ select * from public.season_podium(tests.id('5a')) $$, '42501', null, 'and a visitor cannot ask');

-- Who may award, and when ---------------------------------------------------------------------------

select throws_ok($$ select public.award_season(tests.id('5a')) $$, '42501', null, 'a visitor cannot award a season''s trophies');
select tests.login_as_browser(tests.id('1'));
select throws_ok($$ select public.award_season(tests.id('5a')) $$, '42501', null, 'a player cannot');
select tests.login_as_browser(tests.id('a2'));
select throws_ok($$ select public.award_season(tests.id('5a')) $$, '42501', null, 'an organizer of another league cannot');

select tests.login_as_browser(tests.id('a1'));
select throws_ok($$ select public.award_season(tests.id('5a')) $$, 'FSN12', null, 'the league''s organizer is refused before the season''s last day');
select throws_ok($$ select public.award_season(tests.id('ff')) $$, 'P0002', null, 'and for a season there is not');
select tests.logout();
update public.seasons set ends_on = public.club_day(now()) where id = tests.id('5a');

select tests.login_as_browser(tests.id('a1'));
select throws_ok($$ select public.award_season(tests.id('5a')) $$, 'FSN13', null, 'on its last day, refused while one of its meetups is open');
select tests.logout();
update public.events set status = 'draft' where id = tests.id('e2');
select tests.login_as_browser(tests.id('a1'));
select throws_ok($$ select public.award_season(tests.id('5a')) $$, 'FSN13', null, 'or a draft');
select tests.logout();
update public.events set status = 'cancelled' where id = tests.id('e2');
select is((select count(*) from public.season_trophies where season_id = tests.id('5a')), 0::bigint, 'a refusal writes nothing');

select tests.login_as_browser(tests.id('a1'));
select lives_ok($$ select public.award_season(tests.id('5a')) $$, 'with every meetup closed or called off, the league''s organizer awards them from the browser');
select is(tests.trophies(tests.id('5a')), 'Ana Ninetyfour 1, Bo Ninetyfour 1, Cy Ninetyfour 3',
  'two golds and a bronze: a tie shares the place, the next place is skipped, and nobody outside the top three gets one');
select is(
  (select t.points::text || ' ' || t.nights_played || ' ' || (t.awarded_by = tests.id('a1'))::text
     from public.season_trophies t where t.season_id = tests.id('5a') and t.user_id = tests.id('3')),
  '24.0 3 true',
  'each keeps the points and meetups it was won with, and who awarded it');
select throws_ok($$ select public.award_season(tests.id('5a')) $$, 'FSN14', null, 'a second time is refused');
select tests.logout();
select is(
  (select a.actor_id::text || ' ' || a.action || ' ' || jsonb_array_length(a.new_value -> 'trophies')
     from public.audit_log a where a.table_name = 'season_trophies' and a.row_id = tests.id('5a')::text),
  tests.id('a1')::text || ' INSERT 3',
  'the award is one row in the audit log, naming the organizer');

-- Who reads them ------------------------------------------------------------------------------------

select tests.login_as_browser(tests.id('4'));
select is((select count(*) from public.season_trophies where season_id = tests.id('5a')), 3::bigint, 'a member who reads the season''s table reads its trophies');
select throws_ok(
  $$ insert into public.season_trophies (season_id, user_id, place, points, nights_played) values (tests.id('5a'), tests.id('4'), 2, 24, 2) $$,
  '42501', null, 'and cannot give themselves one');
select throws_ok($$ update public.season_trophies set place = 1 where season_id = tests.id('5a') $$, '42501', null, 'or change one');
select throws_ok($$ delete from public.season_trophies where season_id = tests.id('5a') $$, '42501', null, 'or take one away');
select tests.login_as_browser(tests.id('a1'));
select throws_ok($$ delete from public.season_trophies where season_id = tests.id('5a') $$, '42501', null, 'nor can the organizer who awarded them');
select tests.login_as_browser(tests.id('6'));
select is((select count(*) from public.season_trophies), 0::bigint, 'a new account before its first check-in reads none');
select tests.login_anon();
select throws_ok($$ select count(*) from public.season_trophies $$, '42501', null, 'and a visitor cannot read the table');
select tests.logout();

-- A new account reads its own, as it reads its own row of the table.
update public.season_standings set user_id = tests.id('6') where season_id = tests.id('5a') and user_id = tests.id('2');
select is(tests.trophies(tests.id('5a')), 'Ana Ninetyfour 1, Nia Ninetyfour 1, Cy Ninetyfour 3', 'a row of the table handed to another profile takes its trophy with it');
select tests.login_as_browser(tests.id('6'));
select is((select count(*) from public.season_trophies), 1::bigint, 'a new account reads its own trophy and no one else''s');
select tests.logout();

-- They stay ----------------------------------------------------------------------------------------

update public.season_standings set points = 99 where season_id = tests.id('5a') and user_id = tests.id('4');
select is(tests.trophies(tests.id('5a')), 'Ana Ninetyfour 1, Nia Ninetyfour 1, Cy Ninetyfour 3', 'a table that changes afterwards moves no trophy');

select tests.login_as(tests.id('a3'));
select lives_ok($$ select public.remove_player(tests.id('3'), 'Cy Ninetyfour') $$, 'an admin removes a player who holds a trophy');
select tests.logout();
select is(
  (select count(*) from public.season_trophies t join public.profiles p on p.id = t.user_id
    where t.season_id = tests.id('5a') and t.place = 3 and p.removed_at is not null and p.display_name like 'Former player %'),
  1::bigint,
  'and the trophy stays on the season, with the placeholder that keeps their row of the table');

-- A season of two, a Ladder season and an empty one ------------------------------------------------

insert into public.seasons (id, name, league_id, starts_on, ends_on)
values (tests.id('5b'), 'Ninetyfour juniors spring', tests.id('1a'), public.club_day(now()) - 60, public.club_day(now()) - 1);
insert into public.season_standings (season_id, user_id, points, nights_played)
values (tests.id('5b'), tests.id('4'), 12, 1), (tests.id('5b'), tests.id('5'), 8, 1);
select tests.login_as_browser(tests.id('a1'));
select throws_ok($$ select public.award_season(tests.id('5b')) $$, '42501', null, 'the club league''s organizer cannot award another league''s season');
select tests.login_as_browser(tests.id('a2'));
select lives_ok($$ select public.award_season(tests.id('5b')) $$, 'its own organizer can, the day after its last');
select is(tests.trophies(tests.id('5b')), 'Di Ninetyfour 1, Eve Ninetyfour 2', 'a season of two players awards two');
select tests.logout();

insert into public.seasons (id, name, league_id, starts_on, ends_on, format)
values (tests.id('5c'), 'Ninetyfour ladder', tests.club(), public.club_day(now()) - 60, public.club_day(now()) - 1, 'ladder'),
       (tests.id('5d'), 'Ninetyfour empty', tests.club(), public.club_day(now()) - 60, public.club_day(now()) - 1, 'swiss');
insert into public.season_standings (season_id, user_id, points, nights_played)
values (tests.id('5c'), tests.id('1'), 12, 1), (tests.id('5d'), tests.id('5'), 0, 1);
select tests.login_as_browser(tests.id('a3'));
select throws_ok($$ select public.award_season(tests.id('5c')) $$, 'FSN11', null, 'a Ladder season has no trophies, even for an admin');
select throws_ok($$ select public.award_season(tests.id('5d')) $$, 'FSN15', null, 'and a season where nobody scored has nobody to give one to');
select tests.logout();
update public.season_standings set points = 4 where season_id = tests.id('5d');
select tests.login_as_browser(tests.id('a3'));
select lives_ok($$ select public.award_season(tests.id('5d')) $$, 'an admin awards any league''s season');
select is(tests.trophies(tests.id('5d')), 'Eve Ninetyfour 1', 'and a season of one awards one');
select tests.logout();

select * from finish();
rollback;
