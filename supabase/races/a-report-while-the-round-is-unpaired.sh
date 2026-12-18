#!/usr/bin/env bash
# A player's report, or a no-show claim, landing while an organizer takes the round back
# (unpairing), in two connections at once. pgTAP runs in one session and cannot hold two, so
# this is a script.
#
# unpair_round() held the night, looked for a game of the round with a result, a report or a claim,
# found none, and deleted the round. A report never touches the night, so one on its way was not
# seen: the delete waited for it, and once the report was saved deleted the game and the report
# with it. The player had been told it was saved, and the audit row recorded the game as never
# played. Now unpair_round() holds the round's games, in board order,
# before it looks, so a report on its way is waited for and then seen, and the round is not taken
# back. It holds them for update, the lock a delete takes: a report that comes after waits at its
# game's foreign key, before it holds anything the delete would then wait for, and is refused once
# the game is gone. Held for no key update, a report coming after would take the foreign key's key
# share and then wait at its trigger, while the delete waited for that key share: a deadlock.
#
# Four schedules, each on a night of its own with round 1 under way, one game, White against Black:
#   1. White's report is on its way when the round is unpaired;
#   2. Black's no-show claim is on its way when the round is unpaired;
#   3. the round is being unpaired when White reports: the report is refused, as for a game that is
#      not there;
#   4. the same with Black's claim.
# The first writer writes at once and holds its transaction open, or, unpairing, takes the locks
# unpair_round() takes before it looks (the night, and the round's games as the function holds
# them, read from its text) a moment early, so that the two meet in the same order every run.
# unpair_round() is called as unpair-round calls it, with the service role.
#
# From the repository root, with the local stack running:
#   supabase/races/a-report-while-the-round-is-unpaired.sh
#   DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres supabase/races/a-report-while-the-round-is-unpaired.sh
# It makes its own people and nights, removes them at the end, and exits 1 if Postgres found a
# deadlock or a night did not end as it should.
set -euo pipefail

DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
OUT="$(mktemp -d)"
FAILED=0

sql() { psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1 "$@"; }

# Everything this script makes has an id starting 46ace196-, so it can all be found and removed.
id_of() { printf '46ace196-0000-4000-8000-%012d' "$1"; }
night_id() { printf '46ace196-0000-4000-8000-e%011d' "$1"; }
game_id() { printf '46ace196-0000-4000-8000-a%011d' "$1"; }
ORGANIZER="$(id_of 1)"

# How unpair_round() holds the round's games before it looks at them: for update now,
# not at all in an older database.
UNPAIR_HOLDS="$(sql -c "select case when p.prosrc ~ 'for update of g' then 'for update of g'
                                   when p.prosrc ~ 'for no key update of g' then 'for no key update of g'
                                   else '' end
                          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                         where n.nspname = 'public' and p.proname = 'unpair_round'")"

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
delete from public.events where id::text like '46ace196-%';
delete from public.audit_log where actor_id::text like '46ace196-%';
delete from auth.users where id::text like '46ace196-%';
SQL
}
trap 'remove_everything; rm -rf "$OUT"' EXIT

# Anything left by a run that was stopped part way.
remove_everything
{
  person "$ORGANIZER" "Race Organizer"
  echo "update public.roles set role = 'organizer' where user_id = '$ORGANIZER';"
} | sql >/dev/null

# Night $1: open, Swiss, starting in two hours. Players $1 * 10 + 1 (White) and + 2 (Black) checked
# in, and round 1 under way with their game on board 1, no result yet.
night() {
  local id white black
  id="$(night_id "$1")"
  white="$(id_of $(($1 * 10 + 1)))"
  black="$(id_of $(($1 * 10 + 2)))"
  {
    person "$white" "Race $1 White"
    person "$black" "Race $1 Black"
    cat <<SQL
insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings)
values ('$id', 'Race night $1', 'swiss', 'open', now() + interval '2 hours', now() - interval '1 hour',
        now() + interval '3 hours', '{"rounds": 3}');
insert into public.event_checkins (event_id, user_id) values ('$id', '$white'), ('$id', '$black');
with round as (
  insert into public.rounds (event_id, number, status) values ('$id', 1, 'in_progress') returning id
)
insert into public.games (id, round_id, board, white_id, black_id)
select '$(game_id "$1")', round.id, 1, '$white', '$black' from round;
SQL
  } | sql >/dev/null
}

# What a connection says before anything else: who is signed in, through the API's role.
as_user() {
  echo "set local role authenticated;"
  echo "select 'as $2' where set_config('request.jwt.claims', json_build_object('sub', '$1', 'role', 'authenticated')::text, true) is not null;"
}

