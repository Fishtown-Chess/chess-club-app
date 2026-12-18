#!/usr/bin/env bash
# Dumps a club database into a directory, in plain SQL, and checks the dump has what a restore
# needs. The backup workflow (.github/workflows/backup.yml) runs it against the hosted project,
# every week and before every deploy. The restore drill in docs/runbook.md and CI run it
# against the local database.
#
#   supabase/backup/dump.sh <directory>             the local database
#   supabase/backup/dump.sh <directory> --remote    the linked project (supabase link first)
#
# Run from the repository root.
#
# What lands in the directory:
#   data.sql        every row of public and auth (accounts and sign-in methods), but for
#                   public.signups (below). This is what a restore loads. Storage is left out: the
#                   app keeps no files there, and the postgres role cannot write its tables.
#   migrations.sql  the migrations that had been applied, with their text. Says how far to migrate
#                   before loading data.sql.
#   schema.sql      the schema as it was, to compare with what the migrations build. Not restored.
#   roles.sql       role settings, for reference. Not restored: a Supabase project makes its roles.
#   check.csv       supabase/backup/check.sql run against the database at the time of the dump:
#                   counts, standings, ratings. restore.sh compares the restored copy with it.
#   MANIFEST.txt    when, from where, the last migration, and a checksum of each file.
#
# The files hold players' emails. They are written with owner-only permissions and must never be
# uploaded or copied anywhere before they are encrypted.
set -euo pipefail

usage() {
  echo "usage: $0 <directory> [--remote]" >&2
  exit 2
}
[ $# -ge 1 ] && [ $# -le 2 ] || usage
out=$1
remote=""
if [ $# -eq 2 ]; then
  [ "$2" = "--remote" ] || usage
  remote="--remote"
fi

fail() {
  echo "::error::Backup is not usable: $1" >&2
  exit 1
}

umask 077
mkdir -p "$out"

check() {
  supabase db query $remote --read-only -o csv -f supabase/backup/check.sql > "$1"
}

# The check runs before and after the dumps. If the two answers differ, something was written
# while the dump ran (a result settling on pg_cron, say), so check.csv might not match data.sql.
# Then it tries again, up to three times.
attempt=1
while :; do
  check "$out/check.csv"
  # public.signups is a mailing list the first club's project held before the app was there. It
  # exists only on a hosted project that has one: no migration makes it, so restore.sh, which builds the schema from the
  # migrations and loads with ON_ERROR_STOP, would fail on its rows. It is not the app's
  # public.event_signups, which stays in.
  supabase db dump $remote --data-only --use-copy -s auth,public -x public.signups -f "$out/data.sql"
  supabase db dump $remote --data-only --use-copy -s supabase_migrations -f "$out/migrations.sql"
  supabase db dump $remote -f "$out/schema.sql"
  supabase db dump $remote --role-only -f "$out/roles.sql"
  check "$out/check-after.csv"
  if cmp -s "$out/check.csv" "$out/check-after.csv"; then
    rm "$out/check-after.csv"
    break
  fi
  if [ "$attempt" -ge 3 ]; then
    fail "the database kept changing while it was dumped. Try again when it is quiet."
  fi
  echo "The database changed during the dump. Dumping again."
  attempt=$((attempt + 1))
done

# A dump that ran but holds the wrong thing is worse than no dump, because it looks like one.
grep -q '^COPY "auth"."users" ' "$out/data.sql" || fail "data.sql has no accounts (auth.users)."
for table in profiles games seasons events rounds; do
  grep -q "^COPY \"public\".\"$table\" " "$out/data.sql" || fail "data.sql has no public.$table."
done
grep -q '^SET session_replication_role = replica;' "$out/data.sql" \
  || fail "data.sql does not switch triggers off, so restoring it would fire them."
grep -q '^accounts,' "$out/check.csv" || fail "check.csv is empty or did not run."

# Prints the first column of every row in one table's COPY block of a dump file.
rows_of() {
  awk -v header="COPY $2 " '
    index($0, header) == 1 { inside = 1; next }
    inside && $0 == "\\." { inside = 0 }
    inside { print $1 }
  ' "$1"
}

last_migration=$(rows_of "$out/migrations.sql" '"supabase_migrations"."schema_migrations"' | sort | tail -n 1)
[ -n "$last_migration" ] || fail "migrations.sql lists no applied migration."
accounts=$(rows_of "$out/data.sql" '"auth"."users"' | wc -l)

{
  echo "Club database backup"
  echo "taken_at: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  if [ -n "$remote" ]; then echo "from: the linked project"; else echo "from: the local database"; fi
  echo "commit: ${GITHUB_SHA:-$(git rev-parse HEAD 2>/dev/null || echo unknown)}"
  echo "run: ${GITHUB_RUN_ID:-none}"
  echo "last_migration: $last_migration"
  echo "accounts: $accounts"
  echo
  echo "sha256:"
  (cd "$out" && shasum -a 256 data.sql migrations.sql schema.sql roles.sql check.csv)
} > "$out/MANIFEST.txt"

cat "$out/MANIFEST.txt"
