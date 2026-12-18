-- Who reported a game's result is for the game's players and staff:
-- game_submitter() names the reporter to the game's two players, an organizer, an admin and the
-- database itself, and answers null to any other member; the opponent can still confirm.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('61000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

-- Two players on board 1, a member who isn't in the game, an organizer and an admin.
select tests.create_user(tests.id('1'), 'Ana White');
select tests.create_user(tests.id('2'), 'Ben Black');
select tests.create_user(tests.id('3'), 'Cy Elsewhere');
select tests.create_user(tests.id('8'), 'Ola Organizer', 'organizer');
select tests.create_user(tests.id('9'), 'Ada Admin', 'admin');

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings, created_by)
values (tests.id('e1'), 'Fiftyseven', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '3 hours', '{"rounds": 3}', tests.id('8'));
insert into public.event_checkins (event_id, user_id) values (tests.id('e1'), tests.id('1')), (tests.id('e1'), tests.id('2')), (tests.id('e1'), tests.id('3'));
insert into public.rounds (id, event_id, number, status) values (tests.id('f1'), tests.id('e1'), 1, 'in_progress');
insert into public.games (id, round_id, board, white_id, black_id) values (tests.id('a1'), tests.id('f1'), 1, tests.id('1'), tests.id('2'));

-- White reports the game.
select tests.login_as(tests.id('1'));
insert into public.result_submissions (game_id, submitted_by, result) values (tests.id('a1'), tests.id('1'), '1-0');
select is(public.game_submitter(tests.id('a1')), tests.id('1'), 'the reporter is told it was them');

select tests.login_as(tests.id('2'));
select is(public.game_submitter(tests.id('a1')), tests.id('1'), 'the opponent is told who reported');

select tests.login_as(tests.id('8'));
select is(public.game_submitter(tests.id('a1')), tests.id('1'), 'an organizer is told who reported');

select tests.login_as(tests.id('9'));
select is(public.game_submitter(tests.id('a1')), tests.id('1'), 'an admin is told who reported');

select tests.login_as(tests.id('3'));
select is(public.game_submitter(tests.id('a1')), null, 'a member who is not in the game is told nothing, as if nobody had reported');
select is((select count(*) from public.result_submissions where game_id = tests.id('a1')), 0::bigint, 'as the report itself is hidden from them');

select tests.logout();
select is(public.game_submitter(tests.id('a1')), tests.id('1'), 'the database itself, with nobody signed in, still reads it');

select * from finish();
rollback;
