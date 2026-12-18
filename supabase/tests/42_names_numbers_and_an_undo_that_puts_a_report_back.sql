-- What this file tests.
--   Two names that read as one are one name: a member cannot take a name that only looks like
--   another member's, by its spaces or by a character that draws nothing, and a name is saved
--   with its white space tidied. A season's name is told apart by the same key.
--
-- It does not assume empty tables: its people, seasons and nights have ids and names of their own,
-- and every count is of its own rows.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- Test helpers, rolled back with the test.

-- Ids for this file's rows: tests.id('7') is 42000000-0000-4000-8000-000000000007.
create or replace function tests.id(p_tail text)
returns uuid language sql immutable as $$
  select ('42000000-0000-4000-8000-' || lpad(p_tail, 12, '0'))::uuid;
$$;
grant execute on function tests.id(text) to anon, authenticated, service_role;

-- ========================================================================= Names that read as one

-- The key ------------------------------------------------------------------------------------------------

select ok(
  (select p.provolatile = 'i' and p.prosecdef = false from pg_proc p where p.oid = 'public.name_key(text)'::regprocedure),
  'name_key() is immutable and runs as its caller'
);
select ok(
  has_function_privilege('authenticated', 'public.name_key(text)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.name_key(text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.name_key(text)', 'EXECUTE'),
  'signed-in members can run it, as a season''s rule runs as whoever saves the season; an anonymous visitor cannot'
);

-- The same cases as nameKey() in apps/web/src/profile/profile.test.ts: the app and the database tell
-- two names apart alike.
select results_eq(
  $$ select public.name_key(t) from (values
       (1, 'Priya Raman'),
       (2, ' Priya Raman '),
       (3, 'Priya   Raman'),
       (4, U&'\0009PRIYA\000ARAMAN\2003'),
       (5, U&'Priya\00A0\202FRaman'),
       (6, U&'Pri\200Bya\200D Raman\FEFF'),
       (7, U&'\202EPriya Raman\202C'),
       (8, U&'Priya\3164Raman'),
       (9, U&'Priya\2800\115FRaman'),
       (10, U&'Priya \200B Raman'),
       (11, U&'Rene\0301e'),
       (12, U&'REN\00C9E'),
       (13, U&'Nasr\200Cin'),
       (14, U&'Zo\00EB')
     ) v(n, t) order by n $$,
  $$ values ('priya raman'), ('priya raman'), ('priya raman'), ('priya raman'), ('priya raman'), ('priya raman'),
            ('priya raman'), ('priya raman'), ('priya raman'), ('priya raman'), (U&'ren\00E9e'), (U&'ren\00E9e'),
            ('nasrin'), (U&'zo\00EB') $$,
  'capitals, white space, the blank letters and what takes no room do not tell two names apart, and an accent is one however it was typed'
);
select isnt(public.name_key(U&'Priy\0430 Raman'), public.name_key('Priya Raman'),
  'a letter of another alphabet that looks like a Latin one still does (left out on purpose)');

-- Every code point has_visible_text() could reach: the whole first plane, and the blocks of the other
-- planes its list takes from. Between two letters, one that draws nothing is a space or nothing, and
-- one that draws something stays. The app's test counts the same.
create temporary table name_key_sweep on commit drop as
select c, not public.has_visible_text(chr(c)) as draws_nothing, public.name_key('a' || chr(c) || 'b') as key
  from (select generate_series(1, 65535) union all select generate_series(113808, 113839)
        union all select generate_series(119136, 119183) union all select generate_series(917488, 918031)) s(c)
 where c not between 55296 and 57343;
select is(
  (select count(*) from name_key_sweep where draws_nothing <> (key in ('ab', 'a b'))),
  0::bigint,
  'every character has_visible_text() calls nothing is a space or nothing in the key, and no other character is'
);
select results_eq(
  $$ select to_hex(c) from name_key_sweep where key = 'a b' order by c $$,
  $$ values ('9'), ('a'), ('b'), ('c'), ('d'), ('20'), ('85'), ('a0'), ('115f'), ('1160'), ('1680'), ('2000'), ('2001'),
            ('2002'), ('2003'), ('2004'), ('2005'), ('2006'), ('2007'), ('2008'), ('2009'), ('200a'), ('2028'), ('2029'),
            ('202f'), ('205f'), ('2800'), ('3000'), ('3164'), ('ffa0') $$,
  'the 30 that take up room are white space and the blank letters'
);
select is((select count(*) from name_key_sweep where key = 'ab'), 494::bigint, 'and 494 take none');

