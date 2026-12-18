-- How was tonight: who may say how a night went, who may read it, and the
-- club's note. Only a player who played a closed night answers, once; nobody reads who answered
-- but the player themselves; organizers read the answers and never a name; the note is an
-- organizer's to post and a player's to close; and removing an account leaves no row naming it.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- Start from no answers and no note, whatever the database holds. The tests below count whole
-- tables, and a database somebody has used (the browser rehearsal leaves answers and a note behind)
-- would otherwise fail them. It is rolled back with everything else.
delete from public.club_note_dismissals where true;
delete from public.club_notes where true;
delete from public.night_feedback_done where true;
delete from public.night_feedback where true;

-- Pia, Quin and Ren played last night. So did Olu, who organizes. Sid played the week before and
-- not last night. Ada is an admin and Nat an organizer; neither played.
select tests.create_user('14400000-0000-4000-8000-000000000001', 'Pia');
select tests.create_user('14400000-0000-4000-8000-000000000002', 'Quin');
select tests.create_user('14400000-0000-4000-8000-000000000003', 'Ren');
select tests.create_user('14400000-0000-4000-8000-000000000004', 'Sid');
select tests.create_user('14400000-0000-4000-8000-000000000011', 'Olu', 'organizer');
select tests.create_user('14400000-0000-4000-8000-000000000012', 'Nat', 'organizer');
select tests.create_user('14400000-0000-4000-8000-000000000021', 'Ada', 'admin');

-- Last night started a moment ago, two millionths of a second, so that no night already in the
-- database can have started after it: the tests do not depend on what else is there. A night
-- that starts after it, in the one millionth left, comes further down.
--
-- A night still to start whose check-in is already open would end the asking too,
-- and the seed has one. Here its check-in opens at its start, so it is not in the way.
update public.events
   set checkin_opens_at = starts_at, checkin_closes_at = greatest(checkin_closes_at, starts_at + interval '1 minute')
 where starts_at > now() and checkin_opens_at <= now();
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at) values
  ('14400000-0000-4000-8000-0000000000e0', 'The week before', 'swiss', 'closed',
   now() - interval '7 days', now() - interval '7 days 1 hour', now() - interval '7 days'),
  ('14400000-0000-4000-8000-0000000000e1', 'Last night', 'swiss', 'closed',
   now() - interval '2 microseconds', now() - interval '1 hour', now() - interval '1 minute'),
  ('14400000-0000-4000-8000-0000000000e2', 'Still being played', 'swiss', 'open',
   now() - interval '8 days', now() - interval '8 days 1 hour', now() - interval '8 days');
insert into public.event_results (event_id, user_id, place, games_played, game_points) values
  ('14400000-0000-4000-8000-0000000000e0', '14400000-0000-4000-8000-000000000001', 1, 1, 1),
  ('14400000-0000-4000-8000-0000000000e0', '14400000-0000-4000-8000-000000000004', 2, 1, 0),
  ('14400000-0000-4000-8000-0000000000e1', '14400000-0000-4000-8000-000000000001', 1, 2, 2),
  ('14400000-0000-4000-8000-0000000000e1', '14400000-0000-4000-8000-000000000002', 2, 2, 1),
  ('14400000-0000-4000-8000-0000000000e1', '14400000-0000-4000-8000-000000000003', 2, 2, 1),
  ('14400000-0000-4000-8000-0000000000e1', '14400000-0000-4000-8000-000000000011', 4, 2, 0),
  -- Never written for an open night by the app; here so the refusal below is about the night.
  ('14400000-0000-4000-8000-0000000000e2', '14400000-0000-4000-8000-000000000001', 1, 1, 1);

-- The night to ask about -------------------------------------------------------------------------------
select tests.login_as('14400000-0000-4000-8000-000000000001');
select results_eq(
  $$ select event_id, name from public.night_feedback_due() $$,
  $$ values ('14400000-0000-4000-8000-0000000000e1'::uuid, 'Last night'::text) $$,
  'a player who played last night is asked about it, and not about the week before as well'
);
select tests.login_as('14400000-0000-4000-8000-000000000004');
select is_empty(
  $$ select 1 from public.night_feedback_due() $$,
  'a player who did not play last night is not asked, and the week before stopped asking when last night started'
);
select tests.login_as('14400000-0000-4000-8000-000000000021');
select is_empty($$ select 1 from public.night_feedback_due() $$, 'someone who has never played is not asked');

