-- What a restore has to bring back, as one read-only query. dump.sh runs it against the
-- database a backup comes from and keeps the answer in the backup as check.csv; restore.sh runs
-- it against the restored copy and fails unless the answers are the same, line for line.
-- docs/runbook.md ("Backups") has the steps.
--
-- Run it by hand with:
--   supabase db query --read-only -o csv -f supabase/backup/check.sql            (local)
--   supabase db query --read-only -o csv -f supabase/backup/check.sql --remote   (linked project)
--
-- It prints names, ratings and results, never an email address: the accounts line is a hash of
-- every id and email together, so two databases with the same accounts print the same 32
-- characters and nothing more.
--
-- One statement with plain SQL only, because `supabase db query` runs a single statement and has
-- no psql commands. Every line has a fixed place in the order, so the answer is the same from
-- run to run.

with
counts (n, line) as (
  select 1, 'auth.users ' || count(*) from auth.users
  union all select 2, 'auth.identities ' || count(*) from auth.identities
  union all select 3, 'public.profiles ' || count(*) from public.profiles
  union all select 4, 'public.roles ' || count(*) from public.roles
  union all select 5, 'public.seasons ' || count(*) from public.seasons
  union all select 6, 'public.events ' || count(*) from public.events
  union all select 7, 'public.event_signups ' || count(*) from public.event_signups
  union all select 8, 'public.event_checkins ' || count(*) from public.event_checkins
  union all select 9, 'public.event_sections ' || count(*) from public.event_sections
  union all select 10, 'public.event_section_members ' || count(*) from public.event_section_members
  union all select 11, 'public.rounds ' || count(*) from public.rounds
  union all select 12, 'public.games ' || count(*) from public.games
  union all select 13, 'public.result_submissions ' || count(*) from public.result_submissions
  union all select 14, 'public.result_confirmations ' || count(*) from public.result_confirmations
  union all select 15, 'public.result_flags ' || count(*) from public.result_flags
  union all select 16, 'public.no_show_claims ' || count(*) from public.no_show_claims
  union all select 17, 'public.ratings ' || count(*) from public.ratings
  union all select 18, 'public.rating_history ' || count(*) from public.rating_history
  union all select 19, 'public.event_results ' || count(*) from public.event_results
  union all select 20, 'public.season_standings ' || count(*) from public.season_standings
  union all select 21, 'public.ladder_positions ' || count(*) from public.ladder_positions
  union all select 22, 'public.audit_log ' || count(*) from public.audit_log
  union all select 23, 'public.bye_requests ' || count(*) from public.bye_requests
  union all select 24, 'public.event_declines ' || count(*) from public.event_declines
  union all select 25, 'public.player_bans ' || count(*) from public.player_bans
  union all select 26, 'public.player_concerns ' || count(*) from public.player_concerns
  union all select 27, 'public.how_they_heard ' || count(*) from public.how_they_heard
  union all select 28, 'public.night_feedback ' || count(*) from public.night_feedback
  union all select 29, 'public.night_feedback_done ' || count(*) from public.night_feedback_done
  union all select 30, 'public.club_notes ' || count(*) from public.club_notes
  union all select 31, 'public.club_note_dismissals ' || count(*) from public.club_note_dismissals
),
accounts (n, line) as (
  select 1, md5(coalesce(string_agg(id::text || ':' || coalesce(email, ''), ',' order by id), ''))
  from auth.users
),
standings (n, line) as (
  select
    row_number() over (order by s.starts_on, s.name, st.points desc, p.display_name, st.user_id),
    concat_ws(' | ', s.name, p.display_name, st.points, st.nights_played, st.wins, st.draws,
      st.losses, st.byes, st.forfeit_wins, st.forfeit_losses)
  from public.season_standings st
  join public.seasons s on s.id = st.season_id
  join public.profiles p on p.id = st.user_id
),
nights (n, line) as (
  select
    row_number() over (order by e.starts_at, e.id, r.place nulls last, p.display_name, r.user_id),
    concat_ws(' | ', e.name, to_char(e.starts_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI'),
      coalesce(r.place::text, '-'), p.display_name, r.games_played, r.game_points, r.season_points)
  from public.event_results r
  join public.events e on e.id = r.event_id
  join public.profiles p on p.id = r.user_id
),
ratings (n, line) as (
  select
    row_number() over (order by r.rating desc, p.display_name, r.user_id),
    concat_ws(' | ', p.display_name, r.rating, r.initial_rating, r.games_played,
      case when r.established_at is null then 'not established' else 'established' end)
  from public.ratings r
  join public.profiles p on p.id = r.user_id
),
staff (n, line) as (
  select
    row_number() over (order by ro.role, p.display_name, ro.user_id),
    concat_ws(' | ', p.display_name, ro.role)
  from public.roles ro
  join public.profiles p on p.id = ro.user_id
  where ro.role <> 'player'
),
results (n, line) as (
  select
    row_number() over (order by result_status, result),
    concat_ws(' | ', result_status, coalesce(result::text, 'no result'), games)
  from (
    select result_status, result, count(*) as games from public.games group by 1, 2
  ) g
),
migration (n, line) as (
  select 1, coalesce(max(version), 'none') from supabase_migrations.schema_migrations
),
-- A data dump carries rows, not these. The migrations put them back on a restore.
not_in_a_data_dump (n, line) as (
  select 1, 'trigger that makes a profile for each new account: ' || exists (
    select 1 from pg_trigger
    where tgrelid = 'auth.users'::regclass and tgname = 'on_auth_user_created'
  )
  union all
  select 2, 'pg_cron job that settles results: ' || exists (
    select 1 from cron.job where jobname = 'finalize-due-results' and active
  )
),
everything (part, section, n, line) as (
  select 1, 'rows', n, line from counts
  union all select 2, 'accounts', n, line from accounts
  union all select 3, 'season standings', n, line from standings
  union all select 4, 'closed nights', n, line from nights
  union all select 5, 'ratings', n, line from ratings
  union all select 6, 'organizers and admins', n, line from staff
  union all select 7, 'games by result', n, line from results
  union all select 8, 'last migration', n, line from migration
  union all select 9, 'not in a data dump', n, line from not_in_a_data_dump
)
select section, line
from everything
order by part, n;
