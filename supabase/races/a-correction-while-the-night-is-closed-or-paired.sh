#!/usr/bin/env bash
# An organizer's correction of a final result landing while another closes the night, works its
# table out again or pairs the next round, in two connections at once. pgTAP runs in one
# session and cannot hold two, so this is a script.
#
# close-night, recompute-standings and pair-round read the night, work out its table or the next
# round from its results, and hand that to close_night(), rewrite_night_results() or
# write_paired_round() with the results they saw. Each of those held the night and compared the
# results it holds with the ones seen (night_matches()) before it held the games. A correction on
# its way was not seen: the comparison passed, the function then waited for the game (or, for an
# earlier round's game when pairing, never touched it), and once the correction was saved carried
# on. The night was closed with a table for a result the game no longer had, or the next round was
# paired on it. Now each holds every game of the night, in the order
# rounds and boards are played, before it compares: a correction on its way is waited for and then
# seen, and the write is refused with FSC01, which the edge functions answer by reading the night
# again.
#
# Six schedules, each on a night of its own:
#   1. a correction is on its way when the night is closed with the table for the old result;
#   2. a correction of a closed night is on its way when its table is worked out again from the old
#      result;
#   3. a correction of round 1 is on its way when round 2 is paired from the old result;
#   4. a correction of round 1 is on its way when round 3 is paired: an earlier round's game;
#   5. the night is being closed when a correction comes: it waits, and lands on the closed night;
#   6. round 2 is being paired when a correction of round 1 comes: it waits, and lands after.
# The first writer writes at once and holds its transaction open, so that the two meet in the same
# order every run. The night's functions are called as the edge functions call them, with the
# service role; the correction is an organizer's, through the API.
#
# From the repository root, with the local stack running:
#   supabase/races/a-correction-while-the-night-is-closed-or-paired.sh
#   DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres supabase/races/a-correction-while-the-night-is-closed-or-paired.sh
# It makes its own people and nights, removes them at the end, and exits 1 if Postgres found a
# deadlock or a night did not end as it should.
set -euo pipefail

DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
OUT="$(mktemp -d)"
FAILED=0

sql() { psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1 "$@"; }

# Everything this script makes has an id starting 46ace197-, so it can all be found and removed.
id_of() { printf '46ace197-0000-4000-8000-%012d' "$1"; }
night_id() { printf '46ace197-0000-4000-8000-e%011d' "$1"; }
# Game $2 of round $3 on night $1.
game_id() { printf '46ace197-0000-4000-8000-a%05d%03d%03d' "$1" "$3" "$2"; }
ORGANIZER="$(id_of 1)"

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
delete from public.events where id::text like '46ace197-%';
delete from public.audit_log where actor_id::text like '46ace197-%';
delete from auth.users where id::text like '46ace197-%';
SQL
}
trap 'remove_everything; rm -rf "$OUT"' EXIT

# Anything left by a run that was stopped part way.
remove_everything
{
  person "$ORGANIZER" "Race Organizer"
  echo "update public.roles set role = 'organizer' where user_id = '$ORGANIZER';"
} | sql >/dev/null

# Player $2 of night $1.
player() { id_of $(($1 * 10 + $2)); }

# Night $1: open, Swiss, five rounds, starting in two hours, with players 1 to $2 checked in.
night() {
  local id n
  id="$(night_id "$1")"
  {
    for n in $(seq 1 "$2"); do person "$(player "$1" "$n")" "Race $1 Player $n"; done
    cat <<SQL
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings)
values ('$id', 'Race night $1', 'swiss', 'open', now() + interval '2 hours', now() - interval '1 hour',
        now() + interval '3 hours', '{"rounds": 5}');
SQL
    for n in $(seq 1 "$2"); do
      echo "insert into public.event_checkins (event_id, user_id) values ('$id', '$(player "$1" "$n")');"
    done
  } | sql >/dev/null
}

