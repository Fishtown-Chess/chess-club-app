-- A player deletes their own account, from a button on their profile, after 30 days to think again.
--
-- Until now a player who wanted to leave asked the club, and an admin ran remove_player() for them.
-- Now the `account` edge function marks the account for removal for the player who asks; for 30 days
-- it can be kept again; then a daily job runs the same remove_player() an admin runs. There is one
-- removal, and it still decides what goes and what stays.
--
-- 1. account_removals: one row for each account that has asked. The player reads their own row, an
--    admin reads them all, and nobody writes one through the API.
-- 2. Asking and keeping, for the function: ask_to_remove_account_as() and keep_account_as().
--    Asking is refused for a name that is not theirs, an organizer or an admin (FSA01), a banned
--    player (FSA02: deleting an account is not a way round a ban) and a player in a meetup that is
--    still open (FSC05, as remove_player() refuses it). It takes back their sign-ups for meetups and
--    seasons to come, which moves the waitlists on.
-- 3. While an account is marked: it reads what a new account reads and its own rows, not other
--    members' (sees_members()), and it cannot be signed up or checked in, by anyone (FSA03). A ban
--    or a role set meanwhile cancels the removal.
-- 4. remove_player() also runs for the player themselves once their 30 days are up, and only then.
-- 5. remove_accounts_due(), every day: removes each account that is due. One that remove_player()
--    refuses stays whole, with the refusal written on its row for the admins, and is tried again
--    the next day.
--
-- Nothing is granted to anon. pgTAP 95.

-- 1. The table -------------------------------------------------------------------------------------------------

create table public.account_removals (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  asked_at timestamptz not null default now(),
  remove_after timestamptz not null default (now() + interval '30 days'),
  tries integer not null default 0,
  last_tried_at timestamptz,
  last_refusal text,
  last_refusal_message text,
  constraint account_removals_after_asking check (remove_after >= asked_at),
  constraint account_removals_refusal_is_whole check ((last_tried_at is null) = (last_refusal is null))
);
comment on table public.account_removals is
  'Accounts whose own player asked for them to be deleted, with "Delete my account" on their profile. A row is the 30 days to think again: it goes when the player keeps the account, when an admin bans them or makes them an organizer, and with the account when remove_accounts_due() removes it. The player reads their own row and admins read all; only the account function''s SQL writes one.';
comment on column public.account_removals.asked_at is 'When the player asked. The database''s clock.';
comment on column public.account_removals.remove_after is 'From when the daily job removes the account: 30 days after asking.';
comment on column public.account_removals.tries is 'How many times the daily job tried and remove_player() refused. 0 for an account that is not due yet.';
comment on column public.account_removals.last_tried_at is 'When the job last tried and was refused. Null until then.';
comment on column public.account_removals.last_refusal is 'The SQLSTATE of the last refusal, such as FSC05 for a player in a meetup that is still open. Null until one.';
comment on column public.account_removals.last_refusal_message is 'The words of the last refusal, for the admin who looks into it.';

alter table public.account_removals enable row level security;
revoke all on table public.account_removals from public, anon, authenticated;
grant select on table public.account_removals to authenticated;
grant all on table public.account_removals to service_role;

create policy "account_removals: a player reads their own, admins read all"
  on public.account_removals for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

create index account_removals_due_idx on public.account_removals (remove_after);

-- Whether an account has asked to be deleted. For the triggers and the definers below: it answers
-- for anyone, so no API role can call it.
create function public.removal_asked(p_player uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.account_removals r where r.user_id = p_player);
$$;
comment on function public.removal_asked(uuid) is
  'Whether the player has asked for their account to be deleted and not kept it since. For the triggers and the service role; it answers for anyone, so no API role can call it.';
revoke execute on function public.removal_asked(uuid) from public, anon, authenticated;
grant execute on function public.removal_asked(uuid) to service_role;

-- 2. Asking, and keeping ---------------------------------------------------------------------------------------

