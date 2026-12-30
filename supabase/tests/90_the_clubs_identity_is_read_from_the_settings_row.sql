-- The club's identity is read from the settings row.
--
-- club_settings holds who the club is: its name, the address people write to, its time zone and
-- what people call it, the site's address and the address its emails come from. The browser asks club_identity(), which
-- anyone may run and which answers only what the public pages show. The database's own clock,
-- club_day(), the idle weeks behind a rating and the came-back board's four weeks, follows the
-- row's time zone. Nobody reads or writes the row through the API: an admin sets it with one
-- statement (docs/runbook.md).
--
-- Every player here is this file's own.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_suffix text)
returns uuid language sql immutable as $$ select ('90000000-0000-4000-8000-' || lpad(encode(convert_to(p_suffix, 'UTF8'), 'hex'), 12, '0'))::uuid $$;

select tests.create_user(tests.id('1'), 'Ana Ninety');
select tests.create_user(tests.id('o1'), 'Olu Ninety', 'organizer');
select tests.create_user(tests.id('a1'), 'Mo Ninety', 'admin');

-- The row ----------------------------------------------------------------------------------------------------

select columns_are('public', 'club_settings',
  array['only_row', 'first_checkin_gate', 'name', 'contact_email', 'time_zone', 'time_zone_name', 'site_url', 'sender_email',
        'reminder_hours', 'functions_url'],
  'the settings row holds the switches and who the club is');
select is(
  (select string_agg(column_name || '=' || column_default, '; ' order by ordinal_position)
     from information_schema.columns
    where table_schema = 'public' and table_name = 'club_settings'
      and column_name in ('name', 'contact_email', 'time_zone', 'time_zone_name', 'site_url', 'sender_email')),
  $$name='Chess Club'::text; contact_email='club@example.com'::text; time_zone='UTC'::text; time_zone_name='UTC'::text; site_url='https://example.com'::text; sender_email='club@example.com'::text$$,
  'a new project''s row starts with placeholders nobody can mistake for a club or send mail to');
select is(
  (select name || ' | ' || contact_email || ' | ' || time_zone || ' | ' || time_zone_name || ' | ' || site_url || ' | ' || sender_email from public.club_settings),
  'Rookwood Chess Club | hello@rookwood.example.com | America/New_York | Rookwood | https://rookwood.example.com | hello@rookwood.example.com',
  'on this stack the row holds the values the code used to say');

-- What a value must look like.
select throws_ok($$ update public.club_settings set time_zone = 'Mars/Olympus_Mons' where true $$, '22023', null, 'a time zone Postgres does not know is refused');
select throws_ok($$ update public.club_settings set time_zone = 'EST5' where true $$, '22023', null, 'and so is one that is not a name');
select lives_ok($$ update public.club_settings set time_zone = 'Europe/London' where true $$, 'a known one is taken');
update public.club_settings set time_zone = 'America/New_York' where true;
select throws_ok($$ update public.club_settings set name = '  ' where true $$, '23514', null, 'a name shows something');
select throws_ok($$ update public.club_settings set name = 'Club <x@example.com>' where true $$, '23514', null, 'and holds nothing an email header would read as an address');
select throws_ok($$ update public.club_settings set time_zone_name = '' where true $$, '23514', null, 'the clock has a name people can read');
select throws_ok($$ update public.club_settings set contact_email = 'nobody' where true $$, '23514', null, 'the address people write to is an address');
select throws_ok($$ update public.club_settings set sender_email = 'A Club <a@example.com>' where true $$, '23514', null, 'the sender is an address alone');
select throws_ok($$ update public.club_settings set site_url = 'https://example.com/' where true $$, '23514', null, 'the site is where it lives and nothing after it');
select throws_ok($$ update public.club_settings set site_url = 'example.com' where true $$, '23514', null, 'with its scheme');

-- Who reads it -----------------------------------------------------------------------------------------------

select is(
  (select prosecdef::text || ' ' || provolatile::text || ' ' || coalesce(array_to_string(proconfig, ','), '')
     from pg_proc where oid = 'public.club_identity()'::regprocedure),
  'true s search_path=""',
  'club_identity() is a stable security definer with an empty search path');

select tests.login_anon();
select is(
  (select name || ' | ' || contact_email || ' | ' || time_zone || ' | ' || time_zone_name || ' | ' || site_url from public.club_identity()),
  'Rookwood Chess Club | hello@rookwood.example.com | America/New_York | Rookwood | https://rookwood.example.com',
  'a visitor who is not signed in reads who the club is');
select throws_ok($$ select * from public.club_settings $$, '42501', null, 'but not the row');
select throws_ok($$ select public.club_time_zone() $$, '42501', null, 'nor the database''s own way to the zone');
select tests.logout();

