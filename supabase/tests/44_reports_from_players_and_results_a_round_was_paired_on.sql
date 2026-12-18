-- What this file tests.
--   (A player's report is final at once, and a dispute
--   leaves it final; what is tested below is the guardrail on what an organizer can write.)
--   A reported or disputed result comes from a player. Through the API a game becomes submitted only
--   by a player's own report, flagged only by the other player's dispute, and either again only by
--   restore_report(), the organizer's Undo; a reported game keeps its player's result until it is
--   final or sent back; and result_submitted_at, which a report's window is counted from, is the
--   database's. Organizers and admins still set a result, correct it, send a game back to no result
--   and take each of those back, as the app does.
--
--   A result a later round has been paired on stays: through the API, once a later round of its
--   open night is paired, a game is corrected, not sent back to no result (FSR01), as the plain Undo
--   of a first result did from a screen that had not seen the pairing yet. A closed night is left to
--   its own guardrail, and the owner and the service role are not held.
--
-- It does not assume empty tables: its people and nights have ids and names of their own, and every
-- count is of its own rows.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- Test helpers, rolled back with the test.

-- Ids for this file's rows: tests.id('7') is 44000000-0000-4000-8000-000000000007.
create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('44000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

-- A game as it stands: its result, where it stands, and whether its window start is the one given.
create or replace function tests.game(p_game uuid)
returns text language sql as $$
  select coalesce(result::text, 'none') || ' ' || result_status::text from public.games where id = p_game;
$$;
grant execute on function tests.game(uuid) to authenticated;

-- The people and the nights --------------------------------------------------------------------------

-- Pia and Ben play; Ola organizes, Ada is an admin. Each of the four open nights has one round, the
-- latest, and the boards are numbered by what the test does with them.
select tests.create_user(tests.id('1'), 'Pia Fortyfour');
select tests.create_user(tests.id('2'), 'Ben Fortyfour');
select tests.create_user(tests.id('3'), 'Ola Fortyfour', 'organizer');
select tests.create_user(tests.id('4'), 'Ada Fortyfour', 'admin');
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings)
select tests.id('e' || n), 'Fortyfour night ' || n, 'swiss', 'open', now() - interval '1 hour', now() - interval '2 hours', now() + interval '1 hour', '{"rounds": 3}'
  from generate_series(1, 2) n;
insert into public.rounds (id, event_id, number, status)
select tests.id('a' || n), tests.id('e' || n), 1, 'in_progress' from generate_series(1, 2) n;
-- Night 1 is Ola's, night 2 is Ada's: the same boards on each.
insert into public.games (id, round_id, board, white_id, black_id)
select tests.id('b' || n || b), tests.id('a' || n), b, tests.id('1'), tests.id('2')
  from generate_series(1, 2) n, generate_series(1, 6) b;

-- Making a report up, as an organizer and as an admin ---------------------------------------------------

-- Board 1 of each night has no result. Ola, then Ada, tries to make it reported, or disputed, with no
-- report behind it, with a window that starts tomorrow and with none.
select tests.login_as(tests.id('3'));
select throws_ok(
  format($$ update public.games set result = '1-0', result_status = 'submitted', result_submitted_at = now() + interval '1 day' where id = %L $$, tests.id('b11')),
  '42501', 'A result is reported by one of the players, and disputed by the other.',
  'An organizer cannot make a game with no result reported, with a window that starts tomorrow'
);
select throws_ok(
  format($$ update public.games set result = '1-0', result_status = 'submitted' where id = %L $$, tests.id('b11')),
  '42501', null, 'nor with no time given'
);
select throws_ok(
  format($$ update public.games set result = '0-1', result_status = 'flagged' where id = %L $$, tests.id('b11')),
  '42501', null, 'nor disputed'
);
select tests.login_as(tests.id('4'));
select throws_ok(
  format($$ update public.games set result = '1-0', result_status = 'submitted', result_submitted_at = now() + interval '1 day' where id = %L $$, tests.id('b21')),
  '42501', 'A result is reported by one of the players, and disputed by the other.',
  'An admin cannot make a game with no result reported either'
);
select throws_ok(
  format($$ update public.games set result = '0-1', result_status = 'flagged' where id = %L $$, tests.id('b21')),
  '42501', null, 'nor disputed'
);
-- Pia, who plays in it, writes nothing to a game: the policies give a player no update at all.
select tests.login_as(tests.id('1'));
update public.games set result = '1-0', result_status = 'submitted', result_submitted_at = now() + interval '1 day' where id = tests.id('b11');
select tests.login_anon();
select throws_ok(
  format($$ update public.games set result = '1-0', result_status = 'submitted' where id = %L $$, tests.id('b11')),
  '42501', null, 'An anonymous visitor cannot write a game at all'
);
select tests.logout();
select results_eq(
  $$ select tests.game(tests.id('b11')), tests.game(tests.id('b21')),
            (select result_submitted_at is null from public.games where id = tests.id('b11')) $$,
  $$ values ('none pending', 'none pending', true) $$,
  'A player''s attempt, and an anonymous visitor''s, change nothing: both games still have no result and no window'
);

