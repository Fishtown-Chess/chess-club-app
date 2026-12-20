-- Local development seed. Runs after the migrations on `supabase db reset`.
-- Never run against production: it writes straight into auth.users.
--
-- What it creates (facts only; see seeds/ for the derived data)
--   24 fake players across every rating band. Player 01 is an admin, players 02 and
--   07 are organizers, everyone else is a player.
--   One league, the club's, run by players 02 and 07, and one Swiss season
--   in it.
--   One closed Swiss night from last week: 23 of the 24 came, five rounds at ten minutes
--   each, 55 final games and a bye every round because the room was odd.
--   Ratings and rating history, written by the triggers as those games went final.
--   One open Swiss night for tonight, with sign-ups and a few check-ins. Its check-in
--   window is open from the moment you reset, so you can check in straight away.
--
-- Season standings and event results are NOT computed here. They belong to
-- packages/rules, and this is SQL: seeds/90_night_results.sql holds them, worked out with
-- the close-night function's own code by `deno task seed-results`. After changing
-- the closed night below, reset, run that, and commit the file; a test fails until you do.
-- The nights are numbered c0000000-0000-4000-8000-000000000001 and on: that is how the script
-- and the test tell the seed's nights from the ones other tests leave behind.
--
-- Sign in locally as any seeded player with a magic link to <handle>@example.com;
-- the local SMTP inbox (Mailpit) catches the email.

begin;

-- Fake accounts -----------------------------------------------------------------------

create temporary table seed_players (
  n integer primary key,
  display_name text not null,
  external_rating integer,
  external_rating_source public.rating_source,
  role public.app_role not null default 'player'
);

insert into seed_players (n, display_name, external_rating, external_rating_source, role) values
  ( 1, 'Marcus Bell',       1810, 'uscf',           'admin'),
  ( 2, 'Priya Raman',       1725, 'lichess_rapid',  'organizer'),
  ( 3, 'Dmitri Volkov',     1690, 'chesscom_rapid', 'player'),
  ( 4, 'Hannah Osei',       1640, 'uscf',           'player'),
  ( 5, 'Theo Lindqvist',    1580, 'lichess_rapid',  'player'),
  ( 6, 'Rosa Delgado',      1520, 'chesscom_rapid', 'player'),
  ( 7, 'Jamal Carter',      1460, 'chesscom_rapid', 'organizer'),
  ( 8, 'Mei Tanaka',        1390, 'lichess_rapid',  'player'),
  ( 9, 'Owen Fitzgerald',   1310, 'uscf',           'player'),
  (10, 'Sofia Marchetti',   1240, 'chesscom_rapid', 'player'),
  (11, 'Kwame Mensah',      1160, 'lichess_rapid',  'player'),
  (12, 'Lena Hoffmann',     1080, 'other',          'player'),
  (13, 'Diego Alvarez',      960, 'chesscom_rapid', 'player'),
  (14, 'Grace Nakamura',     890, 'lichess_rapid',  'player'),
  (15, 'Felix Brandt',       820, 'chesscom_rapid', 'player'),
  (16, 'Aisha Rahman',       760, 'other',          'player'),
  (17, 'Tomasz Kowalski',    680, 'lichess_rapid',  'player'),
  (18, 'Nora Quinn',         590, 'chesscom_rapid', 'player'),
  (19, 'Sam Okafor',         480, 'chesscom_rapid', 'player'),
  (20, 'Ellie Park',         410, 'lichess_rapid',  'player'),
  (21, 'Ravi Patel',         320, 'chesscom_rapid', 'player'),
  (22, 'Maya Johansson',    null, null,             'player'),
  (23, 'Ben Castellano',    null, null,             'player'),
  (24, 'Zoe Whitfield',     null, null,             'player');

-- Stable ids so the web app and tests can refer to seeded people.
create or replace function pg_temp.player_id(n integer) returns uuid
language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;

