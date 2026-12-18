-- A night's screens hear a nudge when something on the night changes.
--
-- A write to any of the night's tables puts one message on realtime.messages: event 'changed', topic
-- 'night:<event id>', private, and no row data (Realtime adds the message's own id, nothing else).
-- One per night per transaction, however many rows change. A signed-in member with no ban in force
-- can hear a night's topic; a banned member, anon and other topics hear nothing; no client sends.
--
-- The whole file is one transaction, and a nudge is sent once per night per transaction, so
-- tests.next_write() forgets what was sent before each step, as a new transaction would.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('49000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;

-- As if the next write were a transaction of its own.
create or replace function tests.next_write()
returns void language sql as $$
  select set_config('fscc.nudged_nights', '', true);
$$;

-- How many nudges a night's topic has had in this file.
create or replace function tests.nudges(p_event uuid)
returns bigint language sql as $$
  select count(*) from realtime.messages where topic = 'night:' || p_event::text and event = 'changed';
$$;

-- What a member hears on a topic: as Realtime asks, with the topic set and as the member.
create or replace function tests.heard_as(p_user uuid, p_topic text)
returns bigint language plpgsql as $$
declare
  v_count bigint;
begin
  perform set_config('realtime.topic', p_topic, true);
  if p_user is null then perform tests.login_anon(); else perform tests.login_as(p_user); end if;
  select count(*) into v_count from realtime.messages;
  perform tests.logout();
  perform set_config('realtime.topic', '', true);
  return v_count;
end $$;

select tests.create_user(tests.id('1'), 'Pia Fortynine');
select tests.create_user(tests.id('2'), 'Ben Fortynine');
select tests.create_user(tests.id('3'), 'Ola Fortynine', 'organizer');
select tests.create_user(tests.id('4'), 'Cy Fortynine');
select tests.create_user(tests.id('5'), 'Ada Fortynine', 'admin');

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings)
select tests.id('e' || n), 'Night 49-' || n, 'swiss', 'open', now() + interval '1 hour', now() - interval '1 hour',
       now() + interval '2 hours', '{"rounds": 3}'
  from generate_series(1, 2) n;

-- A new night is a change to the night.
select is(tests.nudges(tests.id('e1')), 1::bigint, 'A new night nudges its own topic');

-- A check-in, through the API, as the player.
select tests.next_write();
select tests.login_as(tests.id('1'));
insert into public.event_signups (event_id, user_id) values (tests.id('e1'), tests.id('1'));
insert into public.event_checkins (event_id, user_id) values (tests.id('e1'), tests.id('1'));
select tests.logout();
select is(tests.nudges(tests.id('e1')), 2::bigint, 'A sign-up and a check-in in one transaction nudge the night once');
select is(tests.nudges(tests.id('e2')), 1::bigint, 'and no other night');

-- Pairing: a round and its games in one transaction.
select tests.next_write();
insert into public.rounds (id, event_id, number, status) values (tests.id('a1'), tests.id('e1'), 1, 'in_progress');
insert into public.games (id, round_id, board, white_id, black_id)
select tests.id('b' || b), tests.id('a1'), b, tests.id('1'), tests.id('2') from generate_series(1, 6) b;
select is(tests.nudges(tests.id('e1')), 3::bigint, 'Pairing a round of six games nudges the night once');

-- A report, which only knows its game: the night is found through the game's round.
select tests.next_write();
select tests.login_as(tests.id('1'));
insert into public.result_submissions (game_id, submitted_by, result) values (tests.id('b1'), tests.id('1'), '1-0');
select tests.logout();
select is(tests.nudges(tests.id('e1')), 4::bigint, 'A reported result nudges the night its game is in');

-- A game's own change (an organizer's result).
select tests.next_write();
update public.games set board = board where id = tests.id('b2');
select is(tests.nudges(tests.id('e1')), 5::bigint, 'A change to a game nudges its night');

-- Nothing about the change goes with it.
select is(
  (select count(*) from realtime.messages
    where topic in ('night:' || tests.id('e1'), 'night:' || tests.id('e2'))
      and (payload - 'id' <> '{}'::jsonb or not private or extension <> 'broadcast')),
  0::bigint,
  'Every nudge is a private broadcast with no row data'
);

-- Who hears a night.
select ok(tests.heard_as(tests.id('2'), 'night:' || tests.id('e1')) > 0, 'A member hears a night''s topic');
select is(tests.heard_as(tests.id('2'), 'chat:' || tests.id('e1')), 0::bigint, 'but no topic that is not a night''s');
select is(tests.heard_as(null, 'night:' || tests.id('e1')), 0::bigint, 'Anon hears nothing');

select tests.login_as(tests.id('5'));
insert into public.player_bans (player_id, reason) values (tests.id('4'), 'Testing the channel');
select tests.logout();
select is(tests.heard_as(tests.id('4'), 'night:' || tests.id('e1')), 0::bigint, 'A banned member hears nothing');

-- Nobody sends from a client.
select tests.login_as(tests.id('3'));
select throws_ok(
  $$ insert into realtime.messages (topic, extension, event, payload, private)
     values ('night:' || '49000000-0000-4000-8000-0000000000e1', 'broadcast', 'changed', '{}', true) $$,
  '42501', null, 'Not even an organizer can send on a night''s topic'
);
select tests.logout();

select * from finish();
rollback;