-- Who may answer ---------------------------------------------------------------------------------------
select tests.login_as('14400000-0000-4000-8000-000000000004');
select throws_ok(
  $$ select public.answer_night_feedback('14400000-0000-4000-8000-0000000000e1', 'great') $$,
  '42501', 'only someone who played a night that has closed can say how it went',
  'a player who did not play the night cannot answer for it'
);
select throws_ok(
  $$ select public.skip_night_feedback('14400000-0000-4000-8000-0000000000e1') $$,
  '42501', null, 'nor skip it'
);
select tests.login_as('14400000-0000-4000-8000-000000000001');
select throws_ok(
  $$ select public.answer_night_feedback('14400000-0000-4000-8000-0000000000e2', 'great') $$,
  '42501', null, 'a night that has not closed takes no answer'
);
select throws_ok(
  $$ select public.answer_night_feedback('14400000-0000-4000-8000-0000000000ff', 'great') $$,
  '42501', null, 'nor does a night that does not exist'
);
select throws_ok(
  $$ select public.answer_night_feedback('14400000-0000-4000-8000-0000000000e1', null) $$,
  '22023', null, 'an answer has to be one of the three choices'
);
select throws_ok(
  $$ select public.answer_night_feedback('14400000-0000-4000-8000-0000000000e1', 'awful') $$,
  '22P02', null, 'and nothing else'
);
select tests.login_anon();
select throws_ok(
  $$ select public.answer_night_feedback('14400000-0000-4000-8000-0000000000e1', 'great') $$,
  '42501', null, 'an anonymous visitor cannot answer'
);
select throws_ok($$ select public.skip_night_feedback('14400000-0000-4000-8000-0000000000e1') $$, '42501', null, 'or skip');
select throws_ok($$ select * from public.night_feedback_due() $$, '42501', null, 'or ask which night is due');
select throws_ok($$ select public.add_night_feedback_line(gen_random_uuid(), 'hello') $$, '42501', null, 'or add a line');
select tests.logout();
select is((select count(*)::integer from public.night_feedback), 0, 'none of that stored an answer');
select is((select count(*)::integer from public.night_feedback_done where event_id::text like '14400000-%'), 0, 'or used anyone''s turn');

-- Pia answers, once ------------------------------------------------------------------------------------
select tests.login_as('14400000-0000-4000-8000-000000000001');
create temp table pia as select public.answer_night_feedback('14400000-0000-4000-8000-0000000000e1', 'great') as answer;
select tests.logout();
grant select on pia to authenticated;
select results_eq(
  $$ select event_id, choice, comment from public.night_feedback $$,
  $$ values ('14400000-0000-4000-8000-0000000000e1'::uuid, 'great'::public.night_feedback_choice, null::text) $$,
  'a player who played the night answers: the night and the choice are stored'
);
select is(
  (select array_agg(attname::text order by attnum) from pg_attribute
    where attrelid = 'public.night_feedback'::regclass and attnum > 0 and not attisdropped),
  array['id', 'event_id', 'choice', 'comment'],
  'and nothing else: the answers table has no column for a player or a time'
);
select is((select id from public.night_feedback), (select answer from pia), 'the answer''s id is handed to the player who gave it');

select tests.login_as('14400000-0000-4000-8000-000000000001');
select throws_ok(
  $$ select public.answer_night_feedback('14400000-0000-4000-8000-0000000000e1', 'not_great') $$,
  '23505', 'this player has already answered or skipped for this night',
  'a second answer for the same night is refused'
);
select throws_ok(
  $$ select public.skip_night_feedback('14400000-0000-4000-8000-0000000000e1') $$,
  '23505', null, 'and so is a skip after an answer'
);
select is_empty($$ select 1 from public.night_feedback_due() $$, 'the night stops asking once it is answered, and the week before is not asked about instead');
select tests.logout();
select is((select count(*)::integer from public.night_feedback), 1, 'there is still one answer');

