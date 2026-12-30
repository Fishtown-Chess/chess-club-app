-- Admins ban a player for bad behaviour, for a while or until lifted: who can
-- ban and lift, on whom; what a ban clears and what it refuses, tried as the banned player and as
-- everyone acting for them; who reads a ban, a concern and their audit rows; a ban ending on its
-- date; how long they are kept; and what removing a banned player's account leaves.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- Rows of a table the caller can see, by a player, without the caller's own RLS getting in the way
-- of the counting: the count runs as the caller.
create or replace function tests.bans_seen() returns integer language sql as $$
  select count(*)::integer from public.player_bans where player_id::text like '37000000-%';
$$;
create or replace function tests.concerns_seen() returns integer language sql as $$
  select count(*)::integer from public.player_concerns where player_id::text like '37000000-%';
$$;
create or replace function tests.ban_audit_rows_seen() returns integer language sql as $$
  select count(*)::integer from public.audit_log
   where table_name in ('player_bans', 'player_concerns')
     and (new_value ->> 'player_id' like '37000000-%' or old_value ->> 'player_id' like '37000000-%');
$$;
-- A player's latest ban, read as the database owner, whoever is signed in.
create or replace function tests.ban_of(p_player uuid) returns uuid language sql security definer set search_path = '' as $$
  select b.id from public.player_bans b where b.player_id = p_player order by b.starts_at desc limit 1;
$$;
-- Lifts a ban as the caller, and says how many rows it changed: RLS hides a ban from anyone but an
-- admin, so an update by anyone else changes nothing rather than failing.
create or replace function tests.lift(p_ban uuid) returns integer language plpgsql as $$
declare v_rows integer;
begin
  update public.player_bans set lifted_at = now() where id = p_ban;
  get diagnostics v_rows = row_count;
  return v_rows;
end $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- Mira and Nils are admins, Oren organizes. Pia is the player who misbehaves. Quinn plays beside
-- her. Rae's ban ends on its date, Sol's is set in the SQL editor, Tam's account is removed, and Uma
-- is checked in to a night that is called off and opened again.
select tests.create_user('37000000-0000-4000-8000-000000000001', 'Mira', 'admin');
select tests.create_user('37000000-0000-4000-8000-000000000002', 'Nils', 'admin');
select tests.create_user('37000000-0000-4000-8000-000000000011', 'Oren', 'organizer');
select tests.create_user('37000000-0000-4000-8000-000000000021', 'Pia');
select tests.create_user('37000000-0000-4000-8000-000000000022', 'Quinn');
select tests.create_user('37000000-0000-4000-8000-000000000023', 'Rae');
select tests.create_user('37000000-0000-4000-8000-000000000024', 'Sol');
select tests.create_user('37000000-0000-4000-8000-000000000025', 'Tam');
select tests.create_user('37000000-0000-4000-8000-000000000026', 'Uma');
-- A test user's own first profile save needs the agreement; Pia saves hers below.
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now(), confirmed_at = now()
 where id::text like '37000000-%';

-- Tonight is under way, with check-in still open and round 1 on the boards: Pia plays Quinn. Next
-- week is a draft, the week after is open for sign-ups, last week is closed, and one night was
-- called off. Pia has said she's coming to every one of them.
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at) values
  ('37000000-0000-4000-8000-0000000000e1', 'Tonight', 'swiss', 'open', now() - interval '30 minutes', now() - interval '1 hour', now() + interval '1 hour'),
  ('37000000-0000-4000-8000-0000000000e2', 'Next week', 'swiss', 'draft', now() + interval '7 days', now() + interval '7 days', now() + interval '7 days 2 hours'),
  ('37000000-0000-4000-8000-0000000000e3', 'Last week', 'swiss', 'closed', now() - interval '7 days', now() - interval '7 days 1 hour', now() - interval '7 days'),
  ('37000000-0000-4000-8000-0000000000e4', 'Called off', 'swiss', 'cancelled', now() - interval '2 days', now() - interval '2 days 1 hour', now() + interval '1 hour'),
  ('37000000-0000-4000-8000-0000000000e5', 'In two weeks', 'swiss', 'open', now() + interval '14 days', now() + interval '14 days', now() + interval '14 days 2 hours');
insert into public.event_signups (event_id, user_id)
select e, '37000000-0000-4000-8000-000000000021'::uuid
  from unnest(array['37000000-0000-4000-8000-0000000000e1', '37000000-0000-4000-8000-0000000000e2', '37000000-0000-4000-8000-0000000000e3',
                    '37000000-0000-4000-8000-0000000000e4', '37000000-0000-4000-8000-0000000000e5']::uuid[]) as e;
insert into public.event_signups (event_id, user_id) values
  ('37000000-0000-4000-8000-0000000000e1', '37000000-0000-4000-8000-000000000022');
insert into public.event_checkins (event_id, user_id) values
  ('37000000-0000-4000-8000-0000000000e1', '37000000-0000-4000-8000-000000000021'),
  ('37000000-0000-4000-8000-0000000000e1', '37000000-0000-4000-8000-000000000022'),
  ('37000000-0000-4000-8000-0000000000e3', '37000000-0000-4000-8000-000000000021'),
  ('37000000-0000-4000-8000-0000000000e4', '37000000-0000-4000-8000-000000000021'),
  ('37000000-0000-4000-8000-0000000000e4', '37000000-0000-4000-8000-000000000026');
insert into public.event_sections (id, event_id, number) values
  ('37000000-0000-4000-8000-0000000005e1', '37000000-0000-4000-8000-0000000000e1', 1);
insert into public.event_section_members (event_id, section_id, user_id) values
  ('37000000-0000-4000-8000-0000000000e1', '37000000-0000-4000-8000-0000000005e1', '37000000-0000-4000-8000-000000000021');