-- Creates the auth user the way GoTrue would, with every token column non-null so
-- GoTrue can read the row back. The on_auth_user_created trigger then creates the
-- profile, role and ratings row.
create or replace function pg_temp.seed_user(n integer) returns void
language plpgsql as $$
declare
  p seed_players%rowtype;
  v_email text;
begin
  select * into p from seed_players where seed_players.n = seed_user.n;
  v_email := lower(replace(p.display_name, ' ', '.')) || '@example.com';

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, is_super_admin, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    email_change_token_current, phone_change, phone_change_token, reauthentication_token
  ) values (
    '00000000-0000-0000-0000-000000000000', pg_temp.player_id(n), 'authenticated', 'authenticated',
    v_email, null, now() - interval '30 days',
    '{"provider": "email", "providers": ["email"]}'::jsonb,
    jsonb_build_object('full_name', p.display_name),
    false, now() - interval '30 days', now() - interval '30 days',
    '', '', '', '', '', '', '', ''
  );

  -- confirmed_at: every seeded player has been through the profile screen already, so signing in
  -- as one of them goes straight to the home page. They agreed to the rules and terms there, to
  -- whichever version is asked for now, so they are not asked again.
  update public.profiles
     set external_rating = p.external_rating,
         external_rating_source = p.external_rating_source,
         confirmed_at = now() - interval '30 days',
         terms_version = public.terms_version(),
         terms_agreed_at = now() - interval '30 days'
   where id = pg_temp.player_id(n);

  update public.roles set role = p.role where user_id = pg_temp.player_id(n);
end;
$$;

select pg_temp.seed_user(n) from seed_players order by n;

-- Except Ben Castellano, who signed up before there were rules and terms to agree to, as
-- every player from before them did. Signing in as him shows the screen that asks once, which
-- apps/web/e2e/terms.e2e.ts goes through. He agrees there, so that test wants a reset database.
update public.profiles set terms_version = null, terms_agreed_at = null where id = pg_temp.player_id(23);

-- League ---------------------------------------------------------------------------------

-- A new database has one league, so a season always has one to be in. Here it is the made-up
-- club's, by its name and its slug, whatever it was called; then the seed says who runs it.
update public.leagues set name = 'Rookwood Chess Club', slug = 'rookwood-chess-club' where true;

insert into public.league_organizers (league_id, user_id)
select l.id, pg_temp.player_id(n)
  from public.leagues l, unnest(array[2, 7]) as n
 where l.slug = 'rookwood-chess-club';

-- Season ---------------------------------------------------------------------------------

-- format and scoring_rule are left to their defaults: swiss, and per_game. Its league, the
-- only one, is the default too.
insert into public.seasons (id, name, starts_on, ends_on)
values (
  'b0000000-0000-4000-8000-000000000001',
  'Season 1',
  (current_date - interval '14 days')::date,
  (current_date + interval '42 days')::date
);

-- Last week's night: closed, with results -----------------------------------------------

-- No format, rounds or time control given: the night takes swiss from its season, five
-- rounds and ten minutes each from the defaults.
insert into public.events (id, season_id, name, status, starts_at, checkin_opens_at, checkin_closes_at, location, created_by)
values (
  'c0000000-0000-4000-8000-000000000001',
  'b0000000-0000-4000-8000-000000000001',
  'Swiss night 1',
  'closed',
  date_trunc('day', now()) - interval '7 days' + interval '19 hours',
  date_trunc('day', now()) - interval '7 days' + interval '18 hours',
  date_trunc('day', now()) - interval '7 days' + interval '19 hours',
  'The back room',
  pg_temp.player_id(2)
);

insert into public.event_signups (event_id, user_id, created_at)
select 'c0000000-0000-4000-8000-000000000001', pg_temp.player_id(n), now() - interval '9 days'
  from seed_players;

-- Zoe Whitfield (24) said she was coming and did not, so 23 played and one sat out each round.
insert into public.event_checkins (event_id, user_id, checked_in_at)
select 'c0000000-0000-4000-8000-000000000001', pg_temp.player_id(n),
       date_trunc('day', now()) - interval '7 days' + interval '18 hours 5 minutes' + (n * interval '2 minutes')
  from seed_players
 where n <= 23;

