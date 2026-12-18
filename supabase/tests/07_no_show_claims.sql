-- No-show claims: a player claims, an organizer confirms, the game becomes a forfeit.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

select tests.create_user('70000000-0000-4000-8000-000000000001', 'Olive Organizer', 'organizer');
select tests.create_user('70000000-0000-4000-8000-000000000002', 'Alice');
select tests.create_user('70000000-0000-4000-8000-000000000003', 'Bob');
select tests.create_user('70000000-0000-4000-8000-000000000004', 'Carol');

insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
values ('70000000-0000-4000-8000-00000000e001', 'Tonight', 'ladder', 'open', now(), now() - interval '1 hour', now() + interval '1 hour');
insert into public.rounds (id, event_id, number, status)
values ('70000000-0000-4000-8000-00000000f001', '70000000-0000-4000-8000-00000000e001', 1, 'in_progress');
insert into public.games (id, round_id, board, white_id, black_id)
values ('70000000-0000-4000-8000-00000000a001', '70000000-0000-4000-8000-00000000f001', 1, '70000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000003'),
       ('70000000-0000-4000-8000-00000000a002', '70000000-0000-4000-8000-00000000f001', 2, '70000000-0000-4000-8000-000000000004', '70000000-0000-4000-8000-000000000002');

-- Carol is not in game 1 -----------------------------------------------------------------------
select tests.paired_a_while_ago();
select tests.login_as('70000000-0000-4000-8000-000000000004');
select throws_ok(
  $$ insert into public.no_show_claims (game_id, claimed_by, absent_user_id)
     values ('70000000-0000-4000-8000-00000000a001', '70000000-0000-4000-8000-000000000004', '70000000-0000-4000-8000-000000000003') $$,
  '42501', null,
  'a player outside the game cannot claim a no-show in it'
);

-- Alice claims Bob never showed -------------------------------------------------------------------
select tests.login_as('70000000-0000-4000-8000-000000000002');
select throws_ok(
  $$ insert into public.no_show_claims (game_id, claimed_by, absent_user_id)
     values ('70000000-0000-4000-8000-00000000a001', '70000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000004') $$,
  '23514', null,
  'the absent player has to be the opponent'
);
select lives_ok(
  $$ insert into public.no_show_claims (id, game_id, claimed_by, absent_user_id, note)
     values ('70000000-0000-4000-8000-00000000c001', '70000000-0000-4000-8000-00000000a001', '70000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000003', 'Waited 20 minutes') $$,
  'Alice claims Bob did not show'
);
select is(
  (select status from public.no_show_claims where id = '70000000-0000-4000-8000-00000000c001'),
  'pending'::public.claim_status,
  'the claim is pending'
);
select is(
  (select result_status from public.games where id = '70000000-0000-4000-8000-00000000a001'),
  'pending'::public.result_status,
  'the game is untouched until an organizer confirms'
);

update public.no_show_claims set status = 'confirmed' where id = '70000000-0000-4000-8000-00000000c001';
select is(
  (select status from public.no_show_claims where id = '70000000-0000-4000-8000-00000000c001'),
  'pending'::public.claim_status,
  'Alice confirming her own claim changes nothing'
);

-- Bob cannot make it go away ------------------------------------------------------------------------
select tests.login_as('70000000-0000-4000-8000-000000000003');
update public.no_show_claims set status = 'rejected' where id = '70000000-0000-4000-8000-00000000c001';
select is(
  (select status from public.no_show_claims where id = '70000000-0000-4000-8000-00000000c001'),
  'pending'::public.claim_status,
  'Bob rejecting the claim against him changes nothing'
);
select throws_ok(
  $$ delete from public.no_show_claims where id = '70000000-0000-4000-8000-00000000c001' $$,
  '42501', null,
  'claims cannot be deleted through the API'
);
select is(
  (select count(*) from public.no_show_claims where id = '70000000-0000-4000-8000-00000000c001'),
  1::bigint,
  'Bob can see the claim against him'
);

-- The organizer confirms it -------------------------------------------------------------------------
select tests.login_as('70000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ update public.no_show_claims set status = 'confirmed' where id = '70000000-0000-4000-8000-00000000c001' $$,
  'the organizer confirms the claim'
);
select is(
  (select (result, result_status)::text from public.games where id = '70000000-0000-4000-8000-00000000a001'),
  '(+/-,final)',
  'the game is a final forfeit win for Alice (white)'
);
select is(
  (select resolved_by from public.no_show_claims where id = '70000000-0000-4000-8000-00000000c001'),
  '70000000-0000-4000-8000-000000000001'::uuid,
  'the claim records who confirmed it'
);
select throws_ok(
  $$ update public.no_show_claims set status = 'rejected' where id = '70000000-0000-4000-8000-00000000c001' $$,
  '23514', null,
  'a confirmed claim cannot be reopened'
);

-- A forfeit does not touch ratings ---------------------------------------------------------------------
select tests.logout();
select is(
  (select count(*) from public.rating_history where game_id = '70000000-0000-4000-8000-00000000a001'),
  0::bigint,
  'a forfeit writes no rating history'
);
select is(
  (select array_agg(rating order by user_id) from public.ratings
    where user_id in ('70000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000003')),
  array[400, 400],
  'ratings are unchanged by a forfeit'
);

-- Rejecting leaves the game alone; the organizer can claim on a player''s behalf ---------------------
select tests.login_as('70000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ insert into public.no_show_claims (id, game_id, claimed_by, absent_user_id)
     values ('70000000-0000-4000-8000-00000000c002', '70000000-0000-4000-8000-00000000a002', '70000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000004') $$,
  'an organizer can record a claim for a player'
);
select lives_ok(
  $$ update public.no_show_claims set status = 'rejected' where id = '70000000-0000-4000-8000-00000000c002' $$,
  'and reject it'
);
select is(
  (select result_status from public.games where id = '70000000-0000-4000-8000-00000000a002'),
  'pending'::public.result_status,
  'a rejected claim leaves the game pending'
);

-- Audit -------------------------------------------------------------------------------------------------
select tests.logout();
select is(
  (select count(*) from public.audit_log where actor_id = '70000000-0000-4000-8000-000000000001' and table_name = 'no_show_claims'),
  3::bigint,
  'the organizer''s confirm, insert and reject are audited'
);
select is(
  (select count(*) from public.audit_log where actor_id = '70000000-0000-4000-8000-000000000001' and table_name = 'games' and new_value ->> 'result' = '+/-'),
  1::bigint,
  'the forfeit written to the game is audited against the organizer'
);

select * from finish();
rollback;