insert into public.rounds (id, event_id, number, status, started_at) values
  ('37000000-0000-4000-8000-0000000000a1', '37000000-0000-4000-8000-0000000000e1', 1, 'in_progress', now());
insert into public.games (id, round_id, board, white_id, black_id) values
  ('37000000-0000-4000-8000-0000000000b1', '37000000-0000-4000-8000-0000000000a1', 1,
   '37000000-0000-4000-8000-000000000021', '37000000-0000-4000-8000-000000000022');

-- The tables, and who may run what ------------------------------------------------------------

select has_table('public', 'player_bans', 'there is a table of bans');
select has_table('public', 'player_concerns', 'there is a table of concerns');
select col_is_null('public', 'player_bans', 'ends_at', 'a ban may have no end: until lifted');
select col_not_null('public', 'player_bans', 'reason', 'a ban always has a reason');
select ok(
  not has_function_privilege('authenticated', 'public.ban_in_force(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.ban_in_force(uuid)', 'EXECUTE'),
  'no API role asks ban_in_force(), which answers for anyone'
);
select ok(has_function_privilege('authenticated', 'public.my_ban()', 'EXECUTE'), 'a member can ask my_ban()');
select ok(not has_function_privilege('anon', 'public.my_ban()', 'EXECUTE'), 'an anonymous visitor cannot');
select ok(not has_function_privilege('anon', 'public.banned_among(uuid[])', 'EXECUTE'), 'nor ask banned_among()');
select ok(
  not has_function_privilege('authenticated', 'public.forget_old_bans_and_concerns()', 'EXECUTE')
  and has_function_privilege('service_role', 'public.forget_old_bans_and_concerns()', 'EXECUTE'),
  'only the service role and the schedule forget old bans'
);
select is(
  (select count(*)::integer from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('player_bans_before_insert', 'player_bans_clear_what_is_to_come', 'player_bans_before_update',
                        'attendance_not_while_banned', 'games_not_while_banned', 'roles_not_while_banned',
                        'player_concerns_before_insert', 'bans_and_concerns_audit_without_a_user',
                        'bans_and_concerns_words_leave_the_log')
      and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE'))),
  0,
  'no API role can run the trigger functions'
);
-- A refusal locks the player's profile before any other trigger locks the night (the waitlist's),
-- the order a ban takes them in, so a check-in and a ban at once never wait in a circle. The
-- refusal of a sign-up that did not come through the functions, and of a check-in made for
-- somebody else that did not, runs before it, and locks nothing.
select is(
  (select array_agg(first order by tbl)
     from (select c.relname as tbl,
                  (select t.tgname from pg_trigger t
                    where t.tgrelid = c.oid and not t.tgisinternal and t.tgtype & 2 = 2 and t.tgtype & 4 = 4
                      and t.tgfoid not in ('public.written_through_the_functions()'::regprocedure,
                                           'public.event_checkins_anothers_through_the_functions()'::regprocedure)
                    order by t.tgname limit 1) as first
             from pg_class c
            where c.oid in ('public.event_signups'::regclass, 'public.event_checkins'::regclass)) x),
  array['event_checkins_banned_are_refused', 'event_signups_banned_are_refused']::name[],
  'the ban''s refusal is the first trigger to run on a new sign-up or check-in'
);
select is(
  (select count(*)::integer from cron.job where jobname = 'forget-old-bans-and-concerns' and command = 'select public.forget_old_bans_and_concerns()'),
  1,
  'a daily job forgets bans and concerns after a year'
);

-- Who can ban, and whom -------------------------------------------------------------------------

select tests.login_as('37000000-0000-4000-8000-000000000022');
select throws_ok(
  $$ insert into public.player_bans (player_id, reason, ends_at) values ('37000000-0000-4000-8000-000000000021', 'No', now() + interval '30 days') $$,
  '42501', null, 'a player cannot ban anyone'
);
select tests.login_as('37000000-0000-4000-8000-000000000011');
select throws_ok(
  $$ insert into public.player_bans (player_id, reason, ends_at) values ('37000000-0000-4000-8000-000000000021', 'No', now() + interval '30 days') $$,
  '42501', null, 'an organizer cannot ban anyone'
);
select tests.login_anon();
select throws_ok(
  $$ insert into public.player_bans (player_id, reason) values ('37000000-0000-4000-8000-000000000021', 'No') $$,
  '42501', null, 'an anonymous visitor cannot ban anyone'
);

select tests.login_as('37000000-0000-4000-8000-000000000001');
select throws_ok(
  $$ insert into public.player_bans (player_id, reason) values ('37000000-0000-4000-8000-000000000001', 'Testing') $$,
  'FSB02', 'you cannot ban yourself', 'an admin cannot ban themselves'
);
select throws_ok(
  $$ insert into public.player_bans (player_id, reason) values ('37000000-0000-4000-8000-000000000002', 'Testing') $$,
  'FSB02', 'an admin cannot be banned; make them a player first',
  'nor another admin, so a ban can never take the club''s last admin'
);
select throws_ok(
  $$ insert into public.player_bans (player_id, reason) values ('37000000-0000-4000-8000-000000000011', 'Testing') $$,
  'FSB02', 'an organizer cannot be banned; make them a player first', 'nor an organizer, until they are made a player'
);
select throws_ok(
  $$ insert into public.player_bans (player_id, reason) values ('37000000-0000-4000-8000-000000000021', '   ') $$,
  '22023', 'a ban needs a reason', 'a ban needs a reason'
);
select throws_ok(
  format($$ insert into public.player_bans (player_id, reason) values ('37000000-0000-4000-8000-000000000021', %L) $$, repeat('x', 301)),
  '22023', 'a reason is 300 characters at most', 'and a short one'
);
select throws_ok(
  $$ insert into public.player_bans (player_id, reason, ends_at) values ('37000000-0000-4000-8000-000000000021', 'Late', now() - interval '1 day') $$,
  '22023', 'a ban ends after it starts', 'a ban cannot end before it begins'
);
select throws_ok(
  $$ insert into public.player_bans (player_id, reason, rule) values ('37000000-0000-4000-8000-000000000021', 'Rude', 'No harassment!') $$,
  '22023', null, 'a rule is named by its anchor id, not its words'
);
select throws_ok(
  $$ insert into public.player_bans (player_id, reason, banned_by) values ('37000000-0000-4000-8000-000000000021', 'Rude', '37000000-0000-4000-8000-000000000002') $$,
  '42501', null, 'an admin cannot write a ban in another admin''s name'
);
select is(tests.bans_seen(), 0, 'none of those refusals left a ban');

