-- The audit log: written only by trigger, read in full by organizers and admins,
-- and by a player for the rows about them.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

select tests.create_user('80000000-0000-4000-8000-000000000001', 'Ada Admin', 'admin');
select tests.create_user('80000000-0000-4000-8000-000000000002', 'Olive Organizer', 'organizer');
select tests.create_user('80000000-0000-4000-8000-000000000003', 'Alice');
-- They have agreed to the rules and terms already: a player's own first save of their profile
-- is refused without it, which 35_players_agree_to_the_rules_and_terms.sql tests.
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like '80000000-%';

-- A player acting for themselves is not audited.
select tests.login_as('80000000-0000-4000-8000-000000000003');
update public.profiles set display_name = 'Alice R.' where id = '80000000-0000-4000-8000-000000000003';
select tests.logout();

-- Generate some audited activity.
select tests.login_as('80000000-0000-4000-8000-000000000002');
update public.profiles set display_name = 'Alice Q.' where id = '80000000-0000-4000-8000-000000000003';
insert into public.seasons (id, name, starts_on, ends_on, scoring_rule)
values ('80000000-0000-4000-8000-00000000a001', 'Audited season', current_date, current_date + 56, 'ladder_v1');
select tests.login_as('80000000-0000-4000-8000-000000000001');
update public.roles set role = 'organizer' where user_id = '80000000-0000-4000-8000-000000000003';
select tests.logout();

select is(
  (select count(*) from public.audit_log where actor_id = '80000000-0000-4000-8000-000000000003'),
  0::bigint,
  'a player''s own change is not in the audit log'
);
select ok(
  (select count(*) from public.audit_log where actor_id in ('80000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000002')) >= 3,
  'the organizer''s and admin''s changes are'
);

-- Who can read it ------------------------------------------------------------------------------
-- Alice was promoted above; demote her again so she reads as a plain player.
update public.roles set role = 'player' where user_id = '80000000-0000-4000-8000-000000000003';

-- More audited activity, this time about particular players. Bob, Carol and Erin are players.
-- The owner sets the night up (not audited: no signed-in user); Olive then acts on it.
select tests.create_user('80000000-0000-4000-8000-000000000004', 'Bob');
select tests.create_user('80000000-0000-4000-8000-000000000005', 'Carol');
select tests.create_user('80000000-0000-4000-8000-000000000006', 'Erin');
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at)
values ('80000000-0000-4000-8000-00000000e001', 'Tonight', 'ladder', 'open', now(), now() - interval '1 hour', now() + interval '1 hour');
insert into public.rounds (id, event_id, number, status)
values ('80000000-0000-4000-8000-00000000f001', '80000000-0000-4000-8000-00000000e001', 1, 'in_progress');
insert into public.games (id, round_id, board, white_id, black_id)
values ('80000000-0000-4000-8000-00000000b001', '80000000-0000-4000-8000-00000000f001', 1, '80000000-0000-4000-8000-000000000003', '80000000-0000-4000-8000-000000000004'),
       ('80000000-0000-4000-8000-00000000b002', '80000000-0000-4000-8000-00000000f001', 2, '80000000-0000-4000-8000-000000000005', '80000000-0000-4000-8000-000000000004');

select tests.login_as('80000000-0000-4000-8000-000000000002');
-- Olive settles Alice v Bob, seats Alice in a quad, and records Carol's claim that Bob never showed.
update public.games set result = '1-0', result_status = 'final' where id = '80000000-0000-4000-8000-00000000b001';
-- Only functions write the sections: Olive seats Alice through one, which runs as the owner
-- with Olive still the signed-in user, so the audit trigger names her.
select set_config('role', 'none', true);
insert into public.event_sections (id, event_id, number, label)
values ('80000000-0000-4000-8000-00000000c001', '80000000-0000-4000-8000-00000000e001', 1, 'Quad 1');
insert into public.event_section_members (event_id, section_id, user_id, seat)
values ('80000000-0000-4000-8000-00000000e001', '80000000-0000-4000-8000-00000000c001', '80000000-0000-4000-8000-000000000003', 1);
select tests.login_as('80000000-0000-4000-8000-000000000002');
insert into public.no_show_claims (id, game_id, claimed_by, absent_user_id)
values ('80000000-0000-4000-8000-00000000d001', '80000000-0000-4000-8000-00000000b002', '80000000-0000-4000-8000-000000000005', '80000000-0000-4000-8000-000000000004');
select tests.logout();

