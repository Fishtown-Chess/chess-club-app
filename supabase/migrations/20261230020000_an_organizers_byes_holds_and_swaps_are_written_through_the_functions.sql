-- An organizer's taps during a round are written through an edge function, not by the browser: a
-- bye given to a player or taken back, the next round held or let go, and two players' boards
-- swapped. An organizer's writes go through functions, one group at a time, and this is the
-- fourth group.
--
-- A player asks for their own bye, and takes it back, through the same two database functions as
-- an organizer does for somebody else. Only the organizer's path moves: a bye for the caller is the
-- browser's own call as it was, and a bye for anyone else comes through the `round-taps` function,
-- which asks as the organizer. A hold and a swap are an organizer's alone, so every one of them
-- moves.
--
-- 1. The writes, for the function: request_bye_as(), withdraw_bye_as(), hold_next_round_as() and
--    swap_players_as(). Each signs the transaction in as the organizer (speak_for()), so
--    request_bye(), withdraw_bye(), swap_players() and the events policies decide as they did,
--    and the audit log still names them.
-- 2. The browser's own version is refused (42501): request_bye() and withdraw_bye() for a player
--    who is not the caller, swap_players() for everyone, and a change to events.next_round_held or
--    events.held_sections, which is also what hold_section_round() writes.
--
-- Nothing is granted to anon. pgTAP 94.

-- 1. The writes ----------------------------------------------------------------------------------------------

