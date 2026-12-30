-- An organizer's writes at the door are written through an edge function, not by the browser:
-- a player checked in or out, a waiting player moved up, and a player's name fixed. An organizer's
-- writes go through functions, one group at a time, and this is the fifth and last group.
--
-- A player checks themselves in and out through the same table, and saves their own name on the
-- same row. Only the organizer's path moves, and the database tells the two apart by whose row it
-- is: a check-in, or a name, of the caller's own is the browser's write as it was, and anyone else's
-- comes through the `check-in` function, which writes as the organizer.
--
-- 1. The writes, for the function: check_in_as(), check_out_as(), move_up_as() and
--    rename_player_as(). Each signs the transaction in as the organizer (speak_for()) and writes as
--    `authenticated`, so the policies decide who may, the triggers still seat a late arrival, move a
--    waitlist on and keep one member to a name, and the audit log still names them.
-- 2. The browser's own version is refused (42501): a row of event_checkins put in or taken out for
--    somebody else, a display_name changed on somebody else's profile, and move_up() for everyone.
--
-- "Move up" queues a "You're in" email. The browser used to ask for it with a second call; the
-- function sends it itself, once the move is written.
--
-- Nothing is granted to anon. pgTAP 95.

-- 1. The writes ----------------------------------------------------------------------------------------------