-- A game written already reported, or with a window start, is refused the same way.
select tests.login_as(tests.id('3'));
select throws_ok(
  format($$ insert into public.games (id, round_id, board, white_id, black_id, result, result_status) values (%L, %L, 20, %L, %L, '1-0', 'submitted') $$,
    tests.id('b120'), tests.id('a1'), tests.id('1'), tests.id('2')),
  '42501', 'A result is reported by one of the players, and disputed by the other.',
  'An organizer cannot add a game already reported'
);
select throws_ok(
  format($$ insert into public.games (id, round_id, board, white_id, black_id, result, result_status, result_submitted_at) values (%L, %L, 20, %L, %L, '1-0', 'final', now()) $$,
    tests.id('b120'), tests.id('a1'), tests.id('1'), tests.id('2')),
  '42501', 'When a result was reported is the database''s to say.',
  'nor a final game with a time it was reported'
);
select tests.login_as(tests.id('4'));
select throws_ok(
  format($$ insert into public.games (id, round_id, board, white_id, black_id, result, result_status) values (%L, %L, 20, %L, %L, '0-1', 'flagged') $$,
    tests.id('b220'), tests.id('a2'), tests.id('1'), tests.id('2')),
  '42501', null, 'nor can an admin add one disputed'
);
select tests.login_as(tests.id('1'));
select throws_ok(
  format($$ insert into public.games (id, round_id, board, white_id, black_id, result, result_status) values (%L, %L, 20, %L, %L, '1-0', 'submitted') $$,
    tests.id('b120'), tests.id('a1'), tests.id('1'), tests.id('2')),
  '42501', null, 'and a player adds no game at all'
);
-- A game added with no result, or a final one, is as before; a window start sent with no result is
-- dropped, as games_before_write() drops it.
select tests.login_as(tests.id('3'));
insert into public.games (id, round_id, board, white_id, black_id, result_submitted_at) values (tests.id('b121'), tests.id('a1'), 21, tests.id('1'), tests.id('2'), now() + interval '1 day');
insert into public.games (id, round_id, board, white_id, black_id, result, result_status) values (tests.id('b122'), tests.id('a1'), 22, tests.id('1'), tests.id('2'), '1-0', 'final');
select tests.logout();
select results_eq(
  $$ select tests.game(tests.id('b121')), (select result_submitted_at is null from public.games where id = tests.id('b121')), tests.game(tests.id('b122')) $$,
  $$ values ('none pending', true, '1-0 final') $$,
  'An organizer still adds a game with no result, which has no window, and a final one'
);

-- A player's report and the other's dispute --------------------------------------------------------------

-- Board 2: Pia reports a win. The game is final at the time of her report, whatever she sends.
select tests.login_as(tests.id('1'));
insert into public.result_submissions (game_id, submitted_by, result)
select tests.id('b' || n || '2'), tests.id('1'), '1-0' from generate_series(1, 2) n;
select tests.logout();
select results_eq(
  $$ select tests.game(g.id), g.result_submitted_at = s.created_at, g.finalized_by = tests.id('1')
       from public.games g join public.result_submissions s on s.game_id = g.id and s.superseded_at is null
      where g.id in (tests.id('b12'), tests.id('b22')) order by g.id $$,
  $$ values ('1-0 final', true, true), ('1-0 final', true, true) $$,
  'A player''s own report makes the game final, at the time she reported, made final by her'
);
create table tests.reported as
  select g.id, g.result_submitted_at from public.games g where g.id in (tests.id('b12'), tests.id('b22'));

