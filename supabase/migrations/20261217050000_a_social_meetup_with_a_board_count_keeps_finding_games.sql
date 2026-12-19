-- A social meetup with a board count keeps finding games.
--
-- A casual night was paired once and the app was done: whoever finished a game found the next one
-- by walking the room. With a board count the app goes beyond the first pairing, with a button for
-- a player with no game and a way for an organizer to see which boards are free.
--
-- The switch is a number on the night: events.boards, how many boards are set up. Without it a
-- casual night is paired, seated and closed as before. With it:
--
-- 1. The start pairs as many as there are boards: the first to check in, by rating as before. The
--    rest are next in line.
-- 2. "Find me a game" ends the game you are in, which stays in who played whom with the time it
--    ended, and sends you to whoever has waited longest and did not just play you. With nobody to
--    play you wait at the board you just played on, or the lowest free one. With no board free you
--    are next in line for one.
-- 3. For 5 minutes after a pairing either player can say it never happened. Someone waiting can
--    say a game is already on at their board, which marks it in use without the app.
-- 4. A late arrival is in line the moment they check in. A player who leaves, or is marked as
--    left, undoes a pairing inside the windows for a leave and for a no-show; after them the game ends.
-- 5. An organizer has six taps, made for them by the casual-night function: find a
--    game for someone, take someone out of the line, end a game, seat someone with whoever waits at
--    a board, mark a board in use, and free it again.
-- 6. A tap can be taken back for 30 seconds, whole or not at all.
-- 7. Closing ends every game and every wait.
-- 8. Two limits keep one player from holding up the room. "Find me a game" does not end a game
--    made less than a minute ago: nobody has played it, and tapped again and again it would take
--    each person in line in turn. And a player says "a game is already on here" of three boards
--    a meetup: an organizer sees to a fourth.
--
-- The rule is casual_settle(). packages/rules/src/casual-room.ts is the same rule in TypeScript, for
-- the demo and the simulated meetup; the two change together. Every tap takes the night's lock
-- first, as a check-in does, so the room changes one tap at a time.

-- 1. The board count, and when a game ended -------------------------------------------------------------------

alter table public.events add column boards smallint;
alter table public.events add constraint events_boards_for_a_casual_night
  check (boards is null or (format = 'casual' and boards between 1 and 99));
comment on column public.events.boards is
  'How many numbered boards are set up at a casual night. With a number the night keeps finding games after its first pairing (casual_settle()). Null, it is paired once, as before.';

-- The meetup form writes it: night_form_columns() as 20261122160000 made it, with the new column
-- named, so create_night_as() and update_night_as() take a board count from save-night.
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

-- 2. The line, the boards in use without the app, and the taps -------------------------------------------------

create table public.casual_waits (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  board smallint constraint casual_waits_board_positive check (board > 0),
  waiting_since timestamptz not null default clock_timestamp(),
  ended_at timestamptz,
  ended_by text constraint casual_waits_ended_by_known
    check (ended_by in ('paired', 'stopped', 'dropped', 'left', 'unpaired', 'closed')),
  game_id uuid references public.games (id) on delete set null,
  constraint casual_waits_end_with_a_reason check ((ended_at is null) = (ended_by is null))
);
create unique index casual_waits_one_wait_a_player on public.casual_waits (event_id, user_id) where ended_at is null;
create unique index casual_waits_one_wait_a_board on public.casual_waits (event_id, board) where ended_at is null;
create index casual_waits_event_id_idx on public.casual_waits (event_id);
create index casual_waits_user_id_idx on public.casual_waits (user_id);
create index casual_waits_game_id_idx on public.casual_waits (game_id);
comment on table public.casual_waits is
  'Who is looking for a game at a casual night with a board count, and who was. One unended row a player and a board. Written only by the taps (casual_tap()), a check-in, a leave and the night''s start and close; a signed-in member reads it as they read check-ins.';
comment on column public.casual_waits.seq is 'Orders waits that began at the same moment: the lower was made first.';
comment on column public.casual_waits.board is 'The board they wait at. Null while no board is free: they are next in line for one.';
comment on column public.casual_waits.waiting_since is 'When the wait began. A pairing that never happened gives the wait back with this unchanged.';
comment on column public.casual_waits.ended_by is
  'Why it ended: paired, stopped (their own tap), dropped (an organizer''s), left (their check-in went), unpaired (the pairing never happened and it was the other who stayed), closed (the night closed or its board count was cleared).';
comment on column public.casual_waits.game_id is 'The game the wait ended in. If that pairing turns out never to have happened, the one who stays has this wait again.';

create table public.casual_boards_in_use (
  event_id uuid not null references public.events (id) on delete cascade,
  board smallint not null constraint casual_boards_in_use_board_positive check (board > 0),
  marked_at timestamptz not null default now(),
  marked_by uuid references public.profiles (id) on delete set null,
  primary key (event_id, board)
);
create index casual_boards_in_use_marked_by_idx on public.casual_boards_in_use (marked_by);
comment on table public.casual_boards_in_use is
  'Boards at a casual night that are in use without the app: two people sat down by themselves, or the board is broken or put away. Nobody is sent to one. Written by a player who finds a game already on at their board and by an organizer''s taps; cleared when the night closes. A signed-in member reads it.';

create table public.casual_taps (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  actor_id uuid not null references public.profiles (id) on delete cascade,
  action text not null,
  by_organizer boolean not null default false,
  tapped_at timestamptz not null default clock_timestamp(),
  changed jsonb not null,
  taken_back_at timestamptz
);
create index casual_taps_event_id_idx on public.casual_taps (event_id);
create index casual_taps_actor_id_idx on public.casual_taps (actor_id);
comment on table public.casual_taps is
  'Each tap that changed a casual night''s room, with the rows it changed as they were and as it left them, so take_back_my_tap() can put them back. Also the count of no-shows and of organizers'' taps. No API role reads or writes it.';
comment on column public.casual_taps.changed is
  'An array of {k, was, now}: k is g:<game id>, w:<wait id> or m:<board>; was and now are the row before and after, null where there was none.';