-- Mira bans Pia for 30 days, naming the rule.
select lives_ok(
  $$ insert into public.player_bans (player_id, reason, rule, ends_at)
     values ('37000000-0000-4000-8000-000000000021', '  Shouted at Quinn after their game, twice.  ', 'no-harassment', now() + interval '30 days') $$,
  'an admin bans a player for 30 days with a reason and a rule'
);
select tests.logout();
select results_eq(
  $$ select banned_by::text, reason, rule, starts_at = now(), ends_at = now() + interval '30 days', lifted_at is null
       from public.player_bans where player_id = '37000000-0000-4000-8000-000000000021' $$,
  $$ values ('37000000-0000-4000-8000-000000000001', 'Shouted at Quinn after their game, twice.', 'no-harassment', true, true, true) $$,
  'the ban records who set it, the reason without its spaces, the rule, and starts now'
);
select ok(public.ban_in_force('37000000-0000-4000-8000-000000000021'), 'Pia is banned');
select ok(not public.ban_in_force('37000000-0000-4000-8000-000000000022'), 'Quinn is not');

-- What the ban cleared, and what it left.
select is(
  (select array_agg(e.name order by e.name) from public.event_signups s join public.events e on e.id = s.event_id
    where s.user_id = '37000000-0000-4000-8000-000000000021'),
  array['Called off', 'Last week'],
  'her sign-ups for the draft and the open nights are gone; the closed and the cancelled night keep theirs'
);
select is(
  (select array_agg(e.name order by e.name) from public.event_checkins c join public.events e on e.id = c.event_id
    where c.user_id = '37000000-0000-4000-8000-000000000021'),
  array['Called off', 'Last week'],
  'her check-in on the night under way is gone, which is her leaving it'
);
select is(
  (select count(*)::integer from public.event_section_members where user_id = '37000000-0000-4000-8000-000000000021'),
  0,
  'and her seat in tonight''s section'
);
select is(
  (select count(*)::integer from public.event_signups where user_id = '37000000-0000-4000-8000-000000000022'),
  1,
  'Quinn''s sign-up is untouched'
);
select results_eq(
  $$ select white_id::text, black_id::text, result_status::text from public.games where id = '37000000-0000-4000-8000-0000000000b1' $$,
  $$ values ('37000000-0000-4000-8000-000000000021', '37000000-0000-4000-8000-000000000022', 'pending') $$,
  'the game she was playing when the ban began stays on the board'
);

-- A second ban while one is in force.
select tests.login_as('37000000-0000-4000-8000-000000000001');
select throws_ok(
  $$ insert into public.player_bans (player_id, reason) values ('37000000-0000-4000-8000-000000000021', 'Again') $$,
  'FSB03', null, 'a player already banned cannot be banned again until it is lifted'
);
select tests.logout();

-- Every write a ban refuses, as the banned player --------------------------------------------------

select tests.login_as('37000000-0000-4000-8000-000000000021');
select throws_ok(
  $$ insert into public.event_signups (event_id, user_id) values ('37000000-0000-4000-8000-0000000000e5', '37000000-0000-4000-8000-000000000021') $$,
  'FSB01', null, 'a banned player cannot say they''re coming'
);
select throws_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('37000000-0000-4000-8000-0000000000e1', '37000000-0000-4000-8000-000000000021') $$,
  'FSB01', null, 'or check in while the window is open'
);
select lives_ok(
  $$ select * from public.my_game_history() $$,
  'she can still read her own games'
);
select lives_ok(
  $$ update public.profiles set display_name = 'Pia K' where id = '37000000-0000-4000-8000-000000000021' $$,
  'and save her profile'
);
-- Her game under way is settled like any leaver's; her own report is not refused.
select lives_ok(
  $$ insert into public.result_submissions (game_id, submitted_by, result) values ('37000000-0000-4000-8000-0000000000b1', '37000000-0000-4000-8000-000000000021', '0-1') $$,
  'and report the game she was playing when the ban began'
);
select tests.logout();

-- Every write a ban refuses, by someone acting for her ----------------------------------------------

select tests.login_as('37000000-0000-4000-8000-000000000011');
select throws_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('37000000-0000-4000-8000-0000000000e1', '37000000-0000-4000-8000-000000000021') $$,
  'FSB01', null, 'an organizer cannot check a banned player in'
);
select throws_ok(
  $$ insert into public.event_signups (event_id, user_id) values ('37000000-0000-4000-8000-0000000000e5', '37000000-0000-4000-8000-000000000021') $$,
  'FSB01', null, 'or sign them up'
);
-- Seating is the functions' alone, which run as the owner: the trigger refuses them too.
select set_config('role', 'none', true);
select throws_ok(
  $$ insert into public.event_section_members (event_id, section_id, user_id)
     values ('37000000-0000-4000-8000-0000000000e1', '37000000-0000-4000-8000-0000000005e1', '37000000-0000-4000-8000-000000000021') $$,
  'FSB01', null, 'or seat them in a section, through a function'
);
select tests.login_as('37000000-0000-4000-8000-000000000011');
select throws_ok(
  $$ insert into public.games (round_id, board, white_id, black_id)
     values ('37000000-0000-4000-8000-0000000000a1', 2, '37000000-0000-4000-8000-000000000023', '37000000-0000-4000-8000-000000000021') $$,
  'FSB01', 'a banned player cannot be paired', 'or pair them by hand'
);
select lives_ok(
  $$ update public.games set white_id = white_id, black_id = black_id where id = '37000000-0000-4000-8000-0000000000b1' $$,
  'a game she was already in is no new pairing'
);
select tests.logout();
insert into public.games (id, round_id, board, white_id, black_id) values
  ('37000000-0000-4000-8000-0000000000b2', '37000000-0000-4000-8000-0000000000a1', 2,
   '37000000-0000-4000-8000-000000000023', '37000000-0000-4000-8000-000000000024');
