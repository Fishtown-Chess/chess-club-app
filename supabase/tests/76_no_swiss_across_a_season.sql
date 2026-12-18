-- No Swiss across a season (withdrawn):
--   - a season's format stays as it is once it has a night, for staff and for the database owner
--     alike (FSN01, in words for the season form), and changes freely before; the rest of the
--     season still changes;
--   - a season has no rounds of its own and its table no places: seasons.tournament_rounds,
--     season_standings.place and everything that read or wrote them are gone;
--   - a Swiss night saved with no rounds has five, in any season, and its round is paired without
--     waiting for the season's other nights;
--   - write_paired_round(), close_night() and rewrite_night_results() are back to the parameters
--     they had before a season-long Swiss was tried, and are the service role's alone.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.p76(p_suffix text)
returns uuid language sql immutable as $$ select ('76000000-0000-4000-8000-0000000000' || p_suffix)::uuid $$;

select tests.create_user(tests.p76('11'), 'Olu', 'organizer');

-- 1. A season's format, before and after its first night ---------------------------------------------------
insert into public.seasons (id, name, starts_on, ends_on, format)
values (tests.p76('a1'), 'Winter nights', current_date - 30, current_date + 30, 'swiss'),
       (tests.p76('a2'), 'Spring', current_date + 40, current_date + 90, 'swiss');

select tests.login_as(tests.p76('11'));
update public.seasons set format = 'ladder' where id = tests.p76('a2');
update public.seasons set format = 'swiss' where id = tests.p76('a2');
select tests.logout();
select is((select format::text from public.seasons where id = tests.p76('a2')), 'swiss',
  'an organizer changes a season''s format before its first night');

insert into public.events (id, name, status, season_id, starts_at, checkin_opens_at, checkin_closes_at)
values (tests.p76('e1'), 'Week 1', 'open', tests.p76('a1'), now() - interval '1 hour', now() - interval '2 hours', now() + interval '2 hours');
select is((select settings -> 'rounds' from public.events where id = tests.p76('e1')), '5'::jsonb,
  'a Swiss night saved with no rounds has five, as every season''s does again');

select tests.login_as(tests.p76('11'));
select throws_ok($$ update public.seasons set format = 'ladder' where id = tests.p76('a1') $$,
  'FSN01', 'Winter nights has nights, so its format stays as it is.', 'an organizer cannot make a season with a night the Ladder');
select lives_ok($$ update public.seasons set name = 'Winter nights 2026', format = 'swiss' where id = tests.p76('a1') $$,
  'the rest of the season still changes, and its format as it was is no change');
select tests.logout();
select throws_ok($$ update public.seasons set format = 'ladder' where id = tests.p76('a1') $$,
  'FSN01', 'Winter nights 2026 has nights, so its format stays as it is.', 'nor can the database owner');

select ok(
  not has_function_privilege('authenticated', 'public.seasons_keep_their_format()', 'execute')
    and not has_function_privilege('anon', 'public.seasons_keep_their_format()', 'execute'),
  'the format check is a trigger, not callable through the API'
);

-- 2. What the season's Swiss added is gone ---------------------------------------------------------------
select hasnt_column('public', 'seasons', 'tournament_rounds', 'a season has no rounds of its own');
select hasnt_column('public', 'season_standings', 'place', 'a season''s table has no places of its own');
select is(
  (select coalesce(string_agg(p.proname, ', ' order by p.proname), 'none')
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('rounds_wait_their_turn', 'events_fit_a_season_swiss', 'hold_the_season_swiss',
                        'season_swiss_matches', 'place_season_swiss', 'season_swiss_places')),
  'none',
  'nor the functions that paired, held and tabled a season''s Swiss'
);
select is(
  (select coalesce(string_agg(t.tgname, ', ' order by t.tgname), 'none')
     from pg_trigger t
    where t.tgname in ('rounds_wait_their_turn', 'events_fit_a_season_swiss')),
  'none',
  'nor their triggers'
);

-- 3. A night of a season is paired as a night of its own ---------------------------------------------------
-- Another night of the season has a round and is open: nothing waits for it.
insert into public.events (id, name, status, season_id, starts_at, checkin_opens_at, checkin_closes_at)
values (tests.p76('e2'), 'Week 2', 'open', tests.p76('a1'), now(), now() - interval '1 hour', now() + interval '2 hours');
select tests.create_user(tests.p76('01'), 'Ana');
select tests.create_user(tests.p76('02'), 'Bo');
insert into public.event_checkins (event_id, user_id)
values (tests.p76('e1'), tests.p76('01')), (tests.p76('e1'), tests.p76('02')),
       (tests.p76('e2'), tests.p76('01')), (tests.p76('e2'), tests.p76('02'));
select tests.login_service_role();
select is(
  public.write_paired_round(tests.p76('e1'), 1,
    jsonb_build_array(jsonb_build_object('board', 1, 'white', tests.p76('01'), 'black', tests.p76('02'))),
    '[]', tests.p76('11')) ->> 'created',
  'true', 'a night of a season is paired'
);
select is(
  public.write_paired_round(tests.p76('e2'), 1,
    jsonb_build_array(jsonb_build_object('board', 1, 'white', tests.p76('02'), 'black', tests.p76('01'))),
    '[]', tests.p76('11')) ->> 'created',
  'true', 'and so is another night of it while the first is open'
);
select tests.logout();

-- 4. The writes take what they first took, for the service role alone -------------------------
select ok(
  (select count(*) = 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'write_paired_round')
  and has_function_privilege('service_role', 'public.write_paired_round(uuid, integer, jsonb, jsonb, uuid, public.round_pairing, jsonb, integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.write_paired_round(uuid, integer, jsonb, jsonb, uuid, public.round_pairing, jsonb, integer)', 'execute')
  and not has_function_privilege('anon', 'public.write_paired_round(uuid, integer, jsonb, jsonb, uuid, public.round_pairing, jsonb, integer)', 'execute'),
  'there is one write_paired_round(), without the season''s other nights, and only the service role can call it'
);
select ok(
  (select count(*) = 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'close_night')
  and has_function_privilege('service_role', 'public.close_night(uuid, jsonb, jsonb, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.close_night(uuid, jsonb, jsonb, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.close_night(uuid, jsonb, jsonb, uuid)', 'execute'),
  'there is one close_night(), without a season''s table, and only the service role can call it'
);
select ok(
  (select count(*) = 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'rewrite_night_results')
  and has_function_privilege('service_role', 'public.rewrite_night_results(uuid, jsonb, jsonb, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.rewrite_night_results(uuid, jsonb, jsonb, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.rewrite_night_results(uuid, jsonb, jsonb, uuid)', 'execute'),
  'there is one rewrite_night_results(), without a season''s table or its later nights, and only the service role can call it'
);

select * from finish();
rollback;
