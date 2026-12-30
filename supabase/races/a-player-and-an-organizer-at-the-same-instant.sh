#!/usr/bin/env bash
# A player and an organizer acting on the same player at the same instant, on a night with a limit,
# in two connections at once. pgTAP runs in one session and cannot hold two, so this is
# a script.
#
# A player taking their own sign-up back (giving up a place) or their own check-in back (leaving)
# deletes a row: Postgres locks that row first, then the delete's trigger moves the waitlist on,
# which takes the night (fill_spaces()). An organizer's move up, check-in, bye asked for or bye taken
# back takes the night first, then reaches that same player's row. So each could hold what the other
# needed next, and Postgres ended one with "deadlock detected" (40P01). Now
# the organizer's side, holding the night, does not wait for a player's row that a
# delete holds: that row is on its way out, so it skips it, as fill_spaces() already does with a
# waiting row.
#
# Four schedules, each on a night of its own with four spaces, four players with a space and one
# waiting:
#   1. an organizer moves the waiting player up as that player gives up their place;
#   2. an organizer checks the waiting player in as that player gives up their place;
#   3. an organizer asks for a bye for a player as that player leaves;
#   4. an organizer takes a player's bye back as that player leaves.
# The organizer's side takes its first lock a moment early (the same lock its own first statement
# takes), so that the two meet in the same order every run.
#
# From the repository root, with the local stack running:
#   supabase/races/a-player-and-an-organizer-at-the-same-instant.sh
#   DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres supabase/races/a-player-and-an-organizer-at-the-same-instant.sh
# It makes its own people and nights, removes them at the end, and exits 1 if Postgres found a
# deadlock or a night did not end as it should.
set -euo pipefail

DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
OUT="$(mktemp -d)"
FAILED=0

sql() { psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1 "$@"; }

# Everything this script makes has an id starting 41ace000-, so it can all be found and removed.
id_of() { printf '41ace000-0000-4000-8000-%012d' "$1"; }
night_id() { printf '41ace000-0000-4000-8000-e%011d' "$1"; }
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
delete from public.events where id::text like '41ace000-%';
delete from public.audit_log where actor_id::text like '41ace000-%';
delete from auth.users where id::text like '41ace000-%';
SQL
}
trap 'remove_everything; rm -rf "$OUT"' EXIT

# Anything left by a run that was stopped part way.
remove_everything
{
  person "$ORGANIZER" "Race Organizer"
  echo "update public.roles set role = 'organizer' where user_id = '$ORGANIZER';"
  # Listed for every league, so they run the nights below.
  echo "insert into public.league_organizers (league_id, user_id) select id, '$ORGANIZER' from public.leagues on conflict do nothing;"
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

# What the organizer's connection says before anything else: who is signed in, and that the write
# comes through the functions, as an organizer's move up and bye for a player do.
as_organizer="select 'as the organizer' where set_config('request.jwt.claims', json_build_object('sub', '$ORGANIZER', 'role', 'authenticated')::text, true) is not null
   and set_config('fscc.through_the_functions', 'on', true) is not null;"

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

echo "1. An organizer moves the waiting player up as that player gives up their place"
night 1
N="$(night_id 1)"
race moveup "begin;
$as_organizer
select 1 from public.events where id = '$N' for no key update;
select 'night held';
select pg_sleep(2);
select 'moved: ' || moved from public.move_up('$N', '$(id_of 15)');
commit;" "delete from public.event_signups where event_id = '$N' and user_id = '$(id_of 15)'; select 'gave up';" \
  'move up' 'give up'
expect "the player's place is given up" \
  "select count(*) from public.event_signups where event_id = '$N' and user_id = '$(id_of 15)'" "0"
expect "and the move up says they were not moved, as they were no longer waiting" \
  "select count(*) from public.audit_log where table_name = 'event_signups' and row_id = '$N/$(id_of 15)'" "0"

echo "2. An organizer checks the waiting player in as that player gives up their place"
night 2
N="$(night_id 2)"
race checkin "begin;
$as_organizer
select 1 from public.events where id = '$N' for no key update;
select 'night held';
select pg_sleep(2);
insert into public.event_checkins (event_id, user_id) values ('$N', '$(id_of 25)');
select 'checked in';
commit;" "delete from public.event_signups where event_id = '$N' and user_id = '$(id_of 25)'; select 'gave up';" \
  'check-in' 'give up'
expect "the player is checked in, and their place on the waitlist is given up" \
  "select (select count(*) from public.event_checkins where event_id = '$N' and user_id = '$(id_of 25)')
       || ' ' || (select count(*) from public.event_signups where event_id = '$N' and user_id = '$(id_of 25)')" "1 0"

echo "3. An organizer asks for a bye for a player as that player leaves"
night 3
N="$(night_id 3)"
race askbye "begin;
$as_organizer
select 1 from public.events where id = '$N' for update;
select 'night held';
select pg_sleep(2);
select public.request_bye('$N', 2, '$(id_of 31)');
commit;" "delete from public.event_checkins where event_id = '$N' and user_id = '$(id_of 31)'; select 'left';" \
  'ask bye' 'leave'
if grep -q 'a bye is asked for once the player is checked in' "$OUT/askbye-1.txt"; then
  echo "  ok: the bye is refused as one for a player who is not checked in (FSC08)"
else
  echo "  FAILED: the bye should have been refused with FSC08"
  FAILED=1
fi
expect "the player has left, with no bye" \
  "select (select count(*) from public.event_checkins where event_id = '$N' and user_id = '$(id_of 31)')
       + (select count(*) from public.bye_requests where event_id = '$N' and user_id = '$(id_of 31)')" "0"

echo "4. An organizer takes a player's bye back as that player leaves"
night 4
N="$(night_id 4)"
sql >/dev/null -c "insert into public.bye_requests (event_id, user_id, round) values ('$N', '$(id_of 41)', 2);"
race takeback "begin;
$as_organizer
select 1 from public.events where id = '$N' for update;
select 'night held';
select pg_sleep(2);
select public.withdraw_bye('$N', 2, '$(id_of 41)');
commit;" "delete from public.event_checkins where event_id = '$N' and user_id = '$(id_of 41)'; select 'left';" \
  'take back' 'leave'
expect "the player has left, and the bye went with the check-in" \
  "select (select count(*) from public.event_checkins where event_id = '$N' and user_id = '$(id_of 41)')
       + (select count(*) from public.bye_requests where event_id = '$N' and user_id = '$(id_of 41)')" "0"

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED"
  exit 1
fi
echo "PASSED: no deadlock, and every night ended as it should"
