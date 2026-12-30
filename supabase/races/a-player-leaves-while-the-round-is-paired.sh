#!/usr/bin/env bash
# A player leaving, or checked out or in by an organizer, while the next round is being paired, in
# two connections at once. pgTAP runs in one session and cannot hold two, so this is a
# script.
#
# pair-round reads who is checked in with the rest of the night, pairs them, and hands the boards
# to write_paired_round() with the games it saw. The function compared the games and nothing else,
# and taking a check-in back took no lock on the night (except on a night with a limit, to move the
# line on), so a player who left in that moment was paired anyway, and their opponent sat at an
# empty board. Now pair-round also sends who was checked in when it
# paired, write_paired_round() compares that with the check-ins under its lock on the night and
# refuses with FSC01 when they differ (pair-round then reads the night again), and taking a
# check-in back holds the night for key share first, so one on its way is waited for and then seen.
# A check-in already held the night for key share, through its foreign key.
#
# Seven schedules, each on a night of its own with four players checked in:
#   1. a player is taking their own check-in back (leaving) when round 1 is paired with them;
#   2. on a night with a limit and a player waiting, an organizer is marking a player as left when
#      round 1 is paired with them (the line takes the night, to look for a space for the next in
#      line; the player who left is still signed up, so before the start there is none);
#   3. an organizer is checking a fifth player in when round 1 is paired without them;
#   4. round 1 is being paired when a player leaves: the leave waits, and the player leaves after;
#   5. the same on a night with a limit, whose line takes the night as they go;
#   6. on a night with no limit, an organizer asks for a bye for a player as that player leaves;
#   7. on a night with no limit, an organizer takes a player's bye back as that player leaves.
# 6 and 7 are the byes schedules of a-player-and-an-organizer-at-the-same-instant.sh, on a night
# with no limit, where taking a check-in back now holds the night too: the bye skips the check-in
# the leave holds, as it does on a night with a limit, so neither waits for the other in a circle.
# The first writer writes at once and holds its transaction open, so that the two meet in the same
# order every run. write_paired_round() is called as pair-round calls it, with the service role:
# with who was checked in when the database takes it (p_checked_in), and without on a database from
# before.
#
# From the repository root, with the local stack running:
#   supabase/races/a-player-leaves-while-the-round-is-paired.sh
#   DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres supabase/races/a-player-leaves-while-the-round-is-paired.sh
# It makes its own people and nights, removes them at the end, and exits 1 if Postgres found a
# deadlock or a night did not end as it should.
set -euo pipefail

DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
OUT="$(mktemp -d)"
FAILED=0

sql() { psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1 "$@"; }

# Everything this script makes has an id starting 46ace203-, so it can all be found and removed.
id_of() { printf '46ace203-0000-4000-8000-%012d' "$1"; }
night_id() { printf '46ace203-0000-4000-8000-e%011d' "$1"; }
ORGANIZER="$(id_of 1)"

# Whether write_paired_round() takes who was checked in, as pair-round sends it now.
TAKES_CHECKINS="$(sql -c "select exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                            where n.nspname = 'public' and p.proname = 'write_paired_round'
                                              and 'p_checked_in' = any(p.proargnames))")"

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
delete from public.events where id::text like '46ace203-%';
delete from public.audit_log where actor_id::text like '46ace203-%';
delete from auth.users where id::text like '46ace203-%';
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

# Player $2 of night $1.
player() { id_of $(($1 * 10 + $2)); }

# Night $1: open, Swiss, three rounds, starting in two hours, with $2 spaces ('null' for no limit).
# Players 1 to 4 signed up and checked in; player 5 signed up after them, so waiting on a night
# with a limit, and not checked in.
night() {
  local id n
  id="$(night_id "$1")"
  {
    for n in 1 2 3 4 5; do person "$(player "$1" "$n")" "Race $1 Player $n"; done
    cat <<SQL
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings, spaces)
values ('$id', 'Race night $1', 'swiss', 'open', now() + interval '2 hours', now() - interval '1 hour',
        now() + interval '3 hours', '{"rounds": 3}', $2);
SQL
    for n in 1 2 3 4 5; do
      echo "insert into public.event_signups (event_id, user_id) values ('$id', '$(player "$1" "$n")');"
    done
    for n in 1 2 3 4; do
      echo "insert into public.event_checkins (event_id, user_id) values ('$id', '$(player "$1" "$n")');"
    done
  } | sql >/dev/null
}

# Pairing round 1 of night $1 as pair-round would from players 1 to 4: 1 against 2, 3 against 4.
pair_round_1() {
  local id boards checked_in=""
  id="$(night_id "$1")"
  boards="$(printf '[{"board": 1, "white": "%s", "black": "%s"}, {"board": 2, "white": "%s", "black": "%s"}]' \
    "$(player "$1" 1)" "$(player "$1" 2)" "$(player "$1" 3)" "$(player "$1" 4)")"
  if [ "$TAKES_CHECKINS" = t ]; then
    checked_in="$(printf ", p_checked_in => '[\"%s\", \"%s\", \"%s\", \"%s\"]'" \
      "$(player "$1" 1)" "$(player "$1" 2)" "$(player "$1" 3)" "$(player "$1" 4)")"
  fi
  echo "select 'paired: ' || (public.write_paired_round('$id', 1, '$boards', '[]', '$ORGANIZER'$checked_in) ->> 'created');"
}

# What a connection says before anything else: who is signed in, through the API's role.
as_user() {
  echo "set local role authenticated;"
  echo "select 'as $2' where set_config('request.jwt.claims', json_build_object('sub', '$1', 'role', 'authenticated')::text, true) is not null;"
}

