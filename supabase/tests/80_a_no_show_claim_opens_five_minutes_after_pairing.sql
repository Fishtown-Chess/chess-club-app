-- A no-show claim opens five minutes after the round is paired:
-- the break between rounds is gone, so the players take theirs after seeing their
-- pairing, and their opponent is not called absent while they are on it. A player of the game is
-- refused before then (FSR02, with when it opens); after, the claim is taken as before (07). An
-- organizer's own tools are not limited: a claim by staff about a game they are not in, their result
-- for the game, and a claim written with nobody signed in (the seed).
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('80000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

select tests.create_user(tests.id(n::text), 'Eighty ' || n) from generate_series(1, 6) n;
select tests.create_user(tests.id('9'), 'Ola Eighty', 'organizer');

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings, created_by)
values (tests.id('e1'), 'Eighty', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '3 hours', '{"rounds": 3}', tests.id('9'));
insert into public.event_checkins (event_id, user_id) select tests.id('e1'), tests.id(n::text) from generate_series(1, 6) n;
insert into public.rounds (id, event_id, number, status, created_at)
values (tests.id('f1'), tests.id('e1'), 1, 'in_progress', now() - interval '4 minutes');
insert into public.games (id, round_id, board, white_id, black_id) values
  (tests.id('a1'), tests.id('f1'), 1, tests.id('1'), tests.id('2')),
  (tests.id('a2'), tests.id('f1'), 2, tests.id('3'), tests.id('4')),
  (tests.id('a3'), tests.id('f1'), 3, tests.id('5'), tests.id('6'));

select is(public.no_show_claim_wait(), interval '5 minutes', 'the wait is five minutes');
select ok(not has_function_privilege('authenticated', 'public.no_show_claim_wait()', 'EXECUTE')
          and not has_function_privilege('anon', 'public.no_show_claim_wait()', 'EXECUTE'),
  'and the database''s own: the web app has the same number');

-- Four minutes after pairing ------------------------------------------------------------------------------------
select tests.login_as_browser(tests.id('1'));
select throws_ok(
  format($$ insert into public.no_show_claims (game_id, claimed_by, absent_user_id) values (%L, %L, %L) $$,
         tests.id('a1'), tests.id('1'), tests.id('2')),
  'FSR02', 'A no-show claim opens 5 minutes after the round is paired.',
  'four minutes in, a player cannot say their opponent has not come');
select tests.logout();

-- Its detail says when it opens.
create or replace function tests.claim_detail()
returns text language plpgsql as $$
begin
  insert into public.no_show_claims (game_id, claimed_by, absent_user_id)
  values ('80000000-0000-4000-8000-0000000000a1', '80000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000002');
  return null;
exception when sqlstate 'FSR02' then
  declare v_detail text;
  begin
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail;
  end;
end $$;
grant execute on function tests.claim_detail() to authenticated;
select tests.login_as_browser(tests.id('1'));
select is(tests.claim_detail()::timestamptz,
  date_trunc('second', (select created_at from public.rounds where id = '80000000-0000-4000-8000-0000000000f1') + interval '5 minutes'),
  'and its detail is when it opens, for the screen to say');
select tests.logout();

-- Not the organizer's own tools.
select tests.login_as_browser(tests.id('9'));
select lives_ok(
  format($$ insert into public.no_show_claims (game_id, claimed_by, absent_user_id) values (%L, %L, %L) $$,
         tests.id('a2'), tests.id('9'), tests.id('4')),
  'an organizer claiming for a game they are not in is not limited');
select tests.logout();
insert into public.no_show_claims (game_id, claimed_by, absent_user_id) values (tests.id('a3'), tests.id('5'), tests.id('6'));
select is((select count(*)::integer from public.no_show_claims where game_id = tests.id('a3')), 1,
  'nor is a claim written with nobody signed in, as the seed writes them');
select tests.login_service_role();
select is(public.set_result_as(tests.id('9'), tests.id('a1'), 'pending', '+/-', null) ->> 'changed', 'true',
  'and an organizer''s own forfeit for a game is no claim, so it waits for nothing');
select tests.logout();

-- Five minutes after pairing -----------------------------------------------------------------------------------
update public.rounds set created_at = now() - interval '5 minutes' where id = tests.id('f1');
update public.games set result = null, result_status = 'pending' where id = tests.id('a1');
select tests.login_as_browser(tests.id('1'));
select lives_ok(
  format($$ insert into public.no_show_claims (game_id, claimed_by, absent_user_id) values (%L, %L, %L) $$,
         tests.id('a1'), tests.id('1'), tests.id('2')),
  'five minutes in, the claim is taken, from the browser as before');
select tests.logout();
select is((select status::text from public.no_show_claims where game_id = tests.id('a1') and claimed_by = tests.id('1')), 'pending',
  'and waits for an organizer');

select * from finish();
rollback;
