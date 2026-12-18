-- An upheld no-show checks the absent player out: an organizer
-- confirms Alice's claim that Bob did not come; Bob is no longer checked in, so he is not paired
-- again, and his waiting bye request goes with his check-in. Alice and Carol stay checked in. A
-- rejected claim checks nobody out. The game is still +/-, the record of what happened.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

select tests.create_user('51000000-0000-4000-8000-000000000001', 'Olive Organizer', 'organizer');
select tests.create_user('51000000-0000-4000-8000-000000000002', 'Alice');
select tests.create_user('51000000-0000-4000-8000-000000000003', 'Bob');
select tests.create_user('51000000-0000-4000-8000-000000000004', 'Carol');
select tests.create_user('51000000-0000-4000-8000-000000000005', 'Dev');

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings)
values ('51000000-0000-4000-8000-00000000e001', 'Tonight', 'swiss', 'open', now(), now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 5}');
insert into public.event_checkins (event_id, user_id)
select '51000000-0000-4000-8000-00000000e001', u
  from unnest(array['51000000-0000-4000-8000-000000000002', '51000000-0000-4000-8000-000000000003',
                    '51000000-0000-4000-8000-000000000004', '51000000-0000-4000-8000-000000000005']::uuid[]) u;
-- Bob has asked to sit round 3 out, before round 1 is paired.
insert into public.bye_requests (event_id, user_id, round)
values ('51000000-0000-4000-8000-00000000e001', '51000000-0000-4000-8000-000000000003', 3);
insert into public.rounds (id, event_id, number, status)
values ('51000000-0000-4000-8000-00000000f001', '51000000-0000-4000-8000-00000000e001', 1, 'in_progress');
insert into public.games (id, round_id, board, white_id, black_id)
values ('51000000-0000-4000-8000-00000000a001', '51000000-0000-4000-8000-00000000f001', 1, '51000000-0000-4000-8000-000000000002', '51000000-0000-4000-8000-000000000003'),
       ('51000000-0000-4000-8000-00000000a002', '51000000-0000-4000-8000-00000000f001', 2, '51000000-0000-4000-8000-000000000004', '51000000-0000-4000-8000-000000000005');

-- A rejected claim checks nobody out ---------------------------------------------------------------
select tests.paired_a_while_ago();
select tests.login_as('51000000-0000-4000-8000-000000000004');
insert into public.no_show_claims (id, game_id, claimed_by, absent_user_id)
values ('51000000-0000-4000-8000-00000000c002', '51000000-0000-4000-8000-00000000a002', '51000000-0000-4000-8000-000000000004', '51000000-0000-4000-8000-000000000005');
select tests.login_as('51000000-0000-4000-8000-000000000001');
update public.no_show_claims set status = 'rejected' where id = '51000000-0000-4000-8000-00000000c002';
select tests.logout();
select ok(
  exists (select 1 from public.event_checkins where event_id = '51000000-0000-4000-8000-00000000e001' and user_id = '51000000-0000-4000-8000-000000000005'),
  'a rejected claim leaves Dev checked in'
);

-- An upheld one checks the absent player out -------------------------------------------------------
select tests.login_as('51000000-0000-4000-8000-000000000002');
insert into public.no_show_claims (id, game_id, claimed_by, absent_user_id)
values ('51000000-0000-4000-8000-00000000c001', '51000000-0000-4000-8000-00000000a001', '51000000-0000-4000-8000-000000000002', '51000000-0000-4000-8000-000000000003');
select tests.login_as('51000000-0000-4000-8000-000000000001');
update public.no_show_claims set status = 'confirmed' where id = '51000000-0000-4000-8000-00000000c001';
select tests.logout();

select is(
  (select result::text || ' ' || result_status::text from public.games where id = '51000000-0000-4000-8000-00000000a001'),
  '+/- final', 'the game is still a +/-, the record of what happened'
);
select ok(
  not exists (select 1 from public.event_checkins where event_id = '51000000-0000-4000-8000-00000000e001' and user_id = '51000000-0000-4000-8000-000000000003'),
  'Bob, who did not come, is no longer checked in, so he is not paired again'
);
select is(
  (select count(*)::integer from public.bye_requests where user_id = '51000000-0000-4000-8000-000000000003'),
  0, 'and his waiting bye request goes with his check-in'
);
select is(
  (select count(*)::integer from public.event_checkins where event_id = '51000000-0000-4000-8000-00000000e001'),
  3, 'Alice, Carol and Dev are still checked in'
);

select * from finish();
rollback;
