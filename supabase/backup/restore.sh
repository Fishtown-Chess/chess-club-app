#!/usr/bin/env bash
# Restores a backup made by dump.sh into the LOCAL database, replacing everything in it.
# Only ever the local stack: `supabase db reset` without --remote, and psql inside the local
# database container. To restore into a hosted project, see docs/runbook.md, "Backups".
#
#   supabase/backup/restore.sh <directory>
#
# <directory> holds the decrypted files: MANIFEST.txt, data.sql and the rest. Run from the
# repository root with the local database started (`supabase start` or `supabase db start`).
#
# What it does:
#   1. Checks every file against the checksums in MANIFEST.txt.
#   2. Empties the local database and applies the migrations up to the backup's last one,
#      without the seed. The migrations bring back what a data dump does not carry: the trigger
#      that gives each new account a profile, the pg_cron job that settles results, the grants
#      and the policies.
#   3. Empties the public tables the migrations may have put rows in (empty-public.sql), then loads
#      data.sql, in one transaction, with triggers off, so the rows go back exactly as they were:
#      no profile is made twice and no rating is worked out again.
#   4. Runs check.sql against the restored copy and fails unless it matches the backup's
#      check.csv line for line. The answer is kept beside it as check-restored.csv.
set -euo pipefail

if [ $# -ne 1 ]; then
  echo "usage: $0 <directory>" >&2
  exit 2
fi
dir=$1

fail() {
  echo "restore: $1" >&2
  exit 1
}

[ -f "$dir/MANIFEST.txt" ] || fail "no MANIFEST.txt in $dir. Is it a decrypted backup?"
[ -f "$dir/data.sql" ] || fail "no data.sql in $dir."
[ -f "$dir/check.csv" ] || fail "no check.csv in $dir."

echo "Checking the files against MANIFEST.txt"
(cd "$dir" && sed -n '/^sha256:/,$p' MANIFEST.txt | tail -n +2 | shasum -a 256 --check --strict) \
  || fail "a file does not match its checksum. Do not restore from it."

last_migration=$(sed -n 's/^last_migration: //p' "$dir/MANIFEST.txt")
[ -n "$last_migration" ] || fail "MANIFEST.txt names no last migration."
ls supabase/migrations/"${last_migration}"_*.sql > /dev/null 2>&1 \
  || fail "migration $last_migration is not in supabase/migrations. Pull main and try again."

project_id=$(sed -n 's/^project_id = "\(.*\)"/\1/p' supabase/config.toml)
container="supabase_db_${project_id}"
docker inspect "$container" > /dev/null 2>&1 \
  || fail "the local database ($container) is not running. Run 'supabase start' first."

echo "Emptying the local database and migrating it to $last_migration"
supabase db reset --no-seed --version "$last_migration"

echo "Loading data.sql"
# The migrations may have put rows in, such as the club's league; empty-public.sql takes them out
# first, in the same transaction, so the backup alone decides what is there.
cat supabase/backup/empty-public.sql "$dir/data.sql" \
  | docker exec -i "$container" psql -X -q -U postgres -v ON_ERROR_STOP=1 --single-transaction > /dev/null

echo "Comparing the restored copy with check.csv, taken when the backup was"
supabase db query --read-only -o csv -f supabase/backup/check.sql > "$dir/check-restored.csv"
# Only the names of the parts that differ are printed, because the lines hold players' names and
# this runs in CI logs too. The whole difference is kept in check.diff, beside the backup.
if ! diff "$dir/check.csv" "$dir/check-restored.csv" > "$dir/check.diff"; then
  echo "These parts of the check differ:" >&2
  sed -n 's/^[<>] \([^,]*\),.*/  \1/p' "$dir/check.diff" | sort -u >&2
  fail "the restored copy does not match the backup. Do not use it. The lines are in $dir/check.diff."
fi
rm "$dir/check.diff"
echo "Restored. Every count, standing and rating matches the backup."