-- The line ---------------------------------------------------------------------------------------------
select tests.login_as('14400000-0000-4000-8000-000000000001');
select throws_ok(
  $$ select public.add_night_feedback_line((select answer from pia), '   ') $$,
  '22023', 'the line is 1 to 200 characters', 'an empty line is refused'
);
select throws_ok(
  format($$ select public.add_night_feedback_line((select answer from pia), %L) $$, repeat('x', 201)),
  '22023', null, 'and one of 201 characters'
);
select throws_ok(
  $$ select public.add_night_feedback_line(gen_random_uuid(), 'A longer break between rounds.') $$,
  'P0002', null, 'a line needs an answer to go on'
);
-- Quin played the night too, has not had a turn, and somehow has the id.
select tests.login_as('14400000-0000-4000-8000-000000000002');
select throws_ok(
  $$ select public.add_night_feedback_line((select answer from pia), 'Not mine to add.') $$,
  'P0002', null, 'someone who has not had their turn for the night cannot add a line to an answer'
);
select tests.login_as('14400000-0000-4000-8000-000000000001');
select lives_ok(
  $$ select public.add_night_feedback_line((select answer from pia), E'  A longer break\n between   rounds.  ') $$,
  'the player adds a line to the answer they just gave'
);
select throws_ok(
  $$ select public.add_night_feedback_line((select answer from pia), 'And another thing.') $$,
  'P0002', null, 'once: a second line is refused'
);
select tests.logout();
select is((select comment from public.night_feedback), 'A longer break between rounds.', 'the line is kept as one line, trimmed');
select throws_ok(
  format($$ insert into public.night_feedback (event_id, choice, comment) values ('14400000-0000-4000-8000-0000000000e1', 'fine', %L) $$, repeat('x', 201)),
  '23514', null, 'the table itself refuses a comment over 200 characters, whoever writes it'
);
select throws_ok(
  $$ insert into public.night_feedback (event_id, choice, comment) values ('14400000-0000-4000-8000-0000000000e1', 'fine', E'two\nlines') $$,
  '23514', null, 'and one with a line break'
);

-- Skipping ---------------------------------------------------------------------------------------------
select tests.login_as('14400000-0000-4000-8000-000000000002');
select lives_ok($$ select public.skip_night_feedback('14400000-0000-4000-8000-0000000000e1') $$, 'a player who played the night skips the question');
select throws_ok(
  $$ select public.answer_night_feedback('14400000-0000-4000-8000-0000000000e1', 'fine') $$,
  '23505', null, 'and cannot answer after skipping'
);
select is_empty($$ select 1 from public.night_feedback_due() $$, 'the night stops asking once it is skipped');
select tests.logout();
select is((select count(*)::integer from public.night_feedback), 1, 'a skip stores no answer');

-- Ren and Olu answer too, so there is more than one answer to read.
select tests.login_as('14400000-0000-4000-8000-000000000003');
select lives_ok($$ select public.answer_night_feedback('14400000-0000-4000-8000-0000000000e1', 'not_great') $$, 'another player answers');
select tests.logout();
create temp table audit_before as select coalesce(max(id), 0) as id from public.audit_log;
select tests.login_as('14400000-0000-4000-8000-000000000011');
select lives_ok($$ select public.answer_night_feedback('14400000-0000-4000-8000-0000000000e1', 'fine') $$, 'an organizer who played answers like anyone else');
select tests.logout();
select is(
  (select count(*)::integer from public.audit_log where id > (select id from audit_before)),
  0,
  'and the audit log, which names what organizers write, has no row about it'
);