report_of() {
  echo "insert into public.result_submissions (game_id, submitted_by, result) values ('$1', '$2', '1-0');"
}
claim_of() {
  echo "insert into public.no_show_claims (game_id, claimed_by, absent_user_id) values ('$1', '$2', '$3');"
}
unpair() {
  echo "select 'unpaired: ' || (public.unpair_round('$1', 1, '$ORGANIZER') ->> 'deleted');"
}
# What unpair_round() holds before it looks at night $1's round 1, taken a moment early.
unpair_holds() {
  echo "select 1 from public.events where id = '$1' for update;"
  if [ -n "$UNPAIR_HOLDS" ]; then
    echo "select 1 from public.games g join public.rounds r on r.id = g.round_id
           where r.event_id = '$1' and r.number = 1 order by g.board, g.id $UNPAIR_HOLDS;"
  fi
  echo "select 'round held';"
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

rounds_of() { echo "select count(*) from public.rounds where event_id = '$1'"; }

# What schedules 3 and 4 end with, for race $1 on night $2, whose $5 went into table $3 for game $4.
# Holding the round's games, unpairing goes first, and the write is refused at its game. In an
# older database unpairing held only the night, which a report or a claim never waits for: the write
# went first and the round was not taken back, which loses nothing.
late_outcome() {
  if [ -n "$UNPAIR_HOLDS" ]; then
    expect_said "the round is taken back" "$1-1.txt" 'unpaired: true'
    expect_said "and the $5 is refused, its game being gone (23503)" "$1-2.txt" 'violates foreign key constraint'
    expect "nothing of the round is left" \
      "select ($(rounds_of "$2")) || ' ' || (select count(*) from public.$3 where game_id = '$4')" "0 0"
  else
    expect_said "unpairing holds the night only, so the $5 goes first and unpairing is refused (FSC02)" \
      "$1-1.txt" 'round 1 has started: board 1'
    expect "the round and the $5 are kept" \
      "select ($(rounds_of "$2")) || ' ' || (select count(*) from public.$3 where game_id = '$4')" "1 1"
  fi
}

echo "1. White's report is on its way when the round is unpaired"
night 1
N="$(night_id 1)"
G="$(game_id 1)"
race report "begin;
$(as_user "$(id_of 11)" 'White')
$(report_of "$G" "$(id_of 11)")
select 'reported, held';
select pg_sleep(2);
commit;" "$(unpair "$N")" report unpair
expect_said "unpairing is refused, as the round has started (FSC02)" report-2.txt 'round 1 has started: board 1'
expect "the round is still there" "$(rounds_of "$N")" "1"
expect "and so is White's report, with the game reported" \
  "select count(*) || ' ' || (select result_status from public.games where id = '$G')
     from public.result_submissions where game_id = '$G'" "1 submitted"

echo "2. Black's no-show claim is on its way when the round is unpaired"
night 2
N="$(night_id 2)"
G="$(game_id 2)"
race claim "begin;
$(as_user "$(id_of 22)" 'Black')
$(claim_of "$G" "$(id_of 22)" "$(id_of 21)")
select 'claimed, held';
select pg_sleep(2);
commit;" "$(unpair "$N")" claim unpair
expect_said "unpairing is refused, as the round has started (FSC02)" claim-2.txt 'round 1 has started: board 1'
expect "the round is still there, and so is the claim" \
  "select ($(rounds_of "$N")) || ' ' || (select count(*) from public.no_show_claims where game_id = '$G')" "1 1"

echo "3. The round is being unpaired when White reports"
night 3
N="$(night_id 3)"
G="$(game_id 3)"
race late "begin;
$(unpair_holds "$N")
select pg_sleep(2);
$(unpair "$N")
commit;" "begin;
$(as_user "$(id_of 31)" 'White')
$(report_of "$G" "$(id_of 31)")
select 'reported';
commit;" unpair report
late_outcome late "$N" result_submissions "$G" report

echo "4. The round is being unpaired when Black claims White never came"
night 4
N="$(night_id 4)"
G="$(game_id 4)"
race lateclaim "begin;
$(unpair_holds "$N")
select pg_sleep(2);
$(unpair "$N")
commit;" "begin;
$(as_user "$(id_of 42)" 'Black')
$(claim_of "$G" "$(id_of 42)" "$(id_of 41)")
select 'claimed';
commit;" unpair claim
late_outcome lateclaim "$N" no_show_claims "$G" claim

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED"
  exit 1
fi
echo "PASSED: no deadlock, and every night ended as it should"
