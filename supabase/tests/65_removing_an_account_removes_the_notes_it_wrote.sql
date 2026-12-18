-- Removing an account also removes the notes that account wrote: after
-- remove_player(), a dispute the player raised says "(removed with the account)", a no-show claim
-- they made has no note, a club note they posted as an organizer says the same and is down, and none
-- of those words is left in the audit log, old values or new. The rows stay, under the placeholder.
-- What someone else wrote about the player's games stays as it was written.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- Ana and Olu (an organizer) ask to be removed. Bo played Ana; Mo is the admin.
select tests.create_user('65000000-0000-4000-8000-000000000001', 'Ana');
select tests.create_user('65000000-0000-4000-8000-000000000002', 'Bo');
select tests.create_user('65000000-0000-4000-8000-000000000011', 'Olu', 'organizer');
select tests.create_user('65000000-0000-4000-8000-000000000021', 'Mo', 'admin');

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  ('65000000-0000-4000-8000-00000000e001', 'Night one', 'swiss', 'open', now() - interval '2 days', now() - interval '2 days 1 hour', now() - interval '2 days', '{"rounds": 3}');
insert into public.rounds (id, event_id, number, status) values
  ('65000000-0000-4000-8000-0000000000a1', '65000000-0000-4000-8000-00000000e001', 1, 'complete');
insert into public.games (id, round_id, board, white_id, black_id, result, result_status) values
  ('65000000-0000-4000-8000-000000000101', '65000000-0000-4000-8000-0000000000a1', 1, '65000000-0000-4000-8000-000000000001', '65000000-0000-4000-8000-000000000002', null, 'pending'),
  ('65000000-0000-4000-8000-000000000102', '65000000-0000-4000-8000-0000000000a1', 2, '65000000-0000-4000-8000-000000000002', '65000000-0000-4000-8000-000000000001', null, 'pending'),
  ('65000000-0000-4000-8000-000000000103', '65000000-0000-4000-8000-0000000000a1', 3, '65000000-0000-4000-8000-000000000001', '65000000-0000-4000-8000-000000000002', null, 'pending');

-- Board 1: Bo reports a win, Ana disputes it with a reason that names him, and Olu lets it stand.
-- Board 2: Ana reports a win and Bo disputes it, naming her; nobody settles it before the night closes.
-- Board 3: Ana says Bo never came, with a note, and Olu rejects it.
insert into public.result_submissions (game_id, submitted_by, result) values
  ('65000000-0000-4000-8000-000000000101', '65000000-0000-4000-8000-000000000002', '0-1'),
  ('65000000-0000-4000-8000-000000000102', '65000000-0000-4000-8000-000000000001', '0-1');
insert into public.result_flags (id, game_id, flagged_by, reason) values
  ('65000000-0000-4000-8000-000000000201', '65000000-0000-4000-8000-000000000101', '65000000-0000-4000-8000-000000000001', 'Bo moved twice'),
  ('65000000-0000-4000-8000-000000000202', '65000000-0000-4000-8000-000000000102', '65000000-0000-4000-8000-000000000002', 'Ana resigned');
insert into public.no_show_claims (id, game_id, claimed_by, absent_user_id, note) values
  ('65000000-0000-4000-8000-000000000301', '65000000-0000-4000-8000-000000000103', '65000000-0000-4000-8000-000000000001', '65000000-0000-4000-8000-000000000002', 'Bo went home at 8');
select tests.login_as('65000000-0000-4000-8000-000000000011');
select public.settle_dispute('65000000-0000-4000-8000-000000000101');
update public.no_show_claims set status = 'rejected' where id = '65000000-0000-4000-8000-000000000301';
update public.games set result = '1/2-1/2', result_status = 'final' where id = '65000000-0000-4000-8000-000000000103';
-- Olu posts a club note, then Mo posts the next one.
select public.post_club_note('Olu says: the board clocks are fixed');
select tests.login_as('65000000-0000-4000-8000-000000000021');
select public.post_club_note('Mo says: new sets next week');
-- And one more of Olu's, which takes Mo's down and is the current note.
select tests.login_as('65000000-0000-4000-8000-000000000011');
select public.post_club_note('Olu again: thanks for coming');
select tests.logout();
update public.events set status = 'closed' where id = '65000000-0000-4000-8000-00000000e001';

select isnt_empty($$ select 1 from public.audit_log where table_name = 'result_flags' and new_value ->> 'reason' = 'Bo moved twice' $$,
  'before: the audit log holds the words of Ana''s dispute, from Olu settling it');
