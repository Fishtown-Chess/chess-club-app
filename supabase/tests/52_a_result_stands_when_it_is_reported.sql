-- A result stands when it is reported: a report is
-- final at once and moves the ratings; either player, the reporter included, can say it is wrong,
-- about any round, while the night is open; the result keeps counting; an organizer settles it with
-- "It stands" (settle_dispute()) or a result; and the night cannot be closed while one is waiting.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('52000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

-- Whether the game has a live dispute.
create or replace function tests.disputed(p_game uuid)
returns boolean language sql security definer set search_path = '' as $$
  select exists (select 1 from public.result_flags f where f.game_id = p_game and f.superseded_at is null);
$$;

-- Olive organizes. Ann, Ben, Cy and Di play two rounds tonight; last week's night is closed.
select tests.create_user(tests.id('1'), 'Olive Fiftytwo', 'organizer');
select tests.create_user(tests.id('2'), 'Ann Fiftytwo');
select tests.create_user(tests.id('3'), 'Ben Fiftytwo');
select tests.create_user(tests.id('4'), 'Cy Fiftytwo');
select tests.create_user(tests.id('5'), 'Di Fiftytwo');
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  (tests.id('e1'), 'Tonight', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 3}'),
  (tests.id('e2'), 'Last week', 'swiss', 'open', now() - interval '7 days', now() - interval '7 days', now() - interval '6 days', '{"rounds": 3}');
insert into public.rounds (id, event_id, number, status) values
  (tests.id('f11'), tests.id('e1'), 1, 'in_progress'),
  (tests.id('f21'), tests.id('e2'), 1, 'in_progress');
insert into public.games (id, round_id, board, white_id, black_id) values
  (tests.id('a111'), tests.id('f11'), 1, tests.id('2'), tests.id('3')),
  (tests.id('a112'), tests.id('f11'), 2, tests.id('4'), tests.id('5')),
  (tests.id('a211'), tests.id('f21'), 1, tests.id('2'), tests.id('3'));

-- A report is final at once ---------------------------------------------------------------------------
select tests.login_as(tests.id('2'));
insert into public.result_submissions (game_id, submitted_by, result) values (tests.id('a111'), tests.id('2'), '1-0'), (tests.id('a211'), tests.id('2'), '1-0');
select tests.login_as(tests.id('5'));
insert into public.result_submissions (game_id, submitted_by, result) values (tests.id('a112'), tests.id('5'), '1/2-1/2');
select tests.logout();
select results_eq(
  $$ select g.result::text, g.result_status::text, g.finalized_by, g.finalized_at = g.result_submitted_at
       from public.games g where g.id in (tests.id('a111'), tests.id('a112')) order by g.board $$,
  $$ values ('1-0', 'final', tests.id('2'), true), ('1/2-1/2', 'final', tests.id('5'), true) $$,
  'each report is final the moment it is made, made final by the player who reported it'
);
select is((select count(*)::integer from public.rating_history where game_id in (tests.id('a111'), tests.id('a112'))), 4,
  'and both games moved both players'' ratings straight away');

-- Last week's night closes, with its result as reported.
update public.events set status = 'closed' where id = tests.id('e2');

-- Round 2 is paired on round 1's results.
insert into public.rounds (id, event_id, number, status) values (tests.id('f12'), tests.id('e1'), 2, 'in_progress');
insert into public.games (id, round_id, board, white_id, black_id) values
  (tests.id('a121'), tests.id('f12'), 1, tests.id('2'), tests.id('5')),
  (tests.id('a122'), tests.id('f12'), 2, tests.id('4'), tests.id('3'));

-- Who can say it's wrong, and when ----------------------------------------------------------------------
select tests.login_as(tests.id('4'));
select throws_ok(
  format($$ insert into public.result_flags (game_id, flagged_by, reason) values (%L, %L, 'Ann lost') $$, tests.id('a111'), tests.id('4')),
  '42501', null, 'a player outside the game cannot dispute it'
);
select tests.login_as(tests.id('3'));
select throws_ok(
  format($$ insert into public.result_flags (game_id, flagged_by, reason) values (%L, %L, 'I won') $$, tests.id('a211'), tests.id('3')),
  '42501', null, 'nor can a player once the night is closed: then only an organizer changes a result'
);
select throws_ok(
  format($$ insert into public.result_flags (game_id, flagged_by, reason) values (%L, %L, 'Nothing to say') $$, tests.id('a122'), tests.id('3')),
  '42501', null, 'nor dispute a game nobody has reported'
);
select lives_ok(
  format($$ insert into public.result_flags (game_id, flagged_by, reason) values (%L, %L, 'It was a draw.') $$, tests.id('a111'), tests.id('3')),
  'Ben says round 1''s result is wrong, after round 2 is paired'
);
select tests.login_as(tests.id('5'));
select lives_ok(
  format($$ insert into public.result_flags (game_id, flagged_by, reason) values (%L, %L, 'I tapped draw. Cy won (1-0).') $$, tests.id('a112'), tests.id('5')),
  'Di says her own report is wrong'
);
select tests.logout();
select results_eq(
  $$ select g.result::text, g.result_status::text, tests.disputed(g.id) from public.games g
      where g.id in (tests.id('a111'), tests.id('a112')) order by g.board $$,
  $$ values ('1-0', 'final', true), ('1/2-1/2', 'final', true) $$,
  'both results still count, final, each with a dispute waiting for an organizer'
);
select is((select count(*)::integer from public.rating_history where game_id in (tests.id('a111'), tests.id('a112'))), 4,
  'and the disputes moved no rating');

-- The night cannot be closed while one waits ------------------------------------------------------------
select tests.login_as(tests.id('2'));
insert into public.result_submissions (game_id, submitted_by, result) values (tests.id('a121'), tests.id('2'), '0-1');
select tests.login_as(tests.id('4'));
insert into public.result_submissions (game_id, submitted_by, result) values (tests.id('a122'), tests.id('4'), '1-0');
select tests.logout();
select throws_ok(
  format('select public.settle_night(%L, %L, %L)', tests.id('e1'), tests.id('1'), 'organizer'),
  'FSC02', 'the night has games that are not settled: round 1 board 1, round 1 board 2',
  'closing is refused while a dispute is waiting, naming each board'
);

-- An organizer settles them ---------------------------------------------------------------------------
select tests.login_as(tests.id('2'));
select throws_ok(format('select public.settle_dispute(%L)', tests.id('a111')), '42501', 'only an organizer or an admin settles a dispute',
  'a player cannot settle a dispute');
select tests.login_anon();
select throws_ok(format('select public.settle_dispute(%L)', tests.id('a111')), '42501', null, 'nor can an anonymous visitor');
select tests.login_as(tests.id('1'));
select is(public.settle_dispute(tests.id('a111')), '{"settled": true}'::jsonb, 'Olive keeps round 1 board 1 as it was: "It stands"');
select is(public.settle_dispute(tests.id('a111')), '{"settled": false}'::jsonb, 'a second time there is nothing left to settle');
select throws_ok(format('select public.settle_dispute(%L)', tests.id('ffff')), 'P0002', null, 'a game that does not exist is named as such');
update public.games set result = '1-0', result_status = 'final' where id = tests.id('a112');
select tests.logout();
select results_eq(
  $$ select g.result::text, g.result_status::text, tests.disputed(g.id) from public.games g
      where g.id in (tests.id('a111'), tests.id('a112')) order by g.board $$,
  $$ values ('1-0', 'final', false), ('1-0', 'final', false) $$,
  'one kept as reported, the other changed to what Di said it was; neither is disputed now'
);
select is(
  (select (rating_after > rating_before) from public.rating_history where game_id = tests.id('a112') and user_id = tests.id('4')),
  true, 'the change replayed the ratings: Cy''s win counts'
);
select lives_ok(
  format('select public.settle_night(%L, %L, %L)', tests.id('e1'), tests.id('1'), 'organizer'),
  'with every dispute settled, the night closes'
);

-- A dispute on a report from before reports were final at once, still waiting ---------------------------------------
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  (tests.id('e3'), 'Before the change', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 3}');
insert into public.rounds (id, event_id, number, status) values (tests.id('f31'), tests.id('e3'), 1, 'in_progress');
insert into public.games (id, round_id, board, white_id, black_id, result, result_status, result_submitted_at) values
  (tests.id('a311'), tests.id('f31'), 1, tests.id('2'), tests.id('3'), '1-0', 'submitted', now());
select tests.login_as(tests.id('3'));
insert into public.result_flags (game_id, flagged_by, reason) values (tests.id('a311'), tests.id('3'), 'I won');
select tests.logout();
select is((select result_status::text from public.games where id = tests.id('a311')), 'flagged',
  'a dispute holds a report still waiting from before, as it did');
select tests.login_as(tests.id('1'));
select is(public.settle_dispute(tests.id('a311')), '{"settled": true}'::jsonb, '"It stands" settles it too');
select tests.logout();
select results_eq(
  $$ select result::text, result_status::text, finalized_by, tests.disputed(id) from public.games where id = tests.id('a311') $$,
  $$ values ('1-0', 'final', tests.id('1'), false) $$,
  'making the reported result final, made final by the organizer, and the dispute retired'
);

select * from finish();
rollback;