-- The people ----------------------------------------------------------------------------------------------

select tests.create_user(tests.id('1'), 'Priya Fortytwo', 'organizer');
select tests.create_user(tests.id('2'), 'Sofia Fortytwo');
select tests.create_user(tests.id('3'), 'Ana Fortytwo');
select tests.create_user(tests.id('4'), 'Gus Fortytwo');
-- Members: saved, and agreed to the rules and terms. The fourth is an account nobody has saved.
update public.profiles set confirmed_at = now(), terms_version = public.terms_version(), terms_agreed_at = now()
 where id in (tests.id('1'), tests.id('2'), tests.id('3'));

-- What a security review tried, as a member renaming herself ---------------------------------------------

select tests.login_as(tests.id('2'));
select throws_ok(format('update public.profiles set display_name = %L where id = %L', t, tests.id('2')),
  '23505', 'Someone else here already goes by that name.', 'a member cannot take an organizer''s name as ' || label)
  from (values
    (1, 'Priya Fortytwo ', 'a space after it'),
    (2, 'Priya  Fortytwo', 'two spaces'),
    (3, U&'Priya\00A0Fortytwo', 'a no-break space'),
    (4, U&'Priya\200B Fortytwo', 'a zero-width space beside the space'),
    (5, U&'Pri\200Bya Fortytwo', 'a zero-width space inside a word'),
    (6, U&'Priya\3164Fortytwo', 'a Hangul filler for the space'),
    (7, U&'\202APriya Fortytwo\202C', 'direction marks around it'),
    (8, U&'PRIYA FORTYTWO\FE0F', 'capitals and a variation selector')
  ) v(n, t, label) order by n;
select is((select display_name from public.profiles where id = tests.id('2')), 'Sofia Fortytwo', 'and her name is as it was');
select lives_ok(format('update public.profiles set display_name = %L where id = %L', U&'Priy\0430 Fortytwo', tests.id('2')),
  'a Cyrillic letter for a Latin one is not caught, on purpose');
select lives_ok(format('update public.profiles set display_name = %L where id = %L', 'Sofia Fortytwo', tests.id('2')),
  'and she takes her own name back');

-- How a name is kept: white space tidied, whoever saves it -------------------------------------------------

select lives_ok(format('update public.profiles set display_name = %L where id = %L', U&'  Sofia\00A0\2003Fortytwo\3000 ', tests.id('2')),
  'a member saves her name with white space around and between its words');
select is((select display_name from public.profiles where id = tests.id('2')), 'Sofia Fortytwo',
  'and it is kept with one space between the words and none at either end');
select lives_ok(format('update public.profiles set display_name = %L where id = %L', U&'Nasr\200Cin Fortytwo', tests.id('2')),
  'a name with a zero-width non-joiner in it is a name');
select is((select display_name from public.profiles where id = tests.id('2')), U&'Nasr\200Cin Fortytwo',
  'and keeps it: only white space is tidied');
select lives_ok(format('update public.profiles set display_name = %L where id = %L', 'Sofia Fortytwo', tests.id('2')),
  'back to her own');
select tests.logout();
select tests.login_service_role();
update public.profiles set display_name = U&'Ana\0009\0009Fortytwo ' where id = tests.id('3');
select tests.logout();
select is((select display_name from public.profiles where id = tests.id('3')), 'Ana Fortytwo',
  'the service role''s save is tidied too');
-- A sign-in brings a name with white space in it: the account is made, and the name kept tidy.
select tests.create_user(tests.id('5'), U&' Ola\00A0\00A0Fortytwo ');
select is((select display_name from public.profiles where id = tests.id('5')), 'Ola Fortytwo',
  'a new account''s name is kept tidy as well');