insert into public.rounds (id, event_id, number, status, started_at, completed_at)
select ('d0000000-0000-4000-8000-00000000000' || r)::uuid,
       'c0000000-0000-4000-8000-000000000001',
       r,
       'complete',
       date_trunc('day', now()) - interval '7 days' + interval '19 hours 5 minutes' + ((r - 1) * interval '25 minutes'),
       date_trunc('day', now()) - interval '7 days' + interval '19 hours 5 minutes' + ((r - 1) * interval '25 minutes') + interval '21 minutes'
  from generate_series(1, 5) as r;

-- The night's games: round, board, White, Black, result. These are facts, written out.
--
-- They were paired once with pairSwissRound() from packages/rules, round by round,
-- from each player's outside rating (400 for the two with none), and each result was picked
-- from a hash so the night looks real: the higher-rated player wins about half the time.
-- A row with no Black is the bye: the player who sat out with a point, recorded as a win
-- that was not played ('+/-') so it never touches a rating.
-- When the pair-round function exists the seed can call it and this list can go.
create temporary table seed_games (
  round integer not null,
  board integer not null,
  white_n integer not null,
  black_n integer,
  result public.game_result not null
);
insert into seed_games (round, board, white_n, black_n, result) values
  (1,  1,  1, 12, '0-1'),
  (1,  2, 13,  2, '1-0'),
  (1,  3,  3, 14, '1-0'),
  (1,  4, 15,  4, '1/2-1/2'),
  (1,  5,  5, 16, '1-0'),
  (1,  6, 17,  6, '0-1'),
  (1,  7,  7, 18, '1/2-1/2'),
  (1,  8, 19,  8, '0-1'),
  (1,  9,  9, 20, '1-0'),
  (1, 10, 22, 10, '0-1'),
  (1, 11, 11, 23, '1-0'),
  (1, 12, 21, null, '+/-'),
  (2,  1, 10,  3, '1-0'),
  (2,  2, 12,  5, '1-0'),
  (2,  3,  6, 11, '0-1'),
  (2,  4,  8, 13, '1-0'),
  (2,  5, 21,  9, '0-1'),
  (2,  6,  4,  7, '1-0'),
  (2,  7, 18, 15, '0-1'),
  (2,  8, 20,  1, '0-1'),
  (2,  9,  2, 17, '1-0'),
  (2, 10, 14, 19, '0-1'),
  (2, 11, 16, 22, '1-0'),
  (2, 12, 23, null, '+/-'),
  (3,  1, 11,  8, '0-1'),
  (3,  2,  9, 10, '1/2-1/2'),
  (3,  3, 15, 12, '0-1'),
  (3,  4,  1,  4, '1-0'),
  (3,  5, 19,  2, '1-0'),
  (3,  6,  3, 16, '0-1'),
  (3,  7,  5, 21, '1/2-1/2'),
  (3,  8, 23,  6, '0-1'),
  (3,  9, 13, 18, '1/2-1/2'),
  (3, 10,  7, 14, '1-0'),
  (3, 11, 17, 20, '1-0'),
  (3, 12, 22, null, '+/-'),
  (4,  1,  8, 12, '0-1'),
  (4,  2,  6,  9, '1/2-1/2'),
  (4,  3, 10, 11, '0-1'),
  (4,  4, 16,  1, '1/2-1/2'),
  (4,  5,  4, 19, '1-0'),
  (4,  6, 13,  5, '0-1'),
  (4,  7, 21,  7, '1-0'),
  (4,  8,  2, 15, '1/2-1/2'),
  (4,  9, 22,  3, '1-0'),
  (4, 10, 18, 23, '1-0'),
  (4, 11, 14, 17, '1/2-1/2'),
  (4, 12, 20, null, '+/-'),
  (5,  1, 12, 11, '1/2-1/2'),
  (5,  2,  9,  8, '0-1'),
  (5,  3,  1,  6, '1-0'),
  (5,  4, 16,  4, '0-1'),
  (5,  5,  5, 10, '0-1'),
  (5,  6, 19, 21, '1/2-1/2'),
  (5,  7, 15, 22, '1-0'),
  (5,  8, 17, 18, '1/2-1/2'),
  (5,  9,  7, 13, '0-1'),
  (5, 10, 20,  2, '1/2-1/2'),
  (5, 11, 23,  3, '1-0'),
  (5, 12, 14, null, '+/-');