-- The player asks. The edge function has checked the token and passes the caller as p_actor: there
-- is no other player argument, so nobody asks for anyone else. Run by the service role, as the
-- account's own request: what it clears is the player's own, and nothing here is an admin's act, so
-- nothing is written to the audit log.
create function public.ask_to_remove_account_as(p_actor uuid, p_confirm_name text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_due timestamptz;
begin
  if p_actor is null then
    raise exception 'say whose account it is' using errcode = '22023';
  end if;
  -- The player's row first, as a ban and a sign-up take it: a sign-up or a check-in for them made
  -- at the same moment waits here, and then finds the account marked.
  select * into v_profile from public.profiles p where p.id = p_actor for update;
  if not found or v_profile.removed_at is not null then
    raise exception 'no account %', p_actor using errcode = 'P0002';
  end if;
  -- Asked already, on another phone or a second tap: the date stands, and nothing is done twice.
  select r.remove_after into v_due from public.account_removals r where r.user_id = p_actor;
  if found then
    return jsonb_build_object('changed', false, 'removeAfter', v_due);
  end if;
  -- The name is the confirmation, as it is for an admin: typed, not tapped.
  if btrim(coalesce(p_confirm_name, '')) is distinct from v_profile.display_name then
    raise exception 'the name does not match the account' using errcode = '22023';
  end if;
  if public.user_role(p_actor) is distinct from 'player' then
    raise exception 'an organizer or an admin cannot delete their own account; they are made a player first' using errcode = 'FSA01';
  end if;
  if public.ban_in_force(p_actor) then
    raise exception 'a banned player cannot delete their own account' using errcode = 'FSA02';
  end if;
  -- What remove_player() refuses on the day, refused on the day they ask: the meetup needs its
  -- player until it closes.
  if exists (
       select 1 from public.event_checkins c join public.events e on e.id = c.event_id
        where c.user_id = p_actor and e.status = 'open')
     or exists (
       select 1 from public.games g join public.rounds r on r.id = g.round_id join public.events e on e.id = r.event_id
        where p_actor in (g.white_id, g.black_id) and e.status = 'open') then
    raise exception 'the player is in a night that is still open' using errcode = 'FSC05';
  end if;

  -- Their plans go now, so the spaces go to someone who is coming: seasons that are not over, which
  -- takes them off those seasons' meetups, then every meetup still to come, and a bye asked for one.
  -- The rows are held before the first delete moves a waitlist on, as a ban holds them.
  perform 1
     from public.event_signups s
     join public.events e on e.id = s.event_id
    where s.user_id = p_actor and e.status in ('draft', 'open')
    order by s.event_id
      for update of s;
  delete from public.season_signups ss
   where ss.user_id = p_actor and public.season_takes_signups(ss.season_id);
  delete from public.bye_requests q
   using public.events e
   where q.user_id = p_actor and e.id = q.event_id and e.status in ('draft', 'open')
     and q.round > public.rounds_paired_for(q.event_id, q.user_id);
  delete from public.event_signups s
   using public.events e
   where s.user_id = p_actor and e.id = s.event_id and e.status in ('draft', 'open');

  insert into public.account_removals (user_id) values (p_actor)
  returning remove_after into v_due;
  return jsonb_build_object('changed', true, 'removeAfter', v_due);
end;
$$;
comment on function public.ask_to_remove_account_as(uuid, text) is
  'For the account function: p_actor asks for their own account to be deleted, typing their name to confirm. Marks it for removal in 30 days and takes back their sign-ups for meetups and seasons to come. Refuses a wrong name (22023), an organizer or an admin (FSA01), a banned player (FSA02) and a player in a meetup that is still open (FSC05). Answers {changed, removeAfter}: changed is false, and the date is the one there was, when they had asked already. Service role only.';
revoke execute on function public.ask_to_remove_account_as(uuid, text) from public, anon, authenticated;
grant execute on function public.ask_to_remove_account_as(uuid, text) to service_role;

-- "Keep my account". The sign-ups that were taken back stay taken back: the spaces may be someone
-- else's by now, and the player says they're coming again.
create function public.keep_account_as(p_actor uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_rows integer;
begin
  if p_actor is null then
    raise exception 'say whose account it is' using errcode = '22023';
  end if;
  delete from public.account_removals r where r.user_id = p_actor;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('changed', v_rows = 1);
end;
$$;
comment on function public.keep_account_as(uuid) is
  'For the account function: p_actor keeps their account after asking for it to be deleted. Answers {changed}: false when it was not marked, or is gone. Sign-ups taken back when they asked do not come back. Service role only.';
revoke execute on function public.keep_account_as(uuid) from public, anon, authenticated;
grant execute on function public.keep_account_as(uuid) to service_role;

-- 3. While an account is marked --------------------------------------------------------------------------------

-- It reads what a new account reads, and its own rows: the app shows it one page, and a token it
-- still holds gets no more than that page needs.
create or replace function public.sees_members()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
     and not exists (
       select 1 from public.player_bans b
        where b.player_id = (select auth.uid())
          and b.lifted_at is null
          and b.starts_at <= now()
          and (b.ends_at is null or b.ends_at > now())
     )
     and not exists (select 1 from public.account_removals r where r.user_id = (select auth.uid()))
     and (
       public.is_organizer()
       or exists (select 1 from public.club_settings s where not s.first_checkin_gate)
       or exists (select 1 from public.first_checkins f where f.user_id = (select auth.uid()))
     );
$$;
comment on function public.sees_members() is
  'Whether the caller reads other members'' data: not while a ban is in force, and not while their account is marked for removal; otherwise an organizer or admin, an account that has checked in to a night, or anyone signed in while the first-check-in gate is off (club_settings).';

-- No new plans for an account on its way out, whoever writes them: the player keeps the account
-- first. A meetup added to a season they were signed up for long ago leaves them out and goes ahead.
create function public.attendance_not_while_leaving()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.profiles p where p.id = new.user_id for key share;
  if public.removal_asked(new.user_id) then
    if coalesce(current_setting('fscc.signing_up_by_season', true), '') = 'on' then
      return null;
    end if;
    raise exception 'this account is set to be deleted, so it cannot be signed up or checked in'
      using errcode = 'FSA03',
            hint = 'The player signs in and chooses "Keep my account" first.';
  end if;
  return new;
end;
$$;
comment on function public.attendance_not_while_leaving() is
  'Refuses a new sign-up, season sign-up or check-in for an account marked for removal (FSA03), whoever writes it. A sign-up a new meetup makes from an old season sign-up is skipped instead, so the meetup is still made. Trigger function; not callable through the API.';
revoke execute on function public.attendance_not_while_leaving() from public, anon, authenticated;
create trigger event_signups_not_while_leaving
  before insert on public.event_signups
  for each row execute function public.attendance_not_while_leaving();
create trigger event_checkins_not_while_leaving
  before insert on public.event_checkins
  for each row execute function public.attendance_not_while_leaving();
create trigger season_signups_not_while_leaving
  before insert on public.season_signups
  for each row execute function public.attendance_not_while_leaving();

-- A ban set during the 30 days cancels the removal: the ban is on the account, and the account is
-- what would have gone. So does a role: an organizer or an admin does not delete themselves.
create function public.a_ban_or_a_role_cancels_a_removal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'player_bans' then
    delete from public.account_removals r where r.user_id = new.player_id;
  elsif new.role in ('organizer', 'admin') then
    delete from public.account_removals r where r.user_id = new.user_id;
  end if;
  return null;
end;
$$;
comment on function public.a_ban_or_a_role_cancels_a_removal() is
  'Takes an account off the list for removal when an admin bans its player, or makes them an organizer or an admin. Trigger function; not callable through the API.';
revoke execute on function public.a_ban_or_a_role_cancels_a_removal() from public, anon, authenticated;
create trigger player_bans_cancel_a_removal
  after insert on public.player_bans
  for each row execute function public.a_ban_or_a_role_cancels_a_removal();
create trigger roles_cancel_a_removal
  after insert or update of role on public.roles
  for each row execute function public.a_ban_or_a_role_cancels_a_removal();

-- 4. The same removal, for the player --------------------------------------------------------------------------

-- remove_player() as it was, with one more caller: the daily job, for a player whose own request
-- is due. Everything it moves, deletes and keeps is unchanged.
create or replace function public.remove_player(p_player uuid, p_confirm_name text, p_actor uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := coalesce((select auth.uid()), p_actor);
  v_role public.app_role;
  v_profile public.profiles%rowtype;
  v_rating public.ratings%rowtype;
  v_former uuid := gen_random_uuid();
  v_name text;
  v_games integer;
  v_audit_from bigint;
  v_player text := p_player::text;
  v_former_text text;
  v_flags text[];
  v_claims text[];
  v_notes text[];
  -- The player's own removal, asked for with "Delete my account" and now due: see below.
  v_self boolean := false;
  v_due timestamptz;
begin
  -- Who is asking. Through the API that is the signed-in admin, and p_actor may only name them.
  -- With the service role or in the SQL editor there is no signed-in user, and p_actor names the
  -- admin who took the request, so the audit log says who removed the account.
  if (select auth.uid()) is not null and p_actor is not null and p_actor <> (select auth.uid()) then
    raise exception 'p_actor must be the caller' using errcode = '42501';
  end if;
  --
  -- Or nobody took a request: the player asked for it themselves, on their profile, and the daily
  -- job (remove_accounts_due()) runs it for them when their 30 days are up, naming the player as the
  -- actor. Only with no signed-in user, so never through the API, where a player could skip the
  -- wait; and only for a removal that is asked for and due.
  if (select auth.uid()) is null and p_actor is not null and p_actor = p_player then
    select r.remove_after into v_due from public.account_removals r where r.user_id = p_player;
    if not found then
      raise exception 'the player has not asked for their account to be removed' using errcode = '42501';
    end if;
    if v_due > now() then
      raise exception 'the account is not due to be removed until %', v_due using errcode = 'FSA04';
    end if;
    v_self := true;
    v_role := 'player';
  else
    v_role := public.user_role(v_actor);
    if v_role is distinct from 'admin' then
      raise exception 'only an admin can remove a player' using errcode = '42501';
    end if;
  end if;

  select * into v_profile from public.profiles where id = p_player for update;
  if not found then
    raise exception 'no player %', p_player using errcode = 'P0002';
  end if;
  if v_profile.removed_at is not null then
    raise exception '% has already been removed', v_profile.display_name using errcode = '22023';
  end if;
  -- The name is the confirmation: an admin working from a request types who it is for, and a
  -- mistyped id stops here instead of removing someone else.
  if p_confirm_name is distinct from v_profile.display_name then
    raise exception 'the name does not match player %', p_player using errcode = '22023';
  end if;
  if public.user_role(p_player) = 'admin' then
    raise exception 'an admin cannot be removed; make them a player first' using errcode = 'FSC06';
  end if;
  -- What stops a player asking stops the job too: the button is for players, and deleting an
  -- account is not a way round a ban. Each cancels the removal when it happens, so these are the
  -- second lock on the door. An admin removing someone by hand is not held to either.
  if v_self and public.user_role(p_player) is distinct from 'player' then
    raise exception 'an organizer or an admin cannot remove their own account; they are made a player first' using errcode = 'FSA01';
  end if;
  if v_self and public.ban_in_force(p_player) then
    raise exception 'a banned player cannot remove their own account' using errcode = 'FSA02';
  end if;
  if exists (
       select 1 from public.event_checkins c join public.events e on e.id = c.event_id
        where c.user_id = p_player and e.status = 'open')
     or exists (
       select 1 from public.games g join public.rounds r on r.id = g.round_id join public.events e on e.id = r.event_id
        where p_player in (g.white_id, g.black_id) and e.status = 'open') then
    raise exception 'the player is in a night that is still open' using errcode = 'FSC05';
  end if;

  -- Everything the audit trigger writes from here on records this removal, row by row, and most of
  -- it names the player. One row at the end says what happened instead.
  select coalesce(max(id), 0) into v_audit_from from public.audit_log;

  -- The notes the player wrote go with the account: a dispute's reason, which
  -- is required, becomes a fixed line; a no-show claim's note becomes empty; a club note an organizer
  -- posted keeps a fixed line and is taken down, so nobody's home screen shows it. The rows stay, as
  -- the record of how a game was settled. Their words are taken out of the audit log at the end.
  select coalesce(array_agg(id::text), '{}') into v_flags from public.result_flags where flagged_by = p_player;
  select coalesce(array_agg(id::text), '{}') into v_claims from public.no_show_claims where claimed_by = p_player;
  select coalesce(array_agg(id::text), '{}') into v_notes from public.club_notes where created_by = p_player;
  update public.result_flags set reason = '(removed with the account)' where flagged_by = p_player;
  update public.no_show_claims set note = null where claimed_by = p_player and note is not null;
  update public.club_notes
     set body = '(removed with the account)', taken_down_at = coalesce(taken_down_at, now())
   where created_by = p_player;

  -- The placeholder, with the player's rating as it stands, so a replay starts them where it
  -- started the player.
  v_name := 'Former player ' || nextval('public.former_player_number');
  v_former_text := v_former::text;
  -- A player who hid their rating keeps it hidden under the placeholder's name: the number
  -- does not come back to the other players because the account went.
  insert into public.profiles (id, display_name, removed_at, confirmed_at, rating_hidden)
  values (v_former, v_name, now(), now(), v_profile.rating_hidden);
  select * into v_rating from public.ratings where user_id = p_player;
  update public.ratings
     set rating = v_rating.rating,
         initial_rating = v_rating.initial_rating,
         initial_deviation = v_rating.initial_deviation,
         rating_exact = v_rating.rating_exact,
         deviation = v_rating.deviation,
         volatility = v_rating.volatility,
         last_rated_at = v_rating.last_rated_at,
         games_played = v_rating.games_played,
         established_at = v_rating.established_at,
         updated_at = now()
   where user_id = v_former;

  -- Sign-ups and check-ins for nights still to come were plans, not history: they go. Those for
  -- closed and cancelled nights are part of the record and move.
  delete from public.event_signups s using public.events e
   where s.user_id = p_player and e.id = s.event_id and e.status in ('draft', 'open');
  delete from public.event_checkins c using public.events e
   where c.user_id = p_player and e.id = c.event_id and e.status in ('draft', 'open');
  update public.event_signups set user_id = v_former where user_id = p_player;
  update public.event_checkins set user_id = v_former where user_id = p_player;
  update public.event_section_members set user_id = v_former where user_id = p_player;

  -- What was said about each game stays with the game.
  update public.result_submissions set submitted_by = v_former where submitted_by = p_player;
  update public.result_confirmations set confirmed_by = v_former where confirmed_by = p_player;
  update public.result_flags set flagged_by = v_former where flagged_by = p_player;
  update public.no_show_claims set claimed_by = v_former where claimed_by = p_player;
  update public.no_show_claims set absent_user_id = v_former where absent_user_id = p_player;

  -- The record. ONE statement moves the games, both colours. Each statement that
  -- moves final games ends with one replay of every rating (games_replay_ratings), so one statement
  -- for each colour would be two replays, the first of them thrown away. Whoever replaces this
  -- function next has to keep it one statement: tests/28 fails if it is not. The replay starts the
  -- placeholder where it started the player, so every opponent lands where they were.
  update public.rating_history set user_id = v_former where user_id = p_player;
  update public.games
     set white_id = case when white_id = p_player then v_former else white_id end,
         black_id = case when black_id = p_player then v_former else black_id end
   where white_id = p_player or black_id = p_player;
  get diagnostics v_games = row_count;
  update public.event_results set user_id = v_former where user_id = p_player;
  update public.season_standings set user_id = v_former where user_id = p_player;
  update public.ladder_positions set user_id = v_former where user_id = p_player;

  -- The account: its email, sign-in methods and sessions go with auth.users, its role with the
  -- account, and its profile and rating by on_auth_user_deleted. Supabase Auth's own log of
  -- sign-ins names the email, so its rows about the account go too.
  delete from auth.audit_log_entries
   where payload ->> 'actor_id' = v_player or payload -> 'traits' ->> 'user_id' = v_player;
  delete from auth.users where id = p_player;
  delete from public.profiles where id = p_player;

  -- The audit log. The rows this removal wrote go, and the rows from before stop naming the player:
  -- their id becomes the placeholder's wherever it appears, and their profile rows carry the
  -- placeholder's name and no outside rating, nor whether there was one. What they did and
  -- what was done to their games stays.
  delete from public.audit_log where id > v_audit_from and created_at = now() and actor_id = v_actor;
  update public.audit_log set actor_id = v_former where actor_id = p_player;
  update public.audit_log set row_id = replace(row_id, v_player, v_former_text) where strpos(row_id, v_player) > 0;
  update public.audit_log set old_value = replace(old_value::text, v_player, v_former_text)::jsonb
   where strpos(old_value::text, v_player) > 0;
  update public.audit_log set new_value = replace(new_value::text, v_player, v_former_text)::jsonb
   where strpos(new_value::text, v_player) > 0;
  update public.audit_log
     set old_value = case when old_value is null then null
                          else (old_value - 'outside_rating_given') || jsonb_build_object('display_name', v_name, 'external_rating', null, 'external_rating_source', null) end,
         new_value = case when new_value is null then null
                          else (new_value - 'outside_rating_given') || jsonb_build_object('display_name', v_name, 'external_rating', null, 'external_rating_source', null) end
   where table_name = 'profiles' and row_id = v_former_text;

  -- Last, so the rows the updates above wrote are cleaned too: the words of the player's notes leave
  -- every audit row about them, before and after.
  update public.audit_log set old_value = old_value - 'reason', new_value = new_value - 'reason'
   where table_name = 'result_flags' and row_id = any (v_flags);
  update public.audit_log set old_value = old_value - 'note', new_value = new_value - 'note'
   where table_name = 'no_show_claims' and row_id = any (v_claims);
  update public.audit_log set old_value = old_value - 'body', new_value = new_value - 'body'
   where table_name = 'club_notes' and row_id = any (v_notes);

  -- Who removed it. An admin, by name. For the player's own removal the actor was the player, whose
  -- id is the placeholder's everywhere else in the log by now, so it is here too: the row reads
  -- "Former player N removed their own account", and names nobody.
  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
  values (case when v_self then v_former else v_actor end, v_role, 'profiles', v_former_text, 'DELETE', null,
          jsonb_build_object('account_removed', true, 'placeholder', v_former, 'display_name', v_name, 'games', v_games)
          || case when v_self then jsonb_build_object('by_the_player', true) else '{}'::jsonb end);

  return jsonb_build_object('placeholderId', v_former, 'displayName', v_name, 'games', v_games);
end;
$$;
comment on function public.remove_player(uuid, text, uuid) is
  'Removes a player''s account on request: their games, results and history move to a new placeholder profile, "Former player N", and the account, its email, role and profile are deleted. The notes they wrote go: their disputes'' reasons become "(removed with the account)", their no-show claims lose their notes, a club note they posted says the same and is taken down, and the words leave the audit log; the rows stay under the placeholder. p_confirm_name must be the player''s display name. An admin calls it through the API, or the service role or the SQL editor with p_actor naming the admin. The daily job calls it with p_actor the player themselves, which is allowed only with no signed-in user and once their own request (account_removals) is due: FSA04 before then, FSA01 for an organizer or an admin, FSA02 for a banned player. Refuses an admin (FSC06) and a player in an open night (FSC05). Returns {placeholderId, displayName, games}.';

-- 5. The daily job ---------------------------------------------------------------------------------------------

-- Each account that is due, one at a time, each in its own block: a refusal undoes that one
-- removal whole and leaves the others. The refusal is written on the row, where the admins read it
-- (People, and the runbook), and the account is tried again tomorrow.
create function public.remove_accounts_due()
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_due record;
  v_removed integer := 0;
  v_refused integer := 0;
  v_state text;
  v_message text;
begin
  for v_due in
    select r.user_id, p.display_name
      from public.account_removals r
      join public.profiles p on p.id = r.user_id
     where r.remove_after <= now()
     order by r.remove_after, r.user_id
       for update of r skip locked
  loop
    begin
      perform public.remove_player(v_due.user_id, v_due.display_name, v_due.user_id);
      v_removed := v_removed + 1;
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
      update public.account_removals r
         set tries = r.tries + 1,
             last_tried_at = clock_timestamp(),
             last_refusal = v_state,
             last_refusal_message = left(v_message, 500)
       where r.user_id = v_due.user_id;
      v_refused := v_refused + 1;
      raise warning 'account % is due to be removed and was not: % (%)', v_due.user_id, v_message, v_state;
    end;
  end loop;
  return jsonb_build_object('removed', v_removed, 'refused', v_refused);
end;
$$;
comment on function public.remove_accounts_due() is
  'Removes every account whose player asked 30 days ago or more, with remove_player() as the player. One it refuses (a meetup still open, FSC05, is the usual reason) is left whole, with the refusal on its account_removals row and a warning in the log, and is tried again the next day. Answers {removed, refused}. pg_cron runs it every day.';
revoke execute on function public.remove_accounts_due() from public, anon, authenticated;
grant execute on function public.remove_accounts_due() to service_role;

select cron.schedule('remove-accounts-due', '23 8 * * *', $job$select public.remove_accounts_due()$job$);