-- An organizer renaming someone, a member or an account nobody has saved ----------------------------------

select tests.login_as(tests.id('1'));
select throws_ok(format('update public.profiles set display_name = %L where id = %L', U&'Sofia \200BFortytwo', tests.id('3')),
  '23505', null, 'an organizer cannot rename a member onto a name that only looks like another member''s');
select throws_ok(format('update public.profiles set display_name = %L where id = %L', U&'sofia\00A0fortytwo', tests.id('4')),
  '23505', null, 'nor an account nobody has saved');
select lives_ok(format('update public.profiles set display_name = %L where id = %L', 'Sofia K Fortytwo', tests.id('3')),
  'a name of its own is taken');
select tests.logout();

-- A pair already in the database, as production may hold: not asked again ---------------------------------

alter table public.profiles disable trigger profiles_name_is_kept_tidy;
alter table public.profiles disable trigger profiles_one_member_to_a_name;
update public.profiles set display_name = U&'Sofia\200B Fortytwo ' where id = tests.id('3');
alter table public.profiles enable trigger profiles_one_member_to_a_name;
alter table public.profiles enable trigger profiles_name_is_kept_tidy;
select tests.login_as(tests.id('3'));
select lives_ok(format('update public.profiles set display_name = %L, external_rating = 1500, external_rating_source = %L where id = %L',
    U&'Sofia\200B Fortytwo', 'uscf', tests.id('3')),
  'a member whose name already read as another''s still saves her profile');
select tests.login_as(tests.id('1'));
select lives_ok(format('update public.profiles set display_name = %L where id = %L', 'Ana Fortytwo', tests.id('3')),
  'and an organizer renames her');
select tests.logout();

-- The lock, and who runs the trigger functions --------------------------------------------------------------

select ok(
  (select prosrc ~ 'pg_advisory_xact_lock\(1718838116, hashtext\(public\.name_key\(new\.display_name\)\)\)' from pg_proc
    where oid = 'public.profiles_one_member_to_a_name()'::regprocedure),
  'two saves of one name at once wait on the lock of the name''s key, so two look-alikes saved together wait too'
);
select ok(
  not has_function_privilege('authenticated', 'public.profiles_name_is_kept_tidy()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.profiles_name_is_kept_tidy()', 'EXECUTE'),
  'nobody runs the tidying trigger''s function through the API'
);

-- A season's name, by the same key ------------------------------------------------------------------------

insert into public.seasons (id, name, starts_on, ends_on) values (tests.id('5a'), 'Fortytwo autumn', current_date, current_date + 30);
select tests.login_as(tests.id('1'));
select throws_ok(format('insert into public.seasons (name, starts_on, ends_on) values (%L, current_date, current_date)', t),
  'FSN01', 'There is already a season called Fortytwo autumn. Give this one a name of its own.',
  'a season cannot take another''s name with ' || label)
  from (values (1, U&'Fortytwo\00A0autumn', 'a no-break space'), (2, U&'Fortytwo autu\200Bmn', 'a zero-width space'),
               (3, '  FORTYTWO   AUTUMN ', 'capitals and spaces, as before')) v(n, t, label) order by n;
select lives_ok($$ insert into public.seasons (id, name, starts_on, ends_on) values (tests.id('5b'), 'Fortytwo winter', current_date, current_date) $$,
  'a season of its own name is made');
select tests.logout();

-- ============================================================== The exact numbers behind a rating

-- Hana hides her rating and beat Odo; Odo then drew with Eli. Pia organizes; Max is an admin.
select tests.create_user(tests.id('11'), 'Hana Fortytwo');
select tests.create_user(tests.id('12'), 'Odo Fortytwo');
select tests.create_user(tests.id('13'), 'Eli Fortytwo');
select tests.create_user(tests.id('14'), 'Pia Fortytwo', 'organizer');
select tests.create_user(tests.id('15'), 'Max Fortytwo', 'admin');
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now()
 where id in (tests.id('11'), tests.id('12'), tests.id('13'), tests.id('14'), tests.id('15'));