select tests.login_as('37000000-0000-4000-8000-000000000011');
select throws_ok(
  $$ update public.games set black_id = '37000000-0000-4000-8000-000000000021' where id = '37000000-0000-4000-8000-0000000000b2' $$,
  'FSB01', null, 'or move them into a game'
);
select tests.logout();
delete from public.games where id = '37000000-0000-4000-8000-0000000000b2';

select tests.login_as('37000000-0000-4000-8000-000000000001');
select throws_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('37000000-0000-4000-8000-0000000000e1', '37000000-0000-4000-8000-000000000021') $$,
  'FSB01', null, 'an admin cannot check a banned player in either'
);
select throws_ok(
  $$ update public.roles set role = 'organizer' where user_id = '37000000-0000-4000-8000-000000000021' $$,
  'FSB01', 'a banned player cannot be made an organizer or an admin', 'or make them an organizer'
);
select tests.logout();

-- pair-round writes through write_paired_round() as the service role, and is refused the same way.
update public.games set result = '0-1', result_status = 'final' where id = '37000000-0000-4000-8000-0000000000b1';
select tests.login_service_role();
select throws_ok(
  $$ insert into public.event_checkins (event_id, user_id) values ('37000000-0000-4000-8000-0000000000e1', '37000000-0000-4000-8000-000000000021') $$,
  'FSB01', null, 'the service role cannot check a banned player in'
);
select throws_ok(
  $$ select public.write_paired_round(
       '37000000-0000-4000-8000-0000000000e1', 2,
       '[{"board": 1, "white": "37000000-0000-4000-8000-000000000022", "black": "37000000-0000-4000-8000-000000000021"}]'::jsonb,
       (select jsonb_agg(jsonb_build_array(g.id, g.result, g.white_id, g.black_id))
          from public.games g where g.round_id = '37000000-0000-4000-8000-0000000000a1'),
       '37000000-0000-4000-8000-000000000011') $$,
  'FSB01', 'a banned player cannot be paired', 'nor can pairing put a banned player on a board'
);
select tests.logout();
select is(
  (select count(*)::integer from public.rounds where event_id = '37000000-0000-4000-8000-0000000000e1'),
  1,
  'and that pairing wrote nothing'
);

-- Who reads a ban -----------------------------------------------------------------------------------

select tests.login_as('37000000-0000-4000-8000-000000000021');
select is(tests.bans_seen(), 0, 'the banned player cannot read her ban');
select results_eq(
  $$ select starts_at = now(), ends_at = now() + interval '30 days' from public.my_ban() $$,
  $$ values (true, true) $$,
  'she reads from when and until when through my_ban(), and nothing else'
);
select is(tests.ban_audit_rows_seen(), 0, 'nor its row in the audit log, though it is about her');
select throws_ok($$ select * from public.banned_among(array['37000000-0000-4000-8000-000000000021']::uuid[]) $$, '42501', null, 'nor ask who is banned');

select tests.login_as('37000000-0000-4000-8000-000000000022');
select is(tests.bans_seen(), 0, 'another player cannot read a ban');
select is((select count(*)::integer from public.my_ban()), 0, 'and has no ban of their own');
select is(tests.ban_audit_rows_seen(), 0, 'nor its audit row');
select throws_ok($$ select * from public.banned_among(array['37000000-0000-4000-8000-000000000021']::uuid[]) $$, '42501', null, 'nor ask who is banned');

select tests.login_as('37000000-0000-4000-8000-000000000011');
select is(tests.bans_seen(), 0, 'an organizer cannot read a ban');
select is(tests.ban_audit_rows_seen(), 0, 'nor its audit row');
select ok(
  (select count(*) from public.audit_log where table_name not in ('player_bans', 'player_concerns')) > 0,
  'though an organizer still reads the rest of the audit log'
);
select results_eq(
  $$ select * from public.banned_among(array['37000000-0000-4000-8000-000000000021', '37000000-0000-4000-8000-000000000022']::uuid[]) $$,
  $$ values ('37000000-0000-4000-8000-000000000021'::uuid) $$,
  'an organizer learns which of the people at the door are banned, and only that'
);

select tests.login_as('37000000-0000-4000-8000-000000000002');
select is(tests.bans_seen(), 1, 'another admin reads the ban');
select is(
  (select reason from public.player_bans where player_id = '37000000-0000-4000-8000-000000000021'),
  'Shouted at Quinn after their game, twice.',
  'with its reason'
);
select results_eq(
  $$ select actor_id::text, actor_role::text, action, new_value ->> 'reason' from public.audit_log
      where table_name = 'player_bans' and new_value ->> 'player_id' = '37000000-0000-4000-8000-000000000021' $$,
  $$ values ('37000000-0000-4000-8000-000000000001', 'admin', 'INSERT', 'Shouted at Quinn after their game, twice.') $$,
  'and its row in the audit log: who banned her, and why'
);