-- An organizer or an admin cannot move when she reported, or make the result reported or disputed by hand.
select tests.login_as(tests.id('3'));
select throws_ok(
  format($$ update public.games set result_submitted_at = now() + interval '1 day' where id = %L $$, tests.id('b12')),
  '42501', 'When a result was reported is the database''s to say.',
  'An organizer cannot move when a report was made, later'
);
select throws_ok(
  format($$ update public.games set result_submitted_at = now() - interval '1 hour' where id = %L $$, tests.id('b12')),
  '42501', null, 'or earlier'
);
select throws_ok(
  format($$ update public.games set result_status = 'flagged' where id = %L $$, tests.id('b12')),
  '42501', 'A result is reported by one of the players, and disputed by the other.',
  'nor mark it disputed'
);
select throws_ok(
  format($$ update public.games set result_status = 'submitted' where id = %L $$, tests.id('b12')),
  '42501', null, 'nor make it reported and waiting'
);
select tests.login_as(tests.id('4'));
select throws_ok(
  format($$ update public.games set result_submitted_at = now() + interval '1 day' where id = %L $$, tests.id('b22')),
  '42501', null, 'An admin cannot move it either'
);
select throws_ok(
  format($$ update public.games set result_status = 'flagged' where id = %L $$, tests.id('b22')),
  '42501', null, 'nor mark it disputed'
);
-- A write that leaves the result as it is goes through, as any other write of theirs does.
select tests.login_as(tests.id('3'));
select lives_ok(
  format($$ update public.games set result = '1-0', result_status = 'final' where id = %L $$, tests.id('b12')),
  'A write that leaves a reported result as it was is not refused'
);
select tests.logout();
select results_eq(
  $$ select tests.game(g.id), g.result_submitted_at = t.result_submitted_at
       from public.games g join tests.reported t on t.id = g.id order by g.id $$,
  $$ values ('1-0 final', true), ('1-0 final', true) $$,
  'Both reports are as Pia made them, at the time she made them'
);

-- Ben disputes it: the result stands while an organizer looks. Only a result, or "It stands", settles it.
select tests.login_as(tests.id('2'));
insert into public.result_flags (game_id, flagged_by, reason)
select tests.id('b' || n || '2'), tests.id('2'), 'I won that game.' from generate_series(1, 2) n;
select tests.logout();
select results_eq(
  $$ select tests.game(g.id), exists (select 1 from public.result_flags f where f.game_id = g.id and f.superseded_at is null)
       from public.games g where id in (tests.id('b12'), tests.id('b22')) order by id $$,
  $$ values ('1-0 final', true), ('1-0 final', true) $$,
  'The other player''s dispute leaves the result standing, with the dispute live'
);
select tests.login_as(tests.id('3'));
select throws_ok(
  format($$ update public.games set result_status = 'submitted' where id = %L $$, tests.id('b12')),
  '42501', 'A result is reported by one of the players, and disputed by the other.',
  'An organizer cannot make a disputed result reported and waiting'
);
select tests.login_as(tests.id('4'));
select throws_ok(
  format($$ update public.games set result_status = 'flagged' where id = %L $$, tests.id('b22')),
  '42501', null, 'nor can an admin mark it disputed'
);

-- What organizers and admins still do, as the app does it --------------------------------------------------

-- Board 2: settle the dispute with a result. The report's time stays, as the record of it, and the game
-- still counts from when Pia reported it.
select tests.login_as(tests.id('3'));
update public.games set result = '1/2-1/2', result_status = 'final' where id = tests.id('b12') and result_status = 'final' and result = '1-0';
select tests.login_as(tests.id('4'));
update public.games set result = '1/2-1/2', result_status = 'final' where id = tests.id('b22') and result_status = 'final' and result = '1-0';
select tests.logout();
select results_eq(
  $$ select tests.game(g.id), g.finalized_by, g.result_submitted_at = t.result_submitted_at,
            exists (select 1 from public.result_flags f where f.game_id = g.id and f.superseded_at is null)
       from public.games g join tests.reported t on t.id = g.id order by g.id $$,
  $$ values ('1/2-1/2 final', tests.id('1'), true, false), ('1/2-1/2 final', tests.id('1'), true, false) $$,
  'An organizer and an admin settle a dispute with a result, the dispute is retired, and the report''s time stays'
);
-- Not with its time moved, once corrected either.
select tests.login_as(tests.id('3'));
select throws_ok(
  format($$ update public.games set result_submitted_at = now() + interval '1 day' where id = %L $$, tests.id('b12')),
  '42501', 'When a result was reported is the database''s to say.',
  'An organizer cannot move a final result''s report time'
);
select throws_ok(
  format($$ update public.games set result_submitted_at = null where id = %L $$, tests.id('b12')),
  '42501', null, 'nor take it away'
);
select throws_ok(
  format($$ update public.games set result_status = 'submitted' where id = %L $$, tests.id('b12')),
  '42501', null, 'nor make the final result reported again by hand'
);
select tests.login_as(tests.id('4'));
select throws_ok(
  format($$ update public.games set result_status = 'flagged', result = '1-0' where id = %L $$, tests.id('b22')),
  '42501', null, 'nor can an admin'
);