select tests.login_as(tests.id('11'));
update public.profiles set rating_hidden = true where id = tests.id('11');
select tests.logout();
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings) values
  (tests.id('e10'), 'Fortytwo rated night', 'swiss', 'closed', now() - interval '1 day', now() - interval '1 day 1 hour',
   now() - interval '1 day', '{"rounds": 2}');
insert into public.rounds (id, event_id, number, status) values
  (tests.id('a10'), tests.id('e10'), 1, 'complete'), (tests.id('a11'), tests.id('e10'), 2, 'complete');
insert into public.games (id, round_id, board, white_id, black_id, result, result_status) values
  (tests.id('b10'), tests.id('a10'), 1, tests.id('11'), tests.id('12'), '1-0', 'final'),
  (tests.id('b11'), tests.id('a11'), 1, tests.id('12'), tests.id('13'), '1/2-1/2', 'final');

-- What each of them should read through the two functions, written down by the owner first.
create table tests.exact_now as
  select user_id, rating_exact, deviation, volatility, initial_deviation from public.ratings
   where user_id in (tests.id('11'), tests.id('12'), tests.id('13'));
create table tests.exact_lines as
  select user_id, id, game_id, deviation_before, deviation_after, rating_exact_after, volatility_after from public.rating_history
   where user_id in (tests.id('11'), tests.id('12'), tests.id('13'));
grant select on tests.exact_now, tests.exact_lines to authenticated;
select is((select count(*)::integer from tests.exact_lines), 4, 'the night wrote a line for Hana, two for Odo and one for Eli');

-- The grants ------------------------------------------------------------------------------------------------

select is(
  (select array_agg(column_name::text order by column_name) from information_schema.column_privileges
    where table_schema = 'public' and table_name = 'rating_history' and grantee = 'authenticated' and privilege_type = 'SELECT'),
  array['created_at', 'game_id', 'games_played_after', 'id', 'rating_after', 'rating_before', 'user_id'],
  'signed-in members read the whole numbers of rating_history, and none of its doubles'
);
select is(
  (select array_agg(column_name::text order by column_name) from information_schema.column_privileges
    where table_schema = 'public' and table_name = 'ratings' and grantee = 'authenticated' and privilege_type = 'SELECT'),
  array['established_at', 'games_played', 'initial_rating', 'last_rated_at', 'rating', 'updated_at', 'user_id'],
  'and of ratings'
);
select ok(
  not has_table_privilege('authenticated', 'public.rating_history', 'SELECT')
  and not has_table_privilege('authenticated', 'public.ratings', 'SELECT')
  and not has_table_privilege('anon', 'public.rating_history', 'SELECT')
  and not has_table_privilege('anon', 'public.ratings', 'SELECT'),
  'no API role reads either table whole'
);
select ok(
  (select bool_and(p.prosecdef and p.proconfig = array['search_path=""'] and p.provolatile = 's') from pg_proc p
    where p.oid in ('public.exact_rating(uuid)'::regprocedure, 'public.exact_rating_history(uuid)'::regprocedure))
  and not has_function_privilege('anon', 'public.exact_rating(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.exact_rating_history(uuid)', 'EXECUTE'),
  'the two functions run as their owner with no search path, and an anonymous visitor cannot call them'
);

-- Another player: Eli, reading Odo, Hana's opponent ---------------------------------------------------------

select tests.login_as(tests.id('13'));
select throws_ok(
  format('select rating_exact_after, deviation_after, volatility_after from public.rating_history where user_id = %L and game_id = %L',
    tests.id('12'), tests.id('b10')),
  '42501', null, 'the request a security review made, an opponent''s exact numbers after a game with a hidden player, is refused');
select throws_ok(format('select %I from public.rating_history where user_id = %L', col, tests.id('12')),
  '42501', null, 'so is the opponent''s ' || col || ' on its own')
  from unnest(array['deviation_before', 'deviation_after', 'rating_exact_after', 'volatility_after']) col;
select throws_ok(format('select %I from public.ratings where user_id = %L', col, tests.id('12')),
  '42501', null, 'and the ' || col || ' of the opponent''s rating now')
  from unnest(array['rating_exact', 'deviation', 'volatility', 'initial_deviation']) col;
