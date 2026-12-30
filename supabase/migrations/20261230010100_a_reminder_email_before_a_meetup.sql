-- A reminder email some hours before a meetup, for a club that turns it on.
--
-- A player who signs up for a night gets one email at that moment. Someone who signed up a week
-- ahead then hears nothing until the night, unless it moves or is cancelled. A club can now have
-- everyone with a space reminded a number of hours before the start: the confirmation over again,
-- under a line that says how soon the night is.
--
-- Off unless the club sets it. Two columns on the settings row turn it on: how many hours ahead
-- (`reminder_hours`), and where the club's edge functions answer (`functions_url`), which the
-- database has no other way to know. With `reminder_hours` empty nothing here does anything.
--
-- What is new for the app: something sends on the clock. Every other calendar email goes out from
-- the write that queued it, so no timer was needed. A reminder has no write to ride on, so a job
-- every five minutes queues what is due and then asks `emails-due` for the send, the same send any
-- signed-in member can already ask for. It shows that function a key the database makes for
-- itself and keeps in Vault: nobody is handed it, and all it opens is "send what is due". No key
-- that reads or writes the database is stored anywhere for this.
--
-- The rules:
--   - One reminder a player a night, ever. A night that moves after its reminder went sends the
--     move's email and no second reminder; one that moves before follows the new time.
--   - Only a player with a space, who has had it since before the reminder's hours began. Someone
--     who signs up, or is moved in from the waitlist, inside those hours has just been sent an
--     email that says the same.
--   - Not on the waitlist, not with calendar emails off, not once checked in, not for a night that
--     is not open. What takes the emails drops a queued reminder for the same reasons, and a
--     cancellation drops it as it drops a confirmation.
--   - Inside the same daily limit as the other calendar emails, and after them: a cancellation, a
--     move, a "You're in" and a confirmation all go first.

-- 1. The switch ---------------------------------------------------------------------------------------------

alter table public.club_settings
  add column reminder_hours smallint,
  add column functions_url text,
  add constraint club_settings_reminder_hours_is_within_a_week check (reminder_hours between 1 and 168),
  add constraint club_settings_functions_url_is_an_address check (functions_url ~ '^https?://[^[:space:]]*[^[:space:]/]$');

comment on column public.club_settings.reminder_hours is
  'How many hours before a night starts each player with a space is sent a reminder email: 8 for the morning of an evening meetup. Empty, the default, no reminder is sent.';
comment on column public.club_settings.functions_url is
  'Where the club''s edge functions answer, with no slash at the end: https://<project-ref>.supabase.co/functions/v1. The reminders'' job asks emails-due there for the send. Empty, a reminder is still queued and goes with the next send anything else asks for.';

-- 2. One reminder a player a night ----------------------------------------------------------------------------

create unique index email_outbox_one_reminder_idx on public.email_outbox (event_id, user_id) where kind = 'reminder';
comment on index public.email_outbox_one_reminder_idx is
  'A player is reminded of a night once, however it went: a reminder sent, dropped or given up is not queued again.';

comment on table public.email_outbox is
  'Calendar emails waiting to go, and how each went. Written by triggers, and by the reminders'' job (remind_of_meetups()); read and settled only by the edge functions that send, through claim_calendar_emails() and finish_calendar_email(), straight after the write that queued them. No API role reads it.';
comment on column public.email_outbox.skipped_at is
  'When it was dropped unsent, with why in error: emails turned off, no address, no longer signed up, the night started or changed back, or for a "You''re in" or a reminder, back on the waitlist or already checked in.';

-- 3. The key the job shows the function ------------------------------------------------------------------------

create function public.email_timer_key()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
begin
  select s.decrypted_secret into v_key from vault.decrypted_secrets s where s.name = 'email_timer_key';
  if v_key is null then
    v_key := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    perform vault.create_secret(v_key, 'email_timer_key', 'What the reminders'' job shows emails-due. Made by the database for itself; it opens "send what is due" and nothing else.');
  end if;
  return v_key;
end;
$$;
comment on function public.email_timer_key() is
  'The key the reminders'' job shows emails-due, from Vault, made the first time it is asked for. For remind_of_meetups(); not callable through the API or by the service role.';

create function public.email_timer_key_is(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_key, '') <> ''
     and exists (select 1 from vault.decrypted_secrets s where s.name = 'email_timer_key' and s.decrypted_secret = p_key);
$$;
comment on function public.email_timer_key_is(text) is
  'Whether p_key is the key the reminders'' job shows emails-due. False while no reminder has ever been due, since the key is made then. Service role only.';

-- 4. The job ---------------------------------------------------------------------------------------------------

create function public.remind_of_meetups()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hours smallint;
  v_url text;
  v_ahead interval;
  v_queued integer;
