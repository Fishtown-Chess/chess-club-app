-- Run just before a backup's data.sql, in the same transaction (restore.sh and the runbook's
-- hosted restore do). The migrations that build an empty database can put rows in it, such as
-- the club's one league; data.sql carries those rows too, so loading
-- it on top would fail on their keys. Emptying the tables of the public schema first makes the
-- backup alone decide what is there. public.signups is left alone: the dump leaves it out
-- (dump.sh, -x public.signups), so it is not the backup's to replace. auth is not touched: the
-- migrations put nothing in it.
do $$
declare
  t text;
begin
  select string_agg(format('%I.%I', schemaname, tablename), ', ')
    into t
    from pg_tables
   where schemaname = 'public' and tablename <> 'signups';
  if t is not null then
    execute 'truncate table ' || t || ' cascade';
  end if;
end
$$;
