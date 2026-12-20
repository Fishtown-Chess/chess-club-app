-- A social meetup with a board count keeps finding games.
--
-- A casual night was paired once and the app was done: whoever finished a game found the next one
-- by walking the room. With a board count the app goes beyond the first pairing, with a button for
-- a player with no game and a way for an organizer to see which boards are free.
--
-- The switch is a number on the night: events.boards, how many boards are set up. Without it a
-- casual night is paired, seated and closed as before. With it the night has a room: who is looking
-- for a game, which boards are marked in use without the app, and the taps of the last half minute.
--
-- The room is not kept here. None of it is wanted once the night is over, so it lives outside the
-- database, in the meetup rooms' Worker (apps/room), which forgets it when the night closes. The
-- rule it follows is packages/rules/src/casual-room.ts. What the database keeps is what it kept
-- before: who is checked in, and every game, so who played whom outlasts the room. So this file is
-- small:
--
-- 1. The board count, when a casual game ended, and one unfinished game a board.
-- 2. The start pairs as many as there are boards, the first to check in; the rest are the room's.
-- 3. Closing ends every game.
-- 4. A check-in saved or taken back at such a night seats nobody here: the room hears of it.
-- 5. Three functions for the Worker: who is calling, the night as it stands, and the games a change
--    in the room made, ended or removed.

-- 1. The board count, and when a game ended -------------------------------------------------------------------

alter table public.events add column boards smallint;
alter table public.events add constraint events_boards_for_a_casual_night
  check (boards is null or (format = 'casual' and boards between 1 and 99));
comment on column public.events.boards is
  'How many numbered boards are set up at a casual night. With a number the night keeps finding games after its first pairing: the meetup rooms'' Worker holds the line. Null, it is paired once, as before.';

-- The meetup form writes it: night_form_columns() with the new column named, so create_night_as()
-- and update_night_as() take a board count from save-night.
create or replace function public.night_form_columns()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['name', 'season_id', 'league_id', 'format', 'settings', 'location', 'address', 'starts_at',
               'checkin_opens_at', 'checkin_closes_at', 'time_control_minutes', 'time_control_increment',
               'spaces', 'spaces_grace_minutes', 'auto_rounds', 'boards', 'status']
$$;

-- A casual game has no result, so it was never final: its finalized time was always empty. At a
-- night with a board count that time now says when the game ended, and finalized_by who ended it,
-- so one column says when any game was over and none is kept for casual games alone. The trigger
-- every write to a game passes through cleared both while a game had no result; it now leaves them
-- on a casual game, and nothing changes for any other.
create or replace function public.games_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.result_status = 'pending' then
    new.result := null;
    new.result_submitted_at := null;
    if new.kind = 'casual' and new.finalized_at is not null then
      -- It ended: by whoever asked for their next game, left, or ended it for them. Nobody, when the
      -- night closed by itself.
      new.finalized_by := coalesce(new.finalized_by, auth.uid());
    else
      new.finalized_at := null;
      new.finalized_by := null;
    end if;
  elsif new.result_status = 'final' then
    if new.result is null then
      raise exception 'a final game needs a result' using errcode = '23514';
    end if;
    if tg_op = 'INSERT' or old.result_status <> 'final' then
      new.finalized_at := coalesce(new.finalized_at, now());
      new.finalized_by := coalesce(new.finalized_by, auth.uid());
    end if;
  else
    if new.result is null then
      raise exception 'a % game needs a result', new.result_status using errcode = '23514';
    end if;
    new.finalized_at := null;
    new.finalized_by := null;
  end if;
  return new;
end;
$$;
comment on column public.games.finalized_at is
  'When the game was over. A game with a result: when the result became final. A casual game at a night with a board count: when it ended, because a player asked for their next game or left, an organizer ended it, or the night closed. Null while a game is on, and for a casual game at a night with no board count.';
comment on column public.games.finalized_by is
  'Who made the result final, or who ended a casual game at a night with a board count. Null when the night''s close ended it.';