alter table public.casual_waits enable row level security;
alter table public.casual_boards_in_use enable row level security;
alter table public.casual_taps enable row level security;
revoke all on table public.casual_waits, public.casual_boards_in_use, public.casual_taps from anon, authenticated;
revoke all on sequence public.casual_waits_seq_seq from anon, authenticated;
grant select on table public.casual_waits, public.casual_boards_in_use to authenticated;

-- As check-ins are read: your own always, everyone's once you see members.
create policy "casual_waits: signed-in users read"
  on public.casual_waits for select
  to authenticated
  using (user_id = (select auth.uid()) or (select public.sees_members()));
create policy "casual_boards_in_use: members read"
  on public.casual_boards_in_use for select
  to authenticated
  using ((select public.sees_members()));
-- A policy that lets nobody in: the table has no grant to any API role either.
create policy "casual_taps: nobody through the API"
  on public.casual_taps for select
  to authenticated
  using (false);

-- 3. Reading the room ---------------------------------------------------------------------------------------

create function public.casual_last_opponent(p_event uuid, p_player uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case when g.white_id = p_player then g.black_id else g.white_id end
    from public.games g
    join public.rounds r on r.id = g.round_id
   where r.event_id = p_event and p_player in (g.white_id, g.black_id)
   order by g.created_at desc, g.id desc
   limit 1;
$$;
comment on function public.casual_last_opponent(uuid, uuid) is
  'Who a player last played at a casual night, or null. Nobody is sent straight back to that person. A pairing that never happened is not a game, so it does not count. No API role calls it.';

create function public.casual_free_boards(p_event uuid)
returns setof integer
language sql
stable
security definer
set search_path = ''
as $$
  select n
    from public.events e
   cross join lateral generate_series(1, e.boards) n
   where e.id = p_event
     and not exists (
       select 1 from public.games g join public.rounds r on r.id = g.round_id
        where r.event_id = p_event and g.finalized_at is null and g.board = n)
     and not exists (
       select 1 from public.casual_waits w
        where w.event_id = p_event and w.ended_at is null and w.board = n)
     and not exists (
       select 1 from public.casual_boards_in_use m
        where m.event_id = p_event and m.board = n)
   order by n;
$$;
comment on function public.casual_free_boards(uuid) is
  'The boards of a casual night with no unfinished game, nobody waiting and no mark on them, lowest first. No API role calls it.';

create function public.casual_line(p_event uuid)
returns table (wait_id uuid, user_id uuid, board integer, place integer, last_opponent uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select w.id, w.user_id, w.board::integer,
         (row_number() over (order by w.waiting_since, w.seq))::integer,
         public.casual_last_opponent(p_event, w.user_id)
    from public.casual_waits w
    join public.profiles p on p.id = w.user_id
   where w.event_id = p_event
     and w.ended_at is null
     -- Nobody is sent to a player a game would refuse, so their wait is in nobody's way.
     and p.removed_at is null
     and not public.ban_in_force(w.user_id)
   order by w.waiting_since, w.seq;
$$;
comment on function public.casual_line(uuid) is
  'Everyone looking for a game at a casual night, the longest wait first, with the board they wait at and who they last played. A banned or removed player''s wait is left out. No API role calls it.';

create function public.casual_room_is_sound(p_event uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with live as (
    select g.board::integer as board, g.white_id, g.black_id
      from public.games g
      join public.rounds r on r.id = g.round_id
     where r.event_id = p_event and g.finalized_at is null
  ), places as (
    select white_id as player from live
    union all
    select black_id from live
    union all
    select w.user_id from public.casual_waits w where w.event_id = p_event and w.ended_at is null
  ), held as (
    select board from live
    union all
    select w.board::integer from public.casual_waits w
     where w.event_id = p_event and w.ended_at is null and w.board is not null
    union all
    select m.board::integer from public.casual_boards_in_use m where m.event_id = p_event
  )
  select not exists (select 1 from places group by player having count(*) > 1)
     and not exists (select 1 from held group by board having count(*) > 1);
$$;
comment on function public.casual_room_is_sound(uuid) is
  'Whether nobody at a casual night is in two places and no board holds two things. What take_back_my_tap() checks before it keeps what it put back. No API role calls it.';

create function public.casual_live(p_event uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
set timezone = 'UTC'
as $$
  select coalesce(jsonb_object_agg(x.k, x.v), '{}'::jsonb)
    from (
      select 'g:' || g.id as k, to_jsonb(g) - 'updated_at' as v
        from public.games g
        join public.rounds r on r.id = g.round_id
       where r.event_id = p_event
      union all
      select 'w:' || w.id, to_jsonb(w) from public.casual_waits w where w.event_id = p_event
      union all
      select 'm:' || m.board, to_jsonb(m) from public.casual_boards_in_use m where m.event_id = p_event
    ) x;
$$;
comment on function public.casual_live(uuid) is
  'Every game, wait and marked board of a casual night as one object, keyed g:<id>, w:<id> and m:<board>. casual_tap() reads it before and after a tap to record what changed. Times are written in UTC whatever the session says, so a row reads the same when it is compared later. No API role calls it.';

-- 4. Settling the room --------------------------------------------------------------------------------------

create function public.casual_settle(p_event uuid, p_prefer_player uuid default null, p_prefer_board integer default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_round uuid := (select r.id from public.rounds r where r.event_id = p_event and r.number = 1);
  v_free integer;
  v_pair record;
  v_next uuid;
  v_next_player uuid;
  v_game uuid;
  v_made integer := 0;
begin
  -- Before the start, or with the pairing taken back, there is no round to put a game in. Whoever
  -- was in line stays as they are until the next start begins the line again.
  if v_round is null then
    return 0;
  end if;

  loop
    select min(f) into v_free from public.casual_free_boards(p_event) f;

    -- The longest wait that has someone to play and a board to play at, with the next longest who
    -- may play them: neither last played the other. The board is the longer wait's, else the
    -- other's, else the lowest free one.
    select a.wait_id as white_wait, a.user_id as white, b.wait_id as black_wait, b.user_id as black,
           coalesce(a.board, b.board, v_free) as board
      into v_pair
      from public.casual_line(p_event) a
      join public.casual_line(p_event) b on a.place < b.place
     where a.last_opponent is distinct from b.user_id
       and b.last_opponent is distinct from a.user_id
       and coalesce(a.board, b.board, v_free) is not null
     order by a.place, b.place
     limit 1;
    if found then
      -- The one who waited longer has White.
      insert into public.games (round_id, board, white_id, black_id, kind, created_at)
      values (v_round, v_pair.board, v_pair.white, v_pair.black, 'casual', clock_timestamp())
      returning id into v_game;
      update public.casual_waits
         set ended_at = clock_timestamp(), ended_by = 'paired', game_id = v_game
       where id in (v_pair.white_wait, v_pair.black_wait);
      v_made := v_made + 1;
      continue;
    end if;

    -- Nobody left to pair: the free boards go to the line, the longest wait first. The one who just
    -- tapped waits at the board they last played on, when it is free and it is their turn (rule 3).
    exit when v_free is null;
    v_next := null;
    select l.wait_id, l.user_id into v_next, v_next_player
      from public.casual_line(p_event) l
     where l.board is null
     order by l.place
     limit 1;
    exit when v_next is null;
    update public.casual_waits
       set board = case
             when v_next_player = p_prefer_player
              and p_prefer_board in (select f from public.casual_free_boards(p_event) f) then p_prefer_board
             else v_free
           end
     where id = v_next;
  end loop;
  return v_made;
end;
$$;
comment on function public.casual_settle(uuid, uuid, integer) is
  'The rule of a casual night with a board count: makes every pairing the room allows, the longest wait first and White, never two who last played each other, then gives the free boards to the line. Answers how many games it made. Called under the night''s lock after anything changes the room. packages/rules/src/casual-room.ts is the same rule in TypeScript: change both together. No API role calls it.';

create function public.casual_unpair(p_game uuid, p_stays uuid, p_board integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game public.games%rowtype;
  v_event uuid;
begin
  select * into v_game from public.games where id = p_game;
  select r.event_id into v_event from public.rounds r where r.id = v_game.round_id;

  -- The other is out of the line until they tap.
  update public.casual_waits set ended_by = 'unpaired' where game_id = p_game and user_id <> p_stays;
  -- The one who stays has the wait the pairing ended, at this board or at none. Someone paired at
  -- the start had no wait: theirs begins when the pairing was made.
  update public.casual_waits
     set ended_at = null, ended_by = null, game_id = null, board = p_board
   where game_id = p_game and user_id = p_stays;
  if not found then
    insert into public.casual_waits (event_id, user_id, board, waiting_since)
    values (v_event, p_stays, p_board, v_game.created_at);
  end if;
  delete from public.games where id = p_game;
end;
$$;
comment on function public.casual_unpair(uuid, uuid, integer) is
  'A pairing that never happened: the game is deleted, so it is nobody''s last opponent, and the one who stays has the wait they had before it, at the board given or at none. The other is out of the line until they tap. The caller settles the room. No API role calls it.';

-- 5. Looking, the start, arriving and leaving ---------------------------------------------------------------

create function public.casual_looks(p_event uuid, p_player uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game uuid;
  v_board integer;
  v_ended timestamptz;
begin
  -- Someone already looking has nothing more to ask.
  if exists (select 1 from public.casual_waits w
              where w.event_id = p_event and w.user_id = p_player and w.ended_at is null) then
    return;
  end if;
  -- Their latest game: it ends if it is still on, and its board is where they would wait.
  select g.id, g.board, g.finalized_at into v_game, v_board, v_ended
    from public.games g
    join public.rounds r on r.id = g.round_id
   where r.event_id = p_event and p_player in (g.white_id, g.black_id)
   order by g.created_at desc, g.id desc
   limit 1;
  if v_game is not null and v_ended is null then
    update public.games set finalized_at = clock_timestamp() where id = v_game;
  end if;
  insert into public.casual_waits (event_id, user_id) values (p_event, p_player);
  perform public.casual_settle(p_event, p_player, v_board);
end;
$$;
comment on function public.casual_looks(uuid, uuid) is
  'A player is looking for a game: the game they are in ends, having been played, they join the line, and the room is settled. Nothing changes for someone already looking. Called by a tap and by a late arrival''s check-in, under the night''s lock. No API role calls it.';

create function public.casual_start(p_event uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_boards integer := (select e.boards from public.events e where e.id = p_event);
  v_arrived uuid[];
  v_ids uuid[];
  v_pairs integer;
  v_round uuid;
  v_board integer := 0;
  i integer := 1;
  n integer;
begin
  -- A start after the pairing was taken back begins the line again.
  update public.casual_waits set ended_at = v_now, ended_by = 'closed' where event_id = p_event and ended_at is null;
  delete from public.casual_boards_in_use where event_id = p_event;

  -- Everyone checked in, in the order they arrived. As many pairs as there are boards play first.
  select array_agg(c.user_id order by c.checked_in_at, c.user_id) into v_arrived
    from public.event_checkins c
   where c.event_id = p_event and not public.ban_in_force(c.user_id);
  v_pairs := least(coalesce(array_length(v_arrived, 1), 0) / 2, v_boards);

  -- Those who play, by club rating, highest first, as pair_casual_night() pairs a night without a
  -- board count.
  select array_agg(a.user_id order by coalesce(r.rating, 400) desc, a.user_id) into v_ids
    from unnest(v_arrived[1 : 2 * v_pairs]) as a(user_id)
    left join public.ratings r on r.user_id = a.user_id;

  insert into public.rounds (event_id, number, status, pairing, started_at)
  values (p_event, 1, 'in_progress', 'casual', now())
  returning id into v_round;

  while i < coalesce(array_length(v_ids, 1), 0) loop
    v_board := v_board + 1;
    -- The second of the two is rated no higher than the first, and has White.
    insert into public.games (round_id, board, white_id, black_id, kind, created_at)
    values (v_round, v_board, v_ids[i + 1], v_ids[i], 'casual', v_now);
    i := i + 2;
  end loop;

  -- The rest are next in line, in the order they arrived. An odd one out gets a board of their own.
  for n in 2 * v_pairs + 1 .. coalesce(array_length(v_arrived, 1), 0) loop
    insert into public.casual_waits (event_id, user_id, waiting_since) values (p_event, v_arrived[n], v_now);
  end loop;
  perform public.casual_settle(p_event);

  return jsonb_build_object('paired', true, 'round', v_round, 'boards', v_board);
end;
$$;
comment on function public.casual_start(uuid) is
  'The first pairing of a casual night with a board count: the first to check in are paired by rating as pair_casual_night() pairs, as many pairs as there are boards; the rest are next in line in the order they arrived, whatever their rating; an odd one out waits at a board of their own. Called by pair_casual_night(), which has checked the caller and the night. No API role calls it.';

create function public.casual_arrives(p_event uuid, p_player uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.events%rowtype;
begin
  -- Under the night's lock, held as a check-in holds it, and read again once it is ours.
  select * into v_event from public.events where id = p_event for no key update;
  if v_event.status <> 'open' or v_event.boards is null
     or not exists (select 1 from public.rounds r where r.event_id = p_event and r.number = 1)
     or public.ban_in_force(p_player) then
    return;
  end if;
  perform public.casual_looks(p_event, p_player);
end;
$$;
comment on function public.casual_arrives(uuid, uuid) is
  'A check-in saved at a casual night with a board count that has been paired: the player is in line at once (in place of seat_late_arrivals() for such a night). Called by the check-in''s trigger. No API role calls it.';

create function public.casual_leaves(p_event uuid, p_player uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.events%rowtype;
  v_game public.games%rowtype;
  v_window interval;
begin
  select * into v_event from public.events where id = p_event for no key update;
  if not found or v_event.status <> 'open' or v_event.boards is null then
    return;
  end if;

  update public.casual_waits set ended_at = clock_timestamp(), ended_by = 'left'
   where event_id = p_event and user_id = p_player and ended_at is null;

  select g.* into v_game
    from public.games g
    join public.rounds r on r.id = g.round_id
   where r.event_id = p_event and g.finalized_at is null and p_player in (g.white_id, g.black_id);
  if found then
    -- The two windows: 5 minutes for a player's own leave, the no-show
    -- window when someone else removes them, none when nobody is signed in.
    v_window := case
      when (select auth.uid()) is null then interval '0'
      when (select auth.uid()) = p_player then interval '5 minutes'
      else public.casual_no_show_window()
    end;
    if v_game.created_at > clock_timestamp() - v_window then
      -- The pairing never happened: the one who remains waits where they sit.
      perform public.casual_unpair(
        v_game.id, case when v_game.white_id = p_player then v_game.black_id else v_game.white_id end, v_game.board);
    else
      update public.games set finalized_at = clock_timestamp() where id = v_game.id;
    end if;
  end if;
  perform public.casual_settle(p_event);
end;
$$;
comment on function public.casual_leaves(uuid, uuid) is
  'A check-in taken back at a casual night with a board count: the player is out of the line; a pairing made within 5 minutes (their own leave) or casual_no_show_window() (someone else''s) never happened and the one who remains waits at that board; after that the game simply ends. Called by the check-in''s trigger. No API role calls it.';

-- 6. The taps -----------------------------------------------------------------------------------------------

create function public.casual_tap(
  p_event uuid,
  p_action text,
  p_board integer default null,
  p_player uuid default null,
  p_game uuid default null,
  p_by_organizer boolean default false,
  p_with uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_event public.events%rowtype;
  v_who uuid;
  v_before jsonb;
  v_changed jsonb;
  v_game public.games%rowtype;
  v_wait public.casual_waits%rowtype;
  v_made uuid;
  v_tap uuid;
begin
  if v_actor is null then
    raise exception 'sign in to do this' using errcode = '42501';
  end if;
  if p_action is null
     or p_action not in ('find', 'stop', 'nobody', 'in_use', 'find_for', 'drop', 'end', 'seat', 'mark', 'free')
     or p_by_organizer is distinct from (p_action in ('find_for', 'drop', 'end', 'seat', 'mark', 'free')) then
    raise exception 'no such tap: %', p_action using errcode = '22023';
  end if;

  -- One tap at a time under the night's lock, held as a check-in holds it.
  select * into v_event from public.events where id = p_event for no key update;
  if not found then
    raise exception 'no night %', p_event using errcode = 'P0002';
  end if;
  if v_event.format <> 'casual' or v_event.status <> 'open' or v_event.boards is null
     or not exists (select 1 from public.rounds r where r.event_id = p_event and r.number = 1) then
    raise exception 'this night is not finding games: it has no board count, is not open, or has not been paired'
      using errcode = 'FSK03';
  end if;
  if p_by_organizer and not coalesce(public.runs_night(p_event), false) then
    raise exception 'only an organizer or an admin who runs the night does this' using errcode = '42501';
  end if;

  -- Whoever the tap is about is here: checked in, and not banned.
  v_who := case when p_by_organizer then p_player else v_actor end;
  if p_action in ('find', 'stop', 'nobody', 'in_use', 'find_for', 'seat') and (
       v_who is null
       or public.ban_in_force(v_who)
       or not exists (select 1 from public.event_checkins c where c.event_id = p_event and c.user_id = v_who)) then
    raise exception 'the player is not checked in to this night' using errcode = 'FSK04';
  end if;

  v_before := public.casual_live(p_event);
  select g.* into v_game
    from public.games g
    join public.rounds r on r.id = g.round_id
   where r.event_id = p_event and g.finalized_at is null and v_who in (g.white_id, g.black_id);

  case p_action
    when 'find' then
      -- The tap names the game it ends. Sent twice, or late, it finds another game on by then, and
      -- leaves it alone.
      -- A game made less than a minute ago has not been played. Ending it is refused, or a player
      -- tapping again and again would be paired with each person in line in turn, and leave each
      -- out of the line. With nobody at the board there is "nobody is here" to say.
      if v_game.id = p_game and v_game.created_at > clock_timestamp() - interval '1 minute' then
        raise exception 'that game was made less than a minute ago' using errcode = 'FSK08';
      end if;
      if v_game.id is null or v_game.id = p_game then
        perform public.casual_looks(p_event, v_who);
      end if;

    when 'find_for' then
      if v_game.id is not null then
        raise exception 'they are in a game: end it first' using errcode = 'FSK07';
      end if;
      perform public.casual_looks(p_event, v_who);

    when 'stop', 'drop' then
      update public.casual_waits
         set ended_at = clock_timestamp(), ended_by = case p_action when 'stop' then 'stopped' else 'dropped' end
       where event_id = p_event and user_id = v_who and ended_at is null;

    when 'nobody' then
      -- "Nobody is here", "Nobody came": the one who says so waits at that board.
      if v_game.id is null or v_game.created_at <= clock_timestamp() - interval '5 minutes' then
        raise exception 'there is no pairing of the last 5 minutes to say that about' using errcode = 'FSK06';
      end if;
      perform public.casual_unpair(v_game.id, v_who, v_game.board);

    when 'in_use' then
      -- "A game is already on here": the board is marked, and whoever says so is found another
      -- board or opponent with the wait they had.
      -- Each time they are given the next free board, so with no limit one player could mark every
      -- free board in the room. Three a meetup, not counting one they took back: an organizer, who
      -- can see the room, marks any more.
      if (select count(*) from public.casual_taps t
           where t.event_id = p_event and t.actor_id = v_actor and t.action = 'in_use' and t.taken_back_at is null) >= 3 then
        raise exception 'they have said a game is already on at 3 boards of this night' using errcode = 'FSK09';
      end if;
      select * into v_wait
        from public.casual_waits w
       where w.event_id = p_event and w.user_id = v_who and w.ended_at is null and w.board is not null;
      if found then
        update public.casual_waits set board = null where id = v_wait.id;
        insert into public.casual_boards_in_use (event_id, board, marked_by)
        values (p_event, v_wait.board, v_actor)
        on conflict do nothing;
      elsif v_game.id is not null and v_game.created_at > clock_timestamp() - interval '5 minutes' then
        perform public.casual_unpair(v_game.id, v_who, null);
        insert into public.casual_boards_in_use (event_id, board, marked_by)
        values (p_event, v_game.board, v_actor)
        on conflict do nothing;
      else
        raise exception 'there is no board of yours to say that about' using errcode = 'FSK06';
      end if;

    when 'end' then
      update public.games g set finalized_at = clock_timestamp()
        from public.rounds r
       where g.id = p_game and r.id = g.round_id and r.event_id = p_event and g.finalized_at is null;
      if not found then
        raise exception 'that game is not on' using errcode = 'FSK07';
      end if;

    when 'seat' then
      -- With the one p_with names, who waits at this board and has White: the tap names who the
      -- organizer saw there, and anyone else there by now is not who they chose. Only this pairs two
      -- who just played each other. A board the player waited at themselves goes to the line.
      select * into v_wait
        from public.casual_waits w
       where w.event_id = p_event and w.board = p_board and w.ended_at is null;
      if not found or v_wait.user_id = v_who or v_wait.user_id is distinct from p_with or v_game.id is not null then
        raise exception 'the one named does not wait at that board, or the player is in a game' using errcode = 'FSK07';
      end if;
      insert into public.games (round_id, board, white_id, black_id, kind, created_at)
      select r.id, p_board, v_wait.user_id, v_who, 'casual', clock_timestamp()
        from public.rounds r
       where r.event_id = p_event and r.number = 1
      returning id into v_made;
      update public.casual_waits
         set ended_at = clock_timestamp(), ended_by = 'paired', game_id = v_made
       where event_id = p_event and ended_at is null and user_id in (v_wait.user_id, v_who);

    when 'mark' then
      if p_board is null or p_board not in (select f from public.casual_free_boards(p_event) f) then
        raise exception 'only a free board is marked in use' using errcode = 'FSK07';
      end if;
      insert into public.casual_boards_in_use (event_id, board, marked_by) values (p_event, p_board, v_actor);

    when 'free' then
      delete from public.casual_boards_in_use where event_id = p_event and board = p_board;
      if not found then
        raise exception 'that board is not marked in use' using errcode = 'FSK07';
      end if;
  end case;

  perform public.casual_settle(p_event);

  -- What the tap changed, for take_back_my_tap(). A tap that changed nothing is not kept.
  select coalesce(jsonb_agg(jsonb_build_object('k', coalesce(b.key, a.key), 'was', b.value, 'now', a.value)), '[]'::jsonb)
    into v_changed
    from jsonb_each(v_before) b
    full join jsonb_each(public.casual_live(p_event)) a on a.key = b.key
   where b.value is distinct from a.value;
  if v_changed = '[]'::jsonb then
    return jsonb_build_object('tap', null);
  end if;
  insert into public.casual_taps (event_id, actor_id, action, by_organizer, changed)
  values (p_event, v_actor, p_action, p_by_organizer, v_changed)
  returning id into v_tap;
  return jsonb_build_object('tap', v_tap);
end;
$$;
comment on function public.casual_tap(uuid, text, integer, uuid, uuid, boolean, uuid) is
  'One tap at a casual night with a board count, under the night''s lock, then casual_settle(). A player''s own: find (ends the game p_game names and looks for the next), stop, nobody, in_use. An organizer''s, for one who runs the night: find_for and drop (p_player), end (p_game), seat (p_board, p_player, and p_with, who waits at that board), mark and free (p_board). Answers {tap}: its id for take_back_my_tap(), or null when nothing changed. FSK03 the night is not finding games; FSK04 the player is not checked in; FSK06 nothing to say that about; FSK07 the organizer''s tap does not fit the room; FSK08 find would end a game made less than a minute ago; FSK09 the player has said in_use of 3 boards of this night already. Called by the functions below; no API role calls it.';
revoke execute on function public.casual_tap(uuid, text, integer, uuid, uuid, boolean, uuid) from public, anon, authenticated;
grant execute on function public.casual_tap(uuid, text, integer, uuid, uuid, boolean, uuid) to service_role;

-- A player's own taps: theirs to make from the browser, as a check-in is.
create function public.find_me_a_game(p_event uuid, p_ending uuid default null)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public.casual_tap(p_event, 'find', p_game => p_ending);
$$;
comment on function public.find_me_a_game(uuid, uuid) is
  '"Find me a game" at a casual night with a board count. p_ending is the game the player is in, which ends; with any other game on by then (the tap was sent twice, or late) nothing changes. A game made less than a minute ago is not ended (FSK08). Answers {tap}. FSK03, FSK04 as casual_tap().';

create function public.stop_looking(p_event uuid)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public.casual_tap(p_event, 'stop');
$$;
comment on function public.stop_looking(uuid) is
  '"Stop looking" at a casual night with a board count: the caller is out of the line and a board they held goes to it. Answers {tap}.';

create function public.say_what_i_see(p_event uuid, p_seen text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_seen is null or p_seen not in ('nobody', 'in_use') then
    raise exception 'say nobody or in_use' using errcode = '22023';
  end if;
  return public.casual_tap(p_event, p_seen);
end;
$$;
comment on function public.say_what_i_see(uuid, text) is
  'What a player finds at the board they were sent to. nobody: within 5 minutes of a pairing, it never happened and the caller waits there. in_use: a game is already on, the board is marked in use without the app, and the caller is found another board or opponent; three boards a night, not counting one taken back (FSK09). Answers {tap}. FSK06 with nothing to say it about.';

create function public.casual_organizer_tap_as(
  p_actor uuid,
  p_event uuid,
  p_action text,
  p_board integer default null,
  p_player uuid default null,
  p_game uuid default null,
  p_with uuid default null
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_claims text := public.speak_for(p_actor);
  v_answer jsonb;
begin
  v_answer := public.casual_tap(p_event, p_action, p_board, p_player, p_game, true, p_with);
  perform public.stop_speaking(v_claims);
  return v_answer;
end;
$$;
comment on function public.casual_organizer_tap_as(uuid, uuid, text, integer, uuid, uuid, uuid) is
  'For the casual-night function: p_actor makes one of an organizer''s six taps (find_for, drop, end, seat, mark, free). Written as them, so casual_tap() checks they run the night. Service role only.';

-- 7. Taking a tap back --------------------------------------------------------------------------------------

create function public.casual_tap_people(p_changed jsonb)
returns uuid[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct who.id::uuid), '{}')
    from jsonb_array_elements(p_changed) c
   cross join lateral (values (c -> 'was'), (c -> 'now')) side (r)
   cross join lateral (values (side.r ->> 'user_id'), (side.r ->> 'white_id'), (side.r ->> 'black_id')) who (id)
   where who.id is not null;
$$;
comment on function public.casual_tap_people(jsonb) is
  'Everyone in the rows a tap changed, before or after: a game''s two players and whoever a wait is. take_back_my_tap() asks it whether a later tap has moved any of the same people. No API role calls it.';
revoke execute on function public.casual_tap_people(jsonb) from public, anon, authenticated;

create function public.take_back_my_tap(p_tap uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_tap public.casual_taps%rowtype;
  v_event public.events%rowtype;
  v_live jsonb;
begin
  select * into v_tap from public.casual_taps where id = p_tap;
  -- An organizer's tap was made through the functions, and is taken back through them.
  if not found or v_actor is null or v_tap.actor_id <> v_actor
     or (v_tap.by_organizer and coalesce(current_setting('fscc.through_the_functions', true), '') <> 'on') then
    raise exception 'that tap is not yours to take back' using errcode = '42501';
  end if;

  select * into v_event from public.events where id = v_tap.event_id for no key update;
  -- Read again under the lock: a second "Undo" waits here for the first.
  select * into v_tap from public.casual_taps where id = p_tap;
  if v_tap.taken_back_at is not null then
    return jsonb_build_object('taken_back', false);
  end if;
  if v_event.status <> 'open' or v_event.boards is null then
    raise exception 'this night is not finding games' using errcode = 'FSK03';
  end if;
  -- The screen offers "Undo" for about ten seconds; this allows for a slow phone.
  if v_tap.tapped_at <= clock_timestamp() - interval '30 seconds' then
    raise exception 'that was more than 30 seconds ago' using errcode = 'FSK05';
  end if;

  -- What it changed was forgotten with an account in it (below): there is nothing to put back.
  if v_tap.changed = '[]'::jsonb then
    raise exception 'the room has moved on since that tap' using errcode = 'FSK05';
  end if;
  -- Once a later tap has moved any of the same people it stands, though each row is as it left it:
  -- someone it sent away has looked for a game since, and stopped.
  if exists (
       select 1 from public.casual_taps later
        where later.event_id = v_tap.event_id and later.tapped_at > v_tap.tapped_at and later.taken_back_at is null
          and public.casual_tap_people(later.changed) && public.casual_tap_people(v_tap.changed)) then
    raise exception 'the room has moved on since that tap' using errcode = 'FSK05';
  end if;

  -- Whole or not at all: every row the tap changed is still as the tap left it.
  v_live := public.casual_live(v_tap.event_id);
  if exists (
       select 1 from jsonb_array_elements(v_tap.changed) c
        where (v_live -> (c ->> 'k')) is distinct from nullif(c -> 'now', 'null'::jsonb)) then
    raise exception 'the room has moved on since that tap' using errcode = 'FSK05';
  end if;

  begin
    -- What the tap made goes.
    delete from public.casual_waits w using jsonb_array_elements(v_tap.changed) c
     where c ->> 'k' = 'w:' || w.id and c -> 'was' = 'null'::jsonb;
    delete from public.games g using jsonb_array_elements(v_tap.changed) c
     where c ->> 'k' = 'g:' || g.id and c -> 'was' = 'null'::jsonb;
    delete from public.casual_boards_in_use m using jsonb_array_elements(v_tap.changed) c
     where m.event_id = v_tap.event_id and c ->> 'k' = 'm:' || m.board and c -> 'was' = 'null'::jsonb;

    -- The waits it moved give their boards up first, so no two meet at one on the way back.
    update public.casual_waits w set board = null
      from jsonb_array_elements(v_tap.changed) c
     where c ->> 'k' = 'w:' || w.id and c -> 'was' <> 'null'::jsonb;

    -- The games it removed are back as they were, and the ones it ended are on again.
    insert into public.games (id, round_id, board, white_id, black_id, kind, created_at, finalized_at, finalized_by)
    select was.id, was.round_id, was.board, was.white_id, was.black_id, was.kind, was.created_at, was.finalized_at, was.finalized_by
      from jsonb_array_elements(v_tap.changed) c
     cross join lateral jsonb_populate_record(null::public.games, c -> 'was') was
     where c ->> 'k' like 'g:%' and c -> 'now' = 'null'::jsonb;
    update public.games g
       set finalized_at = (c -> 'was' ->> 'finalized_at')::timestamptz, finalized_by = (c -> 'was' ->> 'finalized_by')::uuid
      from jsonb_array_elements(v_tap.changed) c
     where c ->> 'k' = 'g:' || g.id and c -> 'was' <> 'null'::jsonb;

    insert into public.casual_boards_in_use (event_id, board, marked_at, marked_by)
    select was.event_id, was.board, was.marked_at, was.marked_by
      from jsonb_array_elements(v_tap.changed) c
     cross join lateral jsonb_populate_record(null::public.casual_boards_in_use, c -> 'was') was
     where c ->> 'k' like 'm:%' and c -> 'now' = 'null'::jsonb;

    update public.casual_waits w
       set board = was.board, ended_at = was.ended_at, ended_by = was.ended_by, game_id = was.game_id
      from jsonb_array_elements(v_tap.changed) c
     cross join lateral jsonb_populate_record(null::public.casual_waits, c -> 'was') was
     where c ->> 'k' = 'w:' || w.id and c -> 'was' <> 'null'::jsonb;
  exception when unique_violation or foreign_key_violation then
    -- Someone else is where a row would go back to: nothing is put back.
    raise exception 'the room has moved on since that tap' using errcode = 'FSK05';
  end;
  if not public.casual_room_is_sound(v_tap.event_id) then
    raise exception 'the room has moved on since that tap' using errcode = 'FSK05';
  end if;
  -- Nobody is put back at a board or in the line who has left since, or whose ban has begun: a tap
  -- asks the same of whoever it is about.
  if exists (
       select 1
         from jsonb_array_elements(v_tap.changed) c
        cross join lateral (values (c -> 'was' ->> 'user_id'), (c -> 'was' ->> 'white_id'), (c -> 'was' ->> 'black_id')) who (id)
        where who.id is not null and coalesce(c -> 'was' ->> 'ended_at', c -> 'was' ->> 'finalized_at') is null
          and (public.ban_in_force(who.id::uuid)
               or not exists (select 1 from public.event_checkins e where e.event_id = v_tap.event_id and e.user_id = who.id::uuid))) then
    raise exception 'the room has moved on since that tap' using errcode = 'FSK05';
  end if;

  perform public.casual_settle(v_tap.event_id);
  update public.casual_taps set taken_back_at = clock_timestamp() where id = p_tap;
  return jsonb_build_object('taken_back', true);
end;
$$;
comment on function public.take_back_my_tap(uuid) is
  '"Undo": puts back every row the caller''s tap changed, whole or not at all, then settles the room. Within 30 seconds, and only while each of those rows is still as the tap left it, no later tap has moved any of the same people, and everyone it puts back at a board or in the line is still checked in and under no ban. Answers {taken_back}: false when it was taken back already. 42501 for someone else''s tap, or an organizer''s from the browser; FSK03 the night is not finding games; FSK05 too late, or the room has moved on.';

create function public.take_back_tap_as(p_actor uuid, p_tap uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_claims text := public.speak_for(p_actor);
  v_answer jsonb;
begin
  v_answer := public.take_back_my_tap(p_tap);
  perform public.stop_speaking(v_claims);
  return v_answer;
end;
$$;
comment on function public.take_back_tap_as(uuid, uuid) is
  'For the casual-night function: p_actor takes back a tap they made as an organizer. Written as them, so take_back_my_tap() checks it is theirs. Service role only.';

-- 8. A changed board count -----------------------------------------------------------------------------------

create function public.events_a_changed_board_count_moves_the_line()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.boards is null then
    -- Switched off on the day: the line is over, and the night goes on as one paired once.
    update public.casual_waits set ended_at = clock_timestamp(), ended_by = 'closed'
     where event_id = new.id and ended_at is null;
    delete from public.casual_boards_in_use where event_id = new.id;
  elsif new.status = 'open' then
    -- More boards go to the line at once.
    perform public.casual_settle(new.id);
  end if;
  return null;
end;
$$;
comment on function public.events_a_changed_board_count_moves_the_line() is
  'When a casual night''s board count changes: cleared, every wait ends and the marks go, so the night goes on as one paired once; changed, the room is settled, so a board added goes to the line at once. Triggers only.';
create trigger events_a_changed_board_count_moves_the_line
  after update of boards on public.events
  for each row
  when (old.boards is distinct from new.boards)
  execute function public.events_a_changed_board_count_moves_the_line();

-- 9. Today's functions ask the board count first ---------------------------------------------------------------

-- As 20261117140100 has it, with the start handed to casual_start() for a night with a board count.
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

  select count(*)::integer into v_count
    from public.event_checkins c
   where c.event_id = p_event and not public.ban_in_force(c.user_id);
  if v_count < 2 then
    raise exception 'a casual night needs two players checked in to pair (it has %)', v_count using errcode = 'FSK02';
  end if;

  -- With a board count the night keeps finding games, and its start is its own.
  if v_event.boards is not null then
    return public.casual_start(p_event);
  end if;

  -- The one who waits: the last to check in, when the room is odd.
  if v_count % 2 = 1 then
    select c.user_id into v_waiting
      from public.event_checkins c
     where c.event_id = p_event and not public.ban_in_force(c.user_id)
     order by c.checked_in_at desc, c.user_id desc
     limit 1;
  end if;

  -- Everyone else, by club rating, highest first.
  select array_agg(c.user_id order by coalesce(r.rating, 400) desc, c.user_id)
    into v_ids
    from public.event_checkins c
    left join public.ratings r on r.user_id = c.user_id
   where c.event_id = p_event
     and not public.ban_in_force(c.user_id)
     and c.user_id is distinct from v_waiting;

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
  'Pairs an open casual night''s one round: everyone checked in, by club rating as neighbours, the lower rated White, the last to check in waiting when odd. A night with a board count is started by casual_start() instead, as many pairs as it has boards. For an organizer or admin through pair_casual_night_as(), or the schedule; not callable from the browser. {paired: false} when it has its round already. FSK01 not an open casual night; FSK02 fewer than two.';

-- As 20261117140100 has it, with every wait ended, and with a board count every game.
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

  -- A night that found games: every wait ends and the marks go, and with a board
  -- count every game ends, so who played whom has a time for each.
  update public.casual_waits set ended_at = clock_timestamp(), ended_by = 'closed'
   where event_id = p_event and ended_at is null;
  delete from public.casual_boards_in_use where event_id = p_event;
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
  'Closes an open casual night without a table: its round complete, the night closed, nothing derived written. Every wait ends, and at a night with a board count every game. For an organizer or admin through close_casual_night_as(), or the schedule; not callable from the browser. {closed: false} when closed already. FSK01 for a night that is not an open casual one.';

-- As 20261201020000 has it: a night with a board count puts the arrival in line instead.
create or replace function public.event_checkins_seat_late_arrivals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.events e where e.id = new.event_id and e.format = 'casual' and e.boards is not null) then
    perform public.casual_arrives(new.event_id, new.user_id);
    return null;
  end if;
  perform public.seat_late_arrivals(new.event_id);
  return null;
end;
$$;
comment on function public.event_checkins_seat_late_arrivals() is
  'A check-in saved on a casual night that has been paired seats whoever has no board, or at a night with a board count puts the arrival in line (casual_arrives()). Triggers only.';

-- As 20261202010000 has it: a night with a board count is casual_leaves()'s, and a game that has
-- ended is never taken back.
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
  -- A night with a board count: the player is out of the line, and their pairing is
  -- undone or their game ended, whoever removed the check-in.
  if exists (select 1 from public.events e where e.id = old.event_id and e.format = 'casual' and e.boards is not null) then
    perform public.casual_leaves(old.event_id, old.user_id);
    return null;
  end if;
  -- A check-in removed with nobody signed in takes no board back.
  if (select auth.uid()) is null then
    return null;
  end if;
  -- Any other kind of night is left alone, and not locked.
  if not exists (select 1 from public.events e where e.id = old.event_id and e.format = 'casual') then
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
  'On an open casual night, when a check-in is taken back soon after its player was paired, takes the board back and pairs their opponent again: within casual_no_show_window() when someone else removes it, within 5 minutes when the player does. At a night with a board count casual_leaves() does it instead, and the opponent waits where they sit. Triggers only.';

-- 10. What stays, and what is forgotten -----------------------------------------------------------------------

-- unpair_round() takes a casual night's one round back, and its games with it: the first pairing
-- before anyone has sat down. Once the line has ended a game that round is the whole evening.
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

-- remove_player() moves a removed account's games to a placeholder and takes its id out of the audit
-- log. A tap's record of the rows it changed is only for "Undo", 30 seconds long: it goes whole.
create function public.profiles_a_removed_account_leaves_the_taps()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.casual_taps set changed = '[]'::jsonb where strpos(changed::text, old.id::text) > 0;
  return null;
end;
$$;
comment on function public.profiles_a_removed_account_leaves_the_taps() is
  'When a profile is deleted, every tap whose changed rows name it forgets those rows, as the audit log does: who tapped what and when stays, and take_back_my_tap() refuses a tap with nothing to put back. The account''s own taps and waits go with it. Triggers only.';
create trigger profiles_a_removed_account_leaves_the_taps
  after delete on public.profiles
  for each row execute function public.profiles_a_removed_account_leaves_the_taps();

-- 11. The screens hear about the line -------------------------------------------------------------------------

-- As 20261116180000 has it, with the line and the boards in use among the night's tables.
create or replace function public.night_of_changed_row(p_table text, p_row jsonb)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  case p_table
    when 'events' then
      return (p_row ->> 'id')::uuid;
    when 'rounds', 'event_checkins', 'event_signups', 'event_declines', 'bye_requests', 'casual_waits', 'casual_boards_in_use' then
      return (p_row ->> 'event_id')::uuid;
    when 'games' then
      return (select r.event_id from public.rounds r where r.id = (p_row ->> 'round_id')::uuid);
    when 'result_submissions', 'result_flags', 'no_show_claims' then
      return (
        select r.event_id
          from public.games g
          join public.rounds r on r.id = g.round_id
         where g.id = (p_row ->> 'game_id')::uuid
      );
    else
      return null;
  end case;
end $$;

create trigger nudge_night
  after insert or delete or update on public.casual_waits
  for each row execute function public.nudge_night();
create trigger nudge_night
  after insert or delete or update on public.casual_boards_in_use
  for each row execute function public.nudge_night();

-- 12. Who may call what --------------------------------------------------------------------------------------

-- A new function starts open to everyone (20261121190000). These are the database's own.
revoke execute on function public.casual_last_opponent(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.casual_free_boards(uuid) from public, anon, authenticated;
revoke execute on function public.casual_line(uuid) from public, anon, authenticated;
revoke execute on function public.casual_room_is_sound(uuid) from public, anon, authenticated;
revoke execute on function public.casual_live(uuid) from public, anon, authenticated;
revoke execute on function public.casual_settle(uuid, uuid, integer) from public, anon, authenticated;
revoke execute on function public.casual_unpair(uuid, uuid, integer) from public, anon, authenticated;
revoke execute on function public.casual_looks(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.casual_start(uuid) from public, anon, authenticated;
revoke execute on function public.casual_arrives(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.casual_leaves(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.events_a_changed_board_count_moves_the_line() from public, anon, authenticated;
revoke execute on function public.rounds_a_played_evening_stays() from public, anon, authenticated;
revoke execute on function public.profiles_a_removed_account_leaves_the_taps() from public, anon, authenticated;

-- The casual-night function's, as the service role.
revoke execute on function public.casual_organizer_tap_as(uuid, uuid, text, integer, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.casual_organizer_tap_as(uuid, uuid, text, integer, uuid, uuid, uuid) to service_role;
revoke execute on function public.take_back_tap_as(uuid, uuid) from public, anon, authenticated;
grant execute on function public.take_back_tap_as(uuid, uuid) to service_role;

-- A signed-in player's own.
revoke execute on function public.find_me_a_game(uuid, uuid) from public, anon;
grant execute on function public.find_me_a_game(uuid, uuid) to authenticated, service_role;
revoke execute on function public.stop_looking(uuid) from public, anon;
grant execute on function public.stop_looking(uuid) to authenticated, service_role;
revoke execute on function public.say_what_i_see(uuid, text) from public, anon;
grant execute on function public.say_what_i_see(uuid, text) to authenticated, service_role;
revoke execute on function public.take_back_my_tap(uuid) from public, anon;
grant execute on function public.take_back_my_tap(uuid) to authenticated, service_role;