# Round $2 of night $1, complete, with every game final at 1-0: board 1 player $3 against $4, and
# board 2, if given, $5 against $6.
played() {
  local id="$(night_id "$1")" round="$2"
  {
    echo "insert into public.rounds (event_id, number, status) values ('$id', $round, 'complete');"
    echo "insert into public.games (id, round_id, board, white_id, black_id, result, result_status)
          select '$(game_id "$1" 1 "$round")', r.id, 1, '$(player "$1" "$3")', '$(player "$1" "$4")', '1-0', 'final'
            from public.rounds r where r.event_id = '$id' and r.number = $round;"
    if [ $# -ge 6 ]; then
      echo "insert into public.games (id, round_id, board, white_id, black_id, result, result_status)
            select '$(game_id "$1" 2 "$round")', r.id, 2, '$(player "$1" "$5")', '$(player "$1" "$6")', '1-0', 'final'
              from public.rounds r where r.event_id = '$id' and r.number = $round;"
    fi
  } | sql >/dev/null
}

# Every game of night $1, its result and players, as the edge functions send what they saw.
seen() {
  sql -c "select jsonb_agg(jsonb_build_array(g.id, g.result::text, g.white_id, g.black_id) order by r.number, g.board)
            from public.games g join public.rounds r on r.id = g.round_id where r.event_id = '$(night_id "$1")'"
}

# The table close-night works out for night $1's one game at 1-0: White first with the win.
table_for_white_win() {
  printf '[%s, %s]' \
    "{\"user_id\": \"$(player "$1" 1)\", \"place\": 1, \"games_played\": 1, \"game_points\": 1, \"season_points\": 3,
      \"wins\": 1, \"draws\": 0, \"losses\": 0, \"byes\": 0, \"forfeit_wins\": 0, \"forfeit_losses\": 0}" \
    "{\"user_id\": \"$(player "$1" 2)\", \"place\": 2, \"games_played\": 1, \"game_points\": 0, \"season_points\": 1,
      \"wins\": 0, \"draws\": 0, \"losses\": 1, \"byes\": 0, \"forfeit_wins\": 0, \"forfeit_losses\": 0}"
}

# A board of round $2 on night $1: player $3 against player $4.
board() { printf '{"board": %s, "white": "%s", "black": "%s"}' "$2" "$(player "$1" "$3")" "$(player "$1" "$4")"; }

# What a connection says before anything else: who is signed in, through the API's role.
as_organizer="set local role authenticated;
select 'as the organizer' where set_config('request.jwt.claims', json_build_object('sub', '$ORGANIZER', 'role', 'authenticated')::text, true) is not null;"

correct() {
  echo "update public.games set result = '0-1' where id = '$1' returning 'corrected';"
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

# Checks that file $2 holds text $3, and says so as $1.
expect_said() {
  if grep -q "$3" "$OUT/$2"; then
    echo "  ok: $1"
  else
    echo "  FAILED: $1: '$3' not said"
    FAILED=1
  fi
}

result_of() { echo "select result::text from public.games where id = '$1'"; }
status_of() { echo "select status::text from public.events where id = '$1'"; }
rounds_of() { echo "select count(*) from public.rounds where event_id = '$1'"; }
# Who is first in night $1's table, by their player number, or 'none'.
first_of() {
  echo "select coalesce((select right(x.user_id::text, 1) from public.event_results x
                          where x.event_id = '$1' and x.place = 1), 'none')"
}

echo "1. A correction is on its way when the night is closed with the table for the old result"
night 1 2
played 1 1 1 2
N="$(night_id 1)"
G="$(game_id 1 1 1)"
SEEN="$(seen 1)"
race close "begin;
$as_organizer
$(correct "$G")
select pg_sleep(2);
commit;" "select 'closed: ' || (public.close_night('$N', '$(table_for_white_win 1)', '$SEEN', '$ORGANIZER') ->> 'closed');" \
  correction close
expect_said "closing is refused, as the night changed (FSC01)" close-2.txt 'the night changed while its results were being worked out'
expect "the correction stands, and the night is still open, with no table" \
  "select ($(result_of "$G")) || ' ' || ($(status_of "$N")) || ' ' || ($(first_of "$N"))" "0-1 open none"

