-- The season awards: season_awards, write_season_awards() and what award_season() gives with the
-- trophies.
--
-- For each of the four (rating_gain, meetups, games, nemesis): one winner, a tie that shares it,
-- and nobody qualifying. Every award asks for fifteen rated games in the season. Meetups are counted as the season's table counts them, so a player who
-- left one is counted and a check-in alone is not. season_awards_due() shows a season's organizers
-- the awards before they are written, and nobody else, and what it shows is what is written. The gain is a share of the starting rating, needs fifteen rated games and
-- a rise; a hidden rating is left out of the gain and the games; a banned player and a removed
-- one are left out of all four; draws count for a nemesis's games and not for its wins. Then who
-- reads them: members, a new account only its own, a visitor nothing, nobody writes them, and a
-- gain goes out of other players' sight when its winner hides their rating.
--
-- Every season, meetup and player here is this file's own, but for the club's league.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- Ids for this file's rows: tests.id('e1') is 95000000-0000-4000-8000-0000000000e1.
create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('95000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

create or replace function tests.club()
returns uuid language sql stable as $$
  select id from public.leagues where slug = 'rookwood-chess-club';
$$;

-- `p_count` final rated games between two players in a round, on the next free boards.
create or replace function tests.games(p_round uuid, p_white uuid, p_black uuid, p_result public.game_result, p_count integer default 1)
returns void language sql as $$
  insert into public.games (round_id, board, white_id, black_id, result, result_status, kind)
  select p_round, (select coalesce(max(g.board), 0) from public.games g where g.round_id = p_round) + n, p_white, p_black, p_result, 'final', 'regular'
    from generate_series(1, p_count) n;
$$;

-- A player's rating over a season as the award reads it: where their first game of it started and
-- where their last one ended.
create or replace function tests.rated(p_player uuid, p_from integer, p_to integer)
returns void language plpgsql as $$
begin
  update public.rating_history h set rating_before = p_from
   where h.user_id = p_player and h.games_played_after = (select min(o.games_played_after) from public.rating_history o where o.user_id = p_player);
  update public.rating_history h set rating_after = p_to
   where h.user_id = p_player and h.games_played_after = (select max(o.games_played_after) from public.rating_history o where o.user_id = p_player);
end $$;

-- A season's award as "name tally", or for a gain "name from-to", or for a nemesis "name wins v rival of tally".
create or replace function tests.award(p_season uuid, p_award text)
returns text language sql as $$
  select coalesce(string_agg(
           p.display_name || ' ' ||
             case a.award
               when 'rating_gain' then a.rating_from || '-' || a.rating_to || ' over ' || a.tally
               when 'nemesis' then a.wins || ' v ' || r.display_name || ' of ' || a.tally
               else a.tally::text
             end,
           ', ' order by p.display_name), 'none')
    from public.season_awards a
    join public.profiles p on p.id = a.user_id
    left join public.profiles r on r.id = a.rival_id
   where a.season_id = p_season and a.award = p_award;
$$;
grant execute on function tests.award(uuid, text) to authenticated, service_role;

-- Ana to Eve play; Fay hides her rating; Gus will be banned; Hal plays ten games, too few for any award; Nia is a new account; Olu organizes; Mo is an admin.
select tests.create_user(tests.id('1'), 'Ana');
select tests.create_user(tests.id('2'), 'Bo');
select tests.create_user(tests.id('3'), 'Cy');
select tests.create_user(tests.id('4'), 'Di');
select tests.create_user(tests.id('5'), 'Eve');
select tests.create_user(tests.id('6'), 'Fay');
select tests.create_user(tests.id('7'), 'Gus');
select tests.create_user(tests.id('8'), 'Nia');
select tests.create_user(tests.id('9'), 'Hal');
select tests.never_checked_in(tests.id('8'));
select tests.create_user(tests.id('a1'), 'Olu', 'organizer');
select tests.create_user(tests.id('a2'), 'Una', 'organizer', false);
select tests.create_user(tests.id('a3'), 'Mo', 'admin');
update public.profiles set display_name = display_name || ' Ninetyfive' where id::text like '95000000-%';
update public.profiles set rating_hidden = true where id = tests.id('6');
-- Una organizes another league, and none of the club's seasons.
insert into public.leagues (id, name) values (tests.id('1a'), 'Ninetyfive juniors');
insert into public.league_organizers (league_id, user_id) values (tests.id('1a'), tests.id('a2'));

-- A season that ended yesterday, with three closed meetups and one round each to hold the games.
-- An open casual meetup and another season's meetup are beside it, to show neither counts.
insert into public.seasons (id, name, league_id, starts_on, ends_on)
values (tests.id('5a'), 'Ninetyfive autumn', tests.club(), public.club_day(now()) - 60, public.club_day(now()) - 1),
       (tests.id('5b'), 'Ninetyfive quiet', tests.club(), public.club_day(now()) - 60, public.club_day(now()) - 1),
       (tests.id('5c'), 'Ninetyfive empty', tests.club(), public.club_day(now()) - 60, public.club_day(now()) - 1);
insert into public.events (id, season_id, league_id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings)
values
  (tests.id('e1'), tests.id('5a'), tests.club(), 'Ninetyfive 1', 'swiss', 'closed', now() - interval '21 days', now() - interval '21 days 1 hour', now() - interval '21 days', '{"rounds": 1}'),
  (tests.id('e2'), tests.id('5a'), tests.club(), 'Ninetyfive 2', 'swiss', 'closed', now() - interval '14 days', now() - interval '14 days 1 hour', now() - interval '14 days', '{"rounds": 1}'),
  (tests.id('e3'), tests.id('5a'), tests.club(), 'Ninetyfive 3', 'swiss', 'closed', now() - interval '7 days', now() - interval '7 days 1 hour', now() - interval '7 days', '{"rounds": 1}'),
  (tests.id('e4'), tests.id('5b'), tests.club(), 'Ninetyfive quiet 1', 'swiss', 'closed', now() - interval '6 days', now() - interval '6 days 1 hour', now() - interval '6 days', '{"rounds": 1}'),
  (tests.id('e5'), tests.id('5c'), tests.club(), 'Ninetyfive empty 1', 'swiss', 'closed', now() - interval '5 days', now() - interval '5 days 1 hour', now() - interval '5 days', '{"rounds": 1}'),
  (tests.id('e6'), null, tests.club(), 'Ninetyfive social', 'casual', 'closed', now() - interval '4 days', now() - interval '4 days 1 hour', now() - interval '4 days', '{}');
insert into public.rounds (id, event_id, number, status)
select tests.id('b' || n), tests.id('e' || n), 1, 'complete' from generate_series(1, 6) n;

-- The games of the season under test.
--   Ana v Bo   5: two wins each and a draw. The closest pair.
--   Cy v Di    5: Cy three, Di two. As many games, a win apart.
--   Ana v Cy   3: all Ana's. Too one-sided to be a nemesis.
--   Ana v Di   7: all Ana's. Ana has 15 games.
--   Bo v Eve  10: all Bo's. Bo has 15 games.
--   Eve v Fay  6: all drawn. Many games and nothing decided. Eve has 16.
--   Fay v Gus 10: five each. Fay has 16, and the pair would be the nemesis if Gus were not banned.
--   Cy v Hal   7: all Cy's. Cy has 15.
--   Di v Hal   3: all Di's. Di has 15, and Hal 10: too few to be named in any award.
select tests.games(tests.id('b1'), tests.id('1'), tests.id('2'), '1-0', 2);
select tests.games(tests.id('b1'), tests.id('2'), tests.id('1'), '1-0', 2);
select tests.games(tests.id('b1'), tests.id('1'), tests.id('2'), '1/2-1/2', 1);
select tests.games(tests.id('b2'), tests.id('3'), tests.id('4'), '1-0', 3);
select tests.games(tests.id('b2'), tests.id('3'), tests.id('4'), '0-1', 2);
select tests.games(tests.id('b2'), tests.id('1'), tests.id('3'), '1-0', 3);
select tests.games(tests.id('b3'), tests.id('4'), tests.id('1'), '0-1', 7);
select tests.games(tests.id('b3'), tests.id('2'), tests.id('5'), '1-0', 10);
select tests.games(tests.id('b3'), tests.id('5'), tests.id('6'), '1/2-1/2', 6);
select tests.games(tests.id('b3'), tests.id('6'), tests.id('7'), '1-0', 5);
select tests.games(tests.id('b3'), tests.id('6'), tests.id('7'), '0-1', 5);
select tests.games(tests.id('b1'), tests.id('3'), tests.id('9'), '1-0', 7);
select tests.games(tests.id('b2'), tests.id('4'), tests.id('9'), '1-0', 3);
-- What does not count: a bye, a forfeit, and a game at a social meetup.
insert into public.games (round_id, board, white_id, black_id, result, result_status, kind)
values (tests.id('b1'), 90, tests.id('3'), null, '+/-', 'final', 'regular'),
       (tests.id('b1'), 91, tests.id('3'), tests.id('4'), '+/-', 'final', 'regular');
-- The quiet season: one drawn game, between two players with no rating set below, and no table written.
select tests.games(tests.id('b4'), tests.id('7'), tests.id('8'), '1/2-1/2', 1);

-- Who played in which meetup, as each closed meetup's table has it: Ana, Gus and Hal in all three, Bo
-- and Cy in two. That is what counts, not who is still checked in. Ana checked in to all three
-- and said she was leaving the third before it closed, which takes her check-in away; Di checked
-- in to the quiet season's meetup and is in no table; Bo and Cy checked in to the social meetup.
insert into public.event_results (event_id, user_id, place, games_played, game_points)
values (tests.id('e1'), tests.id('1'), 1, 1, 1), (tests.id('e2'), tests.id('1'), 1, 1, 1), (tests.id('e3'), tests.id('1'), 1, 1, 1),
       (tests.id('e1'), tests.id('9'), 5, 1, 0), (tests.id('e2'), tests.id('9'), 5, 1, 0), (tests.id('e3'), tests.id('9'), 5, 1, 0),
       (tests.id('e1'), tests.id('7'), 2, 1, 0), (tests.id('e2'), tests.id('7'), 2, 1, 0), (tests.id('e3'), tests.id('7'), 2, 1, 0),
       (tests.id('e1'), tests.id('2'), 3, 1, 0), (tests.id('e2'), tests.id('2'), 3, 1, 0),
       (tests.id('e1'), tests.id('3'), 4, 1, 0), (tests.id('e2'), tests.id('3'), 4, 1, 0);
insert into public.event_checkins (event_id, user_id)
values (tests.id('e1'), tests.id('1')), (tests.id('e2'), tests.id('1')), (tests.id('e3'), tests.id('1')),
       (tests.id('e4'), tests.id('4')),
       (tests.id('e6'), tests.id('2')), (tests.id('e6'), tests.id('3'));
delete from public.event_checkins where event_id = tests.id('e3') and user_id = tests.id('1');
-- Gus is banned after the season's last meetup.
insert into public.player_bans (player_id, banned_by, reason) values (tests.id('7'), tests.id('a3'), 'Test ban');

-- The ratings over the season. Ana rose a tenth; Bo rose more points and a smaller share; Eve
-- and Cy and Di fell; Fay, hidden, doubled; Hal tripled over ten games.
select tests.rated(tests.id('1'), 1000, 1100);
select tests.rated(tests.id('2'), 2000, 2150);
select tests.rated(tests.id('5'), 500, 480);
select tests.rated(tests.id('6'), 400, 800);
select tests.rated(tests.id('3'), 600, 590);
select tests.rated(tests.id('4'), 700, 690);
select tests.rated(tests.id('9'), 300, 900);

-- What was added ----------------------------------------------------------------------------------

select has_table('public', 'season_awards', 'awards have a table');
select ok((select relrowsecurity from pg_class where oid = 'public.season_awards'::regclass), 'with row-level security on');
select ok(
  has_table_privilege('authenticated', 'public.season_awards', 'SELECT')
  and not has_table_privilege('authenticated', 'public.season_awards', 'INSERT')
  and not has_table_privilege('authenticated', 'public.season_awards', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.season_awards', 'DELETE')
  and not has_table_privilege('anon', 'public.season_awards', 'SELECT'),
  'a signed-in member may read it and nothing more; a visitor nothing');
select ok(
  not has_function_privilege('anon', 'public.write_season_awards(uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.write_season_awards(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.season_rated_games(uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.season_rated_games(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.season_awards_of(uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.season_awards_of(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.season_awards_due(uuid)', 'EXECUTE'),
  'no API role runs the functions that work them out, and a visitor cannot ask to see them first');
select is((select count(*) from public.season_awards_of(tests.id('5a'))), 5::bigint, 'working the awards out gives a row for each player named');
select is((select count(*) from public.season_awards), 0::bigint, 'and writes nothing');
select is((select count(*) from public.season_rated_games(tests.id('5a'))), 56::bigint,
  'a season''s rated games are the ones played to a result: no bye, no forfeit');

-- One winner each ---------------------------------------------------------------------------------

select public.write_season_awards(tests.id('5a'));
select is(tests.award(tests.id('5a'), 'rating_gain'), 'Ana Ninetyfive 1000-1100 over 15',
  'the rating gain goes by share, not points: a hidden rating, a fall and fewer than fifteen games are left out');
select is(tests.award(tests.id('5a'), 'meetups'), 'Ana Ninetyfive 3',
  'the most meetups played in, as the tables have it: a player who left one and is no longer checked in is counted for it, a banned player and one with fewer than fifteen rated games are left out, and a social meetup counts for nobody');
select is(tests.award(tests.id('5a'), 'games'), 'Eve Ninetyfive 16',
  'the most rated games, with a hidden rating left out');
select is(tests.award(tests.id('5a'), 'nemesis'), 'Ana Ninetyfive 2 v Bo Ninetyfive of 5, Bo Ninetyfive 2 v Ana Ninetyfive of 5',
  'the nemesis is a pair, a row from each side: of two pairs with as many games the closer one, never a pair with a banned player, and draws alone decide nothing');

-- Ties share --------------------------------------------------------------------------------------

delete from public.season_awards where true;
-- Bo is in a third meetup's table; Fay shows her rating; one of Cy's wins over Di becomes a draw.
insert into public.event_results (event_id, user_id, place, games_played, game_points) values (tests.id('e3'), tests.id('2'), 3, 1, 0);
update public.profiles set rating_hidden = false where id = tests.id('6');
update public.games set result = '1/2-1/2'
 where id = (select g.id from public.games g where g.round_id = tests.id('b2') and g.white_id = tests.id('3') and g.black_id = tests.id('4') and g.result = '1-0' order by g.board limit 1);
-- That correction replayed every rating, so the season's are set again: Eve now rose a tenth too.
select tests.rated(tests.id('1'), 1000, 1100);
select tests.rated(tests.id('2'), 2000, 2150);
select tests.rated(tests.id('5'), 500, 550);
select tests.rated(tests.id('6'), 400, 404);
select tests.rated(tests.id('3'), 600, 590);
select tests.rated(tests.id('4'), 700, 690);
select tests.rated(tests.id('9'), 300, 900);

select public.write_season_awards(tests.id('5a'));
select is(tests.award(tests.id('5a'), 'rating_gain'), 'Ana Ninetyfive 1000-1100 over 15, Eve Ninetyfive 500-550 over 16',
  'two players who rose by the same share both have the rating gain');
select is(tests.award(tests.id('5a'), 'meetups'), 'Ana Ninetyfive 3, Bo Ninetyfive 3', 'two level on meetups share that award');
select is(tests.award(tests.id('5a'), 'games'), 'Eve Ninetyfive 16, Fay Ninetyfive 16', 'two level on rated games share that one, a rating switched back on included');
select is(
  tests.award(tests.id('5a'), 'nemesis'),
  'Ana Ninetyfive 2 v Bo Ninetyfive of 5, Bo Ninetyfive 2 v Ana Ninetyfive of 5, Cy Ninetyfive 2 v Di Ninetyfive of 5, Di Ninetyfive 2 v Cy Ninetyfive of 5',
  'two pairs level on games and on the difference are both named');

-- Nobody qualifies --------------------------------------------------------------------------------

select public.write_season_awards(tests.id('5b'));
select is(tests.award(tests.id('5b'), 'rating_gain'), 'none', 'a season where nobody played fifteen rated games has no rating gain');
select is(tests.award(tests.id('5b'), 'nemesis'), 'none', 'one where no pair had three decided games has no nemesis');
select is(tests.award(tests.id('5b'), 'meetups'), 'none', 'one whose meetup has nobody in its table has no award for meetups, whoever checked in');
select is(tests.award(tests.id('5b'), 'games'), 'none', 'and its one game is too few for the rated games award');
select public.write_season_awards(tests.id('5c'));
select is((select count(*) from public.season_awards where season_id = tests.id('5c')), 0::bigint, 'a season with no games has no award for rated games, or any other');

-- Given with the trophies -------------------------------------------------------------------------

delete from public.season_awards where true;
insert into public.season_standings (season_id, user_id, points, nights_played)
values (tests.id('5a'), tests.id('1'), 40, 3), (tests.id('5a'), tests.id('2'), 30, 3);
select tests.login_as_browser(tests.id('1'));
select throws_ok($$ select public.award_season(tests.id('5a')) $$, '42501', null, 'a player cannot award the season');
select tests.logout();
select is((select count(*) from public.season_awards), 0::bigint, 'and the refusal writes no award');

-- Seen first: the awards as they would be written, for whoever could award the season.
create or replace function tests.due(p_season uuid)
returns text language sql as $$
  select coalesce(string_agg(concat_ws(' ', d.award, d.user_id, d.rival_id, d.tally, d.wins, d.rating_from, d.rating_to), '; '
                             order by d.award, d.user_id, d.rival_id), 'none')
    from public.season_awards_due(p_season) d;
$$;
grant execute on function tests.due(uuid) to anon, authenticated, service_role;
create temporary table shown (awards text);
grant all on shown to authenticated;

select tests.login_anon();
select throws_ok($$ select * from public.season_awards_due(tests.id('5a')) $$, '42501', null, 'a visitor cannot see a season''s awards before they are given');
select tests.login_as_browser(tests.id('1'));
select is(tests.due(tests.id('5a')), 'none', 'a player is shown none, their own included');
select tests.login_as_browser(tests.id('8'));
select is(tests.due(tests.id('5a')), 'none', 'nor a new account');
select tests.login_as_browser(tests.id('a2'));
select is(tests.due(tests.id('5a')), 'none', 'nor an organizer of another league');
select tests.login_as_browser(tests.id('a3'));
select is((select count(*) from public.season_awards_due(tests.id('5a'))), 10::bigint, 'an admin is shown them for any season');
select is(tests.due(tests.id('ff')), 'none', 'and none for a season there is not');
select tests.login_as_browser(tests.id('a1'));
select is((select count(*) from public.season_awards_due(tests.id('5a'))), 10::bigint, 'the league''s organizer is shown every award before awarding');
select is(
  (select count(*) from public.season_awards_due(tests.id('5a')) d where d.award = 'rating_gain' and d.rating_to > d.rating_from),
  2::bigint, 'the rating gains with their ratings, which nobody else may see yet');
insert into shown select tests.due(tests.id('5a'));
select tests.logout();
select is((select count(*) from public.season_awards), 0::bigint, 'looking writes nothing');

select tests.login_as_browser(tests.id('a1'));
select lives_ok($$ select public.award_season(tests.id('5a')) $$, 'the league''s organizer awards the season');
select tests.logout();
select is(
  (select string_agg(concat_ws(' ', a.award, a.user_id, a.rival_id, a.tally, a.wins, a.rating_from, a.rating_to), '; ' order by a.award, a.user_id, a.rival_id)
     from public.season_awards a where a.season_id = tests.id('5a')),
  (select awards from shown),
  'what is written is what the organizer was shown');
select tests.login_as_browser(tests.id('a1'));
select is((select count(*) from public.season_awards_due(tests.id('5a'))), 10::bigint, 'and asking again afterwards still answers, though the page no longer asks');
select tests.logout();
select is(
  (select count(*) from public.season_trophies where season_id = tests.id('5a'))::text || ' trophies, ' ||
  (select count(*) from public.season_awards where season_id = tests.id('5a'))::text || ' award rows',
  '2 trophies, 10 award rows',
  'which writes the trophies and all four awards in one go');
select is(
  (select jsonb_array_length(a.new_value -> 'awards') from public.audit_log a where a.table_name = 'season_trophies' and a.row_id = tests.id('5a')::text),
  10,
  'and the audit row names who got which award');

-- Who reads them ----------------------------------------------------------------------------------

select tests.login_as_browser(tests.id('4'));
select is((select count(*) from public.season_awards where season_id = tests.id('5a')), 10::bigint, 'a member reads the season''s awards');
select throws_ok(
  $$ insert into public.season_awards (season_id, award, user_id, tally) values (tests.id('5a'), 'meetups', tests.id('4'), 9) $$,
  '42501', null, 'and cannot give themselves one');
select throws_ok($$ update public.season_awards set tally = 99 where season_id = tests.id('5a') $$, '42501', null, 'or change one');
select throws_ok($$ delete from public.season_awards where season_id = tests.id('5a') $$, '42501', null, 'or take one away');
select tests.login_as_browser(tests.id('8'));
select is((select count(*) from public.season_awards), 0::bigint, 'a new account before its first check-in reads none');
select tests.login_anon();
select throws_ok($$ select count(*) from public.season_awards $$, '42501', null, 'and a visitor cannot read the table');
select tests.logout();

-- Ana hides her rating after the award: the gain shows what it was.
update public.profiles set rating_hidden = true where id = tests.id('1');
select tests.login_as_browser(tests.id('4'));
select is(tests.award(tests.id('5a'), 'rating_gain'), 'Eve Ninetyfive 500-550 over 16', 'a gain goes out of other players'' sight when its winner hides their rating');
select is(tests.award(tests.id('5a'), 'meetups'), 'Ana Ninetyfive 3, Bo Ninetyfive 3', 'her other awards stay');
select tests.login_as_browser(tests.id('1'));
select is((select count(*) from public.season_awards where award = 'rating_gain' and user_id = tests.id('1')), 1::bigint, 'she still reads her own');
select tests.login_as_browser(tests.id('a1'));
select is((select count(*) from public.season_awards where award = 'rating_gain' and season_id = tests.id('5a')), 2::bigint, 'and an organizer reads both');
select tests.logout();

-- A removed account ---------------------------------------------------------------------------------

select tests.login_as(tests.id('a3'));
select lives_ok($$ select public.remove_player(tests.id('2'), 'Bo Ninetyfive') $$, 'an admin removes a player an award names');
select tests.logout();
select is(tests.award(tests.id('5a'), 'meetups'), 'Ana Ninetyfive 3', 'they disappear from the award they shared');
select is(tests.award(tests.id('5a'), 'nemesis'), 'Cy Ninetyfive 2 v Di Ninetyfive of 5, Di Ninetyfive 2 v Cy Ninetyfive of 5',
  'and a nemesis goes when either of the pair does, from both sides');

select * from finish();
rollback;