select throws_ok($$ select * from public.rating_history $$, '42501', null, 'and every column of rating_history at once');
select throws_ok($$ select * from public.ratings $$, '42501', null, 'and of ratings');
select is_empty(format('select * from public.exact_rating(%L)', tests.id('12')), 'exact_rating() gives another player no row');
select is_empty(format('select * from public.exact_rating_history(%L)', tests.id('12')), 'nor does exact_rating_history()');
select is_empty(format('select * from public.exact_rating(%L)', tests.id('11')), 'nor for the hidden player herself');
-- What every member reads as before: the opponent's club rating and his rating before and after.
select is(
  (select count(*)::integer from public.rating_history
    where user_id = tests.id('12') and game_id = tests.id('b10') and rating_after < rating_before and games_played_after = 1),
  1, 'Eli still reads Odo''s whole numbers before and after the game he lost'
);
select is((select count(*)::integer from public.ratings where user_id = tests.id('12') and rating > 0), 1,
  'and his club rating');
select is((select count(*)::integer from public.rating_history where user_id = tests.id('11')), 0,
  'and none of Hana''s lines, as before');

-- The player's own, through the functions -----------------------------------------------------------------

select results_eq(
  format('select rating_exact, deviation, volatility, initial_deviation from public.exact_rating(%L)', tests.id('13')),
  format('select rating_exact, deviation, volatility, initial_deviation from tests.exact_now where user_id = %L', tests.id('13')),
  'Eli reads his own rating in full through exact_rating()'
);
select results_eq(
  format('select id, game_id, deviation_before, deviation_after, rating_exact_after, volatility_after from public.exact_rating_history(%L)', tests.id('13')),
  format('select id, game_id, deviation_before, deviation_after, rating_exact_after, volatility_after from tests.exact_lines where user_id = %L order by id', tests.id('13')),
  'and each line of his history in full through exact_rating_history()'
);
select throws_ok(format('select deviation from public.ratings where user_id = %L', tests.id('13')), '42501', null,
  'not by naming the column: the grant is every signed-in member''s alike, so his own go through the functions');
select tests.login_as(tests.id('11'));
select results_eq(
  format('select rating_exact, deviation, volatility, initial_deviation from public.exact_rating(%L)', tests.id('11')),
  format('select rating_exact, deviation, volatility, initial_deviation from tests.exact_now where user_id = %L', tests.id('11')),
  'Hana, hidden, reads her own in full'
);

-- Staff -----------------------------------------------------------------------------------------------------

select tests.login_as(tests.id('14'));
select results_eq(
  format('select rating_exact, deviation, volatility, initial_deviation from public.exact_rating(%L)', tests.id('11')),
  format('select rating_exact, deviation, volatility, initial_deviation from tests.exact_now where user_id = %L', tests.id('11')),
  'an organizer reads a hidden rating in full, as staff read every rating'
);
select results_eq(
  format('select id, game_id, deviation_before, deviation_after, rating_exact_after, volatility_after from public.exact_rating_history(%L)', tests.id('12')),
  format('select id, game_id, deviation_before, deviation_after, rating_exact_after, volatility_after from tests.exact_lines where user_id = %L order by id', tests.id('12')),
  'and any player''s history in full'
);
select tests.login_as(tests.id('15'));
select results_eq(
  format('select id, game_id, deviation_before, deviation_after, rating_exact_after, volatility_after from public.exact_rating_history(%L)', tests.id('11')),
  format('select id, game_id, deviation_before, deviation_after, rating_exact_after, volatility_after from tests.exact_lines where user_id = %L order by id', tests.id('11')),
  'so does an admin'
);
select tests.login_anon();
select throws_ok(format('select * from public.exact_rating(%L)', tests.id('12')), '42501', null, 'an anonymous visitor cannot ask');
select tests.logout();

-- =========================================================================== Undo puts a report back