select tests.login_anon();
select throws_ok($$ select count(*) from public.player_bans $$, '42501', null, 'an anonymous visitor cannot read bans');
select throws_ok($$ select * from public.my_ban() $$, '42501', null, 'or ask my_ban()');
select tests.logout();

-- Lifting ---------------------------------------------------------------------------------------------

select tests.login_as('37000000-0000-4000-8000-000000000011');
select is(tests.lift(tests.ban_of('37000000-0000-4000-8000-000000000021')), 0, 'an organizer cannot lift a ban');
select tests.login_as('37000000-0000-4000-8000-000000000021');
select is(tests.lift(tests.ban_of('37000000-0000-4000-8000-000000000021')), 0, 'nor can the banned player');
select tests.logout();
select ok(public.ban_in_force('37000000-0000-4000-8000-000000000021'), 'so she is still banned');

select tests.login_as('37000000-0000-4000-8000-000000000002');
select throws_ok(
  $$ update public.player_bans set reason = 'Something else' where player_id = '37000000-0000-4000-8000-000000000021' $$,
  '42501', null, 'an admin cannot rewrite a ban''s reason through the API'
);
select tests.logout();
select throws_ok(
  $$ update public.player_bans set ends_at = now() + interval '60 days' where player_id = '37000000-0000-4000-8000-000000000021' $$,
  'FSB03', 'a ban can only be lifted', 'nor in the SQL editor: lifting is the only change to a ban'
);

-- Nils lifts it, sending a time of his own, which the database replaces with its own.
select tests.login_as('37000000-0000-4000-8000-000000000002');
update public.player_bans set lifted_at = '2000-01-01' where player_id = '37000000-0000-4000-8000-000000000021';
select tests.logout();
select results_eq(
  $$ select lifted_at = now(), lifted_by::text from public.player_bans where player_id = '37000000-0000-4000-8000-000000000021' $$,
  $$ values (true, '37000000-0000-4000-8000-000000000002') $$,
  'an admin lifts the ban, at the database''s time'
);
select ok(not public.ban_in_force('37000000-0000-4000-8000-000000000021'), 'and Pia is no longer banned');
select tests.login_as('37000000-0000-4000-8000-000000000002');
select is(
  (select array_agg(action order by id) from public.audit_log
    where table_name = 'player_bans' and new_value ->> 'player_id' = '37000000-0000-4000-8000-000000000021'),
  array['INSERT', 'UPDATE'],
  'the lift is in the audit log too'
);
select throws_ok(
  $$ update public.player_bans set lifted_at = now() where player_id = '37000000-0000-4000-8000-000000000021' $$,
  'FSB03', 'this ban was lifted already', 'a ban is lifted once'
);
select tests.logout();
select throws_ok(
  $$ update public.player_bans set lifted_at = null where player_id = '37000000-0000-4000-8000-000000000021' $$,
  'FSB03', null, 'and a lift is never taken back'
);

select tests.login_as('37000000-0000-4000-8000-000000000021');
select is((select count(*)::integer from public.my_ban()), 0, 'once lifted, she has no ban');
select lives_ok(
  $$ insert into public.event_signups (event_id, user_id) values ('37000000-0000-4000-8000-0000000000e5', '37000000-0000-4000-8000-000000000021') $$,
  'and can say she''s coming again'
);
select tests.logout();
select is(
  (select count(*)::integer from public.event_signups
    where user_id = '37000000-0000-4000-8000-000000000021' and event_id = '37000000-0000-4000-8000-0000000000e2'),
  0,
  'the sign-ups the ban removed do not come back by themselves'
);

-- A ban ends by itself on its date ---------------------------------------------------------------------

select tests.login_as('37000000-0000-4000-8000-000000000001');
insert into public.player_bans (player_id, reason, ends_at)
values ('37000000-0000-4000-8000-000000000023', 'Left without reporting, again.', now() + interval '1 day');
select tests.logout();
select ok(public.ban_in_force('37000000-0000-4000-8000-000000000023'), 'Rae is banned until tomorrow');
-- A month later, as far as the ban can tell: its dates move back, which nothing else may do.
alter table public.player_bans disable trigger player_bans_before_update;
update public.player_bans set starts_at = now() - interval '31 days', ends_at = now() - interval '1 minute'
 where player_id = '37000000-0000-4000-8000-000000000023';
alter table public.player_bans enable trigger player_bans_before_update;
select ok(not public.ban_in_force('37000000-0000-4000-8000-000000000023'), 'once its date has passed she is not banned, with nothing run');
select tests.login_as('37000000-0000-4000-8000-000000000023');
select is((select count(*)::integer from public.my_ban()), 0, 'my_ban() says so');
select lives_ok(
  $$ insert into public.event_signups (event_id, user_id) values ('37000000-0000-4000-8000-0000000000e5', '37000000-0000-4000-8000-000000000023') $$,
  'and she can sign up again'
);
select tests.login_as('37000000-0000-4000-8000-000000000011');
select is(
  (select count(*)::integer from public.banned_among(array['37000000-0000-4000-8000-000000000023']::uuid[])),
  0,
  'the mark at the door goes with it'
);
select tests.login_as('37000000-0000-4000-8000-000000000001');
select throws_ok(
  $$ update public.player_bans set lifted_at = now() where player_id = '37000000-0000-4000-8000-000000000023' $$,
  'FSB03', 'this ban has ended already', 'a ban that has ended cannot be lifted'
);
select lives_ok(
  $$ insert into public.player_bans (player_id, reason) values ('37000000-0000-4000-8000-000000000023', 'Came back and did it again.') $$,
  'and a new ban can be set, here until lifted'
);
select tests.logout();
select results_eq(
  $$ select count(*)::integer, count(*) filter (where ends_at is null)::integer from public.player_bans where player_id = '37000000-0000-4000-8000-000000000023' $$,
  $$ values (2, 1) $$,
  'the ended ban is kept beside the new one'
);
select tests.login_as('37000000-0000-4000-8000-000000000023');
select results_eq($$ select ends_at from public.my_ban() $$, $$ values (null::timestamptz) $$, 'and my_ban() says until lifted');
select tests.logout();