create function public.request_bye_as(p_actor uuid, p_event uuid, p_round integer, p_player uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_claims text := public.speak_for(p_actor);
  v_answer jsonb;
begin
  v_answer := public.request_bye(p_event, p_round, p_player);
  perform public.stop_speaking(v_claims);
  return v_answer;
end;
$$;
comment on function public.request_bye_as(uuid, uuid, integer, uuid) is
  'For the round-taps function: p_actor asks for a bye for p_player in round p_round. Asked as p_actor, so request_bye() checks they run the night and refuses as it did for the browser (42501, FSC03, FSC04, FSC08). Answers {created}. Service role only.';
revoke execute on function public.request_bye_as(uuid, uuid, integer, uuid) from public, anon, authenticated;
grant execute on function public.request_bye_as(uuid, uuid, integer, uuid) to service_role;

create function public.withdraw_bye_as(p_actor uuid, p_event uuid, p_round integer, p_player uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_claims text := public.speak_for(p_actor);
  v_answer jsonb;
begin
  v_answer := public.withdraw_bye(p_event, p_round, p_player);
  perform public.stop_speaking(v_claims);
  return v_answer;
end;
$$;
comment on function public.withdraw_bye_as(uuid, uuid, integer, uuid) is
  'For the round-taps function: p_actor takes back p_player''s bye for round p_round. Asked as p_actor, so withdraw_bye() checks they run the night and refuses as it did for the browser (42501, FSC03). Answers {deleted}. Service role only.';
revoke execute on function public.withdraw_bye_as(uuid, uuid, integer, uuid) from public, anon, authenticated;
grant execute on function public.withdraw_bye_as(uuid, uuid, integer, uuid) to service_role;

-- "Hold", and letting it go: the whole night's next round (p_section null), or one section's on a
-- night in sections. Only an open night is held, as the browser's own update asked for.
create function public.hold_next_round_as(p_actor uuid, p_event uuid, p_held boolean, p_section integer)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_role text := current_setting('role');
  v_claims text := public.speak_for(p_actor);
  v_rows integer;
  v_changed boolean;
begin
  if p_held is null then
    raise exception 'say whether to hold the next round' using errcode = '22023';
  end if;
  perform set_config('role', 'authenticated', true);
  if p_section is null then
    update public.events e
       set next_round_held = p_held
     where e.id = p_event and e.status = 'open';
    get diagnostics v_rows = row_count;
    v_changed := v_rows = 1;
  else
    v_changed := public.hold_section_round(p_event, p_section, p_held);
  end if;
  perform set_config('role', v_role, true);
  perform public.stop_speaking(v_claims);
  return jsonb_build_object('changed', v_changed);
end;
$$;
comment on function public.hold_next_round_as(uuid, uuid, boolean, integer) is
  'For the round-taps function: p_actor holds an open night''s next round (p_held) or lets it go; with p_section, that section''s on a night in sections (hold_section_round()). Written as p_actor, so the events policies (the league''s organizers and the admins) and triggers decide as they did for the browser. Answers {changed}: false when the night is not open, or not theirs to hold. Service role only.';
revoke execute on function public.hold_next_round_as(uuid, uuid, boolean, integer) from public, anon, authenticated;
grant execute on function public.hold_next_round_as(uuid, uuid, boolean, integer) to service_role;

create function public.swap_players_as(p_actor uuid, p_first_game uuid, p_first uuid, p_second_game uuid, p_second uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_claims text := public.speak_for(p_actor);
  v_answer jsonb;
begin
  v_answer := public.swap_players(p_first_game, p_first, p_second_game, p_second);
  perform public.stop_speaking(v_claims);
  return v_answer;
end;
$$;
comment on function public.swap_players_as(uuid, uuid, uuid, uuid, uuid) is
  'For the round-taps function: p_actor swaps two players'' seats. Asked as p_actor, so swap_players() checks they run the night and refuses as it did for the browser (42501, 22023, FSC01 to FSC04), and the games trigger audits it in their name. Answers {swapped, flipped}. Service role only.';
revoke execute on function public.swap_players_as(uuid, uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.swap_players_as(uuid, uuid, uuid, uuid, uuid) to service_role;

-- 2. The browser's own version is refused ----------------------------------------------------------------------

-- request_bye() and withdraw_bye() as they were, but for one thing: a bye for somebody else is an
-- organizer's tap, and comes through the functions alone. A player's own is not asked about.
create or replace function public.request_bye(p_event uuid, p_round integer, p_player uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_player uuid := coalesce(p_player, (select auth.uid()));
begin
  if v_caller is null then
    raise exception 'sign in to ask for a bye' using errcode = '42501';
  end if;
  if v_player <> v_caller
     and (select auth.role()) in ('anon', 'authenticated')
     and coalesce(current_setting('fscc.through_the_functions', true), '') <> 'on' then
    raise exception 'This is written through the club''s functions, not directly (%).', 'request_bye'
      using errcode = '42501',
            hint = 'The app sends a bye an organizer gives to the round-taps edge function, which asks as the organizer.';
  end if;
  if v_player <> v_caller and not public.runs_night(p_event) then
    raise exception 'only an organizer or an admin can ask for a bye for someone else' using errcode = '42501';
  end if;
  -- Held before looking, so asking twice at the same moment is one request.
  perform 1 from public.events where id = p_event for update;
  if exists (select 1 from public.bye_requests q where q.event_id = p_event and q.user_id = v_player and q.round = p_round) then
    return jsonb_build_object('created', false);
  end if;
  -- The check-in the bye belongs to. A player leaving holds it, and then waits for
  -- this night's lock to move the line on; the insert below would wait for it, holding the night, in
  -- a circle. One held by another is on its way out, so the player is leaving: not checked in.
  perform 1 from public.event_checkins c where c.event_id = p_event and c.user_id = v_player for key share skip locked;
  if not found and exists (select 1 from public.event_checkins c where c.event_id = p_event and c.user_id = v_player) then
    raise exception 'a bye is asked for once the player is checked in' using errcode = 'FSC08';
  end if;
  insert into public.bye_requests (event_id, user_id, round) values (p_event, v_player, p_round);
  return jsonb_build_object('created', true);
end;
$$;
comment on function public.request_bye(uuid, integer, uuid) is
  'Asks for a requested bye: p_player, or the caller when left out, sits round p_round of night p_event out, for no points. A player asks for themselves, from the browser; an organizer or an admin for anyone checked in, through request_bye_as() alone (42501 from the browser). For any round not yet paired. Returns {created}; false when that request is there already. Refuses as bye_requests_follow_the_rules() does: FSC03, FSC04, FSC08.';

create or replace function public.withdraw_bye(p_event uuid, p_round integer, p_player uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_player uuid := coalesce(p_player, (select auth.uid()));
  v_paired integer;
  v_deleted integer;
begin
  if v_caller is null then
    raise exception 'sign in to take a bye back' using errcode = '42501';
  end if;
  if v_player <> v_caller
     and (select auth.role()) in ('anon', 'authenticated')
     and coalesce(current_setting('fscc.through_the_functions', true), '') <> 'on' then
    raise exception 'This is written through the club''s functions, not directly (%).', 'withdraw_bye'
      using errcode = '42501',
            hint = 'The app sends a bye an organizer takes back to the round-taps edge function, which asks as the organizer.';
  end if;
  if v_player <> v_caller and not public.runs_night(p_event) then
    raise exception 'only an organizer or an admin can take back someone else''s bye' using errcode = '42501';
  end if;
  perform 1 from public.events where id = p_event for update;
  if not exists (select 1 from public.bye_requests q where q.event_id = p_event and q.user_id = v_player and q.round = p_round) then
    return jsonb_build_object('deleted', false);
  end if;
  -- Once the round is paired the player is sitting it out, and nobody is across a board from them.
  -- The way back is the organizer's: take the round back while nobody has played on it. On a night
  -- in sections, the round of the player's own section.
  v_paired := public.rounds_paired_for(p_event, v_player);
  if p_round <= v_paired then
    raise exception 'round % is paired already', p_round using errcode = 'FSC03';
  end if;
  -- The check-in the bye belongs to. A player leaving holds it, takes the bye with
  -- it, and then waits for this night's lock to move the line on; the delete below would wait for
  -- the bye, holding the night, in a circle. One held by another is on its way out, and the bye with it.
  perform 1 from public.event_checkins c where c.event_id = p_event and c.user_id = v_player for key share skip locked;
  if not found then
    return jsonb_build_object('deleted', false);
  end if;
  delete from public.bye_requests q where q.event_id = p_event and q.user_id = v_player and q.round = p_round;
  get diagnostics v_deleted = row_count;
  return jsonb_build_object('deleted', v_deleted > 0);
end;
$$;
comment on function public.withdraw_bye(uuid, integer, uuid) is
  'Takes a requested bye back until its round is paired, then refuses (FSC03). A player takes back their own, from the browser; an organizer or an admin anyone''s, through withdraw_bye_as() alone (42501 from the browser). Returns {deleted}; false when there was none.';

-- swap_players() as it was, and through the functions alone: it is an organizer's tap whoever it moves.
create or replace function public.swap_players(p_first_game uuid, p_first uuid, p_second_game uuid, p_second uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.app_role := public.user_role((select auth.uid()));
  v_event_id uuid;
  v_event public.events%rowtype;
  v_round public.rounds%rowtype;
  v_a public.games%rowtype;
  v_b public.games%rowtype;
  v_started text;
begin
  if (select auth.role()) in ('anon', 'authenticated')
     and coalesce(current_setting('fscc.through_the_functions', true), '') <> 'on' then
    raise exception 'This is written through the club''s functions, not directly (%).', 'swap_players'
      using errcode = '42501',
            hint = 'The app sends a swap to the round-taps edge function, which asks as the organizer.';
  end if;
  if v_role is null or v_role not in ('organizer', 'admin') then
    raise exception 'only an organizer or an admin can swap players' using errcode = '42501';
  end if;
  if p_first is null or p_second is null or p_first_game is null or p_second_game is null or p_first = p_second then
    raise exception 'name two different players and the games they are on' using errcode = '22023';
  end if;

  select r.event_id into v_event_id from public.rounds r join public.games g on g.round_id = r.id where g.id = p_first_game;
  if not found then
    raise exception 'the boards changed: game % is gone', p_first_game using errcode = 'FSC01';
  end if;
  select * into v_event from public.events where id = v_event_id for update;
  if not public.runs_night(v_event_id) then
    raise exception 'only an admin, or an organizer listed for the night''s league, can swap players' using errcode = '42501';
  end if;
  perform 1 from public.games g where g.id in (p_first_game, p_second_game) order by g.board, g.id for update of g;

  select * into v_a from public.games where id = p_first_game;
  select * into v_b from public.games where id = p_second_game;
  if v_a.id is null or v_b.id is null then
    raise exception 'the boards changed: a game is gone' using errcode = 'FSC01';
  end if;
  -- On a night in sections each section's round is a round of its own, so two games
  -- of different sections are in different rounds.
  if v_a.round_id <> v_b.round_id then
    raise exception 'the two boards are in different rounds' using errcode = '22023';
  end if;
  select * into v_round from public.rounds where id = v_a.round_id;

  if v_event.status <> 'open' then
    raise exception 'the night is not open' using errcode = 'FSC04';
  end if;
  if v_event.format <> 'swiss' or v_round.pairing <> 'swiss' then
    raise exception 'only the boards of a round paired as a Swiss can be swapped' using errcode = 'FSC04';
  end if;
  if exists (select 1 from public.rounds r
              where r.event_id = v_event.id and r.number > v_round.number
                and r.section_id is not distinct from v_round.section_id) then
    raise exception 'only the latest round''s boards can be swapped' using errcode = 'FSC03';
  end if;
  if v_a.black_id is null or v_b.black_id is null then
    raise exception 'a bye has no board to swap' using errcode = 'FSC04';
  end if;
  if v_a.section_id is distinct from v_b.section_id or v_a.kind <> v_b.kind then
    raise exception 'the two games are not alike' using errcode = 'FSC04';
  end if;
  if p_first not in (v_a.white_id, v_a.black_id) or p_second not in (v_b.white_id, v_b.black_id) then
    raise exception 'the boards changed: a player is no longer on the game named' using errcode = 'FSC01';
  end if;

  select string_agg(g.board::text, ', ' order by g.board) into v_started
    from public.games g
   where g.id in (v_a.id, v_b.id)
     and (g.result_status <> 'pending'
          or exists (select 1 from public.result_submissions s where s.game_id = g.id)
          or exists (select 1 from public.no_show_claims c where c.game_id = g.id)
          or exists (select 1 from public.result_flags f where f.game_id = g.id));
  if v_started is not null then
    raise exception 'board % has started', v_started using errcode = 'FSC02';
  end if;

  if v_a.id = v_b.id then
    update public.games set white_id = black_id, black_id = white_id where id = v_a.id;
  else
    -- One statement for both games: each player takes the other's seat.
    update public.games
       set white_id = case when id = v_a.id and white_id = p_first then p_second
                           when id = v_b.id and white_id = p_second then p_first
                           else white_id end,
           black_id = case when id = v_a.id and black_id = p_first then p_second
                           when id = v_b.id and black_id = p_second then p_first
                           else black_id end
     where id in (v_a.id, v_b.id);
  end if;

  return jsonb_build_object('swapped', true, 'flipped', v_a.id = v_b.id);
end;
$$;
comment on function public.swap_players(uuid, uuid, uuid, uuid) is
  'An organizer or an admin swaps two players'' seats in the latest round of an open Swiss night before either game has a result, a report, a dispute or a claim: each takes the other''s board and colour. Both players on one game flips its colours. For an organizer or admin through swap_players_as(); not callable from the browser. Each game is named as the screen saw it: a player no longer on it refuses (FSC01). Other refusals: 42501, 22023, FSC02 (a game has started), FSC03 (not the latest round), FSC04 (not an open Swiss round, a bye, or games not alike). Audited by the games trigger. Returns {swapped, flipped}.';

-- A hold is two columns of the night: next_round_held, and held_sections on a night in sections,
-- which hold_section_round() writes as the caller. Everything else about a night the browser may
-- still write is not this trigger's.
create function public.events_a_hold_through_the_functions()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.next_round_held, new.held_sections) is distinct from (old.next_round_held, old.held_sections)
     and current_user in ('anon', 'authenticated')
     and coalesce(current_setting('fscc.through_the_functions', true), '') <> 'on' then
    raise exception 'This is written through the club''s functions, not directly (events).'
      using errcode = '42501',
            hint = 'The app sends a hold to the round-taps edge function, which writes it as the organizer.';
  end if;
  return new;
end;
$$;
comment on function public.events_a_hold_through_the_functions() is
  'Refuses a change to a night''s next_round_held or held_sections by a signed-in request that did not come through the edge functions. Trigger function; not callable through the API.';
revoke execute on function public.events_a_hold_through_the_functions() from public, anon, authenticated;
create trigger events_a_hold_through_the_functions
  before update of next_round_held, held_sections on public.events
  for each row execute function public.events_a_hold_through_the_functions();