-- Undo, a moment later: restore_report() puts Pia's report back, final, and disputed again.
select tests.login_as(tests.id('1'));
select throws_ok(format('select public.restore_report(%L, %L)', tests.id('b12'), '1/2-1/2'), '42501', 'only an organizer or an admin puts a report back',
  'A player cannot put a report back');
select tests.login_anon();
select throws_ok(format('select public.restore_report(%L, %L)', tests.id('b12'), '1/2-1/2'), '42501', null, 'nor an anonymous visitor');
select tests.login_as(tests.id('4'));
select is(public.restore_report(tests.id('b12'), '1/2-1/2'), false, 'An admin cannot take back Ola''s result');
select tests.login_as(tests.id('3'));
select is(public.restore_report(tests.id('b12'), '1/2-1/2'), true, 'Ola''s Undo puts back the report her result took the place of');
select tests.login_as(tests.id('4'));
select is(public.restore_report(tests.id('b22'), '1/2-1/2'), true, 'and Ada''s puts back the one hers did');
select tests.logout();
select results_eq(
  $$ select tests.game(g.id), g.result_submitted_at = t.result_submitted_at, g.finalized_by = tests.id('1'),
            exists (select 1 from public.result_flags f where f.game_id = g.id and f.superseded_at is null)
       from public.games g join tests.reported t on t.id = g.id order by g.id $$,
  $$ values ('1-0 final', true, true, true), ('1-0 final', true, true, true) $$,
  'Each is final again at what Pia reported, at the time she reported it, and disputed again'
);

-- Board 3: set a result on a game with no result, correct it, take the correction back, send it back
-- to no result, and set it again. Board 4: a report an organizer corrects.
select tests.login_as(tests.id('3'));
update public.games set result = '1-0', result_status = 'final' where id = tests.id('b13') and result_status = 'pending' and result is null;
update public.games set result = '0-1', result_status = 'final' where id = tests.id('b13') and result_status = 'final' and result = '1-0';
update public.games set result = '1-0', result_status = 'final' where id = tests.id('b13') and result_status = 'final' and result = '0-1';
select is(tests.game(tests.id('b13')), '1-0 final', 'An organizer sets a result, corrects it and takes the correction back');
update public.games set result_status = 'pending' where id = tests.id('b13') and result_status = 'final' and result = '1-0';
select results_eq(
  $$ select tests.game(id), result_submitted_at is null from public.games where id = tests.id('b13') $$,
  $$ values ('none pending', true) $$,
  'and sends the game back to no result, the Undo of a first result'
);
select tests.login_as(tests.id('4'));
update public.games set result = '1/2-1/2', result_status = 'final' where id = tests.id('b23') and result_status = 'pending' and result is null;
update public.games set result_status = 'pending' where id = tests.id('b23') and result_status = 'final' and result = '1/2-1/2';
select is(tests.game(tests.id('b23')), 'none pending', 'An admin does the same');
select tests.login_as(tests.id('1'));
insert into public.result_submissions (game_id, submitted_by, result) values (tests.id('b14'), tests.id('1'), '0-1'), (tests.id('b13'), tests.id('1'), '0-1');
select tests.login_as(tests.id('3'));
update public.games set result = '1-0', result_status = 'final' where id = tests.id('b14') and result_status = 'final' and result = '0-1';
select tests.logout();
select results_eq(
  $$ select tests.game(id) from public.games where id in (tests.id('b13'), tests.id('b14')) order by id $$,
  $$ values ('0-1 final'), ('1-0 final') $$,
  'A game sent back is reported again by its player, final at once, and an organizer corrects a report'
);
-- Sending a reported game back to no result retires the report and its time.
select tests.login_as(tests.id('3'));
update public.games set result_status = 'pending' where id = tests.id('b13') and result_status = 'final';
select tests.logout();
select results_eq(
  $$ select tests.game(id), result_submitted_at is null,
            (select count(*)::integer from public.result_submissions s where s.game_id = g.id and s.superseded_at is null)
       from public.games g where id = tests.id('b13') $$,
  $$ values ('none pending', true, 0) $$,
  'An organizer sends a reported game back to no result, its report and time gone'
);

