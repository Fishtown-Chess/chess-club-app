-- A season, a league with who runs it, and the deletion of a draft are written through the
-- functions.
--
-- The three writes for the functions: save_season_as(), save_league_as() and delete_draft_as(),
-- each the service role's alone, each written as the person so the policies and triggers decide as
-- they did (a league's organizers and the admins save its seasons and change it; only an admin
-- makes a league; only an organizer or admin is listed for one; only a draft is deleted). A league
-- and its list are one transaction: both, or neither. And the browser's own write to seasons,
-- leagues and league_organizers, and its deletion of a draft, are refused, an admin's too. An
-- admin's deletion of a night that is not a draft is as it was.
--
-- Its people, leagues, seasons and nights are this file's own; it assumes only the club's league.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_suffix text)
returns uuid language sql immutable as $$ select ('90000000-0000-4000-8000-' || lpad(encode(convert_to(p_suffix, 'UTF8'), 'hex'), 12, '0'))::uuid $$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

create or replace function tests.club()
returns uuid language sql stable as $$ select id from public.leagues where slug = 'fishtown-social-chess-club' $$;
grant execute on function tests.club() to anon, authenticated, service_role;

-- Who a league's list names, A to Z by name.
create or replace function tests.listed(p_league uuid)
returns text language sql stable as $$
  select coalesce(string_agg(p.display_name, ', ' order by p.display_name), '')
    from public.league_organizers lo join public.profiles p on p.id = lo.user_id
   where lo.league_id = p_league
$$;

select tests.create_user(tests.id('p1'), 'Ana Ninety');
select tests.create_user(tests.id('o1'), 'Olu Ninety', 'organizer', false);
select tests.create_user(tests.id('o2'), 'Uma Ninety', 'organizer', false);
select tests.create_user(tests.id('a1'), 'Mo Ninety', 'admin');
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '90000000-%';

-- A league of this file's, run by Olu and not by Uma, with a season, a draft night and an open one.
insert into public.leagues (id, name, slug) values (tests.id('l1'), 'Ninety League', 'ninety-league');
insert into public.league_organizers (league_id, user_id, added_by) values (tests.id('l1'), tests.id('o1'), null);
insert into public.seasons (id, name, league_id, starts_on, ends_on)
values (tests.id('s1'), 'Ninety Spring', tests.id('l1'), '2031-03-01', '2031-05-31');
insert into public.events (id, name, season_id, league_id, starts_at, checkin_opens_at, checkin_closes_at, status)
values
  (tests.id('d1'), 'Ninety draft', tests.id('s1'), tests.id('l1'), '2031-03-06 19:00-05', '2031-03-06 18:00-05', '2031-03-06 19:00-05', 'draft'),
  (tests.id('d2'), 'Ninety second draft', tests.id('s1'), tests.id('l1'), '2031-03-13 19:00-05', '2031-03-13 18:00-05', '2031-03-13 19:00-05', 'draft'),
  (tests.id('n1'), 'Ninety open', tests.id('s1'), tests.id('l1'), '2031-03-20 19:00-05', '2031-03-20 18:00-05', '2031-03-20 19:00-05', 'open'),
  (tests.id('n2'), 'Ninety rehearsal', tests.id('s1'), tests.id('l1'), '2031-03-27 19:00-05', '2031-03-27 18:00-05', '2031-03-27 19:00-05', 'open');

-- Who calls what -------------------------------------------------------------------------------------------