-- Ada and Ben play one game on each of seven open nights; Ola and Oz organize. On each, Ada reports,
-- and Ola taps a result on the row, as the organizer's night page does.
select tests.create_user(tests.id('21'), 'Ada Fortytwo');
select tests.create_user(tests.id('22'), 'Ben Fortytwo');
select tests.create_user(tests.id('23'), 'Ola Fortytwo', 'organizer');
select tests.create_user(tests.id('24'), 'Oz Fortytwo', 'organizer');
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings)
select tests.id('e2' || n), 'Fortytwo night ' || n, 'swiss', 'open', now() - interval '1 hour', now() - interval '2 hours', now() + interval '1 hour', '{"rounds": 3}'
  from generate_series(0, 6) n;
insert into public.rounds (id, event_id, number, status)
select tests.id('a2' || n), tests.id('e2' || n), 1, 'in_progress' from generate_series(0, 6) n;
insert into public.games (id, round_id, board, white_id, black_id)
select tests.id('b2' || n), tests.id('a2' || n), 1, tests.id('21'), tests.id('22') from generate_series(0, 6) n;

-- Ada reports a win on every night but the sixth, where nobody reports. A report is final the moment
-- it is made.
select tests.login_as(tests.id('21'));
insert into public.result_submissions (game_id, submitted_by, result)
select tests.id('b2' || n), tests.id('21'), '1-0' from generate_series(0, 6) n where n <> 5;
-- Ben disputes it on the second.
select tests.login_as(tests.id('22'));
insert into public.result_flags (game_id, flagged_by, reason) values (tests.id('b21'), tests.id('22'), 'I won that game.');
select tests.logout();

-- What each report was, before Ola's tap.
create table tests.reported as
  select s.game_id, s.id as report_id, s.result, s.created_at
    from public.result_submissions s
   where s.superseded_at is null and s.game_id in (select tests.id('b2' || n) from generate_series(0, 6) n);
select results_eq(
  $$ select g.result_status::text, g.finalized_by = tests.id('21'),
            exists (select 1 from public.result_flags f where f.game_id = g.id and f.superseded_at is null)
       from public.games g where g.id in (tests.id('b20'), tests.id('b21')) order by g.id $$,
  $$ values ('final', true, false), ('final', true, true) $$,
  'Undo: Ada''s report is final on the first night, made final by her, and Ben disputes it on the second'
);

-- Ola's tap: a result of her own on each row.
select tests.login_as(tests.id('23'));
update public.games set result = case when id = tests.id('b21') then '1/2-1/2'::public.game_result else '0-1'::public.game_result end, result_status = 'final'
 where id in (select tests.id('b2' || n) from generate_series(0, 6) n);
select tests.logout();
select is((select count(*)::integer from public.games where id in (select tests.id('b2' || n) from generate_series(0, 6) n) and result_status = 'final'
             and result = case when id = tests.id('b21') then '1/2-1/2'::public.game_result else '0-1'::public.game_result end),
  7, 'Undo: Ola''s result stands on all seven');
select is((select count(*)::integer from public.result_flags where game_id = tests.id('b21') and superseded_at is null), 0,
  'Undo: and settles Ben''s dispute');
select is(
  (select count(*)::integer from public.result_submissions s join tests.reported t on t.report_id = s.id where s.superseded_at is null),
  6, 'Undo: her result retires no report: each is live still'
);
select is((select count(*)::integer from public.rating_history where game_id = tests.id('b20')), 2, 'Undo: her result moved both ratings');

-- Then the second night's tap gets made too long ago, the fourth's next round paired, and the fifth
-- night closed.
update public.audit_log set created_at = now() - interval '2 minutes'
 where table_name = 'games' and row_id = tests.id('b22')::text and actor_id = tests.id('23');
insert into public.rounds (id, event_id, number, status) values (tests.id('a23f'), tests.id('e23'), 2, 'in_progress');
update public.events set status = 'closed' where id = tests.id('e24');

-- Who can put it back ----------------------------------------------------------------------------------