-- The club's own side ---------------------------------------------------------------------------------

-- The service role (the edge functions, and the function tests' fixtures) and the owner are not held.
select tests.login_service_role();
select lives_ok(
  format($$ update public.games set result = '1-0', result_status = 'submitted', result_submitted_at = now() where id = %L $$, tests.id('b15')),
  'The service role may write a game as reported, as the function tests'' fixtures do'
);
select tests.logout();
update public.games set result = '0-1', result_status = 'flagged', result_submitted_at = now() - interval '1 minute' where id = tests.id('b16');
select results_eq(
  $$ select tests.game(id) from public.games where id in (tests.id('b15'), tests.id('b16')) order by id $$,
  $$ values ('1-0 submitted'), ('0-1 flagged') $$,
  'and so may the database owner'
);

-- A result a later round has been paired on stays ---------------------------------------------------------

-- Nights 3 (Ola's) and 4 (Ada's) are open with rounds 1 and 2: round 1 final, round 2 being played.
-- Night 5 is closed after the same two rounds.
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings)
select tests.id('e' || n), 'Fortyfour night ' || n, 'swiss', 'open', now() - interval '1 hour', now() - interval '2 hours', now() + interval '1 hour', '{"rounds": 3}'
  from generate_series(3, 5) n;
insert into public.rounds (id, event_id, number, status)
select tests.id('a' || n || r), tests.id('e' || n), r, 'in_progress' from generate_series(3, 5) n, generate_series(1, 2) r;
insert into public.games (id, round_id, board, white_id, black_id, result, result_status)
select tests.id('b' || n || '1'), tests.id('a' || n || '1'), 1, tests.id('1'), tests.id('2'), '1-0', 'final' from generate_series(3, 5) n;
insert into public.games (id, round_id, board, white_id, black_id)
select tests.id('b' || n || '2'), tests.id('a' || n || '2'), 1, tests.id('2'), tests.id('1') from generate_series(3, 4) n;
insert into public.games (id, round_id, board, white_id, black_id, result, result_status)
values (tests.id('b52'), tests.id('a52'), 1, tests.id('2'), tests.id('1'), '0-1', 'final');
update public.events set status = 'closed' where id = tests.id('e5');

-- Round 2 has been paired on round 1's result: neither an organizer nor an admin sends it back, as the
-- results board would write it.
select tests.login_as(tests.id('3'));
select throws_ok(
  format($$ update public.games set result_status = 'pending' where id = %L and result_status = 'final' and result = '1-0' $$, tests.id('b31')),
  'FSR01', 'Round 2 has been paired on this result since, so it can''t go back to no result.',
  'An organizer cannot send an earlier round''s game back to no result once the next round is paired on it'
);
select tests.login_as(tests.id('4'));
select throws_ok(
  format($$ update public.games set result_status = 'pending' where id = %L and result_status = 'final' and result = '1-0' $$, tests.id('b41')),
  'FSR01', null, 'nor can an admin'
);
select tests.login_as(tests.id('1'));
update public.games set result_status = 'pending' where id = tests.id('b31');
select tests.logout();
select results_eq(
  $$ select tests.game(id) from public.games where id in (tests.id('b31'), tests.id('b41')) order by id $$,
  $$ values ('1-0 final'), ('1-0 final') $$,
  'and a player''s attempt changes nothing: both keep the result round 2 was paired on'
);