select isnt_empty($$ select 1 from public.audit_log where table_name = 'no_show_claims' and old_value ->> 'note' = 'Bo went home at 8' $$,
  'and of her claim, from Olu rejecting it');
select isnt_empty($$ select 1 from public.audit_log where table_name = 'club_notes' and new_value ->> 'body' like 'Olu%' $$,
  'and Olu''s club notes');

-- Ana is removed, through the API ------------------------------------------------------------------
select tests.login_as('65000000-0000-4000-8000-000000000021');
create temp table ana as select (public.remove_player('65000000-0000-4000-8000-000000000001', 'Ana') ->> 'placeholderId')::uuid as id;
select tests.logout();
grant select on ana to authenticated, service_role;

select results_eq(
  $$ select f.flagged_by, f.reason from public.result_flags f where f.id = '65000000-0000-4000-8000-000000000201' $$,
  $$ select id, '(removed with the account)'::text from ana $$,
  'Ana''s dispute stays, under the placeholder, and its reason says it was removed with the account'
);
select is((select superseded_at is not null from public.result_flags where id = '65000000-0000-4000-8000-000000000201'), true,
  'and it is still settled, as Olu left it');
select results_eq(
  $$ select c.claimed_by, c.note, c.status::text from public.no_show_claims c where c.id = '65000000-0000-4000-8000-000000000301' $$,
  $$ select id, null::text, 'rejected'::text from ana $$,
  'her claim stays, under the placeholder and rejected, with no note'
);
select results_eq(
  $$ select f.flagged_by, f.reason from public.result_flags f where f.id = '65000000-0000-4000-8000-000000000202' $$,
  $$ values ('65000000-0000-4000-8000-000000000002'::uuid, 'Ana resigned'::text) $$,
  'Bo''s dispute of her report keeps his words: someone else wrote them'
);
select is_empty($$ select 1 from public.audit_log where (table_name = 'result_flags' and row_id = '65000000-0000-4000-8000-000000000201')
                     and (old_value ? 'reason' or new_value ? 'reason') $$,
  'no audit row about her dispute holds a reason');
select is_empty($$ select 1 from public.audit_log where (table_name = 'no_show_claims' and row_id = '65000000-0000-4000-8000-000000000301')
                     and (old_value ? 'note' or new_value ? 'note') $$,
  'nor one about her claim a note');
select isnt_empty($$ select 1 from public.audit_log where table_name = 'result_flags' and row_id = '65000000-0000-4000-8000-000000000201'
                       and old_value ? 'superseded_at' $$,
  'the rows themselves stay, so Olu settling it is still on the record');
select is_empty($$ select 1 from public.audit_log where old_value::text like '%Bo moved twice%' or new_value::text like '%Bo moved twice%'
                     or old_value::text like '%Bo went home%' or new_value::text like '%Bo went home%' $$,
  'her words are nowhere in the audit log');

-- Olu is removed, by the service role naming Mo ---------------------------------------------------------
select tests.login_service_role();
create temp table olu as select (public.remove_player('65000000-0000-4000-8000-000000000011', 'Olu', '65000000-0000-4000-8000-000000000021') ->> 'placeholderId')::uuid as id;
select tests.logout();
grant select on olu to authenticated, service_role;

select results_eq(
  $$ select body, taken_down_at is not null, created_by from public.club_notes where id in (select row_id::uuid from public.audit_log where table_name = 'club_notes')
       and created_by is null order by created_at $$,
  $$ values ('(removed with the account)'::text, true, null::uuid), ('(removed with the account)', true, null) $$,
  'both of Olu''s club notes say they were removed with the account, and both are down'
);
select is((select count(*)::integer from public.club_notes where taken_down_at is null), 0,
  'so no player''s home screen shows the line: the current note was his, and there is none now');
select is((select count(*)::integer from public.club_notes where body = 'Mo says: new sets next week'), 1,
  'Mo''s note keeps its words');
select is_empty($$ select 1 from public.audit_log where (old_value::text like '%Olu says%' or new_value::text like '%Olu says%'
                     or old_value::text like '%Olu again%' or new_value::text like '%Olu again%') $$,
  'and Olu''s words are nowhere in the audit log');
select isnt_empty($$ select 1 from public.audit_log where table_name = 'club_notes' and new_value ->> 'body' = 'Mo says: new sets next week' $$,
  'while Mo''s are');
select isnt_empty($$ select 1 from public.audit_log a join olu on olu.id = a.actor_id $$,
  'what Olu did as an organizer is still on the record, under his placeholder');

select * from finish();
rollback;
