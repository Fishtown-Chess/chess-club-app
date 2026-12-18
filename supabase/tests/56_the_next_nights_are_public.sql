-- The next nights are public: upcoming_nights() is
-- the one thing a visitor who isn't signed in may read. It answers open nights only, at most
-- three, soonest first, one under way for up to four hours, with how many are coming and the
-- spaces left, and exactly the columns the homepage shows: never who. The tables stay closed.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('56000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

-- A night that starts p_from from now, with check-in open around its start.
create or replace function tests.night(p_tail text, p_name text, p_status public.event_status, p_from interval,
                                       p_format public.event_format default 'swiss', p_spaces integer default null)
returns void language sql as $$
  insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, location, spaces)
  values (tests.id(p_tail), p_name, p_format, p_status, now() + p_from, now() + p_from - interval '1 hour',
          now() + p_from + interval '5 hours', 'The back room', p_spaces);
$$;

-- What the function answers, as the names of its nights in its own order.
create or replace function tests.names()
returns text language sql as $$
  select coalesce(string_agg(u.name, ', ' order by u.ordinality), '')
    from public.upcoming_nights() with ordinality as u;
$$;
grant execute on function tests.names() to anon, authenticated;

-- The seeded nights are out of the way: this file is about its own.
update public.events set status = 'cancelled' where status = 'open';

select tests.create_user(tests.id(n::text), 'Fiftysix ' || n) from generate_series(1, 4) n;

-- Exactly these columns: nothing about who. A new one is a new decision.
select is(
  (select array_to_string(p.proargnames, ', ') from pg_proc p where p.oid = 'public.upcoming_nights()'::regprocedure),
  'id, name, starts_at, location, format, rounds, time_control_minutes, time_control_increment, coming, spaces, spaces_left',
  'it answers exactly these columns: no name of a player, no rating, no result'
);
select is(
  (select p.prosecdef and p.proconfig @> array['search_path=""'] and p.provolatile = 's'
     from pg_proc p where p.oid = 'public.upcoming_nights()'::regprocedure),
  true,
  'it is a stable security definer with an empty search_path'
);
select ok(has_function_privilege('anon', 'public.upcoming_nights()', 'EXECUTE'), 'an anonymous visitor may run it');
select ok(not has_function_privilege('anon', 'public.coming_count(public.events)', 'EXECUTE'),
  'and still may not run coming_count(), which it uses');

-- No night up yet.
select tests.login_anon();
select is(tests.names(), '', 'with no open night it answers nothing');
select tests.logout();

-- Open nights only; soonest first; at most three; one under way for up to four hours.
select tests.night('e1', 'In a week', 'open', interval '7 days');
select tests.night('e2', 'Tomorrow, casual', 'open', interval '1 day', 'casual', 2);
select tests.night('e3', 'A draft', 'draft', interval '2 hours');
select tests.night('e4', 'Under way', 'open', interval '-3 hours');
select tests.night('e5', 'Long started', 'open', interval '-5 hours');
select tests.night('e6', 'In a month', 'open', interval '30 days');
select tests.night('e7', 'Called off', 'open', interval '3 hours');
update public.events set status = 'cancelled' where id = tests.id('e7');
select tests.night('e8', 'Last week', 'open', interval '-7 days');
update public.events set status = 'closed' where id = tests.id('e8');
update public.events set settings = '{"rounds": 4}', time_control_minutes = 15, time_control_increment = 5 where id = tests.id('e1');

-- Tomorrow has two spaces: two signed up and one of them checked in (counted once), and a third waits.
insert into public.event_signups (event_id, user_id) values (tests.id('e2'), tests.id('1'));
insert into public.event_checkins (event_id, user_id) values (tests.id('e2'), tests.id('1'));
insert into public.event_signups (event_id, user_id) values (tests.id('e2'), tests.id('2'));
insert into public.event_signups (event_id, user_id) values (tests.id('e2'), tests.id('3'));
select is((select place::text from public.event_signups where event_id = tests.id('e2') and user_id = tests.id('3')), 'waiting',
  'the night with two spaces is full, and the third to sign up waits');
-- In a week has no limit: three coming. Under way has one in the room, who never signed up.
insert into public.event_signups (event_id, user_id) select tests.id('e1'), tests.id(n::text) from generate_series(1, 3) n;
insert into public.event_checkins (event_id, user_id) values (tests.id('e4'), tests.id('4'));

select tests.login_anon();
select is(tests.names(), 'Under way, Tomorrow, casual, In a week',
  'an anonymous visitor reads the open nights, soonest first, at most three: no draft, cancelled or closed night, and none that started over four hours ago');
select results_eq(
  $$ select name, location, format::text, rounds, time_control_minutes::integer, time_control_increment::integer, coming, spaces, spaces_left
       from public.upcoming_nights() $$,
  $$ values ('Under way', 'The back room', 'swiss', 5, 10, 0, 1, null::integer, null::integer),
            ('Tomorrow, casual', 'The back room', 'casual', null, 10, 0, 2, 2, 0),
            ('In a week', 'The back room', 'swiss', 4, 15, 5, 3, null, null) $$,
  'each with its place, format, rounds (none on a casual night), time control, how many are coming (each once, not those waiting) and the spaces left on a night with a limit'
);
select is((select id from public.upcoming_nights() limit 1), tests.id('e4'), 'and its id, which the page keys its cards by');

-- The tables stay closed: the function is the whole opening.
select throws_ok($$ select 1 from public.events $$, '42501', null, 'an anonymous visitor still cannot read events');
select throws_ok($$ select 1 from public.event_signups $$, '42501', null, 'nor sign-ups');
select throws_ok($$ select 1 from public.event_checkins $$, '42501', null, 'nor check-ins');
select throws_ok($$ select 1 from public.profiles $$, '42501', null, 'nor profiles');
select tests.logout();

-- A signed-in player reads the same.
select tests.login_as(tests.id('4'));
select is(tests.names(), 'Under way, Tomorrow, casual, In a week', 'a signed-in player reads the same three');
select tests.logout();

-- A space given up shows as a space left, once the one waiting has gone too.
delete from public.event_signups where event_id = tests.id('e2') and user_id = tests.id('3');
delete from public.event_signups where event_id = tests.id('e2') and user_id = tests.id('2');
select tests.login_anon();
select results_eq(
  $$ select coming, spaces_left from public.upcoming_nights() where name = 'Tomorrow, casual' $$,
  $$ values (1, 1) $$,
  'when someone can''t make it, the night has one fewer coming and a space left'
);
select tests.logout();

select * from finish();
rollback;
