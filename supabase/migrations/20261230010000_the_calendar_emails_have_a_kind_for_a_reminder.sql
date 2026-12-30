-- The calendar emails gain a kind: `reminder`, sent some hours before a night to each player with a
-- space on it, for a club that has turned reminders on.
--
-- Only the kind is added here. Postgres will not let a new value of an enum be used in the
-- transaction that adds it, so everything that queues, takes and drops a reminder is the next
-- migration.
alter type public.calendar_email_kind add value if not exists 'reminder';