-- A night called off with someone checked in, and opened again --------------------------------------

select tests.login_as('37000000-0000-4000-8000-000000000001');
insert into public.player_bans (player_id, reason) values ('37000000-0000-4000-8000-000000000026', 'Threatened an organizer.');
select tests.logout();
select is(
  (select count(*)::integer from public.event_checkins where user_id = '37000000-0000-4000-8000-000000000026'),
  1,
  'a check-in on a night that was called off stays, as the record of it'
);
update public.events set status = 'open' where id = '37000000-0000-4000-8000-0000000000e4';
select tests.login_as('37000000-0000-4000-8000-000000000011');
select results_eq(
  $$ select * from public.banned_among(array(select user_id from public.event_checkins where event_id = '37000000-0000-4000-8000-0000000000e4')) $$,
  $$ values ('37000000-0000-4000-8000-000000000026'::uuid) $$,
  'opened again, the night has a banned player at the door, and the organizer is told'
);
select throws_ok(
  $$ with r as (insert into public.rounds (event_id, number, status) values ('37000000-0000-4000-8000-0000000000e4', 1, 'in_progress') returning id)
     insert into public.games (round_id, board, white_id, black_id)
     select r.id, 1, '37000000-0000-4000-8000-000000000026', '37000000-0000-4000-8000-000000000022' from r $$,
  'FSB01', null, 'and still cannot pair them'
);
select tests.logout();

-- A ban written in the SQL editor -------------------------------------------------------------------

select throws_ok(
  $$ insert into public.player_bans (player_id, reason) values ('37000000-0000-4000-8000-000000000024', 'No admin named') $$,
  '42501', 'only an admin can ban a player', 'a ban in the SQL editor has to name the admin it is for'
);
select throws_ok(
  $$ insert into public.player_bans (player_id, reason, banned_by) values ('37000000-0000-4000-8000-000000000024', 'Wrong one', '37000000-0000-4000-8000-000000000011') $$,
  '42501', 'only an admin can ban a player', 'and an organizer will not do'
);
insert into public.player_bans (player_id, reason, banned_by)
values ('37000000-0000-4000-8000-000000000024', 'Asked by Nils by phone.', '37000000-0000-4000-8000-000000000002');
select results_eq(
  $$ select actor_id::text, actor_role::text, action from public.audit_log
      where table_name = 'player_bans' and new_value ->> 'player_id' = '37000000-0000-4000-8000-000000000024' $$,
  $$ values ('37000000-0000-4000-8000-000000000002', 'admin', 'INSERT') $$,
  'it is audited in the name of the admin it names'
);
update public.player_bans set lifted_by = '37000000-0000-4000-8000-000000000001', lifted_at = now()
 where player_id = '37000000-0000-4000-8000-000000000024';
select is(
  (select array_agg(actor_id::text order by id) from public.audit_log
    where table_name = 'player_bans' and new_value ->> 'player_id' = '37000000-0000-4000-8000-000000000024'),
  array['37000000-0000-4000-8000-000000000002', '37000000-0000-4000-8000-000000000001'],
  'and so is a lift there, in the name of the admin who lifted it'
);

-- Concerns ---------------------------------------------------------------------------------------------

select tests.login_as('37000000-0000-4000-8000-000000000022');
select throws_ok(
  $$ insert into public.player_concerns (player_id, note) values ('37000000-0000-4000-8000-000000000021', 'She was rude') $$,
  '42501', null, 'a player cannot flag a concern'
);
select tests.login_as('37000000-0000-4000-8000-000000000011');
select throws_ok(
  $$ insert into public.player_concerns (player_id, note) values ('37000000-0000-4000-8000-000000000022', ' ') $$,
  '22023', 'a concern needs a note', 'a concern needs a note'
);
select throws_ok(
  format($$ insert into public.player_concerns (player_id, note) values ('37000000-0000-4000-8000-000000000022', %L) $$, repeat('x', 501)),
  '22023', 'a note is 500 characters at most', 'and a short one'
);
select throws_ok(
  $$ insert into public.player_concerns (player_id, note, raised_by) values ('37000000-0000-4000-8000-000000000022', 'From Mira', '37000000-0000-4000-8000-000000000001') $$,
  '42501', null, 'an organizer cannot flag one in someone else''s name'
);
select lives_ok(
  $$ insert into public.player_concerns (player_id, note) values ('37000000-0000-4000-8000-000000000022', 'Kept talking through the game next to his, after we asked him to stop.') $$,
  'an organizer flags a concern about a player'
);
select is(tests.concerns_seen(), 0, 'and cannot read it back: it is for the admins');
select is(tests.ban_audit_rows_seen(), 0, 'nor its row in the audit log');
select throws_ok(
  $$ update public.player_concerns set note = 'Changed' where player_id = '37000000-0000-4000-8000-000000000022' $$,
  '42501', null, 'nor change it'
);
select throws_ok(
  $$ delete from public.player_concerns where player_id = '37000000-0000-4000-8000-000000000022' $$,
  '42501', null, 'nor delete it'
);
select tests.login_as('37000000-0000-4000-8000-000000000022');
select is(tests.concerns_seen(), 0, 'the player it is about cannot read it');
select tests.login_as('37000000-0000-4000-8000-000000000001');
select results_eq(
  $$ select raised_by::text, note, raised_at = now() from public.player_concerns where player_id = '37000000-0000-4000-8000-000000000022' $$,
  $$ values ('37000000-0000-4000-8000-000000000011', 'Kept talking through the game next to his, after we asked him to stop.', true) $$,
  'an admin reads it, with who flagged it and when'
);
select results_eq(
  $$ select actor_id::text, actor_role::text, action from public.audit_log
      where table_name = 'player_concerns' and new_value ->> 'player_id' = '37000000-0000-4000-8000-000000000022' $$,
  $$ values ('37000000-0000-4000-8000-000000000011', 'organizer', 'INSERT') $$,
  'and the flag is in the audit log, which only admins read'
);
select throws_ok(
  $$ delete from public.player_concerns where player_id = '37000000-0000-4000-8000-000000000022' $$,
  '42501', null, 'an admin cannot delete one through the API either'
);
select lives_ok(
  $$ insert into public.player_concerns (player_id, note) values ('37000000-0000-4000-8000-000000000011', 'An admin can flag one too.') $$,
  'an admin can flag a concern, about an organizer too'
);
select tests.login_anon();
select throws_ok($$ select count(*) from public.player_concerns $$, '42501', null, 'an anonymous visitor cannot read concerns');
select tests.logout();