-- Who may read -----------------------------------------------------------------------------------------
-- A player: their own turn, and no answers.
select tests.login_as('14400000-0000-4000-8000-000000000001');
select is_empty($$ select event_id, choice, comment from public.night_feedback $$, 'a player reads no answers, not even their own');
select throws_ok($$ select * from public.night_feedback $$, '42501', null, 'and cannot ask for the whole row');
select results_eq(
  $$ select event_id, user_id from public.night_feedback_done $$,
  $$ values ('14400000-0000-4000-8000-0000000000e1'::uuid, '14400000-0000-4000-8000-000000000001'::uuid) $$,
  'a player reads that they have had their own turn, and nobody else''s'
);
select tests.login_as('14400000-0000-4000-8000-000000000004');
select is_empty($$ select 1 from public.night_feedback_done $$, 'a player who has had no turn reads nothing about who has');

-- An organizer: the answers, and not who gave them.
select tests.login_as('14400000-0000-4000-8000-000000000012');
select results_eq(
  $$ select choice, comment from public.night_feedback where event_id = '14400000-0000-4000-8000-0000000000e1' order by choice $$,
  $$ values ('great'::public.night_feedback_choice, 'A longer break between rounds.'::text),
            ('fine'::public.night_feedback_choice, null::text),
            ('not_great'::public.night_feedback_choice, null::text) $$,
  'an organizer reads every answer: the choice and the line'
);
select is_empty($$ select 1 from public.night_feedback_done $$, 'an organizer cannot read who answered or skipped');
select throws_ok($$ select id from public.night_feedback $$, '42501', null, 'an organizer cannot read an answer''s id');
select throws_ok($$ select * from public.night_feedback $$, '42501', null, 'or the whole row');
select throws_ok($$ select xmin from public.night_feedback $$, '42501', null, 'or which transaction wrote it');
select throws_ok($$ select ctid from public.night_feedback $$, '42501', null, 'or where it sits in the table');
-- An organizer who played and answered reads their own turn, like any player, and no more.
select tests.login_as('14400000-0000-4000-8000-000000000011');
select results_eq(
  $$ select user_id from public.night_feedback_done $$,
  $$ values ('14400000-0000-4000-8000-000000000011'::uuid) $$,
  'an organizer who answered reads their own turn only'
);
-- An admin reads what an organizer reads.
select tests.login_as('14400000-0000-4000-8000-000000000021');
select is((select count(*)::integer from (select choice from public.night_feedback) answers), 3, 'an admin reads the answers');
select is_empty($$ select 1 from public.night_feedback_done $$, 'and cannot read who gave them either');
select tests.login_anon();
select throws_ok($$ select choice from public.night_feedback $$, '42501', null, 'an anonymous visitor cannot read the answers');
select throws_ok($$ select 1 from public.night_feedback_done $$, '42501', null, 'or who has answered');
select tests.logout();

-- Nobody writes either table directly --------------------------------------------------------------------
select tests.login_as('14400000-0000-4000-8000-000000000003');
select throws_ok(
  $$ insert into public.night_feedback (event_id, choice) values ('14400000-0000-4000-8000-0000000000e1', 'great') $$,
  '42501', null, 'a player cannot insert an answer directly'
);
select throws_ok(
  $$ insert into public.night_feedback_done (event_id, user_id) values ('14400000-0000-4000-8000-0000000000e0', '14400000-0000-4000-8000-000000000003') $$,
  '42501', null, 'or mark a turn as taken'
);
select throws_ok($$ delete from public.night_feedback_done where true $$, '42501', null, 'or take their turn back to answer again');
select throws_ok($$ select public.night_feedback_take_turn('14400000-0000-4000-8000-0000000000e1') $$, '42501', null, 'or call the helper behind the two functions');
select tests.login_as('14400000-0000-4000-8000-000000000012');
select throws_ok($$ update public.night_feedback set comment = 'edited' where true $$, '42501', null, 'an organizer cannot edit an answer');
select throws_ok($$ delete from public.night_feedback where true $$, '42501', null, 'or delete one');
select throws_ok(
  $$ insert into public.night_feedback (event_id, choice) values ('14400000-0000-4000-8000-0000000000e1', 'great') $$,
  '42501', null, 'or add one'
);
select tests.login_as('14400000-0000-4000-8000-000000000021');
select throws_ok($$ delete from public.night_feedback where true $$, '42501', null, 'nor can an admin, through the API');
select tests.logout();