begin
  select c.reminder_hours, c.functions_url into v_hours, v_url from public.club_settings c;
  if v_hours is null then
    return 0;
  end if;
  v_ahead := make_interval(hours => v_hours);

  with queued as (
    insert into public.email_outbox (user_id, kind, event_id)
    select s.user_id, 'reminder', e.id
      from public.events e
      join public.event_signups s on s.event_id = e.id
      join public.profiles p on p.id = s.user_id
     where e.status = 'open'
       and e.starts_at > now()
       and e.starts_at - v_ahead <= now()
       and s.place = 'in'
       and greatest(s.created_at, s.moved_in_at) <= e.starts_at - v_ahead
       and p.calendar_emails and p.removed_at is null
       and not exists (select 1 from public.event_checkins c where c.event_id = e.id and c.user_id = s.user_id)
       and not exists (select 1 from public.email_outbox o where o.event_id = e.id and o.user_id = s.user_id and o.kind = 'reminder')
    on conflict do nothing
    returning 1
  )
  select count(*)::integer into v_queued from queued;

  -- The ask, while a reminder is due for a night still to come: one queued just now, or one left
  -- from an earlier run (the day's limit was reached, or the send failed and it is due again). The
  -- send takes everything due, so another email that was waiting goes with it.
  if v_url is not null and exists (
       select 1
         from public.email_outbox o
         join public.events e on e.id = o.event_id
        where o.kind = 'reminder' and public.email_is_queued(o) and o.next_attempt_at <= now() and e.starts_at > now()
     ) then
    perform net.http_post(
      url := v_url || '/emails-due',
      body := jsonb_build_object('timer_key', public.email_timer_key()),
      headers := '{"Content-Type": "application/json"}'::jsonb,
      timeout_milliseconds := 10000);
  end if;
  return v_queued;
end;
$$;
comment on function public.remind_of_meetups() is
  'The meetup-reminders job, every five minutes: for a club with reminder_hours set, queues one reminder email for each player who has had a space on an open night since before those hours began, once the night is that close, and then asks emails-due at functions_url for the send, with the database''s own key. Does nothing while reminder_hours is empty. Answers how many it queued.';

-- 5. What takes the emails, and what a cancellation drops --------------------------------------------------------

-- As before, with a reminder dropped for the reasons a "You're in" is (the sign-up gone, the night
-- not open, back on the waitlist, already checked in) and handed over after a confirmation.
create or replace function public.claim_calendar_emails(p_limit integer) returns setof jsonb
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_limits record;
  v_room integer;
  v_ids bigint[];
begin
  select * into v_limits from public.calendar_email_limits();

  update public.email_outbox o set skipped_at = now(), error = 'calendar emails are off'
   where public.email_is_queued(o)
     and not exists (select 1 from public.profiles p where p.id = o.user_id and p.calendar_emails);
  update public.email_outbox o set skipped_at = now(), error = 'no email address'
   where public.email_is_queued(o)
     and not exists (select 1 from auth.users u where u.id = o.user_id and coalesce(u.email, '') <> '');
  update public.email_outbox o set skipped_at = now(), error = 'no longer signed up'
   where public.email_is_queued(o) and o.kind in ('signup', 'moved', 'moved_in', 'reminder')
     and not exists (select 1 from public.event_signups s where s.event_id = o.event_id and s.user_id = o.user_id);
  update public.email_outbox o set skipped_at = now(), error = 'no longer signed up for the season'
   where public.email_is_queued(o) and o.kind = 'season'
     and not exists (select 1 from public.season_signups s where s.season_id = o.season_id and s.user_id = o.user_id);
  update public.email_outbox o set skipped_at = now(), error = 'the night has started'
   where public.email_is_queued(o) and o.kind <> 'season'
     and exists (select 1 from public.events e where e.id = o.event_id and e.starts_at <= now());
  update public.email_outbox o set skipped_at = now(), error = 'the night is not open'
   where public.email_is_queued(o) and o.kind in ('signup', 'moved', 'moved_in', 'reminder')
     and exists (select 1 from public.events e where e.id = o.event_id and e.status <> 'open');
  update public.email_outbox o set skipped_at = now(), error = 'the night is not cancelled now'
   where public.email_is_queued(o) and o.kind = 'cancelled'
     and exists (select 1 from public.events e where e.id = o.event_id and e.status <> 'cancelled');
  update public.email_outbox o set skipped_at = now(), error = 'the night is back where it was'
   where public.email_is_queued(o) and o.kind = 'moved'
     and exists (
       select 1 from public.events e
        where e.id = o.event_id
          and (e.starts_at, e.location, e.address)
              is not distinct from ((o.payload #>> '{was,starts_at}')::timestamptz, o.payload #>> '{was,location}', o.payload #>> '{was,address}')
     );
  update public.email_outbox o set skipped_at = now(), error = 'back on the waitlist'
   where public.email_is_queued(o) and o.kind in ('moved_in', 'reminder')
     and exists (select 1 from public.event_signups s where s.event_id = o.event_id and s.user_id = o.user_id and s.place <> 'in');
  update public.email_outbox o set skipped_at = now(), error = 'already checked in'
   where public.email_is_queued(o) and o.kind in ('moved_in', 'reminder')
     and exists (select 1 from public.event_checkins c where c.event_id = o.event_id and c.user_id = o.user_id);

  v_room := least(
    greatest(coalesce(p_limit, 0), 0),
    v_limits.per_run,
    v_limits.per_day - (select count(*)::integer from public.email_outbox o where o.sent_at > now() - interval '24 hours')
  );
  if v_room <= 0 then
    return;
  end if;

  -- Chosen first and written second, as fill_spaces() does: a "limit ... skip locked" subquery joined
  -- to an update may be run again for each row.
  select coalesce(array_agg(due.id), '{}'::bigint[]) into v_ids
    from (
      select o.id
        from public.email_outbox o
       where public.email_is_queued(o) and o.next_attempt_at <= now()
       order by case o.kind when 'cancelled' then 0 when 'moved' then 1 when 'moved_in' then 2 when 'signup' then 3 when 'reminder' then 4 else 5 end, o.created_at, o.id
       limit v_room
         for update skip locked
    ) due;
  update public.email_outbox o
     set attempts = o.attempts + 1, next_attempt_at = now() + interval '10 minutes'
   where o.id = any(v_ids);

  return query
    select jsonb_build_object(
             'id', o.id,
             'kind', o.kind,
             'attempts', o.attempts,
             'email', u.email,
             'display_name', p.display_name,
             'link_token', t.link_token,
             'feed_token', t.feed_token,
             'payload', o.payload,
             'night', case when o.event_id is not null then public.calendar_night(o.event_id, o.user_id) end,
             'season', case when o.season_id is not null then (
               select jsonb_build_object(
                        'id', se.id,
                        'name', se.name,
                        'nights', coalesce((
                          select jsonb_agg(public.calendar_night(e.id, o.user_id) order by e.starts_at, e.id)
                            from public.events e
                            join public.event_signups s on s.event_id = e.id and s.user_id = o.user_id
                           where e.season_id = se.id and e.status = 'open' and e.starts_at > now()
                        ), '[]'::jsonb))
                 from public.seasons se where se.id = o.season_id) end)
      from public.email_outbox o
      join public.profiles p on p.id = o.user_id
      join auth.users u on u.id = o.user_id
      left join public.calendar_tokens t on t.user_id = o.user_id
     where o.id = any(v_ids)
     order by case o.kind when 'cancelled' then 0 when 'moved' then 1 when 'moved_in' then 2 when 'signup' then 3 when 'reminder' then 4 else 5 end, o.created_at, o.id;
end;
$$;
comment on function public.claim_calendar_emails(integer) is
  'For the functions that send: skips what should no longer go, then takes up to p_limit due emails within the daily and per-take limits, most urgent first (cancelled, moved, moved in, sign-up, reminder, season), and answers each with the address, the links'' tokens and the night or season as it stands. Service role only.';

-- As before, with a queued reminder dropped by a cancellation. A move leaves a queued reminder
-- alone and sends its own email as well: the reminder says the night as it now stands, and only the
-- move's email says that it changed.
create or replace function public.events_queue_changes() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if new.starts_at <= now() then
    return null;
  end if;
  if old.status = 'open' and new.status = 'cancelled' then
    update public.email_outbox o
       set skipped_at = now(), error = 'the night was cancelled'
     where o.event_id = new.id and o.kind in ('signup', 'moved', 'moved_in', 'reminder') and public.email_is_queued(o);
    insert into public.email_outbox (user_id, kind, event_id)
    select s.user_id, 'cancelled', new.id
      from public.event_signups s
      join public.profiles p on p.id = s.user_id
     where s.event_id = new.id and p.calendar_emails and p.removed_at is null;
    return null;
  end if;
  if old.status = 'open' and new.status = 'open'
     and (new.starts_at, new.location, new.address) is distinct from (old.starts_at, old.location, old.address) then
    insert into public.email_outbox (user_id, kind, event_id, payload)
    select s.user_id, 'moved', new.id,
           jsonb_build_object('was', jsonb_build_object('starts_at', old.starts_at, 'location', old.location, 'address', old.address))
      from public.event_signups s
      join public.profiles p on p.id = s.user_id
     where s.event_id = new.id and p.calendar_emails and p.removed_at is null
       and not exists (
         select 1 from public.email_outbox o
          where o.user_id = s.user_id and o.event_id = new.id and o.kind in ('signup', 'moved', 'moved_in') and public.email_is_queued(o)
       );
  end if;
  return null;
end;
$$;
comment on function public.events_queue_changes() is
  'Queues a short email to everyone signed up when an open night still to come moves (start or place) or is cancelled. A queued confirmation or "You''re in" stands in for the move''s email, and a cancellation drops those and a queued reminder. Triggers only.';

-- 6. Who may call what, and the job's schedule -------------------------------------------------------------------

revoke execute on function public.email_timer_key() from public, anon, authenticated, service_role;
revoke execute on function public.email_timer_key_is(text) from public, anon, authenticated;
grant execute on function public.email_timer_key_is(text) to service_role;
revoke execute on function public.remind_of_meetups() from public, anon, authenticated;
grant execute on function public.remind_of_meetups() to service_role;

select cron.schedule('meetup-reminders', '*/5 * * * *', $job$select public.remind_of_meetups()$job$);