-- A round had one game a board. A casual night's one round now has many, one after another, so for
-- a casual game the rule is one unfinished game a board. Every other game keeps one game a board
-- in its round, final or not.
alter table public.games drop constraint games_round_id_board_key;
create unique index games_one_unfinished_game_a_board on public.games (round_id, board)
  where kind <> 'casual' or finalized_at is null;

-- 2. The start ------------------------------------------------------------------------------------------------

-- With a board count, as many pairs as there are boards play first: the first to check in, paired
-- by rating as every casual night is. Whoever is left is next in line, which the room keeps.
create or replace function public.pair_casual_night(p_event uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.events%rowtype;
  v_round uuid;
  v_waiting uuid;
  v_arrived uuid[];
  v_ids uuid[];
  v_boards integer := 0;
  v_count integer;
  i integer;
begin
  if (select auth.uid()) is not null and not coalesce(public.runs_night(p_event), false) then
    raise exception 'only an organizer or an admin pairs a night' using errcode = '42501';
  end if;
  select * into v_event from public.events where id = p_event for update;
  if not found then
    raise exception 'no night %', p_event using errcode = 'P0002';
  end if;
  if v_event.format <> 'casual' or v_event.status <> 'open' then
    raise exception 'only an open casual night is paired this way (this one is % and %)', v_event.format, v_event.status
      using errcode = 'FSK01';
  end if;
  if exists (select 1 from public.rounds r where r.event_id = p_event) then
    return jsonb_build_object('paired', false);
  end if;
  -- Everyone checked in, in the order they arrived.
  select array_agg(c.user_id order by c.checked_in_at, c.user_id) into v_arrived
    from public.event_checkins c
   where c.event_id = p_event and not public.ban_in_force(c.user_id);
  v_count := coalesce(array_length(v_arrived, 1), 0);
  if v_count < 2 then
    raise exception 'a casual night needs two players checked in to pair (it has %)', v_count using errcode = 'FSK02';
  end if;
  if v_event.boards is not null then
    -- No more games than boards: the last to check in are next in line, whatever their rating.
    v_arrived := v_arrived[1 : 2 * least(v_count / 2, v_event.boards)];
  elsif v_count % 2 = 1 then
    -- The one who waits: the last to check in, when the room is odd.
    v_waiting := v_arrived[v_count];
    v_arrived := v_arrived[1 : v_count - 1];
  end if;
  -- Those who play, by club rating, highest first.
  select array_agg(a.user_id order by coalesce(r.rating, 400) desc, a.user_id) into v_ids
    from unnest(v_arrived) as a(user_id)
    left join public.ratings r on r.user_id = a.user_id;
  insert into public.rounds (event_id, number, status, pairing, started_at)
  values (p_event, 1, 'in_progress', 'casual', now())
  returning id into v_round;
  i := 1;
  while i < coalesce(array_length(v_ids, 1), 0) loop
    v_boards := v_boards + 1;
    -- The second of the two is rated no higher than the first, and has White.
    insert into public.games (round_id, board, white_id, black_id, kind)
    values (v_round, v_boards, v_ids[i + 1], v_ids[i], 'casual');
    i := i + 2;
  end loop;
  return jsonb_build_object('paired', true, 'round', v_round, 'boards', v_boards, 'waiting', v_waiting);
end;
$$;
comment on function public.pair_casual_night(uuid) is
  'Pairs an open casual night''s one round: everyone checked in, by club rating as neighbours, the lower rated White, the last to check in waiting when odd. At a night with a board count as many pairs as it has boards play, the first to check in, and the rest are next in line in the room, which is not kept here. For an organizer or admin through pair_casual_night_as(), or the schedule; not callable from the browser. {paired: false} when it has its round already. FSK01 not an open casual night; FSK02 fewer than two.';

-- 3. The close ------------------------------------------------------------------------------------------------

create or replace function public.close_casual_night(p_event uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.events%rowtype;
begin
  if (select auth.uid()) is not null and not coalesce(public.runs_night(p_event), false) then
    raise exception 'only an organizer or an admin closes a night' using errcode = '42501';
  end if;
  select * into v_event from public.events where id = p_event for update;
  if not found then
    raise exception 'no night %', p_event using errcode = 'P0002';
  end if;
  if v_event.format <> 'casual' then
    raise exception 'only a casual night is closed this way; a Swiss night is closed by close-night'
      using errcode = 'FSK01';
  end if;
  if v_event.status = 'closed' then
    return jsonb_build_object('closed', false);
  end if;
  if v_event.status <> 'open' then
    raise exception 'only an open night is closed (this one is %)', v_event.status using errcode = 'FSK01';
  end if;
  -- With a board count every game ends, so who played whom has a time for each.
  if v_event.boards is not null then
    update public.games g set finalized_at = clock_timestamp()
      from public.rounds r
     where r.id = g.round_id and r.event_id = p_event and g.finalized_at is null;
  end if;
  update public.rounds set status = 'complete', completed_at = coalesce(completed_at, now())
   where event_id = p_event and status <> 'complete';
  update public.events set status = 'closed' where id = p_event;
  return jsonb_build_object('closed', true);
end;
$$;
comment on function public.close_casual_night(uuid) is
  'Closes an open casual night without a table: its round complete, the night closed, nothing derived written. At a night with a board count every game ends. For an organizer or admin through close_casual_night_as(), or the schedule; not callable from the browser. {closed: false} when closed already. FSK01 for a night that is not an open casual one.';

-- 4. Check-ins at a night with a board count ------------------------------------------------------------------

-- A late arrival is put in line, and a player who leaves is taken out of it and their pairing
-- undone or their game ended, by the room. These two triggers did both for a casual night paired
-- once, and stand aside for one with a board count.
create or replace function public.event_checkins_seat_late_arrivals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.events e where e.id = new.event_id and e.format = 'casual' and e.boards is not null) then
    return null;
  end if;
  perform public.seat_late_arrivals(new.event_id);
  return null;
end;
$$;
comment on function public.event_checkins_seat_late_arrivals() is
  'A check-in saved on a casual night that has been paired seats whoever has no board. Not at a night with a board count, where the arrival is put in line by the room. Triggers only.';

create or replace function public.event_checkins_free_a_no_shows_opponent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window interval;
  v_game uuid;
begin
  -- A check-in removed with nobody signed in takes no board back.
  if (select auth.uid()) is null then
    return null;
  end if;
  -- Any other kind of night is left alone, and not locked. So is a night with a board count: the
  -- room takes the player out of the line and undoes the pairing or ends the game.
  if not exists (select 1 from public.events e where e.id = old.event_id and e.format = 'casual' and e.boards is null) then
    return null;
  end if;
  -- An organizer saying the player is not here has the no-show window. A player who leaves by
  -- themselves has 5 minutes: time to see a pairing they did not wait for, not time to play.
  v_window := case when (select auth.uid()) = old.user_id then interval '5 minutes' else public.casual_no_show_window() end;
  -- Under the night's lock, as a check-in seats (no key update): a pairing being written is
  -- finished, and read, before this looks for the game.
  perform 1 from public.events e where e.id = old.event_id for no key update;
  select g.id into v_game
    from public.games g
    join public.rounds r on r.id = g.round_id
    join public.events e on e.id = r.event_id
   where r.event_id = old.event_id
     and e.status = 'open'
     and g.kind = 'casual'
     and old.user_id in (g.white_id, g.black_id)
     -- A game that ended while the night had a board count was played, and stays.
     and g.finalized_at is null
     and g.created_at > now() - v_window;
  if v_game is null then
    return null;
  end if;
  delete from public.games g where g.id = v_game;
  perform public.seat_late_arrivals(old.event_id);
  return null;
end;
$$;
comment on function public.event_checkins_free_a_no_shows_opponent() is
  'On an open casual night, when a check-in is taken back soon after its player was paired, takes the board back and pairs their opponent again: within casual_no_show_window() when someone else removes it, within 5 minutes when the player does. Not at a night with a board count, where the room does it and the opponent waits where they sit. Triggers only.';

-- unpair_round() takes a casual night's one round back, and its games with it: the first pairing
-- before anyone has sat down. Once the room has ended a game that round is the whole evening.
create function public.rounds_a_played_evening_stays()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A night deleted whole takes its rounds with it: by then it is not there to ask.
  if exists (select 1 from public.events e where e.id = old.event_id)
     and exists (select 1 from public.games g where g.round_id = old.id and g.kind = 'casual' and g.finalized_at is not null) then
    raise exception 'round % has started: games have been played since the pairing', old.number using errcode = 'FSC02';
  end if;
  return old;
end;
$$;
comment on function public.rounds_a_played_evening_stays() is
  'A round with a game that has ended is not deleted while its night is there: at a casual night with a board count, taking back the pairing would take every game of the evening, and who played whom with it. FSC02, as unpair_round() says of a round that has started. Only a casual game has an ended time, so no other round is asked. Triggers only.';
create trigger rounds_a_played_evening_stays
  before delete on public.rounds
  for each row execute function public.rounds_a_played_evening_stays();

-- 5. What the meetup rooms' Worker asks -----------------------------------------------------------------------

-- Who is calling, asked with the caller's own sign-in: the API refuses a token it does not accept
-- before this runs, so an answer means the sign-in is good.
create function public.casual_room_me(p_event uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'user', (select auth.uid()),
    'runs', coalesce(public.runs_night(p_event), false),
    'sees', coalesce(public.sees_members(), false));
$$;
comment on function public.casual_room_me(uuid) is
  'For the meetup rooms'' Worker, called with a member''s own sign-in: {user, runs, sees}, who they are, whether they run this night (runs_night()) and whether they read other members'' data (sees_members()). It tells the caller nothing they could not ask already.';

-- The Worker has no key to the database of its own. It calls the two functions below with the
-- sign-in of the member whose tap it is answering, and with a key of its own that it sends as an
-- argument. Only the key's SHA-256 is kept here, in one row that no API role reads. So the key by
-- itself opens nothing, and with a member's sign-in it opens these two functions and no more.
create table public.meetup_room_key (
  only_row boolean primary key default true,
  key_hash text not null,
  set_at timestamptz not null default now(),
  constraint meetup_room_key_one_row check (only_row),
  constraint meetup_room_key_is_a_sha256 check (key_hash ~ '^[0-9a-f]{64}$')
);
comment on table public.meetup_room_key is
  'The SHA-256, in hex, of the key the meetup rooms'' Worker sends with casual_room_state() and casual_room_write(). One row, written when the Worker is deployed; with no row both functions refuse everyone. No API role reads or writes it.';
alter table public.meetup_room_key enable row level security;
revoke all on table public.meetup_room_key from public, anon, authenticated;
create policy "meetup_room_key: nobody through the API" on public.meetup_room_key for select to authenticated using (false);

create function public.meetup_room_key_is(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_key, '') <> ''
     and exists (select 1 from public.meetup_room_key k where k.key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex'));
$$;
comment on function public.meetup_room_key_is(text) is
  'Whether p_key is the meetup rooms'' Worker''s key (meetup_room_key). False while no key is set. For casual_room_state() and casual_room_write(); not callable through the API.';

create function public.casual_room_state(p_event uuid, p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set timezone = 'UTC'
as $$
begin
  if (select auth.uid()) is null or not public.meetup_room_key_is(p_key) then
    raise exception 'only the meetup rooms'' Worker asks this' using errcode = '42501';
  end if;
  return (
  select jsonb_build_object(
    'finding', e.format = 'casual' and e.status = 'open' and e.boards is not null and r.id is not null,
    'round', r.id,
    'boards', e.boards,
    'here', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.user_id, 'checkedInAt', c.checked_in_at) order by c.checked_in_at, c.user_id)
        from public.event_checkins c
        join public.profiles p on p.id = c.user_id
       where c.event_id = e.id and p.removed_at is null and not public.ban_in_force(c.user_id)), '[]'::jsonb),
    'games', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', g.id, 'board', g.board, 'white', g.white_id, 'black', g.black_id,
               'createdAt', g.created_at, 'endedAt', g.finalized_at) order by g.created_at, g.id)
        from public.games g
       where g.round_id = r.id), '[]'::jsonb))
    from public.events e
    left join public.rounds r on r.event_id = e.id and r.number = 1
   where e.id = p_event);
