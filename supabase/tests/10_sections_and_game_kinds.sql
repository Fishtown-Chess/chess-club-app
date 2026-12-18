-- Event sections (quads) exist before pairings; only regular games are rated. The sections are
-- written by the functions alone (the owner stands in for them here); who may not write
-- them through the API is 73_only_the_functions_write_a_nights_sections.sql.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

select tests.create_user('a0000000-0000-4000-8000-00000000f001', 'Olive Organizer', 'organizer');
select tests.create_user('a0000000-0000-4000-8000-00000000f002', 'Alice');
select tests.create_user('a0000000-0000-4000-8000-00000000f003', 'Bob');
select tests.create_user('a0000000-0000-4000-8000-00000000f004', 'Carol');
select tests.create_user('a0000000-0000-4000-8000-00000000f005', 'Dan');

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
values ('a0000000-0000-4000-8000-00000000e001', 'Tonight', 'ladder', 'open', now(), now() - interval '1 hour', now() + interval '1 hour'),
       ('a0000000-0000-4000-8000-00000000e002', 'Next week', 'ladder', 'open', now() + interval '7 days', now() + interval '7 days', now() + interval '8 days');

-- The quads are laid out, as seat_quads() lays them out ---------------------------------------------
select lives_ok(
  $$ insert into public.event_sections (id, event_id, number, label)
     values ('a0000000-0000-4000-8000-00000000c001', 'a0000000-0000-4000-8000-00000000e001', 1, 'Quad 1'),
            ('a0000000-0000-4000-8000-00000000c002', 'a0000000-0000-4000-8000-00000000e001', 2, 'Quad 2'),
            ('a0000000-0000-4000-8000-00000000c009', 'a0000000-0000-4000-8000-00000000e002', 1, 'Quad 1') $$,
  'the sections for a night are written'
);
select lives_ok(
  $$ insert into public.event_section_members (event_id, section_id, user_id, seat)
     values ('a0000000-0000-4000-8000-00000000e001', 'a0000000-0000-4000-8000-00000000c001', 'a0000000-0000-4000-8000-00000000f002', 1),
            ('a0000000-0000-4000-8000-00000000e001', 'a0000000-0000-4000-8000-00000000c001', 'a0000000-0000-4000-8000-00000000f003', 2),
            ('a0000000-0000-4000-8000-00000000e001', 'a0000000-0000-4000-8000-00000000c001', 'a0000000-0000-4000-8000-00000000f004', 3),
            ('a0000000-0000-4000-8000-00000000e001', 'a0000000-0000-4000-8000-00000000c001', 'a0000000-0000-4000-8000-00000000f005', 4) $$,
  'and seats four players in quad 1'
);
select throws_ok(
  $$ insert into public.event_section_members (event_id, section_id, user_id, seat)
     values ('a0000000-0000-4000-8000-00000000e001', 'a0000000-0000-4000-8000-00000000c002', 'a0000000-0000-4000-8000-00000000f002', 1) $$,
  '23505', null,
  'a player cannot sit in two sections of the same event'
);
select throws_ok(
  $$ insert into public.event_section_members (event_id, section_id, user_id, seat)
     values ('a0000000-0000-4000-8000-00000000e001', 'a0000000-0000-4000-8000-00000000c009', 'a0000000-0000-4000-8000-00000000f001', 1) $$,
  '23503', null,
  'a section must belong to the event the membership names'
);

-- Players read, never write ------------------------------------------------------------------------------
select tests.login_as('a0000000-0000-4000-8000-00000000f002');
select is(
  (select label from public.event_sections s join public.event_section_members m on m.section_id = s.id
    where m.user_id = 'a0000000-0000-4000-8000-00000000f002' and m.event_id = 'a0000000-0000-4000-8000-00000000e001'),
  'Quad 1',
  'a player can see which quad they are in before any game exists'
);
select throws_ok(
  $$ insert into public.event_sections (event_id, number) values ('a0000000-0000-4000-8000-00000000e001', 3) $$,
  '42501', null,
  'a player cannot create a section'
);
select throws_ok(
  $$ insert into public.event_section_members (event_id, section_id, user_id)
     values ('a0000000-0000-4000-8000-00000000e001', 'a0000000-0000-4000-8000-00000000c002', 'a0000000-0000-4000-8000-00000000f002') $$,
  '42501', null,
  'a player cannot move themselves to another quad'
);
select throws_ok(
  $$ delete from public.event_section_members where user_id = 'a0000000-0000-4000-8000-00000000f003' $$,
  '42501', null,
  'a player cannot take anyone out of a quad'
);
select tests.logout();
select is(
  (select count(*) from public.event_section_members where user_id = 'a0000000-0000-4000-8000-00000000f003'),
  1::bigint,
  'and the membership is still there'
);