select ok(
  has_function_privilege('authenticated', 'public.restore_report(uuid, public.game_result)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.restore_report(uuid, public.game_result)', 'EXECUTE')
  and (select prosecdef from pg_proc where oid = 'public.restore_report(uuid, public.game_result)'::regprocedure),
  'Undo: restore_report() runs as its owner, the one way through the API to write a report back, and asks who is calling itself; an anonymous visitor cannot call it'
);
select tests.login_as(tests.id('21'));
select throws_ok(format('select public.restore_report(%L, %L)', tests.id('b20'), '0-1'), '42501', 'only an organizer or an admin puts a report back',
  'Undo: Ada, who reported, cannot put her report back');
select tests.login_as(tests.id('22'));
select throws_ok(format('select public.restore_report(%L, %L)', tests.id('b20'), '0-1'), '42501', null, 'Undo: nor can Ben');
select tests.login_anon();
select throws_ok(format('select public.restore_report(%L, %L)', tests.id('b20'), '0-1'), '42501', null, 'Undo: nor an anonymous visitor');
select tests.login_as(tests.id('24'));
select is(public.restore_report(tests.id('b20'), '0-1'), false, 'Undo: Oz, another organizer, cannot take back Ola''s tap');
select tests.login_as(tests.id('23'));
select is(public.restore_report(tests.id('b20'), '1-0'), false, 'Undo: nor can Ola once the game is not at the result she set');
select is(public.restore_report(tests.id('b22'), '0-1'), false, 'Undo: nor from a tap two minutes ago');
select is(public.restore_report(tests.id('b24'), '0-1'), false, 'Undo: nor on a night that has closed');
select is(public.restore_report(tests.id('b25'), '0-1'), false, 'Undo: nor where there was no report to put back');
select tests.logout();
select is(
  (select count(*)::integer from public.games
    where id in (tests.id('b20'), tests.id('b22'), tests.id('b24'), tests.id('b25')) and result_status = 'final' and result = '0-1'),
  4, 'Undo: and each of those is as Ola left it'
);

-- What it puts back ------------------------------------------------------------------------------------

select tests.login_as(tests.id('23'));
select is(public.restore_report(tests.id('b20'), '0-1'), true, 'Undo: Ola puts back the report her own result took the place of');
select is(public.restore_report(tests.id('b21'), '1/2-1/2'), true, 'Undo: and the disputed one');
select is(public.restore_report(tests.id('b23'), '0-1'), true, 'Undo: and one whose next round is paired since: the report was final either way');
select is(public.restore_report(tests.id('b20'), '0-1'), false, 'Undo: a second time puts nothing back');
select tests.logout();
select results_eq(
  $$ select g.result::text, g.result_status::text, g.finalized_by = tests.id('21'),
            g.finalized_at = t.created_at and g.result_submitted_at = t.created_at
       from public.games g join tests.reported t on t.game_id = g.id
      where g.id in (tests.id('b20'), tests.id('b21'), tests.id('b23')) order by g.id $$,
  $$ values ('1-0', 'final', true, true), ('1-0', 'final', true, true), ('1-0', 'final', true, true) $$,
  'Undo: each is what Ada reported, final, made final by her when she reported it'
);
select is(
  (select count(*)::integer from public.result_submissions s join tests.reported t on t.report_id = s.id
    where s.game_id in (tests.id('b20'), tests.id('b21'), tests.id('b23')) and s.superseded_at is null and s.submitted_by = tests.id('21')),
  3, 'Undo: Ada''s own reports are the live ones, as they were'
);
select is((select count(*)::integer from public.result_flags where game_id = tests.id('b21') and superseded_at is null), 1,
  'Undo: and Ben''s dispute is live on the second again');
select is(
  (select (rating_after > rating_before) from public.rating_history where game_id = tests.id('b20') and user_id = tests.id('21')),
  true, 'Undo: the ratings follow Ada''s win again, not Ola''s result'
);
select is(
  (select count(*)::integer from public.audit_log
    where table_name = 'games' and row_id = tests.id('b20')::text and action = 'UPDATE' and actor_id = tests.id('23')
      and old_value ->> 'result' = '0-1' and new_value ->> 'result' = '1-0'),
  1, 'Undo: the audit log says Ola put it back'
);

select * from finish();
rollback;