select ok(not has_table_privilege('authenticated', 'public.night_feedback', 'SELECT'), 'signed-in users hold no table-wide read on the answers');
select ok(has_column_privilege('authenticated', 'public.night_feedback', 'choice', 'SELECT'), 'only the columns an organizer reads');
select ok(not has_column_privilege('authenticated', 'public.night_feedback', 'id', 'SELECT'), 'and never the id');
select is(
  (select count(*)::integer from information_schema.column_privileges
    where table_schema = 'public' and grantee = 'anon'
      and table_name in ('night_feedback', 'night_feedback_done', 'club_notes', 'club_note_dismissals')),
  0,
  'anon holds no privilege on any column of the four tables'
);
select is(
  (select count(*)::integer from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'authenticated'
      and table_name in ('night_feedback', 'night_feedback_done', 'club_notes')
      and privilege_type <> 'SELECT'),
  0,
  'signed-in users hold no write privilege on the answers, the turns or the notes'
);

-- Once the next night's check-in opens, the old one stops asking (84 has the rest) --------
-- A night nobody can see or that was called off does not count as the next night, and neither does
-- one players can see whose check-in has not opened.
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at) values
  ('14400000-0000-4000-8000-0000000000e3', 'A draft', 'swiss', 'draft',
   now() - interval '1 microsecond', now() - interval '1 hour', now() + interval '1 hour'),
  ('14400000-0000-4000-8000-0000000000e4', 'Called off', 'swiss', 'cancelled',
   now() - interval '1 microsecond', now() - interval '1 hour', now() + interval '1 hour'),
  ('14400000-0000-4000-8000-0000000000e5', 'Next week', 'swiss', 'open',
   now() + interval '7 days', now() + interval '7 days' - interval '1 hour', now() + interval '7 days');
-- Sid is given a result for last night, so there is someone who played it and has not had a turn.
insert into public.event_results (event_id, user_id, place, games_played, game_points) values
  ('14400000-0000-4000-8000-0000000000e1', '14400000-0000-4000-8000-000000000004', 5, 1, 0);
select tests.login_as('14400000-0000-4000-8000-000000000004');
select results_eq(
  $$ select event_id from public.night_feedback_due() $$,
  $$ values ('14400000-0000-4000-8000-0000000000e1'::uuid) $$,
  'a later draft, a cancelled night and a night opened for next week whose check-in has not opened do not stop the asking'
);
select tests.logout();
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at) values
  ('14400000-0000-4000-8000-0000000000e6', 'Tonight', 'swiss', 'open',
   now() + interval '1 hour', now() - interval '1 microsecond', now() + interval '1 hour');
select tests.login_as('14400000-0000-4000-8000-000000000004');
select is_empty($$ select 1 from public.night_feedback_due() $$, 'once check-in for the next night has opened, the night before stops asking');
select tests.logout();

-- The note -----------------------------------------------------------------------------------------------
select tests.login_as('14400000-0000-4000-8000-000000000001');
select throws_ok($$ select public.post_club_note('Players write the notes now.') $$, '42501', 'only an organizer or an admin can post a note', 'a player cannot post a note');
select throws_ok(
  $$ insert into public.club_notes (body, created_by) values ('Straight in.', '14400000-0000-4000-8000-000000000001') $$,
  '42501', null, 'or insert one directly'
);
select tests.login_anon();
select throws_ok($$ select public.post_club_note('Anyone home?') $$, '42501', null, 'an anonymous visitor cannot post a note');
select throws_ok($$ select body from public.club_notes $$, '42501', null, 'or read one');
select tests.login_as('14400000-0000-4000-8000-000000000012');
select throws_ok($$ select public.post_club_note('   ') $$, '22023', 'a note is 1 to 500 characters', 'an empty note is refused');
select throws_ok(format($$ select public.post_club_note(%L) $$, repeat('x', 501)), '22023', null, 'and one of 501 characters');
select throws_ok(
  $$ insert into public.club_notes (body, created_by) values ('Straight in.', '14400000-0000-4000-8000-000000000012') $$,
  '42501', null, 'an organizer cannot insert a note past the function either'
);
create temp table first_note as select public.post_club_note(E'  You said the rounds ran late.\r\nWe start at 6:30 now.  ') as id;
select tests.logout();
grant select on first_note to authenticated;
select is(
  (select body from public.club_notes where id = (select id from first_note)),
  E'You said the rounds ran late.\nWe start at 6:30 now.',
  'an organizer posts a note: plain text, trimmed, its line break kept'
);
select is(
  (select created_by from public.club_notes where id = (select id from first_note)),
  '14400000-0000-4000-8000-000000000012'::uuid,
  'and it records who posted it'
);
select is(
  (select count(*)::integer from public.audit_log
    where table_name = 'club_notes' and action = 'INSERT' and actor_id = '14400000-0000-4000-8000-000000000012'
      and row_id = (select id::text from first_note)),
  1,
  'posting a note is audited against the organizer'
);