-- Alice: her profile, her role, her seat and her game. Not the season, the section or Carol's claim.
select tests.login_as('80000000-0000-4000-8000-000000000003');
select is(
  (select array_agg(table_name || ':' || action order by table_name) from public.audit_log),
  array['event_section_members:INSERT', 'games:UPDATE', 'profiles:UPDATE', 'roles:UPDATE'],
  'a player sees the audit rows about them: their seat, their game, their profile and their role'
);
select is(
  (select (actor_id, actor_role::text, old_value ->> 'result_status', new_value ->> 'result')
     from public.audit_log where table_name = 'games'),
  ('80000000-0000-4000-8000-000000000002'::uuid, 'organizer'::text, 'pending'::text, '1-0'::text),
  'the row answers "who changed my result?": who, in what role, from what, to what'
);
select is(
  (select count(*) from public.audit_log where table_name in ('seasons', 'event_sections', 'no_show_claims')),
  0::bigint,
  'a player sees no row about the season, the section itself, or a claim on a game they did not play'
);

-- Bob: the same game row as Alice, and the claim against him. Nothing of Alice's own.
select tests.login_as('80000000-0000-4000-8000-000000000004');
select is(
  (select array_agg(table_name || ':' || action order by table_name) from public.audit_log),
  array['games:UPDATE', 'no_show_claims:INSERT'],
  'the opponent sees the same game row, and the claim recorded on their other game'
);
select is(
  (select count(*) from public.audit_log where table_name in ('profiles', 'roles', 'event_section_members')),
  0::bigint,
  'a player cannot read audit rows about another player''s profile, role or seat'
);

-- Carol: only the claim on her game. She did not play in Alice v Bob.
select tests.login_as('80000000-0000-4000-8000-000000000005');
select is(
  (select array_agg(table_name || ':' || action order by table_name) from public.audit_log),
  array['no_show_claims:INSERT'],
  'a player sees a claim on their own game and not the result of a game they did not play'
);

-- Erin: nobody has changed anything of hers.
select tests.login_as('80000000-0000-4000-8000-000000000006');
select is((select count(*) from public.audit_log), 0::bigint, 'a player nobody has acted on sees no audit rows');

select tests.login_anon();
select throws_ok($$ select * from public.audit_log $$, '42501', null, 'anonymous visitors cannot read the audit log');

select tests.login_as('80000000-0000-4000-8000-000000000002');
select ok((select count(*) from public.audit_log) >= 3, 'an organizer can read the audit log');
select is(
  (select (table_name, action, actor_role::text, old_value ->> 'display_name', new_value ->> 'display_name')
     from public.audit_log
    where actor_id = '80000000-0000-4000-8000-000000000002' and table_name = 'profiles'),
  ('profiles'::text, 'UPDATE'::text, 'organizer'::text, 'Alice R.'::text, 'Alice Q.'::text),
  'an audit row holds table, action, actor role, old and new value'
);
select is(
  (select (row_id, new_value ->> 'name') from public.audit_log where table_name = 'seasons' and action = 'INSERT'
     and actor_id = '80000000-0000-4000-8000-000000000002'),
  ('80000000-0000-4000-8000-00000000a001'::text, 'Audited season'::text),
  'an insert is audited with the new row and its id'
);

select tests.login_as('80000000-0000-4000-8000-000000000001');
select ok((select count(*) from public.audit_log) >= 3, 'an admin can read the audit log');

-- Nobody writes it ----------------------------------------------------------------------------------
select tests.logout();
create or replace function tests.attempt_audit_writes(p_user uuid, p_label text) returns setof text
language plpgsql as $$
begin
  perform tests.login_as(p_user);
  return next throws_ok(
    $sql$ insert into public.audit_log (actor_id, actor_role, table_name, row_id, action)
          values ('80000000-0000-4000-8000-000000000001', 'admin', 'games', 'x', 'UPDATE') $sql$,
    '42501', null, p_label || ' cannot insert into the audit log');
  return next throws_ok(
    $sql$ update public.audit_log set new_value = '{}'::jsonb $sql$,
    '42501', null, p_label || ' cannot update the audit log');
  return next throws_ok(
    $sql$ delete from public.audit_log $sql$,
    '42501', null, p_label || ' cannot delete from the audit log');
  perform tests.logout();
end $$;

select tests.attempt_audit_writes('80000000-0000-4000-8000-000000000003', 'a player');
select tests.attempt_audit_writes('80000000-0000-4000-8000-000000000002', 'an organizer');
select tests.attempt_audit_writes('80000000-0000-4000-8000-000000000001', 'an admin');

select * from finish();
rollback;