select ok(
  not has_function_privilege('authenticated', 'public.save_season_as(uuid, uuid, text, uuid, date, date, public.event_format)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.save_league_as(uuid, uuid, text, text, text, uuid[])', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.delete_draft_as(uuid, uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.save_season_as(uuid, uuid, text, uuid, date, date, public.event_format)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.save_league_as(uuid, uuid, text, text, text, uuid[])', 'EXECUTE')
  and not has_function_privilege('anon', 'public.delete_draft_as(uuid, uuid)', 'EXECUTE'),
  'no API role writes as someone else');
select ok(
  has_function_privilege('service_role', 'public.save_season_as(uuid, uuid, text, uuid, date, date, public.event_format)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.save_league_as(uuid, uuid, text, text, text, uuid[])', 'EXECUTE')
  and has_function_privilege('service_role', 'public.delete_draft_as(uuid, uuid)', 'EXECUTE'),
  'the service role does, for the functions');
select has_trigger('public', 'seasons', 'seasons_a_write_through_the_functions', 'seasons refuse a write that is not the functions''');
select has_trigger('public', 'leagues', 'leagues_a_write_through_the_functions', 'so do leagues');
select has_trigger('public', 'league_organizers', 'league_organizers_a_write_through_the_functions', 'and their lists');
select has_trigger('public', 'events', 'events_a_draft_is_deleted_through_the_functions', 'and a draft''s deletion');
select ok(
  not has_function_privilege('authenticated', 'public.events_a_draft_is_deleted_through_the_functions()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.events_a_draft_is_deleted_through_the_functions()', 'EXECUTE'),
  'which no API role calls');

-- The browser's own write is refused, an admin's too ---------------------------------------------------------

select tests.login_as_browser(tests.id('a1'));
select throws_ok($$ insert into public.seasons (name, league_id, starts_on, ends_on) values ('No', tests.id('l1'), '2031-06-01', '2031-06-30') $$,
  '42501', 'This is written through the club''s functions, not directly (seasons).', 'an admin''s browser cannot make a season');
select throws_ok($$ update public.seasons set name = 'No' where id = tests.id('s1') $$,
  '42501', 'This is written through the club''s functions, not directly (seasons).', 'or change one');
select throws_ok($$ delete from public.seasons where id = tests.id('s1') $$,
  '42501', 'This is written through the club''s functions, not directly (seasons).', 'or delete one');
select throws_ok($$ insert into public.leagues (name) values ('No League') $$,
  '42501', 'This is written through the club''s functions, not directly (leagues).', 'or make a league');
select throws_ok($$ update public.leagues set name = 'No' where id = tests.id('l1') $$,
  '42501', 'This is written through the club''s functions, not directly (leagues).', 'or change one');
select throws_ok($$ insert into public.league_organizers (league_id, user_id) values (tests.id('l1'), tests.id('o2')) $$,
  '42501', 'This is written through the club''s functions, not directly (league_organizers).', 'or list an organizer');
select throws_ok($$ delete from public.league_organizers where league_id = tests.id('l1') $$,
  '42501', 'This is written through the club''s functions, not directly (league_organizers).', 'or take one off');
select throws_ok($$ delete from public.events where id = tests.id('d1') $$,
  '42501', 'This is written through the club''s functions, not directly (events).', 'or delete a draft');
-- A night that is not a draft is not this group's: an admin deletes one as before.
select lives_ok($$ delete from public.events where id = tests.id('n2') $$, 'an admin''s browser still deletes a night that has been opened');
select tests.logout();
select is((select count(*) from public.events where id = tests.id('n2')), 0::bigint, 'and that night is gone');
select is((select name from public.seasons where id = tests.id('s1')), 'Ninety Spring', 'the season is as it was');
select is((select name from public.leagues where id = tests.id('l1')), 'Ninety League', 'so is the league');
select is(tests.listed(tests.id('l1')), 'Olu Ninety', 'and its list');
select is((select count(*) from public.events where id = tests.id('d1')), 1::bigint, 'and the draft is still there');

-- A season -----------------------------------------------------------------------------------------------------

-- Changed by the league's own organizer.
select is(
  public.save_season_as(tests.id('o1'), tests.id('s1'), 'Ninety Spring, renamed', null, '2031-03-02', '2031-05-30', null),
  jsonb_build_object('seasonId', tests.id('s1'), 'changed', true),
  'the league''s organizer changes its season');
select results_eq(
  $$ select name, league_id, starts_on, ends_on, format::text from public.seasons where id = tests.id('s1') $$,
  $$ values ('Ninety Spring, renamed', tests.id('l1'), '2031-03-02'::date, '2031-05-30'::date, 'swiss') $$,
  'the name and the days are the new ones; the league and the format, left out, are as they were');
select is(
  (select count(*) from public.audit_log where table_name = 'seasons' and row_id = tests.id('s1')::text and actor_id = tests.id('o1')), 1::bigint,
  'and the audit log has it in the organizer''s name');
-- Not by an organizer of another league, a player, or for a season that is not there.
select is(
  public.save_season_as(tests.id('o2'), tests.id('s1'), 'Taken', null, '2031-03-02', '2031-05-30', null),
  jsonb_build_object('seasonId', tests.id('s1'), 'changed', false),
  'an organizer who does not run the league changes nothing: the policy gives them no row');
select is(
  public.save_season_as(tests.id('p1'), tests.id('s1'), 'Taken', null, '2031-03-02', '2031-05-30', null),
  jsonb_build_object('seasonId', tests.id('s1'), 'changed', false),
  'nor does a player');
select is((select name from public.seasons where id = tests.id('s1')), 'Ninety Spring, renamed', 'the season is still the organizer''s');
select is(
  public.save_season_as(tests.id('a1'), tests.id('none'), 'Nothing', null, '2031-03-02', '2031-05-30', null),
  jsonb_build_object('seasonId', tests.id('none'), 'changed', false),
  'a season that is not there is not changed, even by an admin');

-- Made: by the league's organizer in their league, with the format they chose.
select lives_ok(
  $$ create temp table made_season as
     select public.save_season_as(tests.id('o1'), null, 'Ninety Ladder', tests.id('l1'), '2031-06-01', '2031-08-31', 'ladder') as answer $$,
  'the league''s organizer makes a season in it');
select is((select (answer ->> 'changed')::boolean from made_season), true, 'which says it was made');
select results_eq(
  $$ select s.name, s.league_id, s.format::text from public.seasons s where s.id = (select (answer ->> 'seasonId')::uuid from made_season) $$,
  $$ values ('Ninety Ladder', tests.id('l1'), 'ladder') $$,
  'and the season is there, in the league, a Ladder season');
-- With no league and no format named: the only league there is, and Swiss. This file made a second
-- league, so there is no only one, and the database says so as it did for the browser.
select throws_ok(
  $$ select public.save_season_as(tests.id('a1'), null, 'Ninety nowhere', null, '2031-09-01', '2031-11-30', null) $$,
  '23502', null, 'with two leagues a season has to say which it is in: the column has no default to give');
select throws_ok(
  $$ select public.save_season_as(tests.id('o2'), null, 'Not theirs', tests.id('l1'), '2031-09-01', '2031-11-30', null) $$,
  '42501', null, 'an organizer cannot make a season in a league they do not run');
select throws_ok(
  $$ select public.save_season_as(tests.id('p1'), null, 'Not theirs', tests.id('l1'), '2031-09-01', '2031-11-30', null) $$,
  '42501', null, 'nor a player');
select throws_ok($$ select public.save_season_as(null, null, 'Nobody', tests.id('l1'), '2031-09-01', '2031-11-30', null) $$,
  '22023', 'say who the write is for', 'it has to say who it is for');

-- A league, and who runs it ------------------------------------------------------------------------------------

-- Only an admin makes one, and its list is written with it.
select lives_ok(
  $$ create temp table made_league as
     select public.save_league_as(tests.id('a1'), null, 'Ninety Juniors', 'The back room', 'Saturdays.', array[tests.id('o1'), tests.id('o2')]) as answer $$,
  'an admin makes a league with two organizers');
select is((select (answer ->> 'changed')::boolean from made_league), true, 'which says it was made');
select is(
  (select answer -> 'league' from made_league) - 'id',
  '{"name": "Ninety Juniors", "slug": "ninety-juniors", "place": "The back room", "description": "Saturdays."}'::jsonb,
  'and answers the league, with the slug the database made from its name');
select is(
  tests.listed((select (answer -> 'league' ->> 'id')::uuid from made_league)), 'Olu Ninety, Uma Ninety',
  'both organizers run it, from the same write');
select results_eq(
  $$ select distinct added_by from public.league_organizers where league_id = (select (answer -> 'league' ->> 'id')::uuid from made_league) $$,
  $$ values (tests.id('a1')) $$,
  'and the list says the admin added them');
select throws_ok(
  $$ select public.save_league_as(tests.id('o1'), null, 'Not an admin''s', null, null, array[tests.id('o1')]) $$,
  '42501', null, 'an organizer cannot make a league');
select is((select count(*) from public.leagues where name = 'Not an admin''s'), 0::bigint, 'and none was made');

-- Both or neither: a list with a player on it is refused, and the league is not saved without it.
select throws_ok(
  $$ select public.save_league_as(tests.id('a1'), null, 'Ninety Half', null, null, array[tests.id('o1'), tests.id('p1')]) $$,
  '42501', null, 'a player cannot be listed as running a league');
select is((select count(*) from public.leagues where name = 'Ninety Half'), 0::bigint, 'so the league was not made either');
select throws_ok(
  $$ select public.save_league_as(tests.id('a1'), tests.id('l1'), 'Ninety League, half changed', null, null, array[tests.id('o1'), tests.id('p1')]) $$,
  '42501', null, 'the same for a change');
select is((select name from public.leagues where id = tests.id('l1')), 'Ninety League', 'the name is as it was');
select is(tests.listed(tests.id('l1')), 'Olu Ninety', 'and so is the list');

-- Changed by its own organizer, who hands it to another in one save.
select is(
  (public.save_league_as(tests.id('o1'), tests.id('l1'), 'Ninety League', 'Upstairs', null, array[tests.id('o2')]) -> 'league') - 'id',
  '{"name": "Ninety League", "slug": "ninety-league", "place": "Upstairs", "description": null}'::jsonb,
  'the league''s organizer changes it and names Uma in their place');
select is(tests.listed(tests.id('l1')), 'Uma Ninety', 'Uma runs it now, and Olu does not');
select is(
  public.save_league_as(tests.id('o1'), tests.id('l1'), 'Taken back', null, null, array[tests.id('o1')]),
  '{"changed": false, "league": null}'::jsonb,
  'Olu no longer runs it, so a second change writes nothing');
select is((select name from public.leagues where id = tests.id('l1')), 'Ninety League', 'not the name');
select is(tests.listed(tests.id('l1')), 'Uma Ninety', 'and not the list');
select is(
  public.save_league_as(tests.id('p1'), tests.id('l1'), 'Taken', null, null, '{}'),
  '{"changed": false, "league": null}'::jsonb,
  'a player changes nothing');
-- An admin, listed for nothing, changes any league; an empty list takes everyone off.
select is(
  (public.save_league_as(tests.id('a1'), tests.id('l1'), 'Ninety League', 'Upstairs', null, '{}') ->> 'changed')::boolean, true,
  'an admin changes it, with nobody listed');
select is(tests.listed(tests.id('l1')), '', 'and the list is empty');
select is(
  (public.save_league_as(tests.id('a1'), tests.id('l1'), 'Ninety League', 'Upstairs', null, array[tests.id('o1'), tests.id('o1')]) ->> 'changed')::boolean, true,
  'a name given twice is listed once');
select is(tests.listed(tests.id('l1')), 'Olu Ninety', 'Olu runs it again');

-- A draft deleted ----------------------------------------------------------------------------------------------

select is(public.delete_draft_as(tests.id('o2'), tests.id('d1')), '{"changed": false}'::jsonb, 'an organizer who does not run the league deletes nothing');
select is(public.delete_draft_as(tests.id('p1'), tests.id('d1')), '{"changed": false}'::jsonb, 'nor a player');
select is((select count(*) from public.events where id = tests.id('d1')), 1::bigint, 'the draft is still there');
select is(public.delete_draft_as(tests.id('o1'), tests.id('d1')), '{"changed": true}'::jsonb, 'the league''s organizer deletes it');
select is((select count(*) from public.events where id = tests.id('d1')), 0::bigint, 'and it is gone');
select is(public.delete_draft_as(tests.id('o1'), tests.id('d1')), '{"changed": false}'::jsonb, 'a second time there is nothing to delete');
select is(public.delete_draft_as(tests.id('a1'), tests.id('d2')), '{"changed": true}'::jsonb, 'an admin deletes a draft too');
select is(public.delete_draft_as(tests.id('o1'), tests.id('n1')), '{"changed": false}'::jsonb, 'an open night is not a draft: the organizer deletes nothing');
select is(public.delete_draft_as(tests.id('a1'), tests.id('n1')), '{"changed": false}'::jsonb, 'nor an admin, this way');
select is((select status::text from public.events where id = tests.id('n1')), 'open', 'the open night is as it was');

-- What the database itself writes still passes -------------------------------------------------------------------

-- An organizer made a player again comes off every list (roles_a_player_runs_no_league()), though
-- the admin's write was to roles and not to the list.
select is(public.set_organizer_as(tests.id('a1'), tests.id('o1'), false), '{"changed": true}'::jsonb, 'an admin makes Olu a player again');
select is(tests.listed(tests.id('l1')), '', 'and the database takes him off the league''s list');
-- A league deleted takes its list with it.
insert into public.league_organizers (league_id, user_id, added_by)
select (answer -> 'league' ->> 'id')::uuid, tests.id('a1'), null from made_league
on conflict do nothing;
delete from public.leagues where id = (select (answer -> 'league' ->> 'id')::uuid from made_league);
select is(
  (select count(*) from public.league_organizers where league_id = (select (answer -> 'league' ->> 'id')::uuid from made_league)), 0::bigint,
  'a league deleted in the SQL editor takes its list with it');

select is(coalesce(current_setting('request.jwt.claims', true), ''), '', 'each write leaves nobody signed in behind it');
select is(coalesce(current_setting('fscc.through_the_functions', true), ''), '', 'and the next write is not the functions'' own');

select * from finish();
rollback;