-- They still correct it, and the latest round's game still goes back.
select tests.login_as(tests.id('3'));
update public.games set result = '0-1', result_status = 'final' where id = tests.id('b31') and result_status = 'final' and result = '1-0';
select is(tests.game(tests.id('b31')), '0-1 final', 'An organizer still corrects an earlier round''s result');
update public.games set result = '1-0', result_status = 'final' where id = tests.id('b31') and result_status = 'final' and result = '0-1';
update public.games set result = '1/2-1/2', result_status = 'final' where id = tests.id('b32') and result_status = 'pending' and result is null;
update public.games set result_status = 'pending' where id = tests.id('b32') and result_status = 'final' and result = '1/2-1/2';
select is(tests.game(tests.id('b32')), 'none pending', 'and sends the latest round''s game back, the Undo of a first result');
select tests.login_as(tests.id('4'));
update public.games set result = '0-1', result_status = 'final' where id = tests.id('b41') and result_status = 'final' and result = '1-0';
update public.games set result = '1/2-1/2', result_status = 'final' where id = tests.id('b42') and result_status = 'pending' and result is null;
update public.games set result_status = 'pending' where id = tests.id('b42') and result_status = 'final' and result = '1/2-1/2';
select tests.logout();
select results_eq(
  $$ select tests.game(id) from public.games where id in (tests.id('b41'), tests.id('b42')) order by id $$,
  $$ values ('0-1 final'), ('none pending') $$,
  'An admin does the same'
);

-- The plain Undo of a first result, from a phone that has not seen round 3 paired on it.
select tests.login_as(tests.id('3'));
update public.games set result = '0-1', result_status = 'final' where id = tests.id('b32') and result_status = 'pending' and result is null;
select tests.logout();
insert into public.rounds (id, event_id, number, status) values (tests.id('a33'), tests.id('e3'), 3, 'in_progress');
select tests.login_as(tests.id('3'));
select throws_ok(
  format($$ update public.games set result_status = 'pending' where id = %L and result_status = 'final' and result = '0-1' $$, tests.id('b32')),
  'FSR01', 'Round 3 has been paired on this result since, so it can''t go back to no result.',
  'Undo of a first result, after the next round was paired on it on another phone, is refused and says which round'
);
select tests.logout();
select is(tests.game(tests.id('b32')), '0-1 final', 'and the result round 3 was paired on stands');

-- A closed night keeps its own rule: an organizer is refused as before, an admin may still send one of
-- its games back, for a repair.
select tests.login_as(tests.id('3'));
select throws_ok(
  format($$ update public.games set result_status = 'pending' where id = %L $$, tests.id('b51')),
  '42501', 'This night is closed. A result in it can be corrected, and nothing else about its games.',
  'On a closed night an organizer is refused by the closed night''s rule'
);
select tests.login_as(tests.id('4'));
select lives_ok(
  format($$ update public.games set result_status = 'pending' where id = %L $$, tests.id('b51')),
  'and an admin may send an earlier round''s game of a closed night back, for a repair'
);
select tests.logout();
select is(tests.game(tests.id('b51')), 'none pending', 'which goes back');

-- The owner and the service role may, as tests/25 and the function tests do.
update public.games set result_status = 'pending' where id = tests.id('b31');
select tests.login_service_role();
select lives_ok(
  format($$ update public.games set result_status = 'pending' where id = %L $$, tests.id('b41')),
  'The service role may send an earlier round''s game back'
);
select tests.logout();
select results_eq(
  $$ select tests.game(id) from public.games where id in (tests.id('b31'), tests.id('b41')) order by id $$,
  $$ values ('none pending'), ('none pending') $$,
  'and so may the database owner'
);

-- How it is built ---------------------------------------------------------------------------------------

select ok(
  (select not p.prosecdef from pg_proc p where p.oid = 'public.games_reports_come_from_players()'::regprocedure)
  and not has_function_privilege('authenticated', 'public.games_reports_come_from_players()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.games_reports_come_from_players()', 'EXECUTE'),
  'The rule runs as whoever writes the game, so that it knows them, and no API role can call it'
);
select ok(
  (select not p.prosecdef from pg_proc p where p.oid = 'public.games_paired_on_results_stay()'::regprocedure)
  and not has_function_privilege('authenticated', 'public.games_paired_on_results_stay()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.games_paired_on_results_stay()', 'EXECUTE'),
  'So does the rule for a result a later round was paired on'
);
select ok(
  (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = 'public.restore_report(uuid, public.game_result)'::regprocedure)
  and has_function_privilege('authenticated', 'public.restore_report(uuid, public.game_result)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.restore_report(uuid, public.game_result)', 'EXECUTE'),
  'restore_report() runs as its owner, with its search path set, for signed-in members only'
);

select * from finish();
rollback;