-- How long they are kept --------------------------------------------------------------------------------

-- Rae's first ban ended a minute ago; make it a year and a day, and the concern about Quinn as old.
alter table public.player_bans disable trigger player_bans_before_update;
update public.player_bans set starts_at = now() - interval '400 days', ends_at = now() - interval '366 days'
 where player_id = '37000000-0000-4000-8000-000000000023' and ends_at is not null;
alter table public.player_bans enable trigger player_bans_before_update;
update public.player_concerns set raised_at = now() - interval '366 days' where player_id = '37000000-0000-4000-8000-000000000022';
select tests.login_service_role();
select lives_ok($$ select public.forget_old_bans_and_concerns() $$, 'the daily job runs');
select tests.logout();
select is(
  (select count(*)::integer from public.player_bans where player_id = '37000000-0000-4000-8000-000000000023'),
  1,
  'a ban that ended over a year ago is gone, and the one in force stays'
);
select is(
  (select count(*)::integer from public.player_bans where player_id = '37000000-0000-4000-8000-000000000021'),
  1,
  'a ban lifted today stays'
);
select is(
  (select count(*)::integer from public.player_concerns where player_id = '37000000-0000-4000-8000-000000000022'),
  0,
  'a concern written over a year ago is gone'
);
select is(
  (select count(*)::integer from public.player_concerns where player_id = '37000000-0000-4000-8000-000000000011'),
  1,
  'and a new one stays'
);
select results_eq(
  $$ select count(*)::integer, count(*) filter (where new_value ? 'reason' or old_value ? 'reason')::integer from public.audit_log
      where table_name = 'player_bans' and new_value ->> 'player_id' = '37000000-0000-4000-8000-000000000023' $$,
  $$ values (2, 1) $$,
  'the audit log keeps that the old ban happened, without its reason; the ban in force keeps its reason'
);
select results_eq(
  $$ select count(*)::integer, count(*) filter (where new_value ? 'note')::integer from public.audit_log
      where table_name = 'player_concerns' and new_value ->> 'player_id' = '37000000-0000-4000-8000-000000000022' $$,
  $$ values (1, 0) $$,
  'and that the concern was flagged, without its note'
);

-- Removing a banned player's account ---------------------------------------------------

select tests.login_as('37000000-0000-4000-8000-000000000001');
insert into public.player_bans (player_id, reason) values ('37000000-0000-4000-8000-000000000025', 'Took photos of people without asking.');
select tests.login_as('37000000-0000-4000-8000-000000000011');
insert into public.player_concerns (player_id, note) values ('37000000-0000-4000-8000-000000000025', 'Was asked twice to put the phone away.');
select tests.login_as('37000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ select public.remove_player('37000000-0000-4000-8000-000000000025', 'Tam') $$,
  'an admin removes a banned player''s account on request'
);
select tests.logout();
select is(
  (select count(*)::integer from public.player_bans b where not exists (select 1 from public.profiles p where p.id = b.player_id)),
  0,
  'no ban is left without its player'
);
select is(
  (select count(*)::integer from public.audit_log
    where table_name in ('player_bans', 'player_concerns')
      and (coalesce(new_value, old_value) ->> 'reason' like 'Took photos%' or coalesce(new_value, old_value) ->> 'note' like 'Was asked twice%')),
  0,
  'the reason and the note left the audit log with them'
);
select is(
  (select count(*)::integer from public.audit_log
    where table_name in ('player_bans', 'player_concerns') and strpos(coalesce(new_value, old_value)::text, '37000000-0000-4000-8000-000000000025') > 0),
  0,
  'and no audit row names the removed player'
);
select ok(
  (select count(*) from public.audit_log a join public.profiles p on p.id = (a.new_value ->> 'player_id')::uuid
    where a.table_name = 'player_bans' and p.removed_at is not null) >= 1,
  'the audit log keeps that the ban happened, under the placeholder'
);
select tests.login_as('37000000-0000-4000-8000-000000000001');
select throws_ok(
  $$ insert into public.player_bans (player_id, reason)
     select (a.new_value ->> 'player_id')::uuid, 'Again' from public.audit_log a
      where a.table_name = 'player_bans' and a.action = 'INSERT'
        and (a.new_value ->> 'player_id')::uuid in (select id from public.profiles where removed_at is not null) limit 1 $$,
  'FSB02', 'a former player cannot be banned', 'a removed player''s placeholder cannot be banned'
);
select tests.logout();

-- A ban takes the requested byes still to come with it ------------------------------------