select tests.login_as('14400000-0000-4000-8000-000000000001');
select results_eq(
  $$ select id from public.club_notes $$,
  $$ select id from first_note $$,
  'a player reads the current note'
);
select tests.login_as('14400000-0000-4000-8000-000000000021');
create temp table second_note as select public.post_club_note('You asked for a longer break. Ten minutes after round 3.') as id;
select tests.logout();
grant select on second_note to authenticated;
select isnt((select taken_down_at from public.club_notes where id = (select id from first_note)), null, 'an admin posts the next note, and the one before is taken down in the same step');
select is((select count(*)::integer from public.club_notes where taken_down_at is null), 1, 'so there is one current note');
select throws_ok(
  $$ insert into public.club_notes (body) values ('A second current note.') $$,
  '23505', null, 'the table itself refuses a second current note, whoever writes it'
);
select tests.login_as('14400000-0000-4000-8000-000000000001');
select results_eq($$ select id from public.club_notes $$, $$ select id from second_note $$, 'a player reads only the current note');
select tests.login_as('14400000-0000-4000-8000-000000000011');
select is((select count(*)::integer from public.club_notes), 2, 'an organizer reads the earlier ones too');

-- Closing the note: for yourself only.
select tests.login_as('14400000-0000-4000-8000-000000000001');
select lives_ok(
  $$ insert into public.club_note_dismissals (note_id, user_id) select id, '14400000-0000-4000-8000-000000000001' from second_note $$,
  'a player closes the note for themselves'
);
select throws_ok(
  $$ insert into public.club_note_dismissals (note_id, user_id) select id, '14400000-0000-4000-8000-000000000002' from second_note $$,
  '42501', null, 'and cannot close it for someone else'
);
select throws_ok($$ delete from public.club_note_dismissals where true $$, '42501', null, 'or take it back');
select tests.login_as('14400000-0000-4000-8000-000000000002');
select is_empty($$ select 1 from public.club_note_dismissals $$, 'another player cannot read who has closed the note');
select tests.login_as('14400000-0000-4000-8000-000000000012');
select is_empty($$ select 1 from public.club_note_dismissals $$, 'nor can an organizer');
select tests.login_as('14400000-0000-4000-8000-000000000001');
select is((select count(*)::integer from public.club_note_dismissals), 1, 'the player reads their own');
select tests.login_anon();
select throws_ok($$ select 1 from public.club_note_dismissals $$, '42501', null, 'an anonymous visitor reads none of it');

