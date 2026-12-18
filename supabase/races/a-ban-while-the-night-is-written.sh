#!/usr/bin/env bash
# A ban landing while an organizer pairs a round or closes the night, in two connections at once.
# pgTAP runs in one session and cannot hold two, so this is a script.
#
# Pairing and closing lock the night, then reach each player through their games and results. A ban
# used to lock the player and then the night, to move its waitlist on: so a pairing that held the
# night when a ban of one of its players came in, and then reached that player, waited on the ban
# while the ban waited on it, and Postgres ended the pairing with "deadlock detected" (40P01), which
# pair-round answered with a 500. Now a ban takes the nights it touches
# before the player, so it waits for the pairing instead, and the player's rows before a night's
# stronger lock, so it waits for a player leaving at that moment too.
#
# Five schedules, each on a night of its own with a limit and one player waiting:
#   1. pairing holds the night, the ban comes, then pairing reaches the banned player's board;
#   2. the same with closing the night;
#   3. the ban is written first and held open, and pairing comes during it;
#   4. the player is taking their own check-in back (leaving) when the ban comes, which holds the
#      check-in's row and then the night, to move the line on;
#   5. a check-in, which takes the player and then the night, is held open when the ban comes: the
#      ban's hold on the night does not stop it, and the two meet at the player as before.
# The first writer takes its first lock a moment early (the same lock its own first statement
# takes), so that the two meet in the same order every run.
#
# From the repository root, with the local stack running:
#   supabase/races/a-ban-while-the-night-is-written.sh
#   DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres supabase/races/a-ban-while-the-night-is-written.sh
# It makes its own people and nights, removes them at the end, and exits 1 if Postgres found a
# deadlock or a night did not end as it should.
set -euo pipefail

DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
OUT="$(mktemp -d)"
FAILED=0

sql() { psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1 "$@"; }

# Everything this script makes has an id starting 43ace000-, so it can all be found and removed.
id_of() { printf '43ace000-0000-4000-8000-%012d' "$1"; }
night_id() { printf '43ace000-0000-4000-8000-e%011d' "$1"; }
ORGANIZER="$(id_of 1)"
ADMIN="$(id_of 2)"

# An account, which gives the person a profile, the player role and a rating.
person() {
  cat <<SQL
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at,
  updated_at, confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current,
  phone_change, phone_change_token, reauthentication_token)
values ('00000000-0000-0000-0000-000000000000', '$1', 'authenticated', 'authenticated',
  replace('$1', '-', '') || '@race.local', '{"provider": "email", "providers": ["email"]}',
  jsonb_build_object('full_name', '$2'), now(), now(), '', '', '', '', '', '', '', '');
SQL
}

remove_everything() {
  sql >/dev/null <<SQL
delete from public.events where id::text like '43ace000-%';
delete from public.player_bans where player_id::text like '43ace000-%';
delete from public.audit_log where actor_id::text like '43ace000-%';
delete from auth.users where id::text like '43ace000-%';
SQL
}
trap 'remove_everything; rm -rf "$OUT"' EXIT

# Anything left by a run that was stopped part way.
remove_everything
{
  person "$ORGANIZER" "Race Organizer"
  person "$ADMIN" "Race Admin"
  echo "update public.roles set role = 'organizer' where user_id = '$ORGANIZER';"
  echo "update public.roles set role = 'admin' where user_id = '$ADMIN';"
} | sql >/dev/null