-- A night of three rounds. Vic has asked to sit out round 2, which is not paired yet. Wes asked to
-- sit out round 1, and round 1 is on the boards: his half point is a game now. Xan plays Vic.
select tests.create_user('37000000-0000-4000-8000-000000000027', 'Vic');
select tests.create_user('37000000-0000-4000-8000-000000000028', 'Wes');
select tests.create_user('37000000-0000-4000-8000-000000000029', 'Xan');
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now(), confirmed_at = now()
 where id in ('37000000-0000-4000-8000-000000000027', '37000000-0000-4000-8000-000000000028', '37000000-0000-4000-8000-000000000029');
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  ('37000000-0000-4000-8000-0000000000e6', 'Byes night', 'swiss', 'open', now() - interval '30 minutes', now() - interval '1 hour', now() + interval '1 hour', '{"rounds": 3}');
insert into public.event_checkins (event_id, user_id) values
  ('37000000-0000-4000-8000-0000000000e6', '37000000-0000-4000-8000-000000000027'),
  ('37000000-0000-4000-8000-0000000000e6', '37000000-0000-4000-8000-000000000028'),
  ('37000000-0000-4000-8000-0000000000e6', '37000000-0000-4000-8000-000000000029');
insert into public.bye_requests (event_id, user_id, round) values
  ('37000000-0000-4000-8000-0000000000e6', '37000000-0000-4000-8000-000000000027', 2),
  ('37000000-0000-4000-8000-0000000000e6', '37000000-0000-4000-8000-000000000028', 1);
-- Vic also has a place in the night's section, which a ban takes too.
insert into public.event_sections (id, event_id, number) values
  ('37000000-0000-4000-8000-0000000005e6', '37000000-0000-4000-8000-0000000000e6', 1);
insert into public.event_section_members (event_id, section_id, user_id) values
  ('37000000-0000-4000-8000-0000000000e6', '37000000-0000-4000-8000-0000000005e6', '37000000-0000-4000-8000-000000000027');
select public.write_paired_round('37000000-0000-4000-8000-0000000000e6', 1,
  jsonb_build_array(
    jsonb_build_object('board', 1, 'white', '37000000-0000-4000-8000-000000000029', 'black', '37000000-0000-4000-8000-000000000027'),
    jsonb_build_object('board', 2, 'white', '37000000-0000-4000-8000-000000000028', 'black', null, 'requested', true)),
  '[]'::jsonb, '37000000-0000-4000-8000-000000000011');
select tests.login_as('37000000-0000-4000-8000-000000000001');
insert into public.player_bans (player_id, reason) values ('37000000-0000-4000-8000-000000000027', 'Shouted at the board.');
insert into public.player_bans (player_id, reason) values ('37000000-0000-4000-8000-000000000028', 'Shouted back.');
select tests.logout();
select is(
  (select count(*)::integer from public.bye_requests
    where event_id = '37000000-0000-4000-8000-0000000000e6' and user_id = '37000000-0000-4000-8000-000000000027'),
  0,
  'a ban takes the player''s requested bye for a round not yet paired with it'
);
select is(
  (select count(*)::integer from public.games g join public.rounds r on r.id = g.round_id
    where r.event_id = '37000000-0000-4000-8000-0000000000e6' and g.white_id = '37000000-0000-4000-8000-000000000028'
      and g.black_id is null and g.result = '1/2-1/2' and g.result_status = 'final'),
  1,
  'and a round already sat out by request stands: it is a game'
);
select is(
  (select count(*)::integer from public.event_section_members
    where event_id = '37000000-0000-4000-8000-0000000000e6' and user_id = '37000000-0000-4000-8000-000000000027'),
  0,
  'and their place in the night''s section'
);

-- What the ban cleared is not in the audit log in the admin's name:
-- neither an organizer nor the player can learn from it who set the ban.
select tests.login_as('37000000-0000-4000-8000-000000000011');
select is(
  (select count(*)::integer from public.audit_log
    where actor_id = '37000000-0000-4000-8000-000000000001'
      and '37000000-0000-4000-8000-000000000027' in (coalesce(old_value ->> 'user_id', ''), coalesce(new_value ->> 'user_id', ''),
                                                     coalesce(old_value ->> 'player_id', ''), coalesce(new_value ->> 'player_id', ''))),
  0,
  'an organizer reads no audit row about the banned player''s bye or seat naming the admin who banned him'
);
select tests.login_as('37000000-0000-4000-8000-000000000027');
select is(
  (select count(*)::integer from public.audit_log where actor_id = '37000000-0000-4000-8000-000000000001'),
  0,
  'nor does the banned player, about his own bye request or seat'
);
select tests.login_as('37000000-0000-4000-8000-000000000001');
select is(
  (select count(*)::integer from public.audit_log
    where table_name = 'player_bans' and action = 'INSERT' and actor_id = '37000000-0000-4000-8000-000000000001'
      and new_value ->> 'player_id' = '37000000-0000-4000-8000-000000000027'),
  1,
  'while the ban itself is still in the log in the admin''s name, for admins'
);
select tests.logout();

-- Outside a ban, an organizer's change to a bye request is still audited.
select tests.login_as('37000000-0000-4000-8000-000000000011');
select public.request_bye('37000000-0000-4000-8000-0000000000e6', 2, '37000000-0000-4000-8000-000000000029');
select is(
  (select count(*)::integer from public.audit_log
    where table_name = 'bye_requests' and action = 'INSERT' and actor_id = '37000000-0000-4000-8000-000000000011'
      and new_value ->> 'user_id' = '37000000-0000-4000-8000-000000000029'),
  1,
  'an organizer asking a bye for a player is audited as before'
);
select tests.logout();
select tests.login_as('37000000-0000-4000-8000-000000000011');
select throws_ok(
  $$ select public.request_bye('37000000-0000-4000-8000-0000000000e6', 2, '37000000-0000-4000-8000-000000000027') $$,
  'FSC08', null,
  'nor can an organizer ask a bye for them while they are banned: they are not checked in, and cannot be'
);
select tests.logout();

select * from finish();
rollback;