insert into public.games (round_id, board, white_id, black_id, result, result_status, result_submitted_at, finalized_at)
select ('d0000000-0000-4000-8000-00000000000' || g.round)::uuid,
       g.board,
       pg_temp.player_id(g.white_n),
       pg_temp.player_id(g.black_n),
       g.result,
       'final',
       date_trunc('day', now()) - interval '7 days' + interval '19 hours 5 minutes' + ((g.round - 1) * interval '25 minutes') + interval '12 minutes' + (g.board * interval '30 seconds'),
       date_trunc('day', now()) - interval '7 days' + interval '19 hours 5 minutes' + ((g.round - 1) * interval '25 minutes') + interval '13 minutes' + (g.board * interval '30 seconds')
  from seed_games g
 order by g.round, g.board;

-- The triggers applied each game as it was inserted. Replaying from scratch gives the
-- same answer; doing it here proves the recompute path on every reset.
select public.recompute_ratings();

-- Tonight: open, check-in window open now --------------------------------------------------

insert into public.events (id, season_id, name, status, starts_at, checkin_opens_at, checkin_closes_at, location, created_by)
values (
  'c0000000-0000-4000-8000-000000000002',
  'b0000000-0000-4000-8000-000000000001',
  'Swiss night 2',
  'open',
  now() + interval '2 hours',
  now() - interval '1 hour',
  now() + interval '6 hours',
  'The back room',
  pg_temp.player_id(2)
);

insert into public.event_signups (event_id, user_id, created_at)
select 'c0000000-0000-4000-8000-000000000002', pg_temp.player_id(n), now() - interval '2 days'
  from seed_players
 where n <= 20;

insert into public.event_checkins (event_id, user_id, checked_in_at)
select 'c0000000-0000-4000-8000-000000000002', pg_temp.player_id(n), now() - (interval '1 minute' * n)
  from seed_players
 where n in (1, 2, 3, 7, 9);

-- The seed's players are members who have been to a night, so they read what members read.
-- A check-in notes that by itself; the games above were written without one.
insert into public.first_checkins (user_id, first_at)
select pg_temp.player_id(n), now() - interval '21 days'
  from seed_players
on conflict (user_id) do nothing;

-- The first-check-in gate is on here, so this stack, CI and every test see the gate as built.
-- Production runs no seed and starts with it off.
update public.club_settings set first_checkin_gate = true where true;

-- Who the club is on this stack: the values every test and the local site expect. A new project's
-- row starts with placeholders, and an admin sets it (docs/runbook.md, "Set who the club is").
update public.club_settings
   set name = 'Rookwood Chess Club',
       contact_email = 'hello@rookwood.example.com',
       time_zone = 'America/New_York',
       time_zone_name = 'Rookwood',
       site_url = 'https://rookwood.example.com',
       sender_email = 'hello@rookwood.example.com'
 where true;

-- The meetup rooms' Worker's key on a local stack: the SHA-256 of "local-meetup-room-key", which
-- apps/room/.dev.vars.example has as ROOM_KEY. A hosted project's is written by its deploy.
select vault.create_secret('94c1b8a2b9fd9385dd2c6165b824f12a27913cd25efbbd102894655e16667481', 'meetup_room_key_hash', 'SHA-256 of the meetup rooms'' Worker''s key');

drop table seed_games;
drop table seed_players;

commit;