# Night $1: open, Swiss, four spaces, starting in two hours. Players $1 * 10 + 1 to 4 signed up and
# checked in; player $1 * 10 + 5 signed up after them, and waiting.
night() {
  local id n
  id="$(night_id "$1")"
  {
    for n in 1 2 3 4 5; do person "$(id_of $(($1 * 10 + n)))" "Race $1 Player $n"; done
    cat <<SQL
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings, spaces)
values ('$id', 'Race night $1', 'swiss', 'open', now() + interval '2 hours', now() - interval '1 hour',
        now() + interval '3 hours', '{"rounds": 3}', 4);
SQL
    for n in 1 2 3 4 5; do
      echo "insert into public.event_signups (event_id, user_id) values ('$id', '$(id_of $(($1 * 10 + n)))');"
    done
    for n in 1 2 3 4; do
      echo "insert into public.event_checkins (event_id, user_id) values ('$id', '$(id_of $(($1 * 10 + n)))');"
    done
  } | sql >/dev/null
}

# Round 1 of night $1: player 1 against player 2, player 3 against player 4.
boards() {
  local p=$(($1 * 10))
  printf '[{"board": 1, "white": "%s", "black": "%s"}, {"board": 2, "white": "%s", "black": "%s"}]' \
    "$(id_of $((p + 1)))" "$(id_of $((p + 2)))" "$(id_of $((p + 3)))" "$(id_of $((p + 4)))"
}

ban_of() {
  echo "insert into public.player_bans (player_id, reason, banned_by) values ('$1', 'A race', '$ADMIN');"
}

# Runs session $2 at once and session $3 half a second later, each in a connection of its own,
# and prints what each said, under the labels $4 and $5.
race() {
  local name="$1" first="$2" second="$3" pid
  (set +e; printf '%s\n' "$first" | psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1 >"$OUT/$name-1.txt" 2>&1
    echo "exit $?" >>"$OUT/$name-1.txt") &
  pid=$!
  sleep 0.5
  (set +e; printf '%s\n' "$second" | psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1 >"$OUT/$name-2.txt" 2>&1
    echo "exit $?" >>"$OUT/$name-2.txt")
  wait "$pid"
  printf '  %-12s %s\n' "$4:" "$(tr '\n' ' ' <"$OUT/$name-1.txt")" "$5:" "$(tr '\n' ' ' <"$OUT/$name-2.txt")"
  if grep -q 'deadlock detected' "$OUT/$name-1.txt" "$OUT/$name-2.txt"; then
    echo "  FAILED: Postgres found a deadlock"
    FAILED=1
  fi
}

# Checks that query $2 answers $3, and says so as $1.
expect() {
  local got
  got="$(sql -c "$2")"
  if [ "$got" = "$3" ]; then
    echo "  ok: $1"
  else
    echo "  FAILED: $1: got '$got', wanted '$3'"
    FAILED=1
  fi
}

echo "1. Pairing holds the night when the ban comes, then reaches the banned player's board"
night 1
N="$(night_id 1)"
race pair "begin;
select 1 from public.events where id = '$N' for update;
select 'night held';
select pg_sleep(2);
select 'paired: ' || (public.write_paired_round('$N', 1, '$(boards 1)', '[]', '$ORGANIZER') ->> 'created');
commit;" "$(ban_of "$(id_of 11)") select 'banned';" pairing ban
expect "round 1 has both boards, the banned player's among them" \
  "select count(*) from public.games g join public.rounds r on r.id = g.round_id where r.event_id = '$N'" "2"
expect "the ban took the player's check-in and sign-up" \
  "select (select count(*) from public.event_checkins where event_id = '$N' and user_id = '$(id_of 11)')
        + (select count(*) from public.event_signups where event_id = '$N' and user_id = '$(id_of 11)')" "0"
expect "and the player who was waiting has the space" \
  "select place from public.event_signups where event_id = '$N' and user_id = '$(id_of 15)'" "in"

echo "2. Closing holds the night when the ban comes, then reaches the banned player's result"
night 2
N="$(night_id 2)"
sql >/dev/null <<SQL
select public.write_paired_round('$N', 1, '$(boards 2)', '[]', '$ORGANIZER');
update public.games g set result = case g.board when 1 then '1-0' else '1/2-1/2' end::public.game_result,
       result_status = 'final'
  from public.rounds r
 where r.id = g.round_id and r.event_id = '$N';