select tests.login_as('a0000000-0000-4000-8000-00000000f005');
select is(
  (select count(*) from public.event_section_members where section_id = 'a0000000-0000-4000-8000-00000000c001'),
  4::bigint,
  'any signed-in player can read the quads'
);

select tests.login_anon();
select throws_ok($$ select * from public.event_sections $$, '42501', null, 'anonymous visitors cannot read the sections');
select throws_ok($$ select * from public.event_section_members $$, '42501', null, 'anonymous visitors cannot read who sits where');

-- Only regular games are rated ---------------------------------------------------------------------------
select tests.logout();
insert into public.rounds (id, event_id, number, status)
values ('a0000000-0000-4000-8000-00000000d001', 'a0000000-0000-4000-8000-00000000e001', 1, 'complete');
insert into public.games (id, round_id, board, section_id, white_id, black_id, kind, result, result_status)
values ('a0000000-0000-4000-8000-00000000a001', 'a0000000-0000-4000-8000-00000000d001', 1, 'a0000000-0000-4000-8000-00000000c001',
        'a0000000-0000-4000-8000-00000000f002', 'a0000000-0000-4000-8000-00000000f003', 'regular', '1-0', 'final'),
       ('a0000000-0000-4000-8000-00000000a002', 'a0000000-0000-4000-8000-00000000d001', 2, 'a0000000-0000-4000-8000-00000000c001',
        'a0000000-0000-4000-8000-00000000f004', 'a0000000-0000-4000-8000-00000000f005', 'tiebreak', '1-0', 'final'),
       ('a0000000-0000-4000-8000-00000000a003', 'a0000000-0000-4000-8000-00000000d001', 3, null,
        'a0000000-0000-4000-8000-00000000f004', 'a0000000-0000-4000-8000-00000000f002', 'casual', '0-1', 'final');

select is((select rated from public.games where id = 'a0000000-0000-4000-8000-00000000a001'), true, 'a regular game is rated');
select is((select rated from public.games where id = 'a0000000-0000-4000-8000-00000000a002'), false, 'a tiebreak game is not');
select is((select rated from public.games where id = 'a0000000-0000-4000-8000-00000000a003'), false, 'nor is a casual game');

select is(
  (select array_agg(rating order by user_id) from public.ratings
    where user_id in ('a0000000-0000-4000-8000-00000000f002', 'a0000000-0000-4000-8000-00000000f003')),
  array[562, 238],
  'the regular game moved both ratings (two newcomers at 400 ± 350: 162 points each way under Glicko-2)'
);
select is(
  (select array_agg(rating order by user_id) from public.ratings
    where user_id in ('a0000000-0000-4000-8000-00000000f004', 'a0000000-0000-4000-8000-00000000f005')),
  array[400, 400],
  'the tiebreak and casual games moved nothing'
);
select is(
  (select count(*) from public.rating_history where game_id in ('a0000000-0000-4000-8000-00000000a002', 'a0000000-0000-4000-8000-00000000a003')),
  0::bigint,
  'and wrote no rating history'
);

-- Reclassifying a final game replays ratings without it ---------------------------------------------------
select tests.login_as('a0000000-0000-4000-8000-00000000f001');
update public.games set kind = 'casual' where id = 'a0000000-0000-4000-8000-00000000a001';
select tests.logout();
select is(
  (select array_agg(rating order by user_id) from public.ratings
    where user_id in ('a0000000-0000-4000-8000-00000000f002', 'a0000000-0000-4000-8000-00000000f003')),
  array[400, 400],
  'marking the game casual after the fact takes it back out of the ratings'
);

-- Players cannot change a game's kind ---------------------------------------------------------------------
select tests.login_as('a0000000-0000-4000-8000-00000000f002');
update public.games set kind = 'regular' where id = 'a0000000-0000-4000-8000-00000000a001';
select is(
  (select kind from public.games where id = 'a0000000-0000-4000-8000-00000000a001'),
  'casual'::public.game_kind,
  'a player changing a game''s kind changes nothing'
);

select * from finish();
rollback;