-- A player checked in. Checked in already, on another phone or by a second tap, is no failure and
-- changes nothing.
create function public.check_in_as(p_actor uuid, p_event uuid, p_player uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_role text := current_setting('role');
  v_claims text := public.speak_for(p_actor);
  v_changed boolean := true;
begin
  perform set_config('role', 'authenticated', true);
  begin
    insert into public.event_checkins (event_id, user_id) values (p_event, p_player);
  exception when unique_violation then
    v_changed := false;
  end;
  perform set_config('role', v_role, true);
  perform public.stop_speaking(v_claims);
  return jsonb_build_object('changed', v_changed);
end;
$$;
comment on function public.check_in_as(uuid, uuid, uuid) is
  'For the check-in function: p_actor checks p_player in to night p_event. Written as p_actor, so the check-in policies (the night''s organizers and the admins check anyone in, at any time, over the limit) and triggers decide as they did for the browser: 42501 for someone who does not run the night, FSB01 for a player a ban keeps out. Answers {changed}: false when they were checked in already. Service role only.';
revoke execute on function public.check_in_as(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.check_in_as(uuid, uuid, uuid) to service_role;

-- A check-in taken back. The delete removes nothing when the policy gives them no such row, which
-- is no error, so the answer says whether the check-in is still there: gone already is no failure,
-- and still there is a refusal.
create function public.check_out_as(p_actor uuid, p_event uuid, p_player uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_role text := current_setting('role');
  v_claims text := public.speak_for(p_actor);
  v_rows integer;
begin
  perform set_config('role', 'authenticated', true);
  delete from public.event_checkins c where c.event_id = p_event and c.user_id = p_player;
  get diagnostics v_rows = row_count;
  perform set_config('role', v_role, true);
  perform public.stop_speaking(v_claims);
  return jsonb_build_object(
    'changed', v_rows = 1,
    'checkedIn', exists (select 1 from public.event_checkins c where c.event_id = p_event and c.user_id = p_player)
  );
end;
$$;
comment on function public.check_out_as(uuid, uuid, uuid) is
  'For the check-in function: p_actor takes back p_player''s check-in to night p_event. Written as p_actor, so the check-in policy (the night''s organizers and the admins) and triggers decide as they did for the browser. Answers {changed, checkedIn}: changed false and checkedIn false when the check-in was gone already; changed false and checkedIn true when the policy kept it from them. Service role only.';
revoke execute on function public.check_out_as(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.check_out_as(uuid, uuid, uuid) to service_role;

create function public.move_up_as(p_actor uuid, p_event uuid, p_player uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_claims text := public.speak_for(p_actor);
  v_answer jsonb;
begin
  select jsonb_build_object('moved', m.moved, 'overTheLimit', m.over_the_limit, 'waitingAhead', m.waiting_ahead)
    into v_answer
    from public.move_up(p_event, p_player) m;
  perform public.stop_speaking(v_claims);
  return v_answer;
end;
$$;
comment on function public.move_up_as(uuid, uuid, uuid) is
  'For the check-in function: p_actor gives the waiting p_player a space on night p_event now. Asked as p_actor, so move_up() checks they run the night, refuses as it did for the browser (42501, P0002, 22023) and audits it in their name. Answers {moved, overTheLimit, waitingAhead}: moved false when they no longer wait. Service role only.';
revoke execute on function public.move_up_as(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.move_up_as(uuid, uuid, uuid) to service_role;

-- A name fixed at the table. An account that has been removed keeps the name it was left with.
create function public.rename_player_as(p_actor uuid, p_player uuid, p_name text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_role text := current_setting('role');
  v_claims text := public.speak_for(p_actor);
  v_rows integer;
begin
  perform set_config('role', 'authenticated', true);
  update public.profiles p
     set display_name = p_name
   where p.id = p_player and p.removed_at is null;
  get diagnostics v_rows = row_count;
  perform set_config('role', v_role, true);
  perform public.stop_speaking(v_claims);
  return jsonb_build_object('changed', v_rows = 1);
end;
$$;
comment on function public.rename_player_as(uuid, uuid, text) is
  'For the check-in function: p_actor changes p_player''s name. Written as p_actor, so the profiles policies (organizers and admins change anyone''s) and triggers decide as they did for the browser: 23505 when another member goes by the name, and the name is tidied and audited. Answers {changed}: false when the policy gave them no such profile, or the account was removed. Service role only.';
revoke execute on function public.rename_player_as(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.rename_player_as(uuid, uuid, text) to service_role;

-- 2. The browser's own version is refused ----------------------------------------------------------------------

-- A check-in put in or taken out for somebody else is an organizer's write. A player's own is the
-- browser's, as it was, and so is what the database does by itself (a check-in that goes with its
-- night or its account, a player a ban or an upheld no-show takes out).
create function public.event_checkins_anothers_through_the_functions()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_whose uuid;
begin
  if tg_op = 'DELETE' then
    v_whose := old.user_id;
  else
    v_whose := new.user_id;
  end if;
  if v_whose is distinct from (select auth.uid())
     and current_user in ('anon', 'authenticated')
     and coalesce(current_setting('fscc.through_the_functions', true), '') <> 'on' then
    raise exception 'This is written through the club''s functions, not directly (event_checkins).'
      using errcode = '42501',
            hint = 'The app sends a check-in an organizer makes for a player to the check-in edge function, which writes it as the organizer.';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
comment on function public.event_checkins_anothers_through_the_functions() is
  'Refuses a check-in put in or taken out for somebody other than the caller by a signed-in request that did not come through the edge functions. A player''s own is not this trigger''s. Trigger function; not callable through the API.';
revoke execute on function public.event_checkins_anothers_through_the_functions() from public, anon, authenticated;
-- Named to sort first among the table's triggers, as the sign-up's refusal does: it locks nothing,
-- so the ban's refusal is still the first to take a lock.
create trigger event_checkins_a_write_through_the_functions
  before insert or delete on public.event_checkins
  for each row execute function public.event_checkins_anothers_through_the_functions();

-- A name changed on somebody else's profile is an organizer's fix at the table. A player's own
-- name, and every other column, is not this trigger's.
create function public.profiles_anothers_name_through_the_functions()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.display_name is distinct from old.display_name
     and old.id is distinct from (select auth.uid())
     and current_user in ('anon', 'authenticated')
     and coalesce(current_setting('fscc.through_the_functions', true), '') <> 'on' then
    raise exception 'This is written through the club''s functions, not directly (profiles).'
      using errcode = '42501',
            hint = 'The app sends a name an organizer fixes to the check-in edge function, which writes it as the organizer.';
  end if;
  return new;
end;
$$;
comment on function public.profiles_anothers_name_through_the_functions() is
  'Refuses a change to the display_name of somebody else''s profile by a signed-in request that did not come through the edge functions. A player''s own name is not this trigger''s. Trigger function; not callable through the API.';
revoke execute on function public.profiles_anothers_name_through_the_functions() from public, anon, authenticated;
create trigger profiles_anothers_name_through_the_functions
  before update of display_name on public.profiles
  for each row execute function public.profiles_anothers_name_through_the_functions();

-- move_up() as it was, and through the functions alone: it is an organizer's tap whoever it moves.
create or replace function public.move_up(p_event uuid, p_player uuid)
returns table (moved boolean, over_the_limit boolean, waiting_ahead integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_event public.events;
  v_before public.event_signups;
  v_after public.event_signups;
  v_taken integer;
  v_ahead integer;
begin
  -- Through the functions alone: check-in calls this as the organizer, and sends the
  -- "You're in" email it queues.
  if (select auth.role()) in ('anon', 'authenticated')
     and coalesce(current_setting('fscc.through_the_functions', true), '') <> 'on' then
    raise exception 'This is written through the club''s functions, not directly (%).', 'move_up'
      using errcode = '42501',
            hint = 'The app sends a move up to the check-in edge function, which asks as the organizer and sends the email it queues.';
  end if;
  if v_actor is null or not public.runs_night(p_event) then
    raise exception 'only organizers and admins move a player up' using errcode = '42501';
  end if;
  select * into v_event from public.events e where e.id = p_event for no key update;
  if not found then
    raise exception 'no night %', p_event using errcode = 'P0002';
  end if;
  if v_event.status <> 'open' then
    raise exception 'night % is not open', p_event using errcode = '22023';
  end if;
  if now() >= public.spaces_release_at(v_event.starts_at, v_event.spaces_grace_minutes) then
    raise exception 'the night has started: check them in instead' using errcode = '22023';
  end if;
  -- Skip locked: a waiting row another transaction holds is on its way out (the
  -- player is giving up their place, and waits for this night's lock to move the line on), so they
  -- are no longer waiting. Waiting for the row here, holding the night, was a deadlock.
  select * into v_before from public.event_signups s where s.event_id = p_event and s.user_id = p_player for update skip locked;
  if not found or v_before.place <> 'waiting' then
    return query select false, false, 0;
    return;
  end if;
  v_taken := public.spaces_taken(p_event, false);
  select count(*)::integer into v_ahead
    from public.event_signups s
   where s.event_id = p_event and s.place = 'waiting'
     and (s.created_at, s.user_id) < (v_before.created_at, v_before.user_id);
  update public.event_signups
     set place = 'in', moved_in_at = now()
   where event_id = p_event and user_id = p_player
  returning * into v_after;
  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
  values (
    v_actor, public.user_role(v_actor), 'event_signups', p_event::text || '/' || p_player::text, 'UPDATE', to_jsonb(v_before),
    to_jsonb(v_after) || jsonb_build_object('spaces', v_event.spaces, 'spaces_taken', v_taken, 'waiting_ahead', v_ahead)
  );
  return query select true, v_event.spaces is not null and v_taken >= v_event.spaces, v_ahead;
end;
$$;
comment on function public.move_up(uuid, uuid) is
  'An organizer gives a waiting player a space now, before the night starts, out of the waitlist''s order and over the limit if need be. For an organizer or admin through move_up_as(); not callable from the browser. Audited.';
-- move_up_as() runs as the service role and calls it as the organizer.
grant execute on function public.move_up(uuid, uuid) to service_role;