SQL
SEEN="$(sql -c "select jsonb_agg(jsonb_build_array(g.id, g.result::text))
  from public.games g join public.rounds r on r.id = g.round_id where r.event_id = '$N'")"
RESULTS="$(sql -c "select jsonb_agg(jsonb_build_object('user_id', '43ace000-0000-4000-8000-0000000000' || (20 + n),
  'place', p, 'games_played', 1, 'game_points', pts, 'season_points', pts, 'wins', w, 'draws', d, 'losses', l,
  'byes', 0, 'forfeit_wins', 0, 'forfeit_losses', 0))
  from (values (1, 1, 1.0, 1, 0, 0), (2, 4, 0.0, 0, 0, 1), (3, 2, 0.5, 0, 1, 0), (4, 2, 0.5, 0, 1, 0)) v(n, p, pts, w, d, l)")"
race close "begin;
select 1 from public.events where id = '$N' for update;
select 'night held';
select pg_sleep(2);
select 'closed: ' || (public.close_night('$N', '$RESULTS', '$SEEN', '$ORGANIZER') ->> 'closed');
commit;" "$(ban_of "$(id_of 21)") select 'banned';" closing ban
expect "the night is closed, with four results" \
  "select e.status::text || ' ' || count(x.*) from public.events e left join public.event_results x on x.event_id = e.id
    where e.id = '$N' group by e.status" "closed 4"
expect "and the ban is in force" "select public.ban_in_force('$(id_of 21)')" "t"

echo "3. The ban is written and held open when pairing comes"
night 3
N="$(night_id 3)"
race first "begin;
$(ban_of "$(id_of 31)")
select 'banned, held';
select pg_sleep(2);
commit;" "select public.write_paired_round('$N', 1, '$(boards 3)', '[]', '$ORGANIZER');" ban pairing
# pair-round reads the night again on FSB01, and the banned player is no longer in it.
if grep -q 'a banned player cannot be paired' "$OUT/first-2.txt"; then
  echo "  ok: the pairing is refused as one with a banned player in it (FSB01), which pair-round tries again"
else
  echo "  FAILED: the pairing should have been refused with FSB01"
  FAILED=1
fi
expect "and nothing of it was written" \
  "select count(*) from public.rounds where event_id = '$N'" "0"

echo "4. The player is taking their own check-in back (leaving) when the ban comes"
night 4
N="$(night_id 4)"
race leave "begin;
select 1 from public.event_checkins where event_id = '$N' and user_id = '$(id_of 41)' for update;
select 'check-in held';
select pg_sleep(2);
delete from public.event_checkins where event_id = '$N' and user_id = '$(id_of 41)';
select 'left';
commit;" "$(ban_of "$(id_of 41)") select 'banned';" leaving ban
expect "the player's check-in and sign-up are gone" \
  "select (select count(*) from public.event_checkins where event_id = '$N' and user_id = '$(id_of 41)')
        + (select count(*) from public.event_signups where event_id = '$N' and user_id = '$(id_of 41)')" "0"
expect "and the player who was waiting has the space" \
  "select place from public.event_signups where event_id = '$N' and user_id = '$(id_of 45)'" "in"

echo "5. An organizer's check-in of the waiting player, on the full night, is held open when the ban comes"
night 5
N="$(night_id 5)"
race checkin "begin;
insert into public.event_checkins (event_id, user_id) values ('$N', '$(id_of 55)');
select 'checked in, held';
select pg_sleep(2);
commit;" "$(ban_of "$(id_of 55)") select 'banned';" check-in ban
expect "the ban came second, and took the check-in and the sign-up" \
  "select (select count(*) from public.event_checkins where event_id = '$N' and user_id = '$(id_of 55)')
        + (select count(*) from public.event_signups where event_id = '$N' and user_id = '$(id_of 55)')" "0"

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED"
  exit 1
fi
echo "PASSED: no deadlock, and every night ended as it should"