echo "2. A correction of a closed night is on its way when its table is worked out again from the old result"
night 2 2
played 2 1 1 2
N="$(night_id 2)"
G="$(game_id 2 1 1)"
SEEN="$(seen 2)"
sql >/dev/null -c "select public.close_night('$N', '$(table_for_white_win 2)', '$SEEN', '$ORGANIZER');"
race rewrite "begin;
$as_organizer
$(correct "$G")
select pg_sleep(2);
commit;" "select 'changed: ' || (public.rewrite_night_results('$N', '$(table_for_white_win 2)', '$SEEN', '$ORGANIZER') ->> 'changed');" \
  correction recompute
expect_said "working the table out again is refused, as the night changed (FSC01)" rewrite-2.txt \
  'the night changed while its results were being worked out'
expect "the correction stands on the closed night" "select ($(result_of "$G")) || ' ' || ($(status_of "$N"))" "0-1 closed"

echo "3. A correction of round 1 is on its way when round 2 is paired from the old result"
night 3 4
played 3 1 1 2 3 4
N="$(night_id 3)"
G="$(game_id 3 1 1)"
SEEN="$(seen 3)"
race pair "begin;
$as_organizer
$(correct "$G")
select pg_sleep(2);
commit;" "select 'paired: ' || (public.write_paired_round('$N', 2, '[$(board 3 1 1 3), $(board 3 2 4 2)]', '$SEEN', '$ORGANIZER') ->> 'created');" \
  correction pairing
expect_said "pairing is refused, as the night changed (FSC01)" pair-2.txt 'the night changed while the round was being paired'
expect "the correction stands, and round 2 is not paired" "select ($(result_of "$G")) || ' ' || ($(rounds_of "$N"))" "0-1 1"

echo "4. A correction of round 1 is on its way when round 3 is paired"
night 4 4
played 4 1 1 2 3 4
played 4 2 1 3 4 2
N="$(night_id 4)"
G="$(game_id 4 1 1)"
SEEN="$(seen 4)"
race earlier "begin;
$as_organizer
$(correct "$G")
select pg_sleep(2);
commit;" "select 'paired: ' || (public.write_paired_round('$N', 3, '[$(board 4 1 1 4), $(board 4 2 2 3)]', '$SEEN', '$ORGANIZER') ->> 'created');" \
  correction pairing
expect_said "pairing is refused, as the night changed (FSC01)" earlier-2.txt 'the night changed while the round was being paired'
expect "the correction stands, and round 3 is not paired" "select ($(result_of "$G")) || ' ' || ($(rounds_of "$N"))" "0-1 2"

echo "5. The night is being closed when a correction comes"
night 5 2
played 5 1 1 2
N="$(night_id 5)"
G="$(game_id 5 1 1)"
SEEN="$(seen 5)"
race closing "begin;
select 'closed: ' || (public.close_night('$N', '$(table_for_white_win 5)', '$SEEN', '$ORGANIZER') ->> 'closed');
select pg_sleep(2);
commit;" "begin;
$as_organizer
$(correct "$G")
commit;" close correction
expect_said "the night is closed" closing-1.txt 'closed: true'
expect_said "and the correction, which waited, is saved" closing-2.txt 'corrected'
expect "on the closed night, as a correction after closing is" \
  "select ($(result_of "$G")) || ' ' || ($(status_of "$N"))" "0-1 closed"

echo "6. Round 2 is being paired when a correction of round 1 comes"
night 6 4
played 6 1 1 2 3 4
N="$(night_id 6)"
G="$(game_id 6 1 1)"
SEEN="$(seen 6)"
race pairing "begin;
select 'paired: ' || (public.write_paired_round('$N', 2, '[$(board 6 1 1 3), $(board 6 2 4 2)]', '$SEEN', '$ORGANIZER') ->> 'created');
select pg_sleep(2);
commit;" "begin;
$as_organizer
$(correct "$G")
commit;" pairing correction
expect_said "round 2 is paired" pairing-1.txt 'paired: true'
expect_said "and the correction, which waited, is saved" pairing-2.txt 'corrected'
expect "after it" "select ($(result_of "$G")) || ' ' || ($(rounds_of "$N"))" "0-1 2"

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED"
  exit 1
fi
echo "PASSED: no deadlock, and every night ended as it should"
