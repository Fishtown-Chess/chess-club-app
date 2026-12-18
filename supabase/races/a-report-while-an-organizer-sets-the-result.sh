#!/usr/bin/env bash
# A player's report, or a no-show claim, landing while an organizer makes the same game's result
# final, in two connections at once. pgTAP runs in one session and cannot hold two, so this
# is a script.
#
# A report's trigger read the game without a lock, saw it pending, and then updated it by its id
# alone. With an organizer's final result on its way to the same game, the update waited for it,
# and once it was saved went through anyway: the game went from final back to reported, with the
# player's result, and the rating the final result moved was replayed away. The organizer's screen
# had already said it was saved. A no-show claim's trigger read the game the same way, so a claim
# could stand against a game that had just become final. Now both
# triggers hold the game before they read it, so the second to come reads what the first saved.
#
# Three schedules, each on a night of its own with one game, White against Black:
#   1. an organizer makes the result final and has not saved yet when White reports a win;
#   2. the same, when Black claims White never came;
#   3. White's report is on its way when the organizer makes the result final: the organizer's
#      result stands, as it always did.
# The first writer writes at once and holds its transaction open, so that the two meet in the same
# order every run.
#
# From the repository root, with the local stack running:
#   supabase/races/a-report-while-an-organizer-sets-the-result.sh
#   DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres supabase/races/a-report-while-an-organizer-sets-the-result.sh
# It makes its own people and nights, removes them at the end, and exits 1 if Postgres found a
# deadlock or a game did not end as it should.
set -euo pipefail

DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
OUT="$(mktemp -d)"
FAILED=0

sql() { psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1 "$@"; }

# Everything this script makes has an id starting 46ace195-, so it can all be found and removed.
id_of() { printf '46ace195-0000-4000-8000-%012d' "$1"; }
night_id() { printf '46ace195-0000-4000-8000-e%011d' "$1"; }
game_id() { printf '46ace195-0000-4000-8000-a%011d' "$1"; }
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
delete from public.events where id::text like '46ace195-%';
delete from public.audit_log where actor_id::text like '46ace195-%';
delete from auth.users where id::text like '46ace195-%';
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

# The game's result and status, and how many lines of rating history it moved.
game_now() {
  echo "select coalesce(g.result::text, 'no result') || ' ' || g.result_status || ', rated ' ||
            (select count(*) from public.rating_history h where h.game_id = g.id)
          from public.games g where g.id = '$1'"
}

echo "1. An organizer makes the result final, and White reports a win before it is saved"
night 1
G="$(game_id 1)"
race report "begin;
$(as_user "$ORGANIZER" 'the organizer')
update public.games set result = '0-1', result_status = 'final' where id = '$G';
select 'final, held';
select pg_sleep(2);
commit;" "begin;
$(as_user "$(id_of 11)" 'White')
insert into public.result_submissions (game_id, submitted_by, result) values ('$G', '$(id_of 11)', '1-0');
select 'reported';
commit;" organizer report
if grep -q 'already has a result (final)' "$OUT/report-2.txt"; then
  echo "  ok: the report is refused as one for a game that has a result (23505)"
else
  echo "  FAILED: the report should have been refused with 23505"
  FAILED=1
fi
expect "the organizer's result stands, and is rated" "$(game_now "$G")" "0-1 final, rated 2"
expect "and the report was not kept" "select count(*) from public.result_submissions where game_id = '$G'" "0"

echo "2. An organizer makes the result final, and Black claims White never came before it is saved"
night 2
G="$(game_id 2)"
race claim "begin;
$(as_user "$ORGANIZER" 'the organizer')
update public.games set result = '1/2-1/2', result_status = 'final' where id = '$G';
select 'final, held';
select pg_sleep(2);
commit;" "begin;
$(as_user "$(id_of 22)" 'Black')
insert into public.no_show_claims (game_id, claimed_by, absent_user_id) values ('$G', '$(id_of 22)', '$(id_of 21)');
select 'claimed';
commit;" organizer claim
if grep -q 'is already final' "$OUT/claim-2.txt"; then
  echo "  ok: the claim is refused as one against a game that is final (23514)"
else
  echo "  FAILED: the claim should have been refused with 23514"
  FAILED=1
fi
expect "the organizer's result stands, and is rated" "$(game_now "$G")" "1/2-1/2 final, rated 2"
expect "and no claim holds the night up" "select count(*) from public.no_show_claims where game_id = '$G'" "0"

echo "3. White's report is on its way when the organizer makes the result final"
night 3
G="$(game_id 3)"
race after "begin;
$(as_user "$(id_of 31)" 'White')
insert into public.result_submissions (game_id, submitted_by, result) values ('$G', '$(id_of 31)', '1-0');
select 'reported, held';
select pg_sleep(2);
commit;" "begin;
$(as_user "$ORGANIZER" 'the organizer')
update public.games set result = '0-1', result_status = 'final' where id = '$G' returning 'final';
commit;" report organizer
expect "the organizer's result, saved second, stands and is rated" "$(game_now "$G")" "0-1 final, rated 2"
expect "and the report is kept beside it, as it always was" \
  "select count(*) from public.result_submissions where game_id = '$G'" "1"

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED"
  exit 1
fi
echo "PASSED: no deadlock, and every game ended as it should"