-- Taking it down.
select tests.login_as('14400000-0000-4000-8000-000000000001');
select throws_ok(
  $$ select public.take_down_club_note((select id from second_note)) $$,
  '42501', 'only an organizer or an admin can take a note down', 'a player cannot take the note down'
);
select throws_ok($$ update public.club_notes set taken_down_at = now() where true $$, '42501', null, 'or do it with an update');
select tests.login_as('14400000-0000-4000-8000-000000000012');
select throws_ok($$ update public.club_notes set body = 'Edited.' where true $$, '42501', null, 'an organizer cannot edit a note in place');
select throws_ok($$ delete from public.club_notes where true $$, '42501', null, 'or delete one');
select is(public.take_down_club_note((select id from second_note)), true, 'an organizer takes the current note down');
select is(public.take_down_club_note((select id from second_note)), false, 'taking it down again changes nothing');
select is(public.take_down_club_note((select id from first_note)), false, 'nor does taking down one that was replaced');
select tests.login_as('14400000-0000-4000-8000-000000000002');
select is_empty($$ select 1 from public.club_notes $$, 'with the note down, a player reads none');
select tests.logout();

-- Each table has exactly the policies above ----------------------------------------------------------------
select policies_are('public', 'night_feedback', array['night_feedback: organizers and admins read the answers'], 'night_feedback has exactly this policy');
select policies_are('public', 'night_feedback_done', array['night_feedback_done: players read their own'], 'night_feedback_done has exactly this policy');
select policies_are(
  'public', 'club_notes',
  array['club_notes: signed-in players read the current note, staff read them all'],
  'club_notes has exactly this policy'
);
select policies_are(
  'public', 'club_note_dismissals',
  array['club_note_dismissals: players read their own', 'club_note_dismissals: players close a note for themselves'],
  'club_note_dismissals has exactly these policies'
);

-- Removing an account --------------------------------------------------------------------
-- Pia answered, with a line, and closed a note. Nat posted a note, and is a player again by the
-- time they ask to go.
update public.roles set role = 'player' where user_id = '14400000-0000-4000-8000-000000000012';
create temp table answers_before as select id, event_id, choice, comment from public.night_feedback;
select tests.login_as('14400000-0000-4000-8000-000000000021');
create temp table removed_pia as select public.remove_player('14400000-0000-4000-8000-000000000001', 'Pia') as answer;
create temp table removed_nat as select public.remove_player('14400000-0000-4000-8000-000000000012', 'Nat') as answer;
select tests.logout();

select is((select count(*)::integer from auth.users where id = '14400000-0000-4000-8000-000000000001'), 0, 'the account is removed');
select results_eq(
  $$ select user_id from public.night_feedback_done where event_id = '14400000-0000-4000-8000-0000000000e1' order by user_id $$,
  $$ values ('14400000-0000-4000-8000-000000000002'::uuid), ('14400000-0000-4000-8000-000000000003'::uuid), ('14400000-0000-4000-8000-000000000011'::uuid) $$,
  'the row that said the removed player had answered is gone, and nothing was moved to the placeholder'
);
select is(
  (select count(*)::integer from public.club_note_dismissals),
  0,
  'and so is the row that said they had closed a note'
);
select results_eq(
  $$ select id, event_id, choice, comment from public.night_feedback order by id $$,
  $$ select id, event_id, choice, comment from answers_before order by id $$,
  'every answer is as it was: none ever named a player, so there is none to find and remove'
);
select is(
  (select created_by from public.club_notes where id = (select id from first_note)),
  null,
  'a note a removed organizer posted stays, and no longer says who posted it'
);
select is(
  (select count(*)::integer from public.audit_log
    where actor_id = '14400000-0000-4000-8000-000000000012'
       or coalesce(old_value::text, '') like '%14400000-0000-4000-8000-000000000012%'
       or coalesce(new_value::text, '') like '%14400000-0000-4000-8000-000000000012%'),
  0,
  'and the audit log''s rows about that note no longer carry their id'
);
select is(
  (select count(*)::integer from public.audit_log where table_name = 'club_notes' and row_id = (select id::text from first_note)),
  2,
  'the rows themselves stay: the note was posted, and taken down by the next'
);

-- Deleting a night takes what was said about it with it.
delete from public.events where id = '14400000-0000-4000-8000-0000000000e1';
select is((select count(*)::integer from public.night_feedback), 0, 'deleting a night deletes its answers');
select is((select count(*)::integer from public.night_feedback_done where event_id::text like '14400000-%'), 0, 'and who had answered');

select * from finish();
rollback;