end;
$$;
comment on function public.casual_room_state(uuid, text) is
  'For the meetup rooms'' Worker: a night as it stands. {finding, round, boards, here, games}: whether it is an open casual night with a board count that has been paired, its one round, its board count, everyone checked in who is under no ban and not removed (the first to arrive first), and every game of the round, oldest first, with when each ended. Null for no such night. It answers for anyone, so it is refused (42501) without the Worker''s key (meetup_room_key) and a member''s sign-in.';

create function public.casual_room_write(p_event uuid, p_games jsonb, p_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.events%rowtype;
  v_round uuid;
begin
  if (select auth.uid()) is null or not public.meetup_room_key_is(p_key) then
    raise exception 'only the meetup rooms'' Worker writes a room''s games' using errcode = '42501';
  end if;

  -- Under the night's lock, held as a check-in holds it: a close waits for this, or this finds the
  -- night closed.
  select * into v_event from public.events where id = p_event for no key update;
  select r.id into v_round from public.rounds r where r.event_id = p_event and r.number = 1;
  if v_event.id is null or v_event.format <> 'casual' or v_event.status <> 'open' or v_event.boards is null or v_round is null then
    raise exception 'this night is not finding games: it has no board count, is not open, or has not been paired'
      using errcode = 'FSK03';
  end if;

  -- A pairing that never happened: its game goes.
  delete from public.games g
   using jsonb_array_elements(p_games) x
   where g.id = (x ->> 'id')::uuid and g.round_id = v_round and (x ->> 'gone')::boolean;

  -- The games that ended first, so the board each was at is free for the game that follows it;
  -- then the ones that are on. A game the night already has is the same game, ended or on again.
  insert into public.games (id, round_id, board, white_id, black_id, kind, created_at, finalized_at, finalized_by)
  select (x ->> 'id')::uuid, v_round, (x ->> 'board')::smallint, (x ->> 'white')::uuid, (x ->> 'black')::uuid, 'casual',
         (x ->> 'createdAt')::timestamptz, (x ->> 'endedAt')::timestamptz, (x ->> 'endedBy')::uuid
    from jsonb_array_elements(p_games) x
   where not (x ->> 'gone')::boolean and x ->> 'endedAt' is not null
  on conflict (id) do update set finalized_at = excluded.finalized_at, finalized_by = excluded.finalized_by
   where games.round_id = excluded.round_id;

  insert into public.games (id, round_id, board, white_id, black_id, kind, created_at)
  select (x ->> 'id')::uuid, v_round, (x ->> 'board')::smallint, (x ->> 'white')::uuid, (x ->> 'black')::uuid, 'casual',
         (x ->> 'createdAt')::timestamptz
    from jsonb_array_elements(p_games) x
   where not (x ->> 'gone')::boolean and x ->> 'endedAt' is null
  on conflict (id) do update set finalized_at = null
   where games.round_id = excluded.round_id;

  return jsonb_build_object('written', jsonb_array_length(p_games));
end;
$$;
comment on function public.casual_room_write(uuid, jsonb, text) is
  'For the meetup rooms'' Worker: writes the games a change in the room made, ended or removed, all or none, under the night''s lock. p_games is an array of {id, board, white, black, createdAt, endedAt, endedBy, gone}: gone removes the game (the pairing never happened); otherwise the game is written with that id, or if the night has it already, ended at endedAt by endedBy or on again. Sent twice it changes nothing the second time. FSK03 when the night is not an open casual one with a board count that has been paired. Refused (42501) without the Worker''s key (meetup_room_key) and a member''s sign-in.';

revoke execute on function public.rounds_a_played_evening_stays() from public, anon, authenticated;
revoke execute on function public.casual_room_me(uuid) from public, anon;
grant execute on function public.casual_room_me(uuid) to authenticated, service_role;
revoke execute on function public.meetup_room_key_is(text) from public, anon, authenticated;
revoke execute on function public.casual_room_state(uuid, text) from public, anon;
grant execute on function public.casual_room_state(uuid, text) to authenticated;
revoke execute on function public.casual_room_write(uuid, jsonb, text) from public, anon;
grant execute on function public.casual_room_write(uuid, jsonb, text) to authenticated;