select tests.login_as(tests.id('1'));
select is((select count(*) from public.club_identity()), 1::bigint, 'a player reads it too, one row');
select throws_ok($$ select * from public.club_settings $$, '42501', null, 'and not the row');
select throws_ok($$ update public.club_settings set name = 'Mine' where true $$, '42501', null, 'or write it');
select tests.logout();

select tests.login_as(tests.id('a1'));
select throws_ok($$ update public.club_settings set name = 'Mine' where true $$, '42501', null, 'neither can an admin through the API');
select tests.logout();

select is(
  (select array_to_string(proargnames, ', ') from pg_proc where oid = 'public.club_identity()'::regprocedure),
  'name, contact_email, time_zone, time_zone_name, site_url',
  'and answers the name, the contact address, the zone, its name and the site: not the sender, not the switches');

select tests.login_service_role();
select is((select sender_email from public.club_settings), 'hello@rookwood.example.com', 'the service role reads the row, the sender included, for the functions that send');
select tests.logout();

-- The club's clock -------------------------------------------------------------------------------------------

select is(
  (select string_agg(p.proname || ' ' || p.provolatile::text, ', ' order by p.proname)
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('club_day', 'club_time_zone', 'rules_idle_periods')),
  'club_day s, club_time_zone s, rules_idle_periods s',
  'the functions that read the zone are stable, not immutable');
select is(
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosrc like '%America/New_York%'),
  0::bigint,
  'no function has a zone written into it');

-- 03:30 UTC on 2 July is still 1 July in New York, already 2 July in London and in Tokyo.
select is(public.club_day('2027-07-02 03:30+00'), '2027-07-01'::date, 'on New York''s clock the instant is the day before');
update public.club_settings set time_zone = 'Europe/London' where true;
select is(public.club_day('2027-07-02 03:30+00'), '2027-07-02'::date, 'and on London''s the day itself: the club''s day follows the row');
select is(public.club_time_zone(), 'Europe/London', 'club_time_zone() answers the row''s zone');

-- Idle weeks count calendar days on the club's clock, so the same two games can be a different
-- number of days apart on another clock. In London these two are both a Friday, 14 days apart:
-- one idle week.
select is(public.rules_idle_periods('2027-07-02 03:30+00', '2027-07-16 02:30+00'), 1, 'idle weeks on London''s clock');
update public.club_settings set time_zone = 'Asia/Tokyo' where true;
-- In Tokyo the first of these is late on 1 July and the second just into 16 July: 15 days, one idle week.
select is(public.rules_idle_periods('2027-07-01 14:30+00', '2027-07-15 15:30+00'), 1, 'and on Tokyo''s, 15 days apart, one');
-- And of these the first is just into 2 July and the second late on 15 July: 13 days, none.
select is(public.rules_idle_periods('2027-07-01 15:30+00', '2027-07-15 14:30+00'), 0, '13 days apart on Tokyo''s clock, none');
update public.club_settings set time_zone = 'America/New_York' where true;
-- The same two instants are 1 July and 15 July in New York: 14 days, one.
select is(public.rules_idle_periods('2027-07-01 15:30+00', '2027-07-15 14:30+00'), 1, 'and the same two games on New York''s clock are 14 days apart, one');

-- The came-back board's four weeks are four weeks on the club's clock, across a change of the clocks.
select tests.login_as(tests.id('o1'));
select lives_ok($$ select * from public.came_back_nights() $$, 'the came-back board still answers for an organizer');
select lives_ok($$ select * from public.came_back_first_timers() $$, 'and so does its list of first-timers');
select tests.logout();

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, location)
values (tests.id('e1'), 'Ninety, before the clocks change', 'casual', 'open', '2027-03-01 00:00+00', '2027-02-28 23:00+00',
        '2027-03-01 05:00+00', 'The back room');
select tests.login_as(tests.id('o1'));
-- New York's clocks go forward on 14 March 2027: four weeks on from 7 PM on 28 February is 7 PM
-- on 28 March, which is 23:00 UTC, an hour less than 672 hours.
select is(
  (select known_by from public.came_back_nights() where event_id = tests.id('e1')),
  '2027-03-28 23:00+00'::timestamptz,
  'four weeks on New York''s clock end at the same time of day, an hour short of 672 hours');
select tests.logout();
update public.club_settings set time_zone = 'UTC' where true;
select tests.login_as(tests.id('o1'));
select is(
  (select known_by from public.came_back_nights() where event_id = tests.id('e1')),
  '2027-03-29 00:00+00'::timestamptz,
  'and on a clock that never changes they are 672 hours: the board follows the row');
select tests.logout();

select * from finish();
rollback;