# The organizer, whose writes for a player (a check-in, marking one as left, a bye) come through the
# functions, which mark them as their own. The second line says nothing: it only sets the mark.
as_organizer() {
  as_user "$ORGANIZER" 'the organizer'
  echo "select 1 where set_config('fscc.through_the_functions', 'on', true) is null;"
}

leave() {
  echo "delete from public.event_checkins where event_id = '$1' and user_id = '$2' returning 'left';"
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

# How many of night $1's rounds are paired, and whether player $2 is checked in and on a board.
where_is() {
  local id
  id="$(night_id "$1")"
  echo "select (select count(*) from public.rounds where event_id = '$id')
       || ' rounds, checked in ' || (select count(*) from public.event_checkins where event_id = '$id' and user_id = '$(player "$1" "$2")')
       || ', on a board ' || (select count(*) from public.games g join public.rounds r on r.id = g.round_id
                               where r.event_id = '$id' and '$(player "$1" "$2")' in (g.white_id, g.black_id))"
}

echo "1. A player is leaving when round 1 is paired with them"
night 1 null
N="$(night_id 1)"
race leave "begin;
$(as_user "$(player 1 4)" 'player 4')
$(leave "$N" "$(player 1 4)")
select pg_sleep(2);
commit;" "$(pair_round_1 1)" leave pairing
expect_said "pairing is refused, as who is checked in changed (FSC01)" leave-2.txt \
  'who is checked in changed while the round was being paired'
expect "the player has left, and nothing was paired" "$(where_is 1 4)" "0 rounds, checked in 0, on a board 0"

echo "2. On a night with a limit, an organizer is marking a player as left when round 1 is paired with them"
night 2 4
N="$(night_id 2)"
race markleft "begin;
$(as_organizer)
$(leave "$N" "$(player 2 4)")
select pg_sleep(2);
commit;" "$(pair_round_1 2)" 'mark left' pairing
expect_said "pairing is refused, as who is checked in changed (FSC01)" markleft-2.txt \
  'who is checked in changed while the round was being paired'
expect "the player has left, and nothing was paired" "$(where_is 2 4)" "0 rounds, checked in 0, on a board 0"

echo "3. An organizer is checking a fifth player in when round 1 is paired without them"
night 3 null
N="$(night_id 3)"
race arrive "begin;
$(as_organizer)
insert into public.event_checkins (event_id, user_id) values ('$N', '$(player 3 5)') returning 'checked in';
select pg_sleep(2);
commit;" "$(pair_round_1 3)" 'check-in' pairing
expect_said "pairing is refused, as who is checked in changed (FSC01), so it is paired again with them" arrive-2.txt \
  'who is checked in changed while the round was being paired'
expect "the fifth player is checked in, and nothing was paired without them" "$(where_is 3 5)" \
  "0 rounds, checked in 1, on a board 0"

echo "4. Round 1 is being paired when a player leaves"
night 4 null
N="$(night_id 4)"
race after "begin;
$(pair_round_1 4)
select pg_sleep(2);
commit;" "begin;
$(as_user "$(player 4 4)" 'player 4')
$(leave "$N" "$(player 4 4)")
commit;" pairing leave
expect_said "round 1 is paired" after-1.txt 'paired: true'
expect_said "and the leave, which waited, goes through" after-2.txt 'left'
expect "the player left after they were paired" "$(where_is 4 4)" "1 rounds, checked in 0, on a board 1"

echo "5. Round 1 is being paired on a night with a limit when a player leaves"
night 5 4
N="$(night_id 5)"
race afterlimit "begin;
$(pair_round_1 5)
select pg_sleep(2);
commit;" "begin;
$(as_user "$(player 5 4)" 'player 4')
$(leave "$N" "$(player 5 4)")
commit;" pairing leave
expect_said "round 1 is paired" afterlimit-1.txt 'paired: true'
expect_said "and the leave, which waited, goes through" afterlimit-2.txt 'left'
expect "the player left after they were paired" "$(where_is 5 4)" "1 rounds, checked in 0, on a board 1"

echo "6. On a night with no limit, an organizer asks for a bye for a player as that player leaves"
night 6 null
N="$(night_id 6)"
race askbye "begin;
$(as_organizer)
select 1 from public.events where id = '$N' for update;
select 'night held';
select pg_sleep(2);
select public.request_bye('$N', 2, '$(player 6 1)');
commit;" "$(leave "$N" "$(player 6 1)")" 'ask bye' leave
expect_said "the bye is refused as one for a player who is not checked in (FSC08)" askbye-1.txt \
  'a bye is asked for once the player is checked in'
expect "the player has left, with no bye" \
  "select (select count(*) from public.event_checkins where event_id = '$N' and user_id = '$(player 6 1)')
        + (select count(*) from public.bye_requests where event_id = '$N' and user_id = '$(player 6 1)')" "0"

echo "7. On a night with no limit, an organizer takes a player's bye back as that player leaves"
night 7 null
N="$(night_id 7)"
sql >/dev/null -c "insert into public.bye_requests (event_id, user_id, round) values ('$N', '$(player 7 1)', 2);"
race takeback "begin;
$(as_organizer)
select 1 from public.events where id = '$N' for update;
select 'night held';
select pg_sleep(2);
select public.withdraw_bye('$N', 2, '$(player 7 1)');
commit;" "$(leave "$N" "$(player 7 1)")" 'take back' leave
expect "the player has left, and the bye went with the check-in" \
  "select (select count(*) from public.event_checkins where event_id = '$N' and user_id = '$(player 7 1)')
        + (select count(*) from public.bye_requests where event_id = '$N' and user_id = '$(player 7 1)')" "0"

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED"
  exit 1
fi
echo "PASSED: no deadlock, and every night ended as it should"
