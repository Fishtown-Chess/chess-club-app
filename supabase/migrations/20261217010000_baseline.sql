-- The whole database in one migration: every table, function, policy, trigger and grant of the
-- app, the two extensions it uses (pg_cron and pg_net), its triggers on Supabase's auth.users, its
-- policy on realtime.messages and its cron jobs. It is generated, by pg_dump, from the history
-- of migrations this app was built with; nothing here is written by hand, so change the database
-- with a new migration after this one and leave this file as it is.
--
-- It carries no club: the settings row holds placeholders until an admin sets it, the one league
-- is called "Chess Club" until an admin renames it, and nobody is an admin until one is made by
-- hand (docs/runbook.md, "Set who the club is" and "Make the first admin").

set check_function_bodies = false;
set client_min_messages = warning;

-- Nothing made below is open to a role by default: each object's grants are written out with it.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM service_role;

--
-- EXTENSION: pg_cron
--
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

--
-- EXTENSION: pg_net
--
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

--
-- TYPE: public.app_role
--
CREATE TYPE public.app_role AS ENUM (
    'player',
    'organizer',
    'admin'
);

--
-- COMMENT: public.TYPE app_role
--
COMMENT ON TYPE public.app_role IS 'Who a user is to the club. player acts for themselves, organizer runs nights, admin grants roles.';

--
-- TYPE: public.calendar_email_kind
--
CREATE TYPE public.calendar_email_kind AS ENUM (
    'signup',
    'season',
    'moved',
    'moved_in',
    'cancelled'
);

--
-- COMMENT: public.TYPE calendar_email_kind
--
COMMENT ON TYPE public.calendar_email_kind IS 'signup: a sign-up for one night. season: a season sign-up, one email for all its nights. moved: a night the player is signed up for has a new start or place. moved_in: the waitlist moved the player into a space. cancelled: it is called off.';

--
-- TYPE: public.claim_status
--
CREATE TYPE public.claim_status AS ENUM (
    'pending',
    'confirmed',
    'rejected'
);

--
-- TYPE: public.event_format
--
CREATE TYPE public.event_format AS ENUM (
    'ladder',
    'swiss',
    'casual'
);

--
-- COMMENT: public.TYPE event_format
--
COMMENT ON TYPE public.event_format IS 'How a night is paired and scored. Rules live in packages/rules.';

--
-- TYPE: public.event_status
--
CREATE TYPE public.event_status AS ENUM (
    'draft',
    'open',
    'closed',
    'cancelled'
);

--
-- COMMENT: public.TYPE event_status
--
COMMENT ON TYPE public.event_status IS 'draft: organizers only. open: sign-up, check-in and play. closed: finished, results frozen. cancelled: announced, then called off; visible but takes no sign-ups.';

--
-- TYPE: public.game_kind
--
CREATE TYPE public.game_kind AS ENUM (
    'regular',
    'tiebreak',
    'casual'
);

--
-- COMMENT: public.TYPE game_kind
--
COMMENT ON TYPE public.game_kind IS 'regular games are rated. tiebreak (for example the ladder armageddon) and casual games are recorded but never change a rating.';

--
-- TYPE: public.game_result
--
CREATE TYPE public.game_result AS ENUM (
    '1-0',
    '0-1',
    '1/2-1/2',
    '+/-',
    '-/+',
    '-/-'
);

--
-- COMMENT: public.TYPE game_result
--
COMMENT ON TYPE public.game_result IS 'Chess notation. 1-0 white wins, 0-1 black wins, 1/2-1/2 draw, +/- white wins by forfeit, -/+ black wins by forfeit, -/- double forfeit.';

--
-- TYPE: public.heard_source
--
CREATE TYPE public.heard_source AS ENUM (
    'instagram',
    'reddit',
    'friend',
    'walked_by',
    'other'
);

--
-- TYPE: public.night_feedback_choice
--
CREATE TYPE public.night_feedback_choice AS ENUM (
    'great',
    'fine',
    'not_great'
);

--
-- COMMENT: public.TYPE night_feedback_choice
--
COMMENT ON TYPE public.night_feedback_choice IS 'How a player says a night went: the three buttons on the card.';

--
-- TYPE: public.rating_source
--
CREATE TYPE public.rating_source AS ENUM (
    'uscf',
    'chesscom_rapid',
    'lichess_rapid',
    'other'
);

--
-- COMMENT: public.TYPE rating_source
--
COMMENT ON TYPE public.rating_source IS 'Where a self-reported external rating came from.';

--
-- TYPE: public.result_status
--
CREATE TYPE public.result_status AS ENUM (
    'pending',
    'submitted',
    'flagged',
    'final'
);

--
-- COMMENT: public.TYPE result_status
--
COMMENT ON TYPE public.result_status IS 'pending: no result yet. submitted: a player reported it. flagged: the opponent disputes it. final: confirmed; ratings have been applied.';

--
-- TYPE: public.round_pairing
--
CREATE TYPE public.round_pairing AS ENUM (
    'swiss',
    'round_robin',
    'casual'
);

--
-- COMMENT: public.TYPE round_pairing
--
COMMENT ON TYPE public.round_pairing IS 'How a round was paired: by Swiss pairing, or from a round robin''s schedule.';

--
-- TYPE: public.round_status
--
CREATE TYPE public.round_status AS ENUM (
    'pending',
    'in_progress',
    'complete'
);

--
-- TYPE: public.signup_place
--
CREATE TYPE public.signup_place AS ENUM (
    'in',
    'waiting'
);

--
-- COMMENT: public.TYPE signup_place
--
COMMENT ON TYPE public.signup_place IS 'A sign-up with a space (in), or on the waitlist (waiting).';

--
-- FUNCTION: public.add_night_feedback_line(uuid, text)
--
CREATE FUNCTION public.add_night_feedback_line(p_answer uuid, p_line text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_user uuid := (select auth.uid());
  v_line text := regexp_replace(btrim(coalesce(p_line, ''), E' \t\n\r'), '\s+', ' ', 'g');
begin
  if v_user is null then
    raise exception 'sign in to say how a night went' using errcode = '42501';
  end if;
  if v_line = '' or char_length(v_line) > 200 then
    raise exception 'the line is 1 to 200 characters' using errcode = '22023';
  end if;
  update public.night_feedback f
     set comment = v_line
   where f.id = p_answer
     and f.comment is null
     and exists (select 1 from public.night_feedback_done d where d.event_id = f.event_id and d.user_id = v_user);
  if not found then
    raise exception 'no answer is waiting for a line' using errcode = 'P0002';
  end if;
end;
$$;

--
-- COMMENT: public.FUNCTION add_night_feedback_line(p_answer uuid, p_line text)
--
COMMENT ON FUNCTION public.add_night_feedback_line(p_answer uuid, p_line text) IS 'Adds the optional line to the answer the caller was just given the id of. Once per answer, 1 to 200 characters (22023 otherwise), kept as one line. P0002 when there is no such answer, it already has a line, or the caller never had a turn for that night.';

--
-- FUNCTION: public.answer_night_feedback(uuid, public.night_feedback_choice)
--
CREATE FUNCTION public.answer_night_feedback(p_event uuid, p_choice public.night_feedback_choice) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_answer uuid;
begin
  if p_choice is null then
    raise exception 'an answer is one of the three choices' using errcode = '22023';
  end if;
  perform public.night_feedback_take_turn(p_event);
  insert into public.night_feedback (event_id, choice) values (p_event, p_choice) returning id into v_answer;
  return v_answer;
end;
$$;

--
-- COMMENT: public.FUNCTION answer_night_feedback(p_event uuid, p_choice public.night_feedback_choice)
--
COMMENT ON FUNCTION public.answer_night_feedback(p_event uuid, p_choice public.night_feedback_choice) IS 'A player says how a night they played went: once, after it has closed. The answer is stored without the player. Returns the answer''s id, which add_night_feedback_line() takes; nothing else can read it. Refuses with 42501 or 23505 as night_feedback_take_turn() does.';


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- TABLE: public.games
--
CREATE TABLE public.games (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    round_id uuid NOT NULL,
    board smallint NOT NULL,
    section_id uuid,
    kind public.game_kind DEFAULT 'regular'::public.game_kind NOT NULL,
    rated boolean GENERATED ALWAYS AS ((kind = 'regular'::public.game_kind)) STORED NOT NULL,
    white_id uuid NOT NULL,
    black_id uuid,
    result public.game_result,
    result_status public.result_status DEFAULT 'pending'::public.result_status NOT NULL,
    result_submitted_at timestamp with time zone,
    finalized_at timestamp with time zone,
    finalized_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT games_board_positive CHECK ((board > 0)),
    CONSTRAINT games_distinct_players CHECK (((black_id IS NULL) OR (black_id <> white_id))),
    CONSTRAINT games_result_present CHECK (((result_status = 'pending'::public.result_status) OR (result IS NOT NULL)))
);

--
-- COMMENT: public.TABLE games
--
COMMENT ON TABLE public.games IS 'One board in one round. black_id null means a bye.';

--
-- COMMENT: public.COLUMN games.section_id
--
COMMENT ON COLUMN public.games.section_id IS 'The section this game belongs to: a Ladder night''s quad, or a Swiss night''s rating section, which is its round''s. Null on a night of one section.';

--
-- COMMENT: public.COLUMN games.kind
--
COMMENT ON COLUMN public.games.kind IS 'regular games are rated; tiebreak and casual games are recorded only.';

--
-- COMMENT: public.COLUMN games.rated
--
COMMENT ON COLUMN public.games.rated IS 'Derived from kind. The rating trigger and the replay skip games where this is false.';

--
-- COMMENT: public.COLUMN games.result_status
--
COMMENT ON COLUMN public.games.result_status IS 'pending -> submitted -> (flagged) -> final. Ratings apply when it becomes final.';

--
-- FUNCTION: public.apply_game_rating(public.games)
--
CREATE FUNCTION public.apply_game_rating(g public.games) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_at timestamptz;
  w public.ratings%rowtype;
  b public.ratings%rowtype;
  v_white_dev double precision;
  v_black_dev double precision;
  v_white_score double precision;
  v_white_next record;
  v_black_next record;
begin
  if g.black_id is null or not g.rated or g.result not in ('1-0', '0-1', '1/2-1/2') then
    return;
  end if;

  -- Held already when this is called by count_final_game() or the replay; asking again costs
  -- nothing. It is here so that nothing can write a rating without it.
  perform pg_advisory_xact_lock(1718838115, 1);

  insert into public.ratings (user_id, rating, initial_rating)
  select p.id, public.rules_initial_rating(p), public.rules_initial_rating(p)
    from public.profiles p
   where p.id in (g.white_id, g.black_id)
  on conflict (user_id) do nothing;

  select e.starts_at into v_at
    from public.rounds r join public.events e on e.id = r.event_id
   where r.id = g.round_id;

  select * into w from public.ratings where user_id = g.white_id for update;
  select * into b from public.ratings where user_id = g.black_id for update;

  -- Idle weeks first, for both, then each is rated against the other as they stood.
  v_white_dev := public.rules_inflate_deviation(w.deviation, w.volatility, public.rules_idle_periods(w.last_rated_at, v_at));
  v_black_dev := public.rules_inflate_deviation(b.deviation, b.volatility, public.rules_idle_periods(b.last_rated_at, v_at));

  v_white_score := case g.result when '1-0' then 1 when '0-1' then 0 else 0.5 end;
  select * into v_white_next from public.rules_glicko_game(w.rating_exact, v_white_dev, w.volatility, b.rating_exact, v_black_dev, v_white_score);
  select * into v_black_next from public.rules_glicko_game(b.rating_exact, v_black_dev, b.volatility, w.rating_exact, v_white_dev, 1 - v_white_score);

  insert into public.rating_history (user_id, game_id, rating_before, rating_after, deviation_before, deviation_after,
                                     rating_exact_after, volatility_after, games_played_after)
  values (g.white_id, g.id, w.rating, round(v_white_next.rating)::integer, v_white_dev, v_white_next.deviation,
          v_white_next.rating, v_white_next.volatility, w.games_played + 1),
         (g.black_id, g.id, b.rating, round(v_black_next.rating)::integer, v_black_dev, v_black_next.deviation,
          v_black_next.rating, v_black_next.volatility, b.games_played + 1);

  update public.ratings
     set rating_exact = v_white_next.rating,
         rating = round(v_white_next.rating)::integer,
         deviation = v_white_next.deviation,
         volatility = v_white_next.volatility,
         last_rated_at = v_at,
         games_played = games_played + 1,
         established_at = coalesce(established_at, g.finalized_at, now()),
         updated_at = now()
   where user_id = g.white_id;
  update public.ratings
     set rating_exact = v_black_next.rating,
         rating = round(v_black_next.rating)::integer,
         deviation = v_black_next.deviation,
         volatility = v_black_next.volatility,
         last_rated_at = v_at,
         games_played = games_played + 1,
         established_at = coalesce(established_at, g.finalized_at, now()),
         updated_at = now()
   where user_id = g.black_id;
end;
$$;

--
-- FUNCTION: public.attendance_gone_fill_spaces()
--
CREATE FUNCTION public.attendance_gone_fill_spaces() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform public.fill_spaces(old.event_id);
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION attendance_gone_fill_spaces()
--
COMMENT ON FUNCTION public.attendance_gone_fill_spaces() IS 'After a sign-up or a check-in is deleted, moves the night''s waitlist into any space that freed.';

--
-- FUNCTION: public.attendance_lock(uuid, uuid)
--
CREATE FUNCTION public.attendance_lock(p_event uuid, p_user uuid) RETURNS void
    LANGUAGE sql
    SET search_path TO ''
    AS $$
  select pg_advisory_xact_lock(hashtextextended('attendance:' || p_event::text || ':' || p_user::text, 0));
$$;

--
-- COMMENT: public.FUNCTION attendance_lock(p_event uuid, p_user uuid)
--
COMMENT ON FUNCTION public.attendance_lock(p_event uuid, p_user uuid) IS 'Takes the transaction lock for one player''s attendance at one night, so a "can''t make it", a sign-up and a check-in for them happen one after another. Triggers only.';

--
-- FUNCTION: public.attendance_not_for_former_players()
--
CREATE FUNCTION public.attendance_not_for_former_players() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if exists (select 1 from public.profiles p where p.id = new.user_id and p.removed_at is not null) then
    raise exception 'a former player cannot be checked in, signed up or seated' using errcode = '23514';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION attendance_not_for_former_players()
--
COMMENT ON FUNCTION public.attendance_not_for_former_players() IS 'Refuses a new check-in, sign-up or section seat for a placeholder. Rows moved to one by remove_player() are updates, and stay.';

--
-- FUNCTION: public.attendance_not_while_banned()
--
CREATE FUNCTION public.attendance_not_while_banned() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform 1 from public.profiles p where p.id = new.user_id for key share;
  if public.ban_in_force(new.user_id) then
    raise exception 'a banned player cannot be signed up, checked in or seated' using errcode = 'FSB01';
  end if;
  return new;
end;
$$;

--
-- FUNCTION: public.attendance_takes_the_no_away()
--
CREATE FUNCTION public.attendance_takes_the_no_away() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  delete from public.event_declines d where d.event_id = new.event_id and d.user_id = new.user_id;
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION attendance_takes_the_no_away()
--
COMMENT ON FUNCTION public.attendance_takes_the_no_away() IS 'After a sign-up or a check-in, deletes that player''s "can''t make it" for the night. Triggers only.';

--
-- FUNCTION: public.attendance_times_are_the_databases()
--
CREATE FUNCTION public.attendance_times_are_the_databases() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if tg_table_name = 'event_checkins' then
    new.checked_in_at := now();
  else
    new.created_at := now();
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION attendance_times_are_the_databases()
--
COMMENT ON FUNCTION public.attendance_times_are_the_databases() IS 'Through the API, event_checkins.checked_in_at and event_signups.created_at are the time of the insert.';

--
-- FUNCTION: public.attendance_waits_its_turn()
--
CREATE FUNCTION public.attendance_waits_its_turn() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform public.attendance_lock(new.event_id, new.user_id);
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION attendance_waits_its_turn()
--
COMMENT ON FUNCTION public.attendance_waits_its_turn() IS 'Before a sign-up or a check-in, takes the attendance lock for that player and night. Triggers only.';

--
-- FUNCTION: public.audit_row_change()
--
CREATE FUNCTION public.audit_row_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := auth.uid();
  v_role public.app_role;
  v_row jsonb;
  v_row_id text;
begin
  if v_actor is null then
    return null;
  end if;

  -- Unaudited: what a ban clears, so the log does not name the admin who set it.
  if current_setting('fscc.clearing_for_a_ban', true) = 'on' and pg_trigger_depth() > 1 then
    return null;
  end if;

  v_role := public.user_role(v_actor);
  if v_role is null or v_role = 'player' then
    return null;
  end if;

  v_row := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;

  -- Primary key value(s) of the changed row, looked up from the catalog so the
  -- same function works for every table.
  select string_agg(v_row ->> a.attname, '/' order by k.ord)
    into v_row_id
    from pg_catalog.pg_index i
    join unnest(i.indkey) with ordinality as k(attnum, ord) on true
    join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
   where i.indrelid = tg_relid
     and i.indisprimary;

  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
  values (
    v_actor,
    v_role,
    tg_table_name,
    coalesce(v_row_id, '?'),
    tg_op,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );

  return null;
end;
$$;

--
-- FUNCTION: public.audit_row_is_mine(text, text, jsonb, jsonb)
--
CREATE FUNCTION public.audit_row_is_mine(p_table text, p_row_id text, p_old jsonb, p_new jsonb) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(
    case
      when p_table in ('profiles', 'roles') then
        p_row_id = (select auth.uid())::text
      when p_table = 'games' then
        (select auth.uid())::text in (
          coalesce(p_old ->> 'white_id', ''), coalesce(p_old ->> 'black_id', ''),
          coalesce(p_new ->> 'white_id', ''), coalesce(p_new ->> 'black_id', '')
        )
      when p_table in ('event_section_members', 'bye_requests') then
        (select auth.uid())::text in (coalesce(p_old ->> 'user_id', ''), coalesce(p_new ->> 'user_id', ''))
      when p_table in ('result_submissions', 'result_confirmations', 'result_flags', 'no_show_claims') then
        public.is_game_participant(coalesce(p_new ->> 'game_id', p_old ->> 'game_id')::uuid)
      else false
    end,
    false
  );
$$;

--
-- COMMENT: public.FUNCTION audit_row_is_mine(p_table text, p_row_id text, p_old jsonb, p_new jsonb)
--
COMMENT ON FUNCTION public.audit_row_is_mine(p_table text, p_row_id text, p_old jsonb, p_new jsonb) IS 'True when an audit row records a change to the caller''s own profile, role, seat, bye request, game, or a result or claim on their game.';

--
-- FUNCTION: public.auth_user_deleted()
--
CREATE FUNCTION public.auth_user_deleted() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  delete from public.profiles where id = old.id;
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION auth_user_deleted()
--
COMMENT ON FUNCTION public.auth_user_deleted() IS 'Deletes the profile of a deleted account.';

--
-- FUNCTION: public.ban_in_force(uuid)
--
CREATE FUNCTION public.ban_in_force(p_player uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select exists (
    select 1
      from public.player_bans b
     where b.player_id = p_player
       and b.lifted_at is null
       and b.starts_at <= now()
       and (b.ends_at is null or b.ends_at > now())
  );
$$;

--
-- COMMENT: public.FUNCTION ban_in_force(p_player uuid)
--
COMMENT ON FUNCTION public.ban_in_force(p_player uuid) IS 'Whether a ban is in force on the player at now(): not lifted, begun, and not past its end. For the triggers and the service role; it answers for anyone, so no API role can call it.';

--
-- FUNCTION: public.ban_player_as(uuid, uuid, text, text, timestamp with time zone)
--
CREATE FUNCTION public.ban_player_as(p_actor uuid, p_player uuid, p_reason text, p_rule text, p_ends_at timestamp with time zone) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_role text := current_setting('role');
  v_claims text := public.speak_for(p_actor);
begin
  perform set_config('role', 'authenticated', true);
  insert into public.player_bans (player_id, reason, rule, ends_at) values (p_player, p_reason, p_rule, p_ends_at);
  perform set_config('role', v_role, true);
  perform public.stop_speaking(v_claims);
  return jsonb_build_object('changed', true);
end;
$$;

--
-- COMMENT: public.FUNCTION ban_player_as(p_actor uuid, p_player uuid, p_reason text, p_rule text, p_ends_at timestamp with time zone)
--
COMMENT ON FUNCTION public.ban_player_as(p_actor uuid, p_player uuid, p_reason text, p_rule text, p_ends_at timestamp with time zone) IS 'For the people function: p_actor bans p_player, until p_ends_at or until lifted. Written as p_actor, so the bans policy (admins only) and triggers decide as they did for the browser: FSB02 a player who cannot be banned, FSB03 banned already. Answers {changed: true}. Service role only.';

--
-- FUNCTION: public.banned_among(uuid[])
--
CREATE FUNCTION public.banned_among(p_players uuid[]) RETURNS SETOF uuid
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not public.is_organizer() then
    raise exception 'only an organizer or an admin can see who is banned' using errcode = '42501';
  end if;
  return query
    select distinct b.player_id
      from public.player_bans b
     where b.player_id = any (p_players)
       and b.lifted_at is null
       and b.starts_at <= now()
       and (b.ends_at is null or b.ends_at > now());
end;
$$;

--
-- COMMENT: public.FUNCTION banned_among(p_players uuid[])
--
COMMENT ON FUNCTION public.banned_among(p_players uuid[]) IS 'Which of the given players have a ban in force, for the mark beside a name on the check-in list. Organizers and admins only (42501 otherwise). Says nothing else about a ban.';

--
-- FUNCTION: public.bans_and_concerns_audit_without_a_user()
--
CREATE FUNCTION public.bans_and_concerns_audit_without_a_user() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid;
begin
  if (select auth.uid()) is not null then
    return null;
  end if;
  if tg_table_name = 'player_bans' then
    if tg_op = 'INSERT' then
      v_actor := new.banned_by;
    elsif new.lifted_at is distinct from old.lifted_at then
      v_actor := new.lifted_by;
    else
      -- An account that went, taking its name off a ban: not a lift.
      return null;
    end if;
  else
    v_actor := new.raised_by;
  end if;
  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
  values (
    v_actor,
    public.user_role(v_actor),
    tg_table_name,
    new.id::text,
    tg_op,
    case when tg_op = 'UPDATE' then to_jsonb(old) end,
    to_jsonb(new)
  );
  return null;
end;
$$;

--
-- FUNCTION: public.bans_and_concerns_words_leave_the_log()
--
CREATE FUNCTION public.bans_and_concerns_words_leave_the_log() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_words text := case when tg_table_name = 'player_bans' then 'reason' else 'note' end;
begin
  update public.audit_log
     set old_value = old_value - v_words,
         new_value = new_value - v_words
   where table_name = tg_table_name and row_id = old.id::text;
  return null;
end;
$$;

--
-- FUNCTION: public.bans_in_force(uuid[])
--
CREATE FUNCTION public.bans_in_force(p_players uuid[]) RETURNS SETOF uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select distinct p.player
    from unnest(p_players) as p(player)
   where public.ban_in_force(p.player);
$$;

--
-- COMMENT: public.FUNCTION bans_in_force(p_players uuid[])
--
COMMENT ON FUNCTION public.bans_in_force(p_players uuid[]) IS 'Which of these players a ban is in force on at now(), by ban_in_force(). For the edge functions, through the service role only: it answers for anyone.';

--
-- FUNCTION: public.bye_requests_follow_the_rules()
--
CREATE FUNCTION public.bye_requests_follow_the_rules() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_event public.events%rowtype;
  v_rounds integer;
  v_paired integer;
begin
  -- The lock pairing takes (write_paired_round()), so a request and a pairing of the same night go
  -- one after the other: a request that lands first is in the pairing, one that lands after finds
  -- the round paired.
  select * into v_event from public.events where id = new.event_id for update;
  if not found then
    raise exception 'no event %', new.event_id using errcode = 'P0002';
  end if;
  if v_event.status <> 'open' or v_event.format <> 'swiss' then
    raise exception 'a bye can be asked for only on an open Swiss night' using errcode = 'FSC04';
  end if;
  if not exists (select 1 from public.event_checkins c where c.event_id = new.event_id and c.user_id = new.user_id) then
    raise exception 'a bye is asked for once the player is checked in' using errcode = 'FSC08';
  end if;

  v_rounds := coalesce((v_event.settings ->> 'rounds')::integer, 5);
  if new.round < 1 or new.round > v_rounds then
    raise exception 'round % is not one of this night''s rounds', new.round using errcode = 'FSC03';
  end if;
  -- On a night in sections, the rounds of the player's own section.
  v_paired := public.rounds_paired_for(new.event_id, new.user_id);
  if new.round <= v_paired then
    raise exception 'round % is paired already', new.round using errcode = 'FSC03';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION bye_requests_follow_the_rules()
--
COMMENT ON FUNCTION public.bye_requests_follow_the_rules() IS 'Keeps every new bye request to the rules, however it is written: an open Swiss night (FSC04), a player checked in (FSC08), one of the night''s rounds, not yet paired (FSC03). Any round, the last included, as many as the player likes. Takes the lock on the night that pairing takes.';

--
-- FUNCTION: public.calendar_email_limits()
--
CREATE FUNCTION public.calendar_email_limits() RETURNS TABLE(per_day integer, per_run integer)
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select 60, 20 $$;

--
-- COMMENT: public.FUNCTION calendar_email_limits()
--
COMMENT ON FUNCTION public.calendar_email_limits() IS 'The calendar emails'' share of Resend''s free daily limit: 60 in any 24 hours, 20 in one run of send-emails.';

--
-- FUNCTION: public.calendar_emails_due()
--
CREATE FUNCTION public.calendar_emails_due() RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select count(*)::integer from public.email_outbox o where public.email_is_queued(o) and o.next_attempt_at <= now();
$$;

--
-- COMMENT: public.FUNCTION calendar_emails_due()
--
COMMENT ON FUNCTION public.calendar_emails_due() IS 'How many calendar emails are queued and due to send now. Service role only.';

--
-- FUNCTION: public.calendar_feed(text)
--
CREATE FUNCTION public.calendar_feed(p_token text) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
           'nights', coalesce((
             select jsonb_agg(public.calendar_night(e.id, t.user_id) order by e.starts_at, e.id)
               from public.events e
              where e.status <> 'draft'
                and e.starts_at > now() - interval '90 days'
                and (exists (select 1 from public.event_signups s where s.event_id = e.id and s.user_id = t.user_id and s.place = 'in')
                     or exists (select 1 from public.event_checkins c where c.event_id = e.id and c.user_id = t.user_id))
           ), '[]'::jsonb))
    from public.calendar_tokens t
   where t.feed_token = p_token;
$$;

--
-- COMMENT: public.FUNCTION calendar_feed(p_token text)
--
COMMENT ON FUNCTION public.calendar_feed(p_token text) IS 'For the calendar function: the nights in a player''s feed, found by their feed token; null for an unknown token. Service role only.';

--
-- FUNCTION: public.calendar_night(uuid, uuid)
--
CREATE FUNCTION public.calendar_night(p_event uuid, p_user uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
           'id', e.id,
           'name', e.name,
           'format', e.format,
           'status', e.status,
           'starts_at', e.starts_at,
           'checkin_opens_at', e.checkin_opens_at,
           'location', e.location,
           'address', e.address,
           -- A casual night has no rounds, as upcoming_nights() has it.
           'rounds', case when e.format = 'swiss' then coalesce((e.settings ->> 'rounds')::integer, 5) end,
           'time_control_minutes', e.time_control_minutes,
           'time_control_increment', e.time_control_increment,
           'calendar_sequence', e.calendar_sequence,
           'place', (select s.place from public.event_signups s where s.event_id = e.id and s.user_id = p_user),
           'checked_in', exists (select 1 from public.event_checkins c where c.event_id = e.id and c.user_id = p_user))
    from public.events e
   where e.id = p_event;
$$;

--
-- COMMENT: public.FUNCTION calendar_night(p_event uuid, p_user uuid)
--
COMMENT ON FUNCTION public.calendar_night(p_event uuid, p_user uuid) IS 'One night as the calendar emails and feed need it, with the player''s place on it. Service role and the functions below only.';

--
-- FUNCTION: public.calendar_night_for_token(text, uuid)
--
CREATE FUNCTION public.calendar_night_for_token(p_token text, p_event uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select public.calendar_night(e.id, t.user_id)
    from public.calendar_tokens t
    join public.events e on e.id = p_event and e.status <> 'draft'
   where t.link_token = p_token or t.feed_token = p_token
   limit 1;
$$;

--
-- COMMENT: public.FUNCTION calendar_night_for_token(p_token text, p_event uuid)
--
COMMENT ON FUNCTION public.calendar_night_for_token(p_token text, p_event uuid) IS 'For the calendar function: one night that is not a draft, for a player''s link or feed token; null otherwise. Service role only.';

--
-- FUNCTION: public.came_back_first_timers(uuid, timestamp with time zone, timestamp with time zone)
--
CREATE FUNCTION public.came_back_first_timers(p_season uuid DEFAULT NULL::uuid, p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS TABLE(event_id uuid, starts_at timestamp with time zone, player_id uuid, display_name text, former boolean, came_back boolean, back_event_id uuid, back_starts_at timestamp with time zone, known_by timestamp with time zone, heard public.heard_source)
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
#variable_conflict use_column
begin
  if not public.is_organizer() then
    raise exception 'only an organizer or an admin can see who was new and who came back' using errcode = '42501';
  end if;

  return query
  with nights as (
    -- A draft has not happened and a cancelled night did not, so neither is anyone's night.
    select e.id, e.starts_at
      from public.events e
     where e.status in ('open', 'closed')
  ),
  came as (
    -- A check-in that still stands, or a game: a bye has no Black and counts for White. Someone
    -- who left a night under way took their check-in back, and their games still say they came.
    select c.event_id, c.user_id from public.event_checkins c
    union
    select r.event_id, g.white_id from public.games g join public.rounds r on r.id = g.round_id
    union
    select r.event_id, g.black_id from public.games g join public.rounds r on r.id = g.round_id
     where g.black_id is not null
  ),
  visits as (
    select came.user_id, n.id as event_id, n.starts_at
      from came join nights n on n.id = came.event_id
  ),
  firsts as (
    -- The earliest night each player came to; two at the same instant are settled by id, so the
    -- answer is the same every time.
    select distinct on (v.user_id)
           v.user_id, v.event_id, v.starts_at,
           -- Four weeks on the club's clock, not 672 hours: across a change of the clocks the
           -- same time of day four weeks later is an hour more or less than that.
           ((v.starts_at at time zone public.club_time_zone()) + interval '28 days') at time zone public.club_time_zone() as known_by
      from visits v
     order by v.user_id, v.starts_at, v.event_id
  ),
  backs as (
    -- The first later night inside the four weeks, the last minute included.
    select distinct on (f.user_id) f.user_id, v.event_id, v.starts_at
      from firsts f
      join visits v on v.user_id = f.user_id and v.starts_at > f.starts_at and v.starts_at <= f.known_by
     order by f.user_id, v.starts_at, v.event_id
  )
  select f.event_id,
         f.starts_at,
         f.user_id,
         p.display_name,
         p.removed_at is not null,
         case
           when b.user_id is not null then true
           when now() > f.known_by then false
           -- Not back yet, and the four weeks are not up: neither a yes nor a no.
           else null
         end,
         b.event_id,
         b.starts_at,
         f.known_by,
         -- Null when they did not say, or were asked before the question existed.
         h.source
    from firsts f
    join public.events e on e.id = f.event_id
    join public.profiles p on p.id = f.user_id
    left join backs b on b.user_id = f.user_id
    left join public.how_they_heard h on h.user_id = f.user_id
   where (p_season is null or e.season_id = p_season)
     and (p_from is null or f.starts_at >= p_from)
     and (p_before is null or f.starts_at < p_before)
   order by f.starts_at desc, f.event_id, p.display_name, f.user_id;
end;
$$;

--
-- COMMENT: public.FUNCTION came_back_first_timers(p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone)
--
COMMENT ON FUNCTION public.came_back_first_timers(p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone) IS 'The came-back board, for organizers and admins only (42501 for anyone else): every player whose first night falls in the season and range given (nights starting at or after p_from and before p_before; all optional), with that night, whether they came back within four weeks on the club''s clock (null while the four weeks are not up and they have not), the night they came back to, when the four weeks are up, and how they heard about the club (null if they did not say). A night someone came to is a standing check-in or a game on an open or closed night. Removed players count under their placeholder (former is true). Worked out each time; nothing is stored.';

--
-- FUNCTION: public.came_back_nights(uuid, timestamp with time zone, timestamp with time zone)
--
CREATE FUNCTION public.came_back_nights(p_season uuid DEFAULT NULL::uuid, p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS TABLE(event_id uuid, name text, starts_at timestamp with time zone, status public.event_status, season_id uuid, season_name text, at_round_one integer, came integer, new_players integer, came_back integer, not_back integer, not_known integer, known_by timestamp with time zone, heard_instagram integer, heard_reddit integer, heard_friend integer, heard_walked_by integer, heard_other integer)
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
#variable_conflict use_column
begin
  if not public.is_organizer() then
    raise exception 'only an organizer or an admin can see who was new and who came back' using errcode = '42501';
  end if;

  return query
  with nights as (
    select e.id, e.name, e.starts_at, e.status, e.season_id
      from public.events e
     where e.status in ('open', 'closed')
       and (p_season is null or e.season_id = p_season)
       and (p_from is null or e.starts_at >= p_from)
       and (p_before is null or e.starts_at < p_before)
  ),
  round_one as (
    -- The brand guide's attendance: the headcount at round one, a bye included.
    select x.event_id, count(distinct x.user_id)::integer as players
      from (
        select r.event_id, g.white_id as user_id
          from public.games g join public.rounds r on r.id = g.round_id
         where r.number = 1 and r.event_id in (select id from nights)
        union
        select r.event_id, g.black_id
          from public.games g join public.rounds r on r.id = g.round_id
         where r.number = 1 and g.black_id is not null and r.event_id in (select id from nights)
      ) x
     group by x.event_id
  ),
  came as (
    select x.event_id, count(distinct x.user_id)::integer as players
      from (
        select c.event_id, c.user_id from public.event_checkins c where c.event_id in (select id from nights)
        union
        select r.event_id, g.white_id
          from public.games g join public.rounds r on r.id = g.round_id
         where r.event_id in (select id from nights)
        union
        select r.event_id, g.black_id
          from public.games g join public.rounds r on r.id = g.round_id
         where g.black_id is not null and r.event_id in (select id from nights)
      ) x
     group by x.event_id
  ),
  firsts as (
    -- Each first-timer once, on the night that was their first; the rules are the other function's.
    select t.event_id,
           count(*)::integer as players,
           (count(*) filter (where t.came_back))::integer as back,
           (count(*) filter (where not t.came_back))::integer as not_back,
           (count(*) filter (where t.came_back is null))::integer as not_known,
           (count(*) filter (where t.heard = 'instagram'))::integer as instagram,
           (count(*) filter (where t.heard = 'reddit'))::integer as reddit,
           (count(*) filter (where t.heard = 'friend'))::integer as friend,
           (count(*) filter (where t.heard = 'walked_by'))::integer as walked_by,
           (count(*) filter (where t.heard = 'other'))::integer as other
      from public.came_back_first_timers(p_season, p_from, p_before) t
     group by t.event_id
  )
  select n.id,
         n.name,
         n.starts_at,
         n.status,
         n.season_id,
         s.name,
         -- Null until round one is paired.
         r1.players,
         coalesce(c.players, 0),
         coalesce(f.players, 0),
         coalesce(f.back, 0),
         coalesce(f.not_back, 0),
         coalesce(f.not_known, 0),
         -- When the four weeks are up for everyone who was new that night: from then on, its
         -- first-timers are all a yes or a no.
         ((n.starts_at at time zone public.club_time_zone()) + interval '28 days') at time zone public.club_time_zone(),
         -- How that night's first-timers heard about the club; the rest did not say.
         coalesce(f.instagram, 0),
         coalesce(f.reddit, 0),
         coalesce(f.friend, 0),
         coalesce(f.walked_by, 0),
         coalesce(f.other, 0)
    from nights n
    left join public.seasons s on s.id = n.season_id
    left join round_one r1 on r1.event_id = n.id
    left join came c on c.event_id = n.id
    left join firsts f on f.event_id = n.id
   order by n.starts_at desc, n.id;
end;
$$;

--
-- COMMENT: public.FUNCTION came_back_nights(p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone)
--
COMMENT ON FUNCTION public.came_back_nights(p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone) IS 'The came-back board, a row per open or closed night in the season and range given, newest first, for organizers and admins only (42501 for anyone else): how many played round one (null until it is paired), how many came at all, how many were on their first night, and of those how many came back within four weeks, how many did not, how many are not known yet, when the four weeks are up for that night, and how many of its first-timers heard about the club from each source. The first-timers are came_back_first_timers()''s, so the two always agree.';

--
-- FUNCTION: public.casual_games_take_no_results()
--
CREATE FUNCTION public.casual_games_take_no_results() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if exists (select 1 from public.games g where g.id = new.game_id and g.kind = 'casual') then
    raise exception 'A casual game has no result to report: play whoever''s free next.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION casual_games_take_no_results()
--
COMMENT ON FUNCTION public.casual_games_take_no_results() IS 'Refuses a report, a dispute or a no-show claim on a casual game.';

--
-- FUNCTION: public.casual_no_show_window()
--
CREATE FUNCTION public.casual_no_show_window() RETURNS interval
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select interval '15 minutes' $$;

--
-- COMMENT: public.FUNCTION casual_no_show_window()
--
COMMENT ON FUNCTION public.casual_no_show_window() IS 'How long after a casual pairing a player marked as left counts as never having been there: 15 minutes. The organizer''s page says the same number.';

--
-- FUNCTION: public.checkin_window_open(uuid)
--
CREATE FUNCTION public.checkin_window_open(p_event uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1
      from public.events e
     where e.id = p_event
       and e.status = 'open'
       and now() between e.checkin_opens_at and e.checkin_closes_at
  );
$$;

--
-- FUNCTION: public.claim_calendar_emails(integer)
--
CREATE FUNCTION public.claim_calendar_emails(p_limit integer) RETURNS SETOF jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
   where public.email_is_queued(o) and o.kind in ('signup', 'moved', 'moved_in')
     and not exists (select 1 from public.event_signups s where s.event_id = o.event_id and s.user_id = o.user_id);
  update public.email_outbox o set skipped_at = now(), error = 'no longer signed up for the season'
   where public.email_is_queued(o) and o.kind = 'season'
     and not exists (select 1 from public.season_signups s where s.season_id = o.season_id and s.user_id = o.user_id);
  update public.email_outbox o set skipped_at = now(), error = 'the night has started'
   where public.email_is_queued(o) and o.kind <> 'season'
     and exists (select 1 from public.events e where e.id = o.event_id and e.starts_at <= now());
  update public.email_outbox o set skipped_at = now(), error = 'the night is not open'
   where public.email_is_queued(o) and o.kind in ('signup', 'moved', 'moved_in')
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
   where public.email_is_queued(o) and o.kind = 'moved_in'
     and exists (select 1 from public.event_signups s where s.event_id = o.event_id and s.user_id = o.user_id and s.place <> 'in');
  update public.email_outbox o set skipped_at = now(), error = 'already checked in'
   where public.email_is_queued(o) and o.kind = 'moved_in'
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
       order by case o.kind when 'cancelled' then 0 when 'moved' then 1 when 'moved_in' then 2 when 'signup' then 3 else 4 end, o.created_at, o.id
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
     order by case o.kind when 'cancelled' then 0 when 'moved' then 1 when 'moved_in' then 2 when 'signup' then 3 else 4 end, o.created_at, o.id;
end;
$$;

--
-- COMMENT: public.FUNCTION claim_calendar_emails(p_limit integer)
--
COMMENT ON FUNCTION public.claim_calendar_emails(p_limit integer) IS 'For the functions that send: skips what should no longer go, then takes up to p_limit due emails within the daily and per-take limits, most urgent first (cancelled, moved, moved in, sign-up, season), and answers each with the address, the links'' tokens and the night or season as it stands. Service role only.';

--
-- FUNCTION: public.close_casual_night(uuid)
--
CREATE FUNCTION public.close_casual_night(p_event uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

  update public.rounds set status = 'complete', completed_at = coalesce(completed_at, now())
   where event_id = p_event and status <> 'complete';
  update public.events set status = 'closed' where id = p_event;
  return jsonb_build_object('closed', true);
end;
$$;

--
-- COMMENT: public.FUNCTION close_casual_night(p_event uuid)
--
COMMENT ON FUNCTION public.close_casual_night(p_event uuid) IS 'Closes an open casual night without a table: its round complete, the night closed, nothing derived written. For an organizer or admin through close_casual_night_as(), or the schedule; not callable from the browser. {closed: false} when closed already. FSK01 for a night that is not an open casual one.';

--
-- FUNCTION: public.close_casual_night_as(uuid, uuid)
--
CREATE FUNCTION public.close_casual_night_as(p_actor uuid, p_event uuid) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_claims text := public.speak_for(p_actor);
  v_answer jsonb;
begin
  v_answer := public.close_casual_night(p_event);
  perform public.stop_speaking(v_claims);
  return v_answer;
end;
$$;

--
-- COMMENT: public.FUNCTION close_casual_night_as(p_actor uuid, p_event uuid)
--
COMMENT ON FUNCTION public.close_casual_night_as(p_actor uuid, p_event uuid) IS 'For the casual-night function: p_actor closes a casual night. Written as them, so close_casual_night() checks they run the night as it did for the browser. Service role only.';

--
-- FUNCTION: public.close_ladder_night(uuid, jsonb, jsonb, jsonb, jsonb, jsonb, uuid)
--
CREATE FUNCTION public.close_ladder_night(p_event uuid, p_results jsonb, p_ladder jsonb, p_ladder_seen jsonb, p_picks jsonb, p_expected jsonb, p_actor uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_role public.app_role := public.user_role(p_actor);
  v_event public.events%rowtype;
  v_closed public.events%rowtype;
  v_picks jsonb := coalesce(p_picks, '[]'::jsonb);
  v_old jsonb;
begin
  if v_role = 'organizer' and not public.user_runs_night(p_actor, p_event) then
    raise exception 'only an admin, or an organizer listed for the night''s league, can do this' using errcode = '42501';
  end if;
  if v_role is null or v_role not in ('organizer', 'admin') then
    raise exception 'only an organizer or an admin can close a night' using errcode = '42501';
  end if;

  select * into v_event from public.events where id = p_event for update;
  if not found then
    raise exception 'no event %', p_event using errcode = 'P0002';
  end if;
  if v_event.status = 'closed' then
    return jsonb_build_object('closed', false);
  end if;
  if v_event.status <> 'open' or v_event.format <> 'ladder' then
    raise exception 'the event is not an open Ladder night' using errcode = 'FSC04';
  end if;
  if not exists (select 1 from public.event_sections where event_id = p_event) then
    raise exception 'the night''s quads are not seated' using errcode = 'FSC02';
  end if;
  -- Every game of the night, in the order they are played, before comparing them with the ones
  -- the table was worked out from, as close_night() does.
  perform 1
     from public.games g
     join public.rounds r on r.id = g.round_id
    where r.event_id = p_event
    order by r.number, g.board, g.id
      for no key update of g;
  if not public.night_matches(p_event, p_expected) then
    raise exception 'the night changed while its results were being worked out' using errcode = 'FSC01';
  end if;
  if v_event.season_id is not null and not public.hold_the_ladder(v_event.season_id, p_ladder_seen) then
    raise exception 'the ladder changed while the night''s results were being worked out' using errcode = 'FSC01';
  end if;

  -- The armageddon winners: [{section, winner}], each a player of the quad it names.
  if jsonb_typeof(v_picks) <> 'array'
     or exists (
       select 1 from jsonb_array_elements(v_picks) k
        where not exists (
          select 1 from public.event_section_members m
           where m.event_id = p_event and m.section_id = (k ->> 'section')::uuid
             and m.user_id = (k ->> 'winner')::uuid)) then
    raise exception 'an armageddon winner must be a player of the quad' using errcode = '22023';
  end if;
  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
  select p_actor, v_role, 'event_section_members', m.section_id::text || ':' || m.user_id::text, 'UPDATE',
         to_jsonb(m), to_jsonb(m) || jsonb_build_object('won_armageddon', not m.won_armageddon)
    from public.event_section_members m
   where m.event_id = p_event
     and m.won_armageddon is distinct from exists (
       select 1 from jsonb_array_elements(v_picks) k
        where (k ->> 'section')::uuid = m.section_id and (k ->> 'winner')::uuid = m.user_id);
  update public.event_section_members m
     set won_armageddon = not m.won_armageddon
   where m.event_id = p_event
     and m.won_armageddon is distinct from exists (
       select 1 from jsonb_array_elements(v_picks) k
        where (k ->> 'section')::uuid = m.section_id and (k ->> 'winner')::uuid = m.user_id);

  perform public.settle_night(p_event, p_actor, v_role);

  v_old := public.night_results(p_event);
  perform public.replace_night_results(p_event, p_results);
  if exists (
       select 1 from public.event_section_members m
        where m.event_id = p_event
          and not exists (select 1 from public.event_results r where r.event_id = p_event and r.user_id = m.user_id)) then
    raise exception 'every player seated tonight needs a result' using errcode = '22023';
  end if;
  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
  values (p_actor, v_role, 'event_results', p_event::text,
          case when v_old = '[]'::jsonb then 'INSERT' else 'UPDATE' end,
          nullif(v_old, '[]'::jsonb), public.night_results(p_event));

  -- The season's whole ladder after the night, [{user_id, rank, quad, missed_weeks}]: the same
  -- players as before it.
  if v_event.season_id is not null then
    if jsonb_typeof(p_ladder) is distinct from 'array'
       or (select count(*) from jsonb_array_elements(p_ladder))
          <> (select count(*) from public.ladder_positions where season_id = v_event.season_id)
       or exists (
         select (x ->> 'user_id')::uuid from jsonb_array_elements(p_ladder) x
         except
         select user_id from public.ladder_positions where season_id = v_event.season_id) then
      raise exception 'the ladder after the night must hold the players it held before' using errcode = '22023';
    end if;
    v_old := public.ladder_snapshot(v_event.season_id);
    delete from public.ladder_positions where season_id = v_event.season_id;
    insert into public.ladder_positions (season_id, user_id, rank, quad, missed_weeks, as_of_event_id)
    select v_event.season_id, x.user_id, x.rank, x.quad, x.missed_weeks, p_event
      from jsonb_to_recordset(p_ladder) as x(user_id uuid, rank smallint, quad smallint, missed_weeks smallint);
    insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
    values (p_actor, v_role, 'ladder_positions', v_event.season_id::text, 'UPDATE', v_old,
            public.ladder_snapshot(v_event.season_id));
  end if;

  update public.events set status = 'closed' where id = p_event returning * into v_closed;
  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
  values (p_actor, v_role, 'events', p_event::text, 'UPDATE', to_jsonb(v_event), to_jsonb(v_closed));

  if v_event.season_id is not null then
    perform public.rebuild_season_standings(v_event.season_id);
  end if;
  return jsonb_build_object('closed', true);
end;
$$;

--
-- COMMENT: public.FUNCTION close_ladder_night(p_event uuid, p_results jsonb, p_ladder jsonb, p_ladder_seen jsonb, p_picks jsonb, p_expected jsonb, p_actor uuid)
--
COMMENT ON FUNCTION public.close_ladder_night(p_event uuid, p_results jsonb, p_ladder jsonb, p_ladder_seen jsonb, p_picks jsonb, p_expected jsonb, p_actor uuid) IS 'Closes an open Ladder night in one transaction, for close-night: sets the armageddon winners (p_picks [{section, winner}]), makes every reported result final and every round complete (settle_night(), which refuses FSC02 while a game is unsettled or disputed), writes event_results from p_results, with section the quad, for every player seated, rewrites the season''s ladder_positions from p_ladder [{user_id, rank, quad, missed_weeks}], closes the night and rebuilds the season''s standings. Audited against p_actor. Refuses FSC01 when the games are not p_expected (see night_matches()) or the ladder is not p_ladder_seen, FSC02 with nothing seated, FSC04 for a night that is not an open Ladder night. Returns {closed}; false when the night was closed already, and nothing changes. Service role only.';

--
-- FUNCTION: public.close_night(uuid, jsonb, jsonb, uuid)
--
CREATE FUNCTION public.close_night(p_event uuid, p_results jsonb, p_expected jsonb, p_actor uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_role public.app_role := public.user_role(p_actor);
  v_event public.events%rowtype;
  v_closed public.events%rowtype;
  v_old jsonb;
begin
  if v_role = 'organizer' and not public.user_runs_night(p_actor, p_event) then
    raise exception 'only an admin, or an organizer listed for the night''s league, can do this' using errcode = '42501';
  end if;
  if v_role is null or v_role not in ('organizer', 'admin') then
    raise exception 'only an organizer or an admin can close a night' using errcode = '42501';
  end if;

  select * into v_event from public.events where id = p_event for update;
  if not found then
    raise exception 'no event %', p_event using errcode = 'P0002';
  end if;
  -- Closed already, by a double tap or another organizer: nothing to do.
  if v_event.status = 'closed' then
    return jsonb_build_object('closed', false);
  end if;
  if v_event.status <> 'open' or v_event.format <> 'swiss' then
    raise exception 'the event is not an open Swiss night' using errcode = 'FSC04';
  end if;
  if not exists (select 1 from public.rounds where event_id = p_event) then
    raise exception 'nothing was paired tonight' using errcode = 'FSC02';
  end if;
  -- Every game of the night, in the order they are played, before comparing them with the ones
  -- the table was worked out from: a correction on its way is waited for
  -- and then seen, so the table is never written for a result a game no longer has.
  -- settle_night() holds them again, which changes nothing.
  perform 1
     from public.games g
     join public.rounds r on r.id = g.round_id
    where r.event_id = p_event
    order by r.number, g.board, g.id
      for no key update of g;
  if not public.night_matches(p_event, p_expected) then
    raise exception 'the night changed while its results were being worked out' using errcode = 'FSC01';
  end if;

  perform public.settle_night(p_event, p_actor, v_role);

  v_old := public.night_results(p_event);
  perform public.replace_night_results(p_event, p_results);
  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
  values (p_actor, v_role, 'event_results', p_event::text,
          case when v_old = '[]'::jsonb then 'INSERT' else 'UPDATE' end,
          nullif(v_old, '[]'::jsonb), public.night_results(p_event));

  update public.events set status = 'closed' where id = p_event returning * into v_closed;
  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
  values (p_actor, v_role, 'events', p_event::text, 'UPDATE', to_jsonb(v_event), to_jsonb(v_closed));

  if v_event.season_id is not null then
    perform public.rebuild_season_standings(v_event.season_id);
  end if;
  return jsonb_build_object('closed', true);
end;
$$;

--
-- COMMENT: public.FUNCTION close_night(p_event uuid, p_results jsonb, p_expected jsonb, p_actor uuid)
--
COMMENT ON FUNCTION public.close_night(p_event uuid, p_results jsonb, p_expected jsonb, p_actor uuid) IS 'Closes an open Swiss night in one transaction, for the close-night edge function: settles every game (FSC02 while one is not settled), writes p_results as the night''s event_results, sets the event closed, rebuilds its season''s standings, and audits it all against p_actor. p_expected is every game and its result as the results were worked out from; a difference raises FSC01. Returns {closed}; false when the night was closed already, and nothing changes. Service role only.';

--
-- FUNCTION: public.club_day(timestamp with time zone)
--
CREATE FUNCTION public.club_day(p_at timestamp with time zone) RETURNS date
    LANGUAGE sql STABLE STRICT
    SET search_path TO ''
    AS $$
  select (p_at at time zone public.club_time_zone())::date;
$$;

--
-- COMMENT: public.FUNCTION club_day(p_at timestamp with time zone)
--
COMMENT ON FUNCTION public.club_day(p_at timestamp with time zone) IS 'The calendar day on the club''s clock (club_settings.time_zone) for an instant: the day a night is on.';

--
-- FUNCTION: public.club_identity()
--
CREATE FUNCTION public.club_identity() RETURNS TABLE(name text, contact_email text, time_zone text, time_zone_name text, site_url text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select s.name, s.contact_email, s.time_zone, s.time_zone_name, s.site_url from public.club_settings s;
$$;

--
-- COMMENT: public.FUNCTION club_identity()
--
COMMENT ON FUNCTION public.club_identity() IS 'Who the club is, for the browser: its name, the address people write to, its time zone and what people call it, and the site''s address, from club_settings. Callable by anyone, signed in or not; it answers nothing the public pages do not show.';

--
-- FUNCTION: public.club_settings_know_their_zone()
--
CREATE FUNCTION public.club_settings_know_their_zone() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = new.time_zone)
     or new.time_zone like 'posix/%' or new.time_zone like 'right/%' then
    raise exception 'unknown time zone "%": use an IANA name such as Europe/London', new.time_zone
      using errcode = '22023';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION club_settings_know_their_zone()
--
COMMENT ON FUNCTION public.club_settings_know_their_zone() IS 'Refuses (22023) a time zone that is not an IANA name Postgres knows. Trigger function; not callable through the API.';

--
-- FUNCTION: public.club_time_zone()
--
CREATE FUNCTION public.club_time_zone() RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select s.time_zone from public.club_settings s;
$$;

--
-- COMMENT: public.FUNCTION club_time_zone()
--
COMMENT ON FUNCTION public.club_time_zone() IS 'The club''s time zone, from club_settings. For the database''s own functions; the browser asks club_identity().';

--
-- FUNCTION: public.only_league()
--
CREATE FUNCTION public.only_league() RETURNS uuid
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select l.id from public.leagues l where (select count(*) from public.leagues) = 1
$$;

--
-- COMMENT: public.FUNCTION only_league()
--
COMMENT ON FUNCTION public.only_league() IS 'The one league while there is only one, else null: the default league of a season or night saved without one.';

--
-- TABLE: public.events
--
CREATE TABLE public.events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    season_id uuid,
    name text NOT NULL,
    format public.event_format NOT NULL,
    status public.event_status DEFAULT 'draft'::public.event_status NOT NULL,
    starts_at timestamp with time zone NOT NULL,
    checkin_opens_at timestamp with time zone NOT NULL,
    checkin_closes_at timestamp with time zone NOT NULL,
    result_confirm_window interval DEFAULT '00:03:00'::interval NOT NULL,
    location text,
    settings jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    time_control_minutes smallint DEFAULT 10 NOT NULL,
    time_control_increment smallint DEFAULT 0 NOT NULL,
    spaces integer,
    auto_rounds boolean DEFAULT true NOT NULL,
    next_round_held boolean DEFAULT false NOT NULL,
    address text,
    calendar_sequence integer DEFAULT 0 NOT NULL,
    league_id uuid DEFAULT public.only_league(),
    held_sections smallint[] DEFAULT '{}'::smallint[] NOT NULL,
    spaces_grace_minutes smallint DEFAULT 5 NOT NULL,
    CONSTRAINT events_accelerated_is_a_boolean CHECK (((NOT (settings ? 'accelerated'::text)) OR (jsonb_typeof((settings -> 'accelerated'::text)) = 'boolean'::text))),
    CONSTRAINT events_accelerated_is_for_swiss CHECK (((format = 'swiss'::public.event_format) OR (NOT (settings ? 'accelerated'::text)))),
    CONSTRAINT events_address_length CHECK (((address IS NULL) OR ((char_length(btrim(address)) >= 1) AND (char_length(btrim(address)) <= 200)))),
    CONSTRAINT events_casual_has_no_rounds CHECK (((format <> 'casual'::public.event_format) OR (NOT (settings ? 'rounds'::text)))),
    CONSTRAINT events_casual_has_no_season CHECK (((format <> 'casual'::public.event_format) OR (season_id IS NULL))),
    CONSTRAINT events_checkin_window_order CHECK ((checkin_closes_at > checkin_opens_at)),
    CONSTRAINT events_held_sections_are_sections CHECK ((held_sections <@ '{1,2}'::smallint[])),
    CONSTRAINT events_name_length CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 80))),
    CONSTRAINT events_spaces_grace_minutes_range CHECK (((spaces_grace_minutes >= 0) AND (spaces_grace_minutes <= 60))),
    CONSTRAINT events_spaces_range CHECK (((spaces IS NULL) OR ((spaces >= 1) AND (spaces <= 500)))),
    CONSTRAINT events_split_rating_is_a_rating CHECK (((NOT (settings ? 'split_rating'::text)) OR ((jsonb_typeof((settings -> 'split_rating'::text)) = 'number'::text) AND ((settings ->> 'split_rating'::text) ~ '^[0-9]+$'::text) AND ((((settings ->> 'split_rating'::text))::integer >= 100) AND (((settings ->> 'split_rating'::text))::integer <= 3000))))),
    CONSTRAINT events_split_rating_is_for_swiss CHECK (((format = 'swiss'::public.event_format) OR (NOT (settings ? 'split_rating'::text)))),
    CONSTRAINT events_swiss_rounds CHECK (((format <> 'swiss'::public.event_format) OR COALESCE(((jsonb_typeof((settings -> 'rounds'::text)) = 'number'::text) AND ((settings ->> 'rounds'::text) ~ '^[1-9]$'::text)), false))),
    CONSTRAINT events_time_control_increment_range CHECK (((time_control_increment >= 0) AND (time_control_increment <= 120))),
    CONSTRAINT events_time_control_minutes_range CHECK (((time_control_minutes >= 1) AND (time_control_minutes <= 240)))
);

--
-- COMMENT: public.TABLE events
--
COMMENT ON TABLE public.events IS 'One club night. The date is starts_at; the check-in window is the two checkin_* columns.';

--
-- COMMENT: public.COLUMN events.result_confirm_window
--
COMMENT ON COLUMN public.events.result_confirm_window IS 'How long an unflagged submitted result waits before finalize_due_results() makes it final.';

--
-- COMMENT: public.COLUMN events.location
--
COMMENT ON COLUMN public.events.location IS 'The venue''s name, as players see it ("The Back Room"). Its street is in address.';

--
-- COMMENT: public.COLUMN events.settings
--
COMMENT ON COLUMN public.events.settings IS 'Format-specific settings read by packages/rules. For a Swiss night: rounds, a whole number from 1 to 9 (events_swiss_rounds); accelerated, true for accelerated pairings in rounds 1 and 2, a boolean when it is there; and split_rating, the club rating a night in two sections is split at, a whole number from 100 to 3000. accelerated and split_rating are fixed once a round is paired, and only a Swiss night has them. Other keys are stored as they come.';

--
-- COMMENT: public.COLUMN events.time_control_minutes
--
COMMENT ON COLUMN public.events.time_control_minutes IS 'Minutes each player starts with. Ratings are meant for 10 to 30; the app warns outside that and the database does not mind.';

--
-- COMMENT: public.COLUMN events.time_control_increment
--
COMMENT ON COLUMN public.events.time_control_increment IS 'Seconds added to a player''s clock after each move. 0 for none.';

--
-- COMMENT: public.COLUMN events.spaces
--
COMMENT ON COLUMN public.events.spaces IS 'How many can come: a whole number from 1 to 500, or null for no limit. Lowering it never bumps anyone.';

--
-- COMMENT: public.COLUMN events.auto_rounds
--
COMMENT ON COLUMN public.events.auto_rounds IS 'Pair each round after the first by itself, in the request that makes the last result of the round before count. On by default; an organizer turns it off on the night form.';

--
-- COMMENT: public.COLUMN events.next_round_held
--
COMMENT ON COLUMN public.events.next_round_held IS 'An organizer said "Hold": the next round is not paired by itself, and waits for them to pair it. Cleared when a round is paired.';

--
-- COMMENT: public.COLUMN events.address
--
COMMENT ON COLUMN public.events.address IS 'The venue''s street address, for a map. Null when the night has none; then the venue shows as plain words.';

--
-- COMMENT: public.COLUMN events.calendar_sequence
--
COMMENT ON COLUMN public.events.calendar_sequence IS 'How many times the night has changed in a way a calendar shows (name, start, check-in, place, format, rounds, clock, cancelled or back): the SEQUENCE of its calendar entry, so the same UID moves the entry. The database''s alone: what a request sends is ignored.';

--
-- COMMENT: public.COLUMN events.league_id
--
COMMENT ON COLUMN public.events.league_id IS 'The night''s league: always its season''s when it has one. A night in no season, such as a casual night, keeps the league it was made in, or none. Saved without one, it is the season''s, or else the only league while there is only one.';

--
-- COMMENT: public.COLUMN events.held_sections
--
COMMENT ON COLUMN public.events.held_sections IS 'On a Swiss night in sections, the sections whose next round an organizer said "Hold" for: it is not paired by itself, and waits for them to pair it. A section leaves it when its next round is paired. Empty on any other night, which holds with next_round_held.';

--
-- COMMENT: public.COLUMN events.spaces_grace_minutes
--
COMMENT ON COLUMN public.events.spaces_grace_minutes IS 'On a night with a limit, how many minutes after its start the night holds a space for someone who is not checked in: 0 to 60, 5 unless the organizer says otherwise. 0 releases the spaces at the start.';

--
-- COMMENT: public.CONSTRAINT events_accelerated_is_a_boolean ON events
--
COMMENT ON CONSTRAINT events_accelerated_is_a_boolean ON public.events IS 'settings.accelerated, when it is there, is true or false.';

--
-- COMMENT: public.CONSTRAINT events_accelerated_is_for_swiss ON events
--
COMMENT ON CONSTRAINT events_accelerated_is_for_swiss ON public.events IS 'Only a Swiss night has settings.accelerated: a casual night and a Ladder night have no accelerated pairings.';

--
-- COMMENT: public.CONSTRAINT events_casual_has_no_season ON events
--
COMMENT ON CONSTRAINT events_casual_has_no_season ON public.events IS 'A casual night belongs to no season and earns no season points.';

--
-- COMMENT: public.CONSTRAINT events_split_rating_is_a_rating ON events
--
COMMENT ON CONSTRAINT events_split_rating_is_a_rating ON public.events IS 'settings.split_rating, when it is there, is a whole club rating from 100 to 3000: the line between a Swiss night''s two sections.';

--
-- COMMENT: public.CONSTRAINT events_split_rating_is_for_swiss ON events
--
COMMENT ON CONSTRAINT events_split_rating_is_for_swiss ON public.events IS 'Only a Swiss night has settings.split_rating: a casual night is not paired, and a Ladder night''s sections are its quads.';

--
-- FUNCTION: public.coming_count(public.events)
--
CREATE FUNCTION public.coming_count(night public.events) RETURNS integer
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select count(*)::integer
    from (
      select s.user_id from public.event_signups s where s.event_id = night.id and s.place = 'in'
      union
      select c.user_id from public.event_checkins c where c.event_id = night.id
    ) as coming;
$$;

--
-- COMMENT: public.FUNCTION coming_count(night public.events)
--
COMMENT ON FUNCTION public.coming_count(night public.events) IS 'Computed field for the organizer''s list of nights: how many said they are coming and have a space, or are checked in, each once; not those waiting. Security invoker.';

--
-- FUNCTION: public.count_final_game(public.games)
--
CREATE FUNCTION public.count_final_game(p_game public.games) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_starts timestamptz;
  v_round integer;
begin
  -- Before looking at the history: whether this game is already counted, and whether it is in
  -- order, are both decided by what the writer before this one left.
  perform pg_advisory_xact_lock(1718838115, 1);

  if not public.game_counts_for_ratings(p_game) then
    return;
  end if;
  if exists (select 1 from public.rating_history h where h.game_id = p_game.id) then
    return;
  end if;
  if public.game_applies_in_order(p_game) then
    perform public.apply_game_rating(p_game);
  else
    select e.starts_at, r.number into v_starts, v_round
      from public.rounds r join public.events e on e.id = r.event_id
     where r.id = p_game.round_id;
    if v_starts is null then
      perform public.recompute_ratings();
    else
      perform public.replay_ratings(false, v_starts, v_round, p_game.board, p_game.id, array[p_game.white_id, p_game.black_id]);
    end if;
  end if;
end;
$$;

--
-- COMMENT: public.FUNCTION count_final_game(p_game public.games)
--
COMMENT ON FUNCTION public.count_final_game(p_game public.games) IS 'Counts a game that has just become final in the ratings: incrementally when it is in replay order, by a full replay when it is not, and not again if a replay already counted it.';

--
-- FUNCTION: public.create_night_as(uuid, jsonb)
--
CREATE FUNCTION public.create_night_as(p_actor uuid, p_night jsonb) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $_$
declare
  v_columns text := public.night_columns_in(p_night);
  v_role text := current_setting('role');
  v_claims text := public.speak_for(p_actor);
  v_id uuid;
begin
  perform set_config('role', 'authenticated', true);
  execute format('insert into public.events (%s) select %s from jsonb_populate_record(null::public.events, $1) returning id',
                 v_columns, v_columns)
     into v_id using p_night;
  perform set_config('role', v_role, true);
  perform public.stop_speaking(v_claims);
  return v_id;
end;
$_$;

--
-- COMMENT: public.FUNCTION create_night_as(p_actor uuid, p_night jsonb)
--
COMMENT ON FUNCTION public.create_night_as(p_actor uuid, p_night jsonb) IS 'For save-night: p_actor makes a night with the form''s fields in p_night (columns of events, as JSON), written as them, so the events policy and triggers decide as they did for the browser. Answers its id. Service role only.';

--
-- FUNCTION: public.day_in_words(date)
--
CREATE FUNCTION public.day_in_words(p_day date) RETURNS text
    LANGUAGE sql IMMUTABLE STRICT
    SET search_path TO ''
    AS $$
  select to_char(p_day, 'FMMonth FMDD, YYYY');
$$;

--
-- COMMENT: public.FUNCTION day_in_words(p_day date)
--
COMMENT ON FUNCTION public.day_in_words(p_day date) IS 'A day as the night form''s refusals say it: "November 30, 2026".';

--
-- TABLE: public.email_outbox
--
CREATE TABLE public.email_outbox (
    id bigint NOT NULL,
    user_id uuid NOT NULL,
    kind public.calendar_email_kind NOT NULL,
    event_id uuid,
    season_id uuid,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    next_attempt_at timestamp with time zone DEFAULT now() NOT NULL,
    attempts smallint DEFAULT 0 NOT NULL,
    sent_at timestamp with time zone,
    failed_at timestamp with time zone,
    skipped_at timestamp with time zone,
    error text,
    CONSTRAINT email_outbox_about_a_night_or_a_season CHECK ((((kind = 'season'::public.calendar_email_kind) AND (season_id IS NOT NULL) AND (event_id IS NULL)) OR ((kind <> 'season'::public.calendar_email_kind) AND (event_id IS NOT NULL) AND (season_id IS NULL))))
);

--
-- COMMENT: public.TABLE email_outbox
--
COMMENT ON TABLE public.email_outbox IS 'Calendar emails waiting to go, and how each went. Written by triggers; read and settled only by the edge functions that send, through claim_calendar_emails() and finish_calendar_email(), straight after the write that queued them. No API role reads it.';

--
-- COMMENT: public.COLUMN email_outbox.payload
--
COMMENT ON COLUMN public.email_outbox.payload IS 'What the email needs that the night no longer says: for moved, `was` (starts_at, location, address before the first change not yet sent).';

--
-- COMMENT: public.COLUMN email_outbox.next_attempt_at
--
COMMENT ON COLUMN public.email_outbox.next_attempt_at IS 'When it may be taken next: at once for a new row, ten minutes on while one is being sent, then later after each failure (5, 10, 20, 40 minutes). The next send after that time takes it: any later write that sends, or an organizer''s "Send now".';

--
-- COMMENT: public.COLUMN email_outbox.attempts
--
COMMENT ON COLUMN public.email_outbox.attempts IS 'How many times send-emails has taken it.';

--
-- COMMENT: public.COLUMN email_outbox.sent_at
--
COMMENT ON COLUMN public.email_outbox.sent_at IS 'When Resend accepted it.';

--
-- COMMENT: public.COLUMN email_outbox.failed_at
--
COMMENT ON COLUMN public.email_outbox.failed_at IS 'When it was given up: five failures, or a refusal that would not change.';

--
-- COMMENT: public.COLUMN email_outbox.skipped_at
--
COMMENT ON COLUMN public.email_outbox.skipped_at IS 'When it was dropped unsent, with why in error: emails turned off, no address, no longer signed up, the night started or changed back, or for a "You''re in", back on the waitlist or already checked in.';

--
-- COMMENT: public.COLUMN email_outbox.error
--
COMMENT ON COLUMN public.email_outbox.error IS 'Why the last attempt failed, or why it was skipped.';

--
-- FUNCTION: public.email_is_queued(public.email_outbox)
--
CREATE FUNCTION public.email_is_queued(o public.email_outbox) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select o.sent_at is null and o.failed_at is null and o.skipped_at is null $$;

--
-- COMMENT: public.FUNCTION email_is_queued(o public.email_outbox)
--
COMMENT ON FUNCTION public.email_is_queued(o public.email_outbox) IS 'An outbox row not yet sent, given up or skipped.';

--
-- FUNCTION: public.event_checkins_free_a_no_shows_opponent()
--
CREATE FUNCTION public.event_checkins_free_a_no_shows_opponent() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_window interval;
  v_game uuid;
begin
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
     and g.created_at > now() - v_window;
  if v_game is null then
    return null;
  end if;

  delete from public.games g where g.id = v_game;
  perform public.seat_late_arrivals(old.event_id);
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION event_checkins_free_a_no_shows_opponent()
--
COMMENT ON FUNCTION public.event_checkins_free_a_no_shows_opponent() IS 'On an open casual night, when a check-in is taken back soon after its player was paired, takes the board back and pairs their opponent again: within casual_no_show_window() when someone else removes it, within 5 minutes when the player does. Triggers only.';

--
-- FUNCTION: public.event_checkins_hold_the_night()
--
CREATE FUNCTION public.event_checkins_hold_the_night() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform 1 from public.events e where e.id = old.event_id for key share;
  return old;
end;
$$;

--
-- COMMENT: public.FUNCTION event_checkins_hold_the_night()
--
COMMENT ON FUNCTION public.event_checkins_hold_the_night() IS 'Before a check-in is deleted, holds its night for key share, so write_paired_round() (for update) compares who is checked in either before the delete or after it. Trigger function; not callable through the API.';

--
-- FUNCTION: public.event_checkins_need_a_space()
--
CREATE FUNCTION public.event_checkins_need_a_space() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_caller uuid := (select auth.uid());
  v_event public.events;
  v_released boolean;
  v_signup public.event_signups;
  v_taken integer;
begin
  if not exists (select 1 from public.events e where e.id = new.event_id and e.spaces is not null) then
    return new;
  end if;
  select * into v_event from public.events e where e.id = new.event_id for no key update;
  if not found or v_event.spaces is null then
    return new;
  end if;
  -- In already: the insert meets the one there, as it always has.
  if exists (select 1 from public.event_checkins c where c.event_id = new.event_id and c.user_id = new.user_id) then
    return new;
  end if;
  -- Someone else's check-in by a player is the policy's to refuse, with its own error.
  if v_caller is not null and v_caller <> new.user_id and not public.runs_night(new.event_id) then
    return new;
  end if;
  v_released := now() >= public.spaces_release_at(v_event.starts_at, v_event.spaces_grace_minutes);
  -- Held from here, as it may be moved in below. Skip locked: a sign-up another
  -- transaction holds is on its way out (the player is giving up their place, and waits for this
  -- night's lock to move the line on), so it is read as none. Waiting for it here, holding the
  -- night, was a deadlock.
  select * into v_signup from public.event_signups s where s.event_id = new.event_id and s.user_id = new.user_id
     for update skip locked;
  if found and v_signup.place = 'in' and not v_released then
    return new;
  end if;

  -- They hold no space: a free one, or over the limit. Neither counts them, as they are not checked in
  -- and have no space of their own until the release.
  v_taken := public.spaces_taken(v_event.id, v_released);
  if v_taken >= v_event.spaces then
    if v_caller is not null and not public.runs_night(new.event_id) then
      raise exception 'the night is full: join the waitlist, or find an organizer'
        using errcode = 'FSP01';
    end if;
    -- An organizer letting them in over the limit. The owner and the service role carry no user.
    if v_caller is not null then
      insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
      values (
        v_caller, public.user_role(v_caller), 'event_checkins', new.event_id::text || '/' || new.user_id::text, 'INSERT', null,
        to_jsonb(new) || jsonb_build_object('spaces', v_event.spaces, 'spaces_taken', v_taken)
      );
    end if;
  end if;

  if v_signup.place = 'waiting' then
    update public.event_signups
       set place = 'in', moved_in_at = now()
     where event_id = new.event_id and user_id = new.user_id;
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION event_checkins_need_a_space()
--
COMMENT ON FUNCTION public.event_checkins_need_a_space() IS 'On a night with a limit: a check-in needs a space of their own or a free one; an organizer''s is let in over the limit and audited.';

--
-- FUNCTION: public.event_checkins_note_the_first()
--
CREATE FUNCTION public.event_checkins_note_the_first() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  insert into public.first_checkins (user_id, first_at) values (new.user_id, now())
  on conflict (user_id) do nothing;
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION event_checkins_note_the_first()
--
COMMENT ON FUNCTION public.event_checkins_note_the_first() IS 'Notes an account''s first check-in, once. Triggers only.';

--
-- FUNCTION: public.event_checkins_seat_late_arrivals()
--
CREATE FUNCTION public.event_checkins_seat_late_arrivals() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform public.seat_late_arrivals(new.event_id);
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION event_checkins_seat_late_arrivals()
--
COMMENT ON FUNCTION public.event_checkins_seat_late_arrivals() IS 'A check-in saved on a casual night that has been paired seats whoever has no board. Triggers only.';

--
-- FUNCTION: public.event_declines_take_the_sign_up_away()
--
CREATE FUNCTION public.event_declines_take_the_sign_up_away() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  delete from public.event_signups s where s.event_id = new.event_id and s.user_id = new.user_id;
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION event_declines_take_the_sign_up_away()
--
COMMENT ON FUNCTION public.event_declines_take_the_sign_up_away() IS 'After a player says they can''t make it, deletes their sign-up for that night, so the waitlist moves on. Triggers only.';

--
-- FUNCTION: public.event_declines_wait_their_turn()
--
CREATE FUNCTION public.event_declines_wait_their_turn() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform public.attendance_lock(new.event_id, new.user_id);
  if exists (select 1 from public.event_checkins c where c.event_id = new.event_id and c.user_id = new.user_id) then
    raise exception 'Checked in already: there is nothing to say no to.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION event_declines_wait_their_turn()
--
COMMENT ON FUNCTION public.event_declines_wait_their_turn() IS 'Before a "can''t make it", takes the attendance lock for that player and night and refuses it if they are checked in, as committed by then. Triggers only.';

--
-- FUNCTION: public.event_is_open(uuid)
--
CREATE FUNCTION public.event_is_open(p_event uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.events e where e.id = p_event and e.status = 'open'
  );
$$;

--
-- FUNCTION: public.event_signups_queue_a_confirmation()
--
CREATE FUNCTION public.event_signups_queue_a_confirmation() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if public.signing_up_by_season() or (select auth.uid()) is null then
    return null;
  end if;
  if not exists (select 1 from public.events e where e.id = new.event_id and e.status = 'open' and e.starts_at > now())
     or not exists (select 1 from public.profiles p where p.id = new.user_id and p.calendar_emails and p.removed_at is null)
     or exists (
       select 1 from public.email_outbox o
        where o.user_id = new.user_id and o.event_id = new.event_id and o.kind = 'signup'
          and (public.email_is_queued(o) or o.created_at > now() - interval '1 hour')
     ) then
    return null;
  end if;
  insert into public.email_outbox (user_id, kind, event_id) values (new.user_id, 'signup', new.event_id);
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION event_signups_queue_a_confirmation()
--
COMMENT ON FUNCTION public.event_signups_queue_a_confirmation() IS 'Queues the confirmation of a sign-up for one night. Triggers only.';

--
-- FUNCTION: public.event_signups_queue_a_youre_in()
--
CREATE FUNCTION public.event_signups_queue_a_youre_in() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not exists (select 1 from public.events e where e.id = new.event_id and e.status = 'open' and e.starts_at > now())
     or not exists (select 1 from public.profiles p where p.id = new.user_id and p.calendar_emails and p.removed_at is null)
     or exists (
       select 1 from public.email_outbox o
        where o.user_id = new.user_id and o.event_id = new.event_id and o.kind in ('signup', 'moved_in')
          and public.email_is_queued(o)
     ) then
    return null;
  end if;
  insert into public.email_outbox (user_id, kind, event_id) values (new.user_id, 'moved_in', new.event_id);
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION event_signups_queue_a_youre_in()
--
COMMENT ON FUNCTION public.event_signups_queue_a_youre_in() IS 'Queues the "You''re in" email when a sign-up moves from the waitlist into a space, by itself or by an organizer. Triggers only.';

--
-- FUNCTION: public.event_signups_take_a_place()
--
CREATE FUNCTION public.event_signups_take_a_place() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_signed_in boolean := (select auth.uid()) is not null;
  v_event public.events;
  v_released boolean;
begin
  -- A signed-in caller never chooses when they joined, which is their place in line, or whether
  -- they got a space. The database owner and the service role may set the time, as a seed does.
  new.moved_in_at := null;
  new.place := 'in';
  if not exists (select 1 from public.events e where e.id = new.event_id and e.spaces is not null) then
    if v_signed_in then
      new.created_at := clock_timestamp();
    end if;
    return new;
  end if;
  select * into v_event from public.events e where e.id = new.event_id for no key update;
  -- The time they joined is the moment they were served, once the lock is theirs: whoever was
  -- served first is ahead in line, whenever their request set out.
  if v_signed_in then
    new.created_at := clock_timestamp();
  end if;
  if not found or v_event.spaces is null then
    return new;
  end if;
  -- Checked in already, as an organizer can check in someone who never said: they hold a space.
  if exists (select 1 from public.event_checkins c where c.event_id = new.event_id and c.user_id = new.user_id) then
    return new;
  end if;
  v_released := now() >= public.spaces_release_at(v_event.starts_at, v_event.spaces_grace_minutes);
  -- A free space goes to a new sign-up only when nobody is waiting, so nobody jumps the line.
  if public.spaces_taken(v_event.id, v_released) >= v_event.spaces
     or exists (select 1 from public.event_signups s where s.event_id = new.event_id and s.place = 'waiting') then
    new.place := 'waiting';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION event_signups_take_a_place()
--
COMMENT ON FUNCTION public.event_signups_take_a_place() IS 'Gives a new sign-up a space or a waitlist place, under a lock on the night, and sets when they joined.';

--
-- FUNCTION: public.events_accelerated_stays_once_paired()
--
CREATE FUNCTION public.events_accelerated_stays_once_paired() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if coalesce(new.settings -> 'accelerated' = 'true'::jsonb, false)
       is distinct from coalesce(old.settings -> 'accelerated' = 'true'::jsonb, false)
     and exists (select 1 from public.rounds r where r.event_id = old.id) then
    raise exception 'A night that has had a round paired keeps its accelerated pairings as they were.'
      using errcode = '23514',
            hint = 'Accelerated pairings are set before round 1.';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION events_accelerated_stays_once_paired()
--
COMMENT ON FUNCTION public.events_accelerated_stays_once_paired() IS 'Refuses turning a night''s accelerated pairings on or off once it has a round.';

--
-- FUNCTION: public.events_ask_again_after_a_change()
--
CREATE FUNCTION public.events_ask_again_after_a_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  delete from public.event_declines d where d.event_id = new.id;
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION events_ask_again_after_a_change()
--
COMMENT ON FUNCTION public.events_ask_again_after_a_change() IS 'After a night''s start or place changes, deletes every "can''t make it" for it, so those players are asked again. A change of address is a change of place; a change of venue name alone is one only on a night with no address. Triggers only.';

--
-- FUNCTION: public.events_belong_to_a_league()
--
CREATE FUNCTION public.events_belong_to_a_league() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_league uuid;
  v_season text;
  v_league_name text;
begin
  if new.season_id is not null then
    select s.league_id, s.name into v_league, v_season from public.seasons s where s.id = new.season_id;
    if not found then
      return new; -- the foreign key says so
    end if;
    if new.league_id is null or (tg_op = 'UPDATE' and new.league_id is not distinct from old.league_id) then
      new.league_id := v_league;
    elsif new.league_id <> v_league then
      select l.name into v_league_name from public.leagues l where l.id = v_league;
      raise exception '% is a season of %, so a night in it is too. Pick a season of this night''s league, or No season.', v_season, coalesce(v_league_name, 'another league')
        using errcode = 'FSN01';
    end if;
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION events_belong_to_a_league()
--
COMMENT ON FUNCTION public.events_belong_to_a_league() IS 'A night in a season is in its season''s league, and follows its season. Trigger only.';

--
-- FUNCTION: public.events_count_calendar_changes()
--
CREATE FUNCTION public.events_count_calendar_changes() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  new.calendar_sequence := old.calendar_sequence
    + case when (new.name, new.starts_at, new.checkin_opens_at, new.location, new.address, new.format,
                 new.settings -> 'rounds', new.time_control_minutes, new.time_control_increment,
                 new.status = 'cancelled')
                is distinct from
                (old.name, old.starts_at, old.checkin_opens_at, old.location, old.address, old.format,
                 old.settings -> 'rounds', old.time_control_minutes, old.time_control_increment,
                 old.status = 'cancelled')
           then 1 else 0 end;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION events_count_calendar_changes()
--
COMMENT ON FUNCTION public.events_count_calendar_changes() IS 'Keeps events.calendar_sequence: one more each time the night changes in a way its calendar entry shows. Triggers only.';

--
-- FUNCTION: public.events_fill_defaults()
--
CREATE FUNCTION public.events_fill_defaults() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.format is null then
    select s.format into new.format from public.seasons s where s.id = new.season_id;
    new.format := coalesce(new.format, 'swiss');
  end if;
  new.settings := coalesce(new.settings, '{}'::jsonb);
  if new.format = 'swiss' and not (new.settings ? 'rounds') then
    new.settings := new.settings || jsonb_build_object('rounds', 5);
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION events_fill_defaults()
--
COMMENT ON FUNCTION public.events_fill_defaults() IS 'Fills in a new event''s format from its season and a Swiss event''s rounds, when the insert leaves them out.';

--
-- FUNCTION: public.events_fill_spaces()
--
CREATE FUNCTION public.events_fill_spaces() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform public.fill_spaces(new.id);
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION events_fill_spaces()
--
COMMENT ON FUNCTION public.events_fill_spaces() IS 'After a night''s limit or start changes, moves its waitlist into any room that made.';

--
-- FUNCTION: public.events_fit_the_calendar()
--
CREATE FUNCTION public.events_fit_the_calendar() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_day date := public.club_day(new.starts_at);
  v_season public.seasons%rowtype;
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if new.season_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and new.season_id is not distinct from old.season_id
     and v_day = public.club_day(old.starts_at) then
    return new;
  end if;
  select * into v_season from public.seasons s where s.id = new.season_id;
  if found and v_day not between v_season.starts_on and v_season.ends_on then
    raise exception '% runs from % to %, and this night is on %. Put the night in the season it falls in, or in no season.',
        v_season.name, public.day_in_words(v_season.starts_on), public.day_in_words(v_season.ends_on), public.day_in_words(v_day)
      using errcode = 'FSN01';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION events_fit_the_calendar()
--
COMMENT ON FUNCTION public.events_fit_the_calendar() IS 'Through the API, a night in a season is on one of its days.';

--
-- FUNCTION: public.events_format_stays_once_paired()
--
CREATE FUNCTION public.events_format_stays_once_paired() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if exists (select 1 from public.rounds r where r.event_id = old.id) then
    raise exception 'A night that has had a round paired keeps its format.'
      using errcode = '23514',
            hint = 'Make a new night of the other kind instead.';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION events_format_stays_once_paired()
--
COMMENT ON FUNCTION public.events_format_stays_once_paired() IS 'Refuses changing a night''s format once it has a round.';

--
-- FUNCTION: public.events_move_through_the_functions()
--
CREATE FUNCTION public.events_move_through_the_functions() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if (new.status, new.starts_at, new.location, new.address) is distinct from (old.status, old.starts_at, old.location, old.address)
     and current_user in ('anon', 'authenticated')
     and coalesce(current_setting('fscc.through_the_functions', true), '') <> 'on' then
    raise exception 'A night is opened, cancelled or moved through the club''s functions, not directly.'
      using errcode = '42501',
            hint = 'The app sends it to the save-night edge function, which writes it and sends the calendar emails it queues.';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION events_move_through_the_functions()
--
COMMENT ON FUNCTION public.events_move_through_the_functions() IS 'Refuses a change to a night''s status, start or place by a signed-in request that did not come through the edge functions: those are the changes that queue calendar emails, and the function that writes them sends them. Trigger function; not callable through the API.';

--
-- FUNCTION: public.events_no_draft_once_paired()
--
CREATE FUNCTION public.events_no_draft_once_paired() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if exists (select 1 from public.rounds r where r.event_id = old.id) then
    raise exception 'A night that has had a round paired can''t go back to being a draft.'
      using errcode = '23514',
            hint = 'Cancel it instead. Only an admin can delete a night that has been played.';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION events_no_draft_once_paired()
--
COMMENT ON FUNCTION public.events_no_draft_once_paired() IS 'Refuses setting a night back to draft once it has a round.';

--
-- FUNCTION: public.events_only_admins_delete_a_paired_night()
--
CREATE FUNCTION public.events_only_admins_delete_a_paired_night() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if current_user in ('anon', 'authenticated')
     and exists (select 1 from public.rounds r where r.event_id = old.id)
     and not (select public.is_admin()) then
    raise exception 'Only an admin can delete a night that has had a round paired.'
      using errcode = '42501';
  end if;
  return old;
end;
$$;

--
-- COMMENT: public.FUNCTION events_only_admins_delete_a_paired_night()
--
COMMENT ON FUNCTION public.events_only_admins_delete_a_paired_night() IS 'Through the API, only an admin deletes a night that has a round.';

--
-- FUNCTION: public.events_queue_changes()
--
CREATE FUNCTION public.events_queue_changes() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.starts_at <= now() then
    return null;
  end if;
  if old.status = 'open' and new.status = 'cancelled' then
    update public.email_outbox o
       set skipped_at = now(), error = 'the night was cancelled'
     where o.event_id = new.id and o.kind in ('signup', 'moved', 'moved_in') and public.email_is_queued(o);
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

--
-- COMMENT: public.FUNCTION events_queue_changes()
--
COMMENT ON FUNCTION public.events_queue_changes() IS 'Queues a short email to everyone signed up when an open night still to come moves (start or place) or is cancelled. A queued confirmation or "You''re in" stands in for the move''s email and is dropped by a cancellation. Triggers only.';

--
-- FUNCTION: public.events_replay_after_a_moved_start()
--
CREATE FUNCTION public.events_replay_after_a_moved_start() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if exists (
    select 1
      from old_events o
      join new_events n on n.id = o.id
     where n.starts_at is distinct from o.starts_at
       and public.night_has_a_rated_result(n.id)
  ) then
    perform public.recompute_ratings();
  end if;
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION events_replay_after_a_moved_start()
--
COMMENT ON FUNCTION public.events_replay_after_a_moved_start() IS 'Replays the ratings once after a statement that moved the start of a night with a final rated game.';

--
-- FUNCTION: public.events_season_signs_up()
--
CREATE FUNCTION public.events_season_signs_up() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_user uuid;
begin
  if new.status <> 'open' or new.season_id is null or new.starts_at <= now()
     or (tg_op = 'UPDATE' and old.status <> 'draft') then
    return null;
  end if;
  perform set_config('fscc.signing_up_by_season', 'on', true);
  for v_user in
    select ss.user_id from public.season_signups ss
     where ss.season_id = new.season_id
       and not exists (select 1 from public.event_signups s where s.event_id = new.id and s.user_id = ss.user_id)
     order by ss.created_at, ss.user_id
  loop
    perform 1 from public.profiles p where p.id = v_user and p.removed_at is null for key share skip locked;
    if found and not public.ban_in_force(v_user) then
      insert into public.event_signups (event_id, user_id) values (new.id, v_user)
      on conflict (event_id, user_id) do nothing;
    end if;
  end loop;
  perform set_config('fscc.signing_up_by_season', '', true);
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION events_season_signs_up()
--
COMMENT ON FUNCTION public.events_season_signs_up() IS 'When a night opens in a season, signs up everyone with a season sign-up, in the order they signed up for it, skipping banned and removed players. Triggers only.';

--
-- FUNCTION: public.events_seated_ladder_night_keeps_its_season()
--
CREATE FUNCTION public.events_seated_ladder_night_keeps_its_season() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if exists (select 1 from public.event_sections s where s.event_id = old.id) then
    raise exception '% has its quads seated, so it stays in its season: the seating read that season''s ladder. Take the seating back first, while nobody has played.', old.name
      using errcode = 'FSN01';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION events_seated_ladder_night_keeps_its_season()
--
COMMENT ON FUNCTION public.events_seated_ladder_night_keeps_its_season() IS 'Refuses moving a night to another season, or to none, once its quads are seated. Trigger only.';

--
-- FUNCTION: public.events_split_rating_stays_once_paired()
--
CREATE FUNCTION public.events_split_rating_stays_once_paired() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if (new.settings -> 'split_rating') is distinct from (old.settings -> 'split_rating')
     and exists (select 1 from public.rounds r where r.event_id = old.id) then
    raise exception 'A night that has had a round paired keeps its sections as they were.'
      using errcode = '23514',
            hint = 'A night''s sections are set before round 1.';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION events_split_rating_stays_once_paired()
--
COMMENT ON FUNCTION public.events_split_rating_stays_once_paired() IS 'Refuses a change to a night''s settings.split_rating, its sections, once it has a round. Trigger function; not callable through the API.';

--
-- FUNCTION: public.events_start_fixed_once_rated()
--
CREATE FUNCTION public.events_start_fixed_once_rated() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if not public.night_has_a_rated_result(old.id) then
    return new;
  end if;
  if date_trunc('minute', new.starts_at) = date_trunc('minute', old.starts_at) then
    new.starts_at := old.starts_at;
    return new;
  end if;
  if not (select public.is_admin()) then
    raise exception 'This night has rated results, so when it starts can''t change.'
      using errcode = '42501',
            hint = 'Ratings are worked out in the order nights start. An admin can move it, and the ratings are then worked out again.';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION events_start_fixed_once_rated()
--
COMMENT ON FUNCTION public.events_start_fixed_once_rated() IS 'Through the API, only an admin moves the start of a night with a final rated game.';

--
-- FUNCTION: public.exact_rating(uuid)
--
CREATE FUNCTION public.exact_rating(p_player uuid) RETURNS TABLE(rating_exact double precision, deviation double precision, volatility double precision, initial_deviation double precision)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select r.rating_exact, r.deviation, r.volatility, r.initial_deviation
    from public.ratings r
   where r.user_id = p_player
     and (p_player = (select auth.uid()) or (select public.is_organizer()));
$$;

--
-- COMMENT: public.FUNCTION exact_rating(p_player uuid)
--
COMMENT ON FUNCTION public.exact_rating(p_player uuid) IS 'A player''s rating in full (rating_exact, deviation, volatility, initial_deviation), for the player and for organizers and admins only.';

--
-- FUNCTION: public.exact_rating_history(uuid)
--
CREATE FUNCTION public.exact_rating_history(p_player uuid) RETURNS TABLE(id bigint, game_id uuid, deviation_before double precision, deviation_after double precision, rating_exact_after double precision, volatility_after double precision)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select h.id, h.game_id, h.deviation_before, h.deviation_after, h.rating_exact_after, h.volatility_after
    from public.rating_history h
   where h.user_id = p_player
     and (p_player = (select auth.uid()) or (select public.is_organizer()))
   order by h.id;
$$;

--
-- COMMENT: public.FUNCTION exact_rating_history(p_player uuid)
--
COMMENT ON FUNCTION public.exact_rating_history(p_player uuid) IS 'Each rating_history line of a player in full (the deviations before and after, the exact rating and volatility after), for the player and for organizers and admins only.';

--
-- FUNCTION: public.fill_spaces(uuid)
--
CREATE FUNCTION public.fill_spaces(p_event uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_event public.events;
  v_free integer;
  v_next uuid[];
  v_moved integer := 0;
begin
  -- Gone (a night deleted with its sign-ups), or no limit and so nobody waiting: nothing to wait for.
  select * into v_event from public.events e where e.id = p_event;
  if not found then
    return 0;
  end if;
  if v_event.spaces is not null then
    -- The same lock a sign-up takes, so a space freed and a space taken are counted one at a time.
    select * into v_event from public.events e where e.id = p_event for no key update;
    if not found then
      return 0;
    end if;
  end if;
  if v_event.spaces is null then
    update public.event_signups
       set place = 'in', moved_in_at = now()
     where event_id = p_event and place = 'waiting';
    get diagnostics v_moved = row_count;
    return v_moved;
  end if;
  if now() >= public.spaces_release_at(v_event.starts_at, v_event.spaces_grace_minutes) then
    return 0;
  end if;
  v_free := v_event.spaces - public.spaces_taken(p_event, false);
  if v_free <= 0 then
    return 0;
  end if;
  -- Who moves in is chosen first and written second. As one statement, an update joined to a
  -- "limit ... skip locked" subquery, the planner may run the subquery again for each row it
  -- joins, and each run skips the rows already changed and hands back the next in line: one
  -- space freed moved three players in (functions/tests/spaces.test.ts found it).
  -- A waiting row another transaction holds is on its way out (that player is taking themselves
  -- off, and waits for this lock to move the line on), so the next in line is taken in its place.
  -- Waiting for it instead would be a deadlock: each would hold what the other needs.
  select coalesce(array_agg(first_in_line.user_id), '{}'::uuid[]) into v_next
    from (
      select w.user_id
        from public.event_signups w
       where w.event_id = p_event and w.place = 'waiting'
       order by w.created_at, w.user_id
       limit v_free
         for update skip locked
    ) first_in_line;
  update public.event_signups
     set place = 'in', moved_in_at = now()
   where event_id = p_event and user_id = any(v_next);
  get diagnostics v_moved = row_count;
  return v_moved;
end;
$$;

--
-- COMMENT: public.FUNCTION fill_spaces(p_event uuid)
--
COMMENT ON FUNCTION public.fill_spaces(p_event uuid) IS 'Moves the first waiting players of a night into its free spaces, until its start; everyone, on a night with no limit. Returns how many moved. Triggers only.';

--
-- FUNCTION: public.finalize_due_results()
--
CREATE FUNCTION public.finalize_due_results() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_ids uuid[] := '{}';
  v_id uuid;
  v_count integer := 0;
begin
  for v_id in
    select g.id
      from public.games g
      join public.rounds r on r.id = g.round_id
      join public.events e on e.id = r.event_id
     where g.result_status = 'submitted'
       and g.result_submitted_at + e.result_confirm_window <= now()
       and not exists (
         select 1 from public.no_show_claims c where c.game_id = g.id and c.status = 'pending'
       )
     order by e.starts_at, r.number, g.board, g.id
       for no key update of g
  loop
    v_ids := v_ids || v_id;
  end loop;

  foreach v_id in array v_ids
  loop
    update public.games g
       set result_status = 'final'
     where g.id = v_id
       and g.result_status = 'submitted'
       and not exists (
         select 1 from public.result_flags f where f.game_id = g.id and f.superseded_at is null
       )
       and not exists (
         select 1 from public.no_show_claims c where c.game_id = g.id and c.status = 'pending'
       );
    if found then
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

--
-- FUNCTION: public.finalize_round_results(uuid)
--
CREATE FUNCTION public.finalize_round_results(p_round uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_ids uuid[] := '{}';
  v_id uuid;
  v_count integer := 0;
begin
  for v_id in
    select g.id
      from public.games g
     where g.round_id = p_round
       and g.result_status = 'submitted'
       and not exists (
         select 1 from public.no_show_claims c where c.game_id = g.id and c.status = 'pending'
       )
     order by g.board, g.id
       for no key update of g
  loop
    v_ids := v_ids || v_id;
  end loop;

  foreach v_id in array v_ids
  loop
    update public.games g
       set result_status = 'final'
     where g.id = v_id
       and g.result_status = 'submitted'
       and not exists (
         select 1 from public.result_flags f where f.game_id = g.id and f.superseded_at is null
       )
       and not exists (
         select 1 from public.no_show_claims c where c.game_id = g.id and c.status = 'pending'
       );
    if found then
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

--
-- COMMENT: public.FUNCTION finalize_round_results(p_round uuid)
--
COMMENT ON FUNCTION public.finalize_round_results(p_round uuid) IS 'Makes every reported, undisputed result of one round final at once, in board order, whatever the confirm window says. Leaves disputed games, unreported games and games under a pending no-show claim alone. Called by pair-round for the round before the one it pairs, and by close-night for the last round. Service role only. Returns how many games it finalized.';

--
-- FUNCTION: public.finish_calendar_email(bigint, text, boolean)
--
CREATE FUNCTION public.finish_calendar_email(p_id bigint, p_error text DEFAULT NULL::text, p_retry boolean DEFAULT true) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if p_error is null then
    update public.email_outbox o set sent_at = now(), error = null where o.id = p_id;
  elsif p_retry and (select o.attempts from public.email_outbox o where o.id = p_id) < 5 then
    update public.email_outbox o
       set error = left(p_error, 500),
           next_attempt_at = now() + interval '5 minutes' * power(2, greatest(o.attempts - 1, 0))
     where o.id = p_id;
  else
    update public.email_outbox o set failed_at = now(), error = left(p_error, 500) where o.id = p_id;
  end if;
end;
$$;

--
-- COMMENT: public.FUNCTION finish_calendar_email(p_id bigint, p_error text, p_retry boolean)
--
COMMENT ON FUNCTION public.finish_calendar_email(p_id bigint, p_error text, p_retry boolean) IS 'For send-emails: marks a taken email sent, or failed and due again later, or given up after five attempts or a refusal that would not change. Service role only.';

--
-- FUNCTION: public.forget_old_bans_and_concerns()
--
CREATE FUNCTION public.forget_old_bans_and_concerns() RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_bans integer;
  v_concerns integer;
begin
  delete from public.player_bans where coalesce(lifted_at, ends_at) < now() - interval '1 year';
  get diagnostics v_bans = row_count;
  delete from public.player_concerns where raised_at < now() - interval '1 year';
  get diagnostics v_concerns = row_count;
  return jsonb_build_object('bans', v_bans, 'concerns', v_concerns);
end;
$$;

--
-- COMMENT: public.FUNCTION forget_old_bans_and_concerns()
--
COMMENT ON FUNCTION public.forget_old_bans_and_concerns() IS 'Deletes bans that ended over a year ago and concerns written over a year ago, and with them their words in the audit log. pg_cron runs it every night.';

--
-- FUNCTION: public.game_applies_in_order(public.games)
--
CREATE FUNCTION public.game_applies_in_order(p_game public.games) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with mine as (
    select e.starts_at, r.number
      from public.rounds r
      join public.events e on e.id = r.event_id
     where r.id = p_game.round_id
  )
  select not exists (
    select 1
      from public.rated_games_in_order() later
      join public.rounds lr on lr.id = later.round_id
      join public.events le on le.id = lr.event_id
      cross join mine
     where later.id <> p_game.id
       and exists (select 1 from public.rating_history h where h.game_id = later.id)
       and (le.starts_at, lr.number, later.board, later.id) > (mine.starts_at, mine.number, p_game.board, p_game.id)
       and (
         later.round_id <> p_game.round_id
         or later.white_id in (p_game.white_id, p_game.black_id)
         or later.black_id in (p_game.white_id, p_game.black_id)
       )
  );
$$;

--
-- COMMENT: public.FUNCTION game_applies_in_order(p_game public.games)
--
COMMENT ON FUNCTION public.game_applies_in_order(p_game public.games) IS 'True when a newly final game can be applied to ratings incrementally: no game already counted in the ratings that comes later in replay order (a later round or event, or the same round sharing a player) could depend on it. Otherwise the caller replays every rating.';

--
-- FUNCTION: public.game_counts_for_ratings(public.games)
--
CREATE FUNCTION public.game_counts_for_ratings(p_game public.games) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select p_game.result_status = 'final'
     and p_game.rated
     and p_game.black_id is not null
     and coalesce(p_game.result in ('1-0', '0-1', '1/2-1/2'), false);
$$;

--
-- COMMENT: public.FUNCTION game_counts_for_ratings(p_game public.games)
--
COMMENT ON FUNCTION public.game_counts_for_ratings(p_game public.games) IS 'True for a game the ratings are worked out from: final, rated, two players, a result played over the board. The same test as rated_games_in_order().';

--
-- FUNCTION: public.game_event_is_open(uuid)
--
CREATE FUNCTION public.game_event_is_open(p_game uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1
      from public.games g
      join public.rounds r on r.id = g.round_id
      join public.events e on e.id = r.event_id
     where g.id = p_game
       and e.status = 'open'
  );
$$;

--
-- FUNCTION: public.game_result_status(uuid)
--
CREATE FUNCTION public.game_result_status(p_game uuid) RETURNS public.result_status
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select g.result_status from public.games g where g.id = p_game;
$$;

--
-- FUNCTION: public.game_submitter(uuid)
--
CREATE FUNCTION public.game_submitter(p_game uuid) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select s.submitted_by
    from public.result_submissions s
   where s.game_id = p_game
     and s.superseded_at is null
     and ((select auth.uid()) is null or public.is_game_participant(p_game) or public.is_organizer());
$$;

--
-- COMMENT: public.FUNCTION game_submitter(p_game uuid)
--
COMMENT ON FUNCTION public.game_submitter(p_game uuid) IS 'Who made the live report on a game, for its two players, organizers and admins, and the database''s own callers; null for anyone else.';

--
-- FUNCTION: public.games_after_reopen()
--
CREATE FUNCTION public.games_after_reopen() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  update public.result_submissions set superseded_at = now()
   where game_id = new.id and superseded_at is null;
  update public.result_confirmations set superseded_at = now()
   where game_id = new.id and superseded_at is null;
  update public.result_flags set superseded_at = now()
   where game_id = new.id and superseded_at is null;
  return null;
end;
$$;

--
-- FUNCTION: public.games_before_write()
--
CREATE FUNCTION public.games_before_write() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.result_status = 'pending' then
    new.result := null;
    new.result_submitted_at := null;
    new.finalized_at := null;
    new.finalized_by := null;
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

--
-- FUNCTION: public.games_in_a_closed_night_take_corrections_only()
--
CREATE FUNCTION public.games_in_a_closed_night_take_corrections_only() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_was_closed boolean := false;
  v_is_closed boolean := false;
begin
  if current_user not in ('anon', 'authenticated') then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  if tg_op <> 'INSERT' then
    select coalesce(e.status = 'closed', false) into v_was_closed
      from public.rounds r join public.events e on e.id = r.event_id
     where r.id = old.round_id;
  end if;
  if tg_op <> 'DELETE' then
    select coalesce(e.status = 'closed', false) into v_is_closed
      from public.rounds r join public.events e on e.id = r.event_id
     where r.id = new.round_id;
  end if;

  if (v_was_closed or v_is_closed) and not (select public.is_admin()) then
    if tg_op = 'INSERT' then
      raise exception 'This night is closed. Only an admin can add a game to it.' using errcode = '42501';
    elsif tg_op = 'DELETE' then
      raise exception 'This night is closed. Only an admin can remove a game from it.' using errcode = '42501';
    elsif new.round_id <> old.round_id
       or new.board <> old.board
       or new.white_id <> old.white_id
       or new.black_id is distinct from old.black_id
       or new.kind <> old.kind
       or new.section_id is distinct from old.section_id
       or new.result_status <> 'final' then
      raise exception 'This night is closed. A result in it can be corrected, and nothing else about its games.'
        using errcode = '42501',
              hint = 'Only an admin can change more, and then works the night''s table out again.';
    end if;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION games_in_a_closed_night_take_corrections_only()
--
COMMENT ON FUNCTION public.games_in_a_closed_night_take_corrections_only() IS 'Through the API, a game of a closed night takes a corrected result and nothing else, except from an admin.';

--
-- FUNCTION: public.games_not_against_former_players()
--
CREATE FUNCTION public.games_not_against_former_players() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if exists (
    select 1 from public.profiles p
     where p.id in (new.white_id, new.black_id) and p.removed_at is not null
  ) then
    raise exception 'a former player cannot be paired' using errcode = '23514';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION games_not_against_former_players()
--
COMMENT ON FUNCTION public.games_not_against_former_players() IS 'Refuses a new game with a placeholder on either side.';

--
-- FUNCTION: public.games_not_while_banned()
--
CREATE FUNCTION public.games_not_while_banned() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_player uuid;
begin
  foreach v_player in array array_remove(array[new.white_id, new.black_id], null) loop
    if tg_op = 'UPDATE' and v_player in (old.white_id, coalesce(old.black_id, old.white_id)) then
      continue;
    end if;
    perform 1 from public.profiles p where p.id = v_player for key share;
    if public.ban_in_force(v_player) then
      raise exception 'a banned player cannot be paired' using errcode = 'FSB01';
    end if;
  end loop;
  return new;
end;
$$;

--
-- FUNCTION: public.games_paired_on_results_stay()
--
CREATE FUNCTION public.games_paired_on_results_stay() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_later integer;
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  select min(later.number) into v_later
    from public.rounds r
    join public.events e on e.id = r.event_id
    join public.rounds later on later.event_id = r.event_id and later.number > r.number
                            and later.section_id is not distinct from r.section_id
   where r.id = old.round_id
     and e.status <> 'closed';
  if v_later is not null then
    raise exception 'Round % has been paired on this result since, so it can''t go back to no result.', v_later
      using errcode = 'FSR01',
            hint = 'Correct it instead, if it is wrong.';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION games_paired_on_results_stay()
--
COMMENT ON FUNCTION public.games_paired_on_results_stay() IS 'Through the API, a game does not go back to no result once a later round of its night, or on a night in sections of its section, is paired, except on a closed night, which its own guardrail holds.';

--
-- FUNCTION: public.games_reject_a_claim_on_an_organizers_result()
--
CREATE FUNCTION public.games_reject_a_claim_on_an_organizers_result() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if pg_trigger_depth() > 1 or not (select public.is_organizer()) then
    return null;
  end if;
  update public.no_show_claims
     set status = 'rejected', resolved_by = (select auth.uid()), resolved_at = now()
   where game_id = new.id and status = 'pending';
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION games_reject_a_claim_on_an_organizers_result()
--
COMMENT ON FUNCTION public.games_reject_a_claim_on_an_organizers_result() IS 'Rejects a game''s pending no-show claim when an organizer or an admin sets the game''s result as final themselves. Not on a player''s report, an upheld claim''s forfeit, or the service role''s writes.';

--
-- FUNCTION: public.games_replay_ratings()
--
CREATE FUNCTION public.games_replay_ratings() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_players uuid[];
  v_starts timestamptz;
  v_round integer;
  v_board integer;
  v_game uuid;
  v_unplaced boolean;
begin
  -- Every statement of an ordinary night stops here: it touched no game that was already final.
  if not exists (select 1 from old_games o where o.result_status = 'final') then
    return null;
  end if;

  -- A delete has no new_games, so the two are asked inside their own branches: one query with both
  -- would be planned whole, and fail for a delete.
  if tg_op = 'UPDATE' then
    -- The games that call for a replay: final before, counting for ratings before or after, and
    -- changed in anything the replay reads. A game that becomes final is the row trigger's
    -- (count_final_game()). Then everyone who played in them, before or after, and the earliest
    -- place in the order any of them was or is now.
    with changed as (
      select o.id, o.round_id as old_round, o.board as old_board, n.round_id as new_round, n.board as new_board,
             o.white_id as old_white, o.black_id as old_black, n.white_id as new_white, n.black_id as new_black
        from old_games o
        join new_games n on n.id = o.id
       where o.result_status = 'final'
         and (public.game_counts_for_ratings(o) or public.game_counts_for_ratings(n))
         and (public.game_counts_for_ratings(o) <> public.game_counts_for_ratings(n)
              or n.result is distinct from o.result
              or n.white_id <> o.white_id
              or n.black_id is distinct from o.black_id
              or n.kind <> o.kind
              or n.finalized_at is distinct from o.finalized_at
              or n.round_id <> o.round_id
              or n.board <> o.board)
    ),
    places as (
      select c.old_round as round_id, c.old_board as board, c.id from changed c
      union all
      select c.new_round, c.new_board, c.id from changed c
    )
    select (select array_agg(distinct p.id)
              from changed c
              cross join lateral (values (c.old_white), (c.old_black), (c.new_white), (c.new_black)) as p(id)
             where p.id is not null),
           (select bool_or(r.id is null) from places pl left join public.rounds r on r.id = pl.round_id),
           earliest.starts_at, earliest.number, earliest.board, earliest.id
      into v_players, v_unplaced, v_starts, v_round, v_board, v_game
      from (select 1) as one
      left join lateral (
        select e.starts_at, r.number, pl.board, pl.id
          from places pl
          join public.rounds r on r.id = pl.round_id
          join public.events e on e.id = r.event_id
         order by e.starts_at, r.number, pl.board, pl.id
         limit 1
      ) earliest on true;
    if v_players is null then
      return null;
    end if;
    -- A round that is not there cannot happen in an update; if it ever does, replay everything.
    if v_unplaced or v_starts is null then
      perform public.recompute_ratings();
      return null;
    end if;
  else
    select array_agg(distinct p.id) into v_players
      from old_games o
      cross join lateral (values (o.white_id), (o.black_id)) as p(id)
     where public.game_counts_for_ratings(o) and p.id is not null;
    if v_players is null then
      return null;
    end if;

    -- The history is read from here on, so the lock comes first.
    perform pg_advisory_xact_lock(1718838115, 1);

    -- The deleted games' lines are gone with them. In each of their players' histories, in the order
    -- of the games, the first line whose count is not one more than the line before is that player's
    -- next game after one that went. The earliest of those is where the replay starts; if there is
    -- none, nobody played after, and the players are written again from what is left.
    select e.starts_at, r.number, g.board, g.id
      into v_starts, v_round, v_board, v_game
      from (
        select h.game_id, h.games_played_after,
               row_number() over (partition by h.user_id order by h.id) as place
          from public.rating_history h
         where h.user_id = any (v_players)
      ) x
      join public.games g on g.id = x.game_id
      join public.rounds r on r.id = g.round_id
      join public.events e on e.id = r.event_id
     where x.games_played_after <> x.place
     order by e.starts_at, r.number, g.board, g.id
     limit 1;
  end if;

  perform public.replay_ratings(false, v_starts, v_round, v_board, v_game, v_players);
  return null;
end;
$$;

--
-- FUNCTION: public.games_reports_come_from_players()
--
CREATE FUNCTION public.games_reports_come_from_players() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if new.result_status in ('submitted', 'flagged')
     and (tg_op = 'INSERT'
          or new.result_status is distinct from old.result_status
          or new.result is distinct from old.result) then
    raise exception 'A result is reported by one of the players, and disputed by the other.'
      using errcode = '42501',
            hint = 'Set the result as final instead, or send the game back to no result so they report again.';
  end if;

  -- A game sent back to no result has none (games_before_write() clears it), whatever is sent.
  if new.result_status <> 'pending'
     and ((tg_op = 'INSERT' and new.result_submitted_at is not null)
          or (tg_op = 'UPDATE' and new.result_submitted_at is distinct from old.result_submitted_at)) then
    raise exception 'When a result was reported is the database''s to say.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION games_reports_come_from_players()
--
COMMENT ON FUNCTION public.games_reports_come_from_players() IS 'Through the API, a game is reported or disputed only by its players, and result_submitted_at is the database''s.';

--
-- FUNCTION: public.games_retire_dispute_on_change()
--
CREATE FUNCTION public.games_retire_dispute_on_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  update public.result_flags set superseded_at = now()
   where game_id = new.id and superseded_at is null;
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION games_retire_dispute_on_change()
--
COMMENT ON FUNCTION public.games_retire_dispute_on_change() IS 'Retires a game''s live dispute when its result is set as final over another, or made final.';

--
-- FUNCTION: public.games_section_is_the_rounds()
--
CREATE FUNCTION public.games_section_is_the_rounds() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_section uuid;
begin
  select r.section_id into v_section from public.rounds r where r.id = new.round_id;
  if v_section is not null and new.section_id is distinct from v_section then
    raise exception 'A game of a section''s round is in that section.' using errcode = '23514';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION games_section_is_the_rounds()
--
COMMENT ON FUNCTION public.games_section_is_the_rounds() IS 'Keeps each game of a section''s round in that section. A round with no section, a Ladder night''s, leaves its games'' sections alone. Trigger function; not callable through the API.';

--
-- FUNCTION: public.games_sync_ratings()
--
CREATE FUNCTION public.games_sync_ratings() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if tg_op = 'INSERT' then
    if new.result_status = 'final' then
      perform public.count_final_game(new);
    end if;
  elsif tg_op = 'UPDATE' then
    if old.result_status <> 'final' and new.result_status = 'final' then
      perform public.count_final_game(new);
    end if;
  end if;
  return null;
end;
$$;

--
-- FUNCTION: public.games_written_through_the_functions()
--
CREATE FUNCTION public.games_written_through_the_functions() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if current_user in ('anon', 'authenticated')
     and coalesce(current_setting('fscc.through_the_functions', true), '') <> 'on'
     and exists (
       select 1 from public.rounds r join public.events e on e.id = r.event_id
        where r.id in (case when tg_op <> 'INSERT' then old.round_id end, case when tg_op <> 'DELETE' then new.round_id end)
          and e.status <> 'closed'
     ) then
    raise exception 'This is written through the club''s functions, not directly (games).'
      using errcode = '42501',
            hint = 'The app sends it to an edge function, which writes it and pairs the next round when it finishes one.';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION games_written_through_the_functions()
--
COMMENT ON FUNCTION public.games_written_through_the_functions() IS 'Refuses a write to a game of a night that is not closed by a signed-in request that did not come through the edge functions. Trigger function; not callable through the API.';

--
-- FUNCTION: public.handle_new_user()
--
CREATE FUNCTION public.handle_new_user() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
      'Player ' || left(new.id::text, 8)
    )
  )
  on conflict (id) do nothing;

  insert into public.roles (user_id, role)
  values (new.id, 'player')
  on conflict (user_id) do nothing;

  return new;
end;
$$;

--
-- FUNCTION: public.has_visible_text(text)
--
CREATE FUNCTION public.has_visible_text(p_text text) RETURNS boolean
    LANGUAGE sql IMMUTABLE STRICT
    SET search_path TO ''
    AS $$
  select p_text ~ ('[^'
    || '\u0001-\u0020\u007F-\u00A0\u00AD\u034F\u061C\u115F\u1160\u1680\u17B4\u17B5\u180B-\u180F'
    || '\u2000-\u200F\u2028-\u202F\u205F-\u206F\u2800\u3000\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF9-\uFFFB'
    || '\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E007F\U000E0100-\U000E01EF'
    || ']');
$$;

--
-- COMMENT: public.FUNCTION has_visible_text(p_text text)
--
COMMENT ON FUNCTION public.has_visible_text(p_text text) IS 'True when the text has at least one character that draws something: not a space, a control or an invisible format character.';

--
-- FUNCTION: public.here_count(public.events)
--
CREATE FUNCTION public.here_count(night public.events) RETURNS integer
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select count(*)::integer from public.event_checkins c where c.event_id = night.id;
$$;

--
-- COMMENT: public.FUNCTION here_count(night public.events)
--
COMMENT ON FUNCTION public.here_count(night public.events) IS 'Computed field for the organizer''s list of nights: how many are checked in now. A player who left is not. Security invoker.';

--
-- FUNCTION: public.hold_section_round(uuid, integer, boolean)
--
CREATE FUNCTION public.hold_section_round(p_event uuid, p_section integer, p_held boolean) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_found integer;
begin
  if p_section is null or p_section not in (1, 2) or p_held is null then
    raise exception 'name section 1 or 2, and whether to hold it' using errcode = '22023';
  end if;
  update public.events
     set held_sections = case
           when not p_held then array_remove(held_sections, p_section::smallint)
           when p_section = any(held_sections) then held_sections
           else held_sections || p_section::smallint
         end
   where id = p_event and status = 'open' and format = 'swiss' and settings ? 'split_rating';
  get diagnostics v_found = row_count;
  return v_found > 0;
end;
$$;

--
-- COMMENT: public.FUNCTION hold_section_round(p_event uuid, p_section integer, p_held boolean)
--
COMMENT ON FUNCTION public.hold_section_round(p_event uuid, p_section integer, p_held boolean) IS 'An organizer holds a section''s next round on a Swiss night in sections, or lets it go: adds the section to events.held_sections or takes it out. Runs as the caller, so the events policies decide who may; answers false when nothing was changed, for a night that is not an open night in sections or a caller the policies do not let write it.';

--
-- FUNCTION: public.hold_the_ladder(uuid, jsonb)
--
CREATE FUNCTION public.hold_the_ladder(p_season uuid, p_seen jsonb) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform pg_advisory_xact_lock(hashtextextended('ladder ' || p_season::text, 0));
  return (
    select coalesce(jsonb_agg(to_jsonb(p.user_id::text) order by p.rank, p.user_id), '[]'::jsonb)
      from public.ladder_positions p
     where p.season_id = p_season
  ) = coalesce(p_seen, '[]'::jsonb);
end;
$$;

--
-- COMMENT: public.FUNCTION hold_the_ladder(p_season uuid, p_seen jsonb)
--
COMMENT ON FUNCTION public.hold_the_ladder(p_season uuid, p_seen jsonb) IS 'Takes the season''s ladder lock (an advisory lock, after the night and its games, before the ratings lock) and answers whether its ladder_positions, top first, are p_seen. Internal to seat_quads(), unseat_quads() and close_ladder_night().';

--
-- FUNCTION: public.holds_a_space_in_the_grace(uuid, uuid)
--
CREATE FUNCTION public.holds_a_space_in_the_grace(p_event uuid, p_player uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1
      from public.events e
      join public.event_signups s on s.event_id = e.id
     where e.id = p_event
       and e.status = 'open'
       and e.spaces is not null
       and s.user_id = p_player
       and s.place = 'in'
       and now() >= e.starts_at
       and now() < public.spaces_release_at(e.starts_at, e.spaces_grace_minutes)
  );
$$;

--
-- COMMENT: public.FUNCTION holds_a_space_in_the_grace(p_event uuid, p_player uuid)
--
COMMENT ON FUNCTION public.holds_a_space_in_the_grace(p_event uuid, p_player uuid) IS 'Whether a player holds a space on an open night with a limit, from its start until its spaces are released: one who may check themselves in though the check-in window has closed.';

--
-- FUNCTION: public.is_admin()
--
CREATE FUNCTION public.is_admin() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(public.user_role(auth.uid()) = 'admin', false);
$$;

--
-- FUNCTION: public.is_game_participant(uuid)
--
CREATE FUNCTION public.is_game_participant(p_game uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1
      from public.games g
     where g.id = p_game
       and auth.uid() in (g.white_id, g.black_id)
  );
$$;

--
-- FUNCTION: public.is_organizer()
--
CREATE FUNCTION public.is_organizer() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(public.user_role(auth.uid()) in ('organizer', 'admin'), false);
$$;

--
-- COMMENT: public.FUNCTION is_organizer()
--
COMMENT ON FUNCTION public.is_organizer() IS 'True for organizers and admins. Admins can do everything an organizer can.';

--
-- FUNCTION: public.keepalive()
--
CREATE FUNCTION public.keepalive() RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select true;
$$;

--
-- COMMENT: public.FUNCTION keepalive()
--
COMMENT ON FUNCTION public.keepalive() IS 'Returns true. The only thing an anonymous caller can run; the daily keepalive ping uses it.';

--
-- FUNCTION: public.ladder_snapshot(uuid)
--
CREATE FUNCTION public.ladder_snapshot(p_season uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', p.user_id, 'rank', p.rank, 'quad', p.quad, 'missed_weeks', p.missed_weeks,
           'as_of_event_id', p.as_of_event_id)
         order by p.rank, p.user_id), '[]'::jsonb)
    from public.ladder_positions p
   where p.season_id = p_season;
$$;

--
-- COMMENT: public.FUNCTION ladder_snapshot(p_season uuid)
--
COMMENT ON FUNCTION public.ladder_snapshot(p_season uuid) IS 'A season''s ladder_positions as one JSON array, top first, for the audit log. Internal to seat_quads(), unseat_quads() and close_ladder_night().';

--
-- FUNCTION: public.league_slug(text)
--
CREATE FUNCTION public.league_slug(p_name text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select coalesce(
    nullif(btrim(left(btrim(regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9]+', '-', 'g'), '-'), 80), '-'), ''),
    'league'
  )
$$;

--
-- COMMENT: public.FUNCTION league_slug(p_name text)
--
COMMENT ON FUNCTION public.league_slug(p_name text) IS 'The slug a league''s name gives: lower case, words joined by hyphens, "league" when nothing is left. Internal to leagues_take_a_slug_and_a_name().';

--
-- FUNCTION: public.leagues_list_their_maker()
--
CREATE FUNCTION public.leagues_list_their_maker() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.created_by is not null and public.user_role(new.created_by) = 'organizer' then
    insert into public.league_organizers (league_id, user_id, added_by)
    values (new.id, new.created_by, new.created_by)
    on conflict (league_id, user_id) do nothing;
  end if;
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION leagues_list_their_maker()
--
COMMENT ON FUNCTION public.leagues_list_their_maker() IS 'An organizer who makes a league is listed as running it, so nobody makes a league they cannot run. Trigger only.';

--
-- FUNCTION: public.leagues_take_a_slug_and_a_name()
--
CREATE FUNCTION public.leagues_take_a_slug_and_a_name() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_key text := public.name_key(new.name);
  v_base text;
  v_n integer := 1;
  v_taken text;
begin
  if tg_op = 'INSERT' or v_key <> public.name_key(old.name) then
    perform pg_advisory_xact_lock(1818584435, hashtext(v_key));
    select l.name into v_taken from public.leagues l where l.id <> new.id and public.name_key(l.name) = v_key limit 1;
    if found then
      raise exception 'There is already a league called %. Give this one a name of its own.', v_taken
        using errcode = 'FSN01';
    end if;
  end if;

  if tg_op = 'INSERT' and coalesce(new.slug, '') = '' then
    v_base := public.league_slug(new.name);
    new.slug := v_base;
    while exists (select 1 from public.leagues l where l.slug = new.slug) loop
      v_n := v_n + 1;
      new.slug := left(v_base, 76) || '-' || v_n;
    end loop;
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION leagues_take_a_slug_and_a_name()
--
COMMENT ON FUNCTION public.leagues_take_a_slug_and_a_name() IS 'A new league without a slug takes one from its name, numbered when taken; no two leagues share a name, told apart by name_key(). Trigger only; a definer so a slug is never taken twice by a league the caller cannot read.';

--
-- FUNCTION: public.lift_ban_as(uuid, uuid)
--
CREATE FUNCTION public.lift_ban_as(p_actor uuid, p_ban uuid) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_role text := current_setting('role');
  v_claims text := public.speak_for(p_actor);
  v_rows integer;
begin
  perform set_config('role', 'authenticated', true);
  update public.player_bans b set lifted_at = now() where b.id = p_ban;
  get diagnostics v_rows = row_count;
  perform set_config('role', v_role, true);
  perform public.stop_speaking(v_claims);
  return jsonb_build_object('changed', v_rows = 1);
end;
$$;

--
-- COMMENT: public.FUNCTION lift_ban_as(p_actor uuid, p_ban uuid)
--
COMMENT ON FUNCTION public.lift_ban_as(p_actor uuid, p_ban uuid) IS 'For the people function: p_actor lifts a ban. Written as p_actor, so the bans policy (admins only) and triggers decide as they did for the browser: FSB03 a ban lifted or ended already. Answers {changed}: false when the policy gave them no such ban. Service role only.';

--
-- FUNCTION: public.move_up(uuid, uuid)
--
CREATE FUNCTION public.move_up(p_event uuid, p_player uuid) RETURNS TABLE(moved boolean, over_the_limit boolean, waiting_ahead integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := (select auth.uid());
  v_event public.events;
  v_before public.event_signups;
  v_after public.event_signups;
  v_taken integer;
  v_ahead integer;
begin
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

--
-- COMMENT: public.FUNCTION move_up(p_event uuid, p_player uuid)
--
COMMENT ON FUNCTION public.move_up(p_event uuid, p_player uuid) IS 'An organizer gives a waiting player a space now, before the night starts, out of the waitlist''s order and over the limit if need be. Audited.';

--
-- FUNCTION: public.my_ban()
--
CREATE FUNCTION public.my_ban() RETURNS TABLE(starts_at timestamp with time zone, ends_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select b.starts_at, b.ends_at
    from public.player_bans b
   where b.player_id = (select auth.uid())
     and b.lifted_at is null
     and b.starts_at <= now()
     and (b.ends_at is null or b.ends_at > now())
   order by b.starts_at desc
   limit 1;
$$;

--
-- COMMENT: public.FUNCTION my_ban()
--
COMMENT ON FUNCTION public.my_ban() IS 'The caller''s own ban in force: when it began and when it ends, null for until lifted. No row when there is none. Never the reason. It has no player argument, so it answers for the caller alone.';

--
-- FUNCTION: public.my_game_history(uuid, timestamp with time zone, timestamp with time zone, integer, integer)
--
CREATE FUNCTION public.my_game_history(p_season uuid DEFAULT NULL::uuid, p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before timestamp with time zone DEFAULT NULL::timestamp with time zone, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0) RETURNS TABLE(game_id uuid, event_id uuid, event_name text, starts_at timestamp with time zone, season_id uuid, season_name text, round smallint, colour text, opponent_id uuid, opponent_name text, result public.game_result, kind public.game_kind, rating_before integer, rating_after integer, total bigint)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with mine as (
    select g.id, g.board, g.white_id, g.black_id, g.result, g.kind,
           r.number, e.id as event_id, e.name as event_name, e.starts_at, e.season_id
      from public.games g
      join public.rounds r on r.id = g.round_id
      join public.events e on e.id = r.event_id
     where (g.white_id = (select auth.uid()) or g.black_id = (select auth.uid()))
       -- A game is history once its result is final. Until then it is tonight's, on the home screen.
       and g.result_status = 'final'
       and (p_season is null or e.season_id = p_season)
       and (p_from is null or e.starts_at >= p_from)
       and (p_before is null or e.starts_at < p_before)
  ),
  page as (
    select mine.*, count(*) over () as total
      from mine
     -- Newest first, by where the game sits in the club's calendar. The last two only settle the
     -- order of two games a player somehow has in one round, so that it is the same every time.
     order by mine.starts_at desc, mine.event_id desc, mine.number desc, mine.board desc, mine.id desc
     limit least(greatest(coalesce(p_limit, 20), 1), 100)
    offset greatest(coalesce(p_offset, 0), 0)
  )
  select page.id,
         page.event_id,
         page.event_name,
         page.starts_at,
         page.season_id,
         s.name,
         page.number,
         case when page.white_id = (select auth.uid()) then 'white' else 'black' end,
         -- Null for a bye, which has no Black. A removed opponent is their placeholder.
         case when page.white_id = (select auth.uid()) then page.black_id else page.white_id end,
         o.display_name,
         page.result,
         page.kind,
         h.rating_before,
         h.rating_after,
         page.total
    from page
    left join public.seasons s on s.id = page.season_id
    left join public.profiles o
      on o.id = case when page.white_id = (select auth.uid()) then page.black_id else page.white_id end
    left join public.rating_history h on h.game_id = page.id and h.user_id = (select auth.uid())
   order by page.starts_at desc, page.event_id desc, page.number desc, page.board desc, page.id desc;
$$;

--
-- COMMENT: public.FUNCTION my_game_history(p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone, p_limit integer, p_offset integer)
--
COMMENT ON FUNCTION public.my_game_history(p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone, p_limit integer, p_offset integer) IS 'The caller''s own final games, newest first by night, round and board: one page of them, with the night, the season, the opponent, the result and the rating change as rating_history has it now (null when the game moved no rating). p_season, p_from (nights starting at or after) and p_before (nights starting before) narrow it; p_limit is 1 to 100. total is how many games match, on every row. Security invoker: it reads only what the caller may read.';

--
-- FUNCTION: public.my_terms_agreement()
--
CREATE FUNCTION public.my_terms_agreement() RETURNS TABLE(version integer, agreed_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p.terms_version, p.terms_agreed_at
    from public.profiles p
   where p.id = (select auth.uid());
$$;

--
-- COMMENT: public.FUNCTION my_terms_agreement()
--
COMMENT ON FUNCTION public.my_terms_agreement() IS 'The version of the rules and terms the caller agreed to, and when. One row for the signed-in caller, with nulls until they agree; nothing about anyone else.';

--
-- FUNCTION: public.name_key(text)
--
CREATE FUNCTION public.name_key(p_name text) RETURNS text
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    SET search_path TO ''
    AS $$
  select normalize(lower(btrim(regexp_replace(
    regexp_replace(p_name,
      '[\u0001-\u0008\u000E-\u001F\u007F-\u0084\u0086-\u009F\u00AD\u034F\u061C\u17B4\u17B5\u180B-\u180F'
      || '\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFE00-\uFE0F\uFEFF\uFFF9-\uFFFB'
      || '\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E007F\U000E0100-\U000E01EF]',
      '', 'g'),
    '[\u0009-\u000D\u0020\u0085\u00A0\u115F\u1160\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u2800\u3000\u3164\uFFA0]+',
    ' ', 'g'), ' ')), nfc);
$$;

--
-- COMMENT: public.FUNCTION name_key(p_name text)
--
COMMENT ON FUNCTION public.name_key(p_name text) IS 'What a name reads as, for telling two names apart: what draws nothing taken out or made one space, no space at the ends, lower case, composed.';

--
-- FUNCTION: public.new_calendar_token()
--
CREATE FUNCTION public.new_calendar_token() RETURNS text
    LANGUAGE sql
    SET search_path TO ''
    AS $$
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
$$;

--
-- COMMENT: public.FUNCTION new_calendar_token()
--
COMMENT ON FUNCTION public.new_calendar_token() IS 'A new secret for calendar_tokens: 64 hex digits, 244 random bits.';

--
-- FUNCTION: public.newly_ready(jsonb, jsonb)
--
CREATE FUNCTION public.newly_ready(p_before jsonb, p_after jsonb) RETURNS jsonb
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select case when p_after is not null and p_after is distinct from p_before then p_after end $$;

--
-- COMMENT: public.FUNCTION newly_ready(p_before jsonb, p_after jsonb)
--
COMMENT ON FUNCTION public.newly_ready(p_before jsonb, p_after jsonb) IS 'The round ready to pair after a write when it was not before it, or null. Internal.';

--
-- FUNCTION: public.next_round_ready(uuid)
--
CREATE FUNCTION public.next_round_ready(p_event uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce((
    select e.status = 'open'
       and e.format = 'swiss'
       and e.auto_rounds
       and not e.next_round_held
       and latest.number is not null
       and latest.number < coalesce((e.settings ->> 'rounds')::integer, 5)
       and not exists (select 1 from public.rounds r where r.event_id = e.id and r.section_id is not null)
       and not exists (
         select 1
           from public.games g
           join public.rounds r on r.id = g.round_id
          where r.event_id = e.id
            and (g.result_status in ('pending', 'flagged')
                 or exists (select 1 from public.no_show_claims c where c.game_id = g.id and c.status = 'pending'))
       )
      from public.events e
      left join lateral (select max(r.number) as number from public.rounds r where r.event_id = e.id) latest on true
     where e.id = p_event
  ), false);
$$;

--
-- COMMENT: public.FUNCTION next_round_ready(p_event uuid)
--
COMMENT ON FUNCTION public.next_round_ready(p_event uuid) IS 'Whether a night''s next round would be paired by itself now: open, Swiss, starting rounds by itself, not held, a round paired and another planned, every game settled enough to pair on. Never on a night in sections once round 1 is paired: each section is asked with section_round_ready(). Used by round_ready_to_pair().';

--
-- FUNCTION: public.night_columns_in(jsonb)
--
CREATE FUNCTION public.night_columns_in(p_fields jsonb) RETURNS text
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
declare
  v_unknown text;
  v_columns text;
begin
  if jsonb_typeof(p_fields) is distinct from 'object' then
    raise exception 'a night''s fields are an object' using errcode = '22023';
  end if;
  select string_agg(k, ', ' order by k) into v_unknown
    from jsonb_object_keys(p_fields) k where k <> all(public.night_form_columns());
  if v_unknown is not null then
    raise exception 'a night''s form does not write %', v_unknown using errcode = '22023';
  end if;
  select string_agg(format('%I', k), ', ' order by k) into v_columns from jsonb_object_keys(p_fields) k;
  if v_columns is null then
    raise exception 'nothing to write' using errcode = '22023';
  end if;
  return v_columns;
end;
$$;

--
-- COMMENT: public.FUNCTION night_columns_in(p_fields jsonb)
--
COMMENT ON FUNCTION public.night_columns_in(p_fields jsonb) IS 'The quoted column list of a night''s fields, refusing any the form does not write (22023). Internal.';

--
-- FUNCTION: public.night_counts(uuid)
--
CREATE FUNCTION public.night_counts(p_event uuid) RETURNS TABLE(coming integer, here integer, waiting integer)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select (select count(*)::integer from public.event_signups s where s.event_id = e.id and s.place = 'in'),
         (select count(*)::integer from public.event_checkins c where c.event_id = e.id),
         (select count(*)::integer from public.event_signups s where s.event_id = e.id and s.place = 'waiting')
    from public.events e
   where e.id = p_event
     and e.status <> 'draft';
$$;

--
-- COMMENT: public.FUNCTION night_counts(p_event uuid)
--
COMMENT ON FUNCTION public.night_counts(p_event uuid) IS 'How many are coming to a night, checked in and waiting, as numbers, for any signed-in caller: what a new account is shown in place of the names, as the public homepage shows a visitor. Nothing for a draft.';

--
-- FUNCTION: public.night_feedback_due()
--
CREATE FUNCTION public.night_feedback_due() RETURNS TABLE(event_id uuid, name text, starts_at timestamp with time zone)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select e.id, e.name, e.starts_at
    from public.events e
   where e.status = 'closed'
     and exists (
       select 1 from public.event_results r where r.event_id = e.id and r.user_id = (select auth.uid()))
     and not exists (
       select 1 from public.night_feedback_done d where d.event_id = e.id and d.user_id = (select auth.uid()))
     and not exists (
       select 1 from public.events later
        where later.status in ('open', 'closed')
          and later.starts_at > e.starts_at
          and least(later.checkin_opens_at, later.starts_at) <= now())
   order by e.starts_at desc, e.id
   limit 1;
$$;

--
-- COMMENT: public.FUNCTION night_feedback_due()
--
COMMENT ON FUNCTION public.night_feedback_due() IS 'The night to ask the caller how it went, or no row: the latest closed night they played, if they have neither answered nor skipped and no later night''s check-in has opened. A later night whose check-in opens after its start counts from its start.';

--
-- FUNCTION: public.night_feedback_take_turn(uuid)
--
CREATE FUNCTION public.night_feedback_take_turn(p_event uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'sign in to say how a night went' using errcode = '42501';
  end if;
  if not exists (
    select 1
      from public.events e
      join public.event_results r on r.event_id = e.id
     where e.id = p_event and e.status = 'closed' and r.user_id = v_user
  ) then
    raise exception 'only someone who played a night that has closed can say how it went' using errcode = '42501';
  end if;
  if exists (select 1 from public.night_feedback_done d where d.event_id = p_event and d.user_id = v_user) then
    raise exception 'this player has already answered or skipped for this night' using errcode = '23505';
  end if;
  -- Two taps at the same moment both get this far; the primary key refuses the second.
  insert into public.night_feedback_done (event_id, user_id) values (p_event, v_user);
end;
$$;

--
-- COMMENT: public.FUNCTION night_feedback_take_turn(p_event uuid)
--
COMMENT ON FUNCTION public.night_feedback_take_turn(p_event uuid) IS 'Marks the caller as having answered or skipped for a night. Refuses anyone who did not play it, a night that is not closed (42501) and a second turn (23505). Called by answer_night_feedback() and skip_night_feedback() only.';

--
-- FUNCTION: public.night_form_columns()
--
CREATE FUNCTION public.night_form_columns() RETURNS text[]
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select array['name', 'season_id', 'league_id', 'format', 'settings', 'location', 'address', 'starts_at',
               'checkin_opens_at', 'checkin_closes_at', 'time_control_minutes', 'time_control_increment',
               'spaces', 'spaces_grace_minutes', 'auto_rounds', 'status']
$$;

--
-- COMMENT: public.FUNCTION night_form_columns()
--
COMMENT ON FUNCTION public.night_form_columns() IS 'The columns of events that create_night_as() and update_night_as() write. Internal.';

--
-- FUNCTION: public.night_has_a_rated_result(uuid)
--
CREATE FUNCTION public.night_has_a_rated_result(p_event uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1
      from public.games g
      join public.rounds r on r.id = g.round_id
     where r.event_id = p_event
       and public.game_counts_for_ratings(g)
  );
$$;

--
-- COMMENT: public.FUNCTION night_has_a_rated_result(p_event uuid)
--
COMMENT ON FUNCTION public.night_has_a_rated_result(p_event uuid) IS 'True when the night has a final rated game, one recompute_ratings() replays. Internal to the triggers on the start of a rated night.';

--
-- FUNCTION: public.night_matches(uuid, jsonb)
--
CREATE FUNCTION public.night_matches(p_event uuid, p_expected jsonb) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with night as (
    select g.id, g.result::text as result, g.white_id, g.black_id
      from public.games g join public.rounds r on r.id = g.round_id
     where r.event_id = p_event
  ),
  seen as (
    select (e ->> 0)::uuid as id, e ->> 1 as result, e -> 2 is not null as with_players,
           (e ->> 2)::uuid as white_id, (e ->> 3)::uuid as black_id
      from jsonb_array_elements(p_expected) e
  )
  select not exists (
           select 1 from night n
            where not exists (
              select 1 from seen s
               where s.id = n.id and s.result is not distinct from n.result
                 and (not s.with_players
                      or (s.white_id is not distinct from n.white_id and s.black_id is not distinct from n.black_id))))
     and not exists (
           select 1 from seen s
            where not exists (
              select 1 from night n
               where n.id = s.id and n.result is not distinct from s.result
                 and (not s.with_players
                      or (n.white_id is not distinct from s.white_id and n.black_id is not distinct from s.black_id))));
$$;

--
-- COMMENT: public.FUNCTION night_matches(p_event uuid, p_expected jsonb)
--
COMMENT ON FUNCTION public.night_matches(p_event uuid, p_expected jsonb) IS 'True when p_expected is every game of the night and its result, and its players where an entry gives them ([id, result] or [id, result, white, black]). Internal to write_paired_round(), close_night() and rewrite_night_results().';

--
-- FUNCTION: public.night_of_changed_row(text, jsonb)
--
CREATE FUNCTION public.night_of_changed_row(p_table text, p_row jsonb) RETURNS uuid
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  case p_table
    when 'events' then
      return (p_row ->> 'id')::uuid;
    when 'rounds', 'event_checkins', 'event_signups', 'event_declines', 'bye_requests' then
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

--
-- COMMENT: public.FUNCTION night_of_changed_row(p_table text, p_row jsonb)
--
COMMENT ON FUNCTION public.night_of_changed_row(p_table text, p_row jsonb) IS 'The night a changed row of one of the night''s tables belongs to. For nudge_night() alone.';

--
-- FUNCTION: public.night_results(uuid)
--
CREATE FUNCTION public.night_results(p_event uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', r.user_id, 'place', r.place, 'games_played', r.games_played,
           'game_points', r.game_points, 'season_points', r.season_points,
           'wins', r.wins, 'draws', r.draws, 'losses', r.losses, 'byes', r.byes,
           'forfeit_wins', r.forfeit_wins, 'forfeit_losses', r.forfeit_losses)
         order by r.place, r.user_id), '[]'::jsonb)
    from public.event_results r
   where r.event_id = p_event;
$$;

--
-- FUNCTION: public.night_section_of(uuid, uuid)
--
CREATE FUNCTION public.night_section_of(p_event uuid, p_player uuid) RETURNS smallint
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case when e.format = 'swiss' and e.settings ? 'split_rating' then
           coalesce(
             (select s.number
                from public.event_section_members m
                join public.event_sections s on s.id = m.section_id
               where m.event_id = e.id and m.user_id = p_player),
             case when coalesce((select x.rating from public.ratings x where x.user_id = p_player), 400)
                       >= (e.settings ->> 'split_rating')::integer then 1 else 2 end)::smallint
         end
    from public.events e
   where e.id = p_event;
$$;

--
-- COMMENT: public.FUNCTION night_section_of(p_event uuid, p_player uuid)
--
COMMENT ON FUNCTION public.night_section_of(p_event uuid, p_player uuid) IS 'The section of a Swiss night in sections a player is in: the one they were placed in, or for someone not paired yet the one their club rating puts them in now, as write_paired_round() places them. Null on any other night. Internal.';

--
-- FUNCTION: public.night_spaces(uuid)
--
CREATE FUNCTION public.night_spaces(p_event uuid) RETURNS TABLE(spaces integer, taken integer, waiting integer, released boolean, releases_at timestamp with time zone, waitlist uuid[])
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select e.spaces,
         public.spaces_taken(e.id, now() >= public.spaces_release_at(e.starts_at, e.spaces_grace_minutes)),
         (select count(*)::integer from public.event_signups s where s.event_id = e.id and s.place = 'waiting'),
         now() >= public.spaces_release_at(e.starts_at, e.spaces_grace_minutes),
         public.spaces_release_at(e.starts_at, e.spaces_grace_minutes),
         coalesce(
           (select array_agg(case when (select auth.uid()) is null or (select public.sees_members()) or s.user_id = (select auth.uid())
                                  then s.user_id end
                             order by s.created_at, s.user_id)
              from public.event_signups s
             where s.event_id = e.id and s.place = 'waiting'),
           '{}'::uuid[]
         )
    from public.events e
   where e.id = p_event
     -- With nobody signed in it is the service role or the database itself asking: nothing is hidden.
     and ((select auth.uid()) is null or e.status <> 'draft' or (select public.is_organizer()));
$$;

--
-- COMMENT: public.FUNCTION night_spaces(p_event uuid)
--
COMMENT ON FUNCTION public.night_spaces(p_event uuid) IS 'A night''s spaces: the limit, how many hold one, the waitlist in order, and whether they are released. Counted as the database, for a signed-in caller or the service role; a signed-in caller who does not see members gets null in place of each other player waiting, so the line keeps its length and their own place. A draft is for organizers.';

--
-- FUNCTION: public.night_unanswered(uuid)
--
CREATE FUNCTION public.night_unanswered(p_event uuid) RETURNS integer
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.uid()) is null or not public.is_organizer() then
    raise exception 'only an organizer or an admin can see who hasn''t said' using errcode = '42501';
  end if;
  if not exists (select 1 from public.events e where e.id = p_event) then
    raise exception 'no night %', p_event using errcode = 'P0002';
  end if;
  return (
    select count(*)::integer
      from public.profiles p
     where p.confirmed_at is not null
       and p.removed_at is null
       and not public.ban_in_force(p.id)
       and not exists (select 1 from public.event_signups s where s.event_id = p_event and s.user_id = p.id)
       and not exists (select 1 from public.event_checkins c where c.event_id = p_event and c.user_id = p.id)
       and not exists (select 1 from public.event_declines d where d.event_id = p_event and d.user_id = p.id)
  );
end;
$$;

--
-- COMMENT: public.FUNCTION night_unanswered(p_event uuid)
--
COMMENT ON FUNCTION public.night_unanswered(p_event uuid) IS 'How many members have neither said they''re coming to the night, nor checked in, nor said they can''t make it: a saved profile, not removed, not banned. Organizers and admins only (42501 otherwise).';

--
-- FUNCTION: public.no_show_claim_wait()
--
CREATE FUNCTION public.no_show_claim_wait() RETURNS interval
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select interval '5 minutes' $$;

--
-- COMMENT: public.FUNCTION no_show_claim_wait()
--
COMMENT ON FUNCTION public.no_show_claim_wait() IS 'How long after a round is paired a player of one of its games can say their opponent has not come: five minutes, the break the players take after seeing their pairing. Internal; the web app has the same number.';

--
-- FUNCTION: public.no_show_claims_after_write()
--
CREATE FUNCTION public.no_show_claims_after_write() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  g public.games%rowtype;
begin
  -- Held before it is read: a claim against a game an organizer is making
  -- final waits for it, and is then refused as one against a final game; an upheld claim's
  -- forfeit is written over the game as it is by then.
  select * into g from public.games where id = new.game_id for no key update;

  if tg_op = 'INSERT' then
    if g.black_id is null then
      raise exception 'a bye has no opponent to claim against' using errcode = '23514';
    end if;
    if new.absent_user_id not in (g.white_id, g.black_id) then
      raise exception 'the absent player must be in the game' using errcode = '23514';
    end if;
    if g.result_status = 'final' then
      raise exception 'game % is already final', g.id using errcode = '23514';
    end if;
  elsif new.status = 'confirmed' and old.status <> 'confirmed' then
    update public.games
       set result = case when new.absent_user_id = g.black_id then '+/-' else '-/+' end::public.game_result,
           result_status = 'final',
           finalized_by = new.resolved_by,
           finalized_at = new.resolved_at
     where id = new.game_id;
    -- The absent player has left the night: not paired again until checked back in.
    delete from public.event_checkins c
     using public.rounds r
     where r.id = g.round_id and c.event_id = r.event_id and c.user_id = new.absent_user_id;
  end if;
  return null;
end;
$$;

--
-- FUNCTION: public.no_show_claims_before_write()
--
CREATE FUNCTION public.no_show_claims_before_write() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.resolved_by := null;
    new.resolved_at := null;
  elsif new.status <> old.status then
    if old.status <> 'pending' then
      raise exception 'a % claim cannot change', old.status using errcode = '23514';
    end if;
    new.resolved_by := coalesce(new.resolved_by, auth.uid());
    new.resolved_at := coalesce(new.resolved_at, now());
  end if;
  return new;
end;
$$;

--
-- FUNCTION: public.no_show_claims_wait_for_the_round()
--
CREATE FUNCTION public.no_show_claims_wait_for_the_round() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_caller uuid := (select auth.uid());
  v_paired timestamptz;
begin
  if v_caller is null then
    return new;
  end if;
  select r.created_at into v_paired
    from public.games g
    join public.rounds r on r.id = g.round_id
   where g.id = new.game_id and v_caller in (g.white_id, g.black_id);
  if found and now() < v_paired + public.no_show_claim_wait() then
    raise exception 'A no-show claim opens % minutes after the round is paired.',
      extract(epoch from public.no_show_claim_wait())::integer / 60
      using errcode = 'FSR02',
            detail = to_char((v_paired + public.no_show_claim_wait()) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            hint = 'Give them until then: they may be on a break.';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION no_show_claims_wait_for_the_round()
--
COMMENT ON FUNCTION public.no_show_claims_wait_for_the_round() IS 'Refuses a no-show claim by a player of the game before five minutes have passed since its round was paired (FSR02); the detail is when it opens. A claim by staff about a game they are not in, and one written with nobody signed in, are not limited. Trigger function; not callable through the API.';

--
-- FUNCTION: public.nudge_night()
--
CREATE FUNCTION public.nudge_night() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_row jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  v_night uuid := public.night_of_changed_row(tg_table_name, v_row);
  v_sent text := coalesce(current_setting('fscc.nudged_nights', true), '');
begin
  if v_night is null or position(v_night::text in v_sent) > 0 then
    return null;
  end if;
  -- Remembered for the rest of this transaction only.
  perform set_config('fscc.nudged_nights', v_sent || v_night::text || ' ', true);
  perform realtime.send('{}'::jsonb, 'changed', 'night:' || v_night::text, true);
  return null;
end $$;

--
-- COMMENT: public.FUNCTION nudge_night()
--
COMMENT ON FUNCTION public.nudge_night() IS 'Sends an empty ''changed'' broadcast on the private topic night:<event id>, once per night per transaction. The screens read the night again; no row data is sent.';

--
-- FUNCTION: public.outside_rating(uuid)
--
CREATE FUNCTION public.outside_rating(p_player uuid) RETURNS TABLE(rating integer, source public.rating_source)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p.external_rating, p.external_rating_source
    from public.profiles p
   where p.id = p_player
     and p.external_rating is not null
     and (p.id = (select auth.uid())
          or ((select public.sees_members()) and (public.is_organizer() or not p.rating_hidden)));
$$;

--
-- COMMENT: public.FUNCTION outside_rating(p_player uuid)
--
COMMENT ON FUNCTION public.outside_rating(p_player uuid) IS 'A player''s outside rating and its source, for the player, organizers, admins, and anyone when the player has not hidden their rating. profiles.external_rating itself is not readable through the API.';

--
-- FUNCTION: public.pair_and_close_casual_nights()
--
CREATE FUNCTION public.pair_and_close_casual_nights() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_night record;
  v_count integer := 0;
begin
  -- Casual nights at their start time with no round yet, and two or more checked in.
  for v_night in
    select e.id
      from public.events e
     where e.format = 'casual' and e.status = 'open' and e.starts_at <= now()
       and not exists (select 1 from public.rounds r where r.event_id = e.id)
       and (select count(*) from public.event_checkins c where c.event_id = e.id and not public.ban_in_force(c.user_id)) >= 2
  loop
    begin
      perform public.pair_casual_night(v_night.id);
      v_count := v_count + 1;
    exception when others then
      raise notice 'pair_and_close_casual_nights: casual night % was not paired: %', v_night.id, sqlerrm;
    end;
  end loop;

  -- Casual nights four hours after their start.
  for v_night in
    select e.id from public.events e
     where e.format = 'casual' and e.status = 'open' and e.starts_at + interval '4 hours' <= now()
  loop
    begin
      perform public.close_casual_night(v_night.id);
      v_count := v_count + 1;
    exception when others then
      raise notice 'pair_and_close_casual_nights: casual night % was not closed: %', v_night.id, sqlerrm;
    end;
  end loop;
  return v_count;
end;
$$;

--
-- COMMENT: public.FUNCTION pair_and_close_casual_nights()
--
COMMENT ON FUNCTION public.pair_and_close_casual_nights() IS 'The casual-nights job, every minute: pairs each casual night at its start time and closes each four hours after. All in SQL, with no function to call and no secret. Answers how many nights it acted on.';

--
-- FUNCTION: public.pair_casual_night(uuid)
--
CREATE FUNCTION public.pair_casual_night(p_event uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

--
-- COMMENT: public.FUNCTION pair_casual_night(p_event uuid)
--
COMMENT ON FUNCTION public.pair_casual_night(p_event uuid) IS 'Pairs an open casual night''s one round: everyone checked in, by club rating as neighbours, the lower rated White, the last to check in waiting when odd. For an organizer or admin through pair_casual_night_as(), or the schedule; not callable from the browser. {paired: false} when it has its round already. FSK01 not an open casual night; FSK02 fewer than two.';

--
-- FUNCTION: public.pair_casual_night_as(uuid, uuid)
--
CREATE FUNCTION public.pair_casual_night_as(p_actor uuid, p_event uuid) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_claims text := public.speak_for(p_actor);
  v_answer jsonb;
begin
  v_answer := public.pair_casual_night(p_event);
  perform public.stop_speaking(v_claims);
  return v_answer;
end;
$$;

--
-- COMMENT: public.FUNCTION pair_casual_night_as(p_actor uuid, p_event uuid)
--
COMMENT ON FUNCTION public.pair_casual_night_as(p_actor uuid, p_event uuid) IS 'For the casual-night function: p_actor pairs a casual night''s one round. Written as them, so pair_casual_night() checks they run the night as it did for the browser. Service role only.';

--
-- FUNCTION: public.played_count(public.events)
--
CREATE FUNCTION public.played_count(night public.events) RETURNS integer
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select count(*)::integer from public.event_results r where r.event_id = night.id;
$$;

--
-- COMMENT: public.FUNCTION played_count(night public.events)
--
COMMENT ON FUNCTION public.played_count(night public.events) IS 'Computed field for the organizer''s list of nights: how many are in the closed night''s final table. Security invoker.';

--
-- FUNCTION: public.played_tonight(uuid, uuid)
--
CREATE FUNCTION public.played_tonight(p_event uuid, p_player uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1
      from public.games g
      join public.rounds r on r.id = g.round_id
     where r.event_id = p_event
       and p_player in (g.white_id, g.black_id)
  );
$$;

--
-- COMMENT: public.FUNCTION played_tonight(p_event uuid, p_player uuid)
--
COMMENT ON FUNCTION public.played_tonight(p_event uuid, p_player uuid) IS 'Whether a player has been on a board of the night, a bye included: one who left and may come back by themselves.';

--
-- FUNCTION: public.player_bans_before_insert()
--
CREATE FUNCTION public.player_bans_before_insert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_actor uuid := coalesce((select auth.uid()), new.banned_by);
  v_removed_at timestamptz;
  v_role public.app_role;
begin
  -- Through the API the admin is whoever is signed in, and banned_by may only name them. In the
  -- SQL editor there is nobody signed in, and banned_by names the admin the ban is for.
  if (select auth.uid()) is not null and new.banned_by is not null and new.banned_by <> (select auth.uid()) then
    raise exception 'banned_by must be the caller' using errcode = '42501';
  end if;
  if public.user_role(v_actor) is distinct from 'admin' then
    raise exception 'only an admin can ban a player' using errcode = '42501';
  end if;

  -- The nights before the player: pairing, closing and a bye lock the night and
  -- then reach its players, so a ban that held the player and then waited for the night could meet
  -- one of them in a circle. Key share, the weakest lock, so a check-in still waits at the profile.
  perform 1
     from public.events e
    where e.status in ('draft', 'open')
      and (exists (select 1 from public.event_signups s where s.event_id = e.id and s.user_id = new.player_id)
           or exists (select 1 from public.event_checkins c where c.event_id = e.id and c.user_id = new.player_id))
    order by e.id
      for key share of e;

  -- Held until this transaction ends, so a check-in for the player waits for the ban (above).
  select p.removed_at into v_removed_at from public.profiles p where p.id = new.player_id for update;
  if not found then
    raise exception 'no player %', new.player_id using errcode = 'P0002';
  end if;

  -- A sign-up or a check-in that landed between the two is on a night not held yet. Nothing more can
  -- land now. Take that night without waiting: waiting for it here, holding the player, is the circle.
  begin
    perform 1
       from public.events e
      where e.status in ('draft', 'open')
        and (exists (select 1 from public.event_signups s where s.event_id = e.id and s.user_id = new.player_id)
             or exists (select 1 from public.event_checkins c where c.event_id = e.id and c.user_id = new.player_id))
      order by e.id
        for key share of e nowait;
  exception when lock_not_available then
    raise exception 'one of the player''s nights was being paired or closed at that moment; try the ban again'
      using errcode = '40001';
  end;

  if new.player_id = v_actor then
    raise exception 'you cannot ban yourself' using errcode = 'FSB02';
  end if;
  if v_removed_at is not null then
    raise exception 'a former player cannot be banned' using errcode = 'FSB02';
  end if;
  v_role := public.user_role(new.player_id);
  if v_role = 'admin' then
    raise exception 'an admin cannot be banned; make them a player first' using errcode = 'FSB02';
  end if;
  if v_role = 'organizer' then
    raise exception 'an organizer cannot be banned; make them a player first' using errcode = 'FSB02';
  end if;
  if public.ban_in_force(new.player_id) then
    raise exception 'the player is banned already; lift that ban to set another' using errcode = 'FSB03';
  end if;

  new.reason := btrim(coalesce(new.reason, ''));
  if char_length(new.reason) = 0 then
    raise exception 'a ban needs a reason' using errcode = '22023';
  end if;
  if char_length(new.reason) > 300 then
    raise exception 'a reason is 300 characters at most' using errcode = '22023';
  end if;
  new.rule := nullif(btrim(coalesce(new.rule, '')), '');
  if new.rule is not null and (new.rule !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(new.rule) > 60) then
    raise exception 'a rule is named by its anchor id on /rules, such as no-outside-help' using errcode = '22023';
  end if;
  new.starts_at := now();
  if new.ends_at is not null and new.ends_at <= new.starts_at then
    raise exception 'a ban ends after it starts' using errcode = '22023';
  end if;
  new.banned_by := v_actor;
  new.lifted_at := null;
  new.lifted_by := null;
  return new;
end;
$_$;

--
-- FUNCTION: public.player_bans_before_update()
--
CREATE FUNCTION public.player_bans_before_update() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid;
begin
  if row(new.id, new.player_id, new.reason, new.rule, new.starts_at, new.ends_at)
     is distinct from row(old.id, old.player_id, old.reason, old.rule, old.starts_at, old.ends_at) then
    raise exception 'a ban can only be lifted' using errcode = 'FSB03';
  end if;

  -- An account that went, taking its name off the ban.
  if new.lifted_at is not distinct from old.lifted_at
     and (new.banned_by is not distinct from old.banned_by or new.banned_by is null)
     and (new.lifted_by is not distinct from old.lifted_by or new.lifted_by is null)
     and row(new.banned_by, new.lifted_by) is distinct from row(old.banned_by, old.lifted_by) then
    return new;
  end if;

  if old.lifted_at is not null then
    raise exception 'this ban was lifted already' using errcode = 'FSB03';
  end if;
  if new.lifted_at is null then
    raise exception 'a ban can only be lifted' using errcode = 'FSB03';
  end if;
  if old.ends_at is not null and old.ends_at <= now() then
    raise exception 'this ban has ended already' using errcode = 'FSB03';
  end if;
  if new.banned_by is distinct from old.banned_by then
    raise exception 'a ban can only be lifted' using errcode = 'FSB03';
  end if;

  if (select auth.uid()) is not null and new.lifted_by is not null and new.lifted_by <> (select auth.uid()) then
    raise exception 'lifted_by must be the caller' using errcode = '42501';
  end if;
  v_actor := coalesce((select auth.uid()), new.lifted_by);
  if public.user_role(v_actor) is distinct from 'admin' then
    raise exception 'only an admin can lift a ban' using errcode = '42501';
  end if;
  new.lifted_at := now();
  new.lifted_by := v_actor;
  return new;
end;
$$;

--
-- FUNCTION: public.player_bans_clear_what_is_to_come()
--
CREATE FUNCTION public.player_bans_clear_what_is_to_come() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_was text := coalesce(current_setting('fscc.clearing_for_a_ban', true), '');  -- Unaudited
begin
  -- Every row this deletes, before the first delete moves a waitlist on. A player
  -- taking their own sign-up or check-in back holds its row and then the night; the ban holds the
  -- night's stronger lock only once it holds these, so it waits for that player without holding it.
  perform 1
     from public.event_signups s
     join public.events e on e.id = s.event_id
    where s.user_id = new.player_id and e.status in ('draft', 'open')
    order by s.event_id
      for update of s;
  perform 1
     from public.event_checkins c
     join public.events e on e.id = c.event_id
    where c.user_id = new.player_id and e.status in ('draft', 'open')
    order by c.event_id
      for update of c;

  -- Unaudited: nothing these deletes change is written to the audit log, which
  -- would name the admin who set the ban to organizers and to the player.
  perform set_config('fscc.clearing_for_a_ban', 'on', true);

  delete from public.bye_requests q
   using public.events e
   where q.user_id = new.player_id and e.id = q.event_id and e.status in ('draft', 'open')
     and q.round > public.rounds_paired_for(q.event_id, q.user_id);
  delete from public.event_signups s
   using public.events e
   where s.user_id = new.player_id and e.id = s.event_id and e.status in ('draft', 'open');
  delete from public.event_checkins c
   using public.events e
   where c.user_id = new.player_id and e.id = c.event_id and e.status in ('draft', 'open');
  delete from public.event_section_members m
   using public.events e
   where m.user_id = new.player_id and e.id = m.event_id and e.status in ('draft', 'open');

  perform set_config('fscc.clearing_for_a_ban', v_was, true);  -- Unaudited
  return null;
end;
$$;

--
-- FUNCTION: public.player_concerns_before_insert()
--
CREATE FUNCTION public.player_concerns_before_insert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := coalesce((select auth.uid()), new.raised_by);
  v_removed_at timestamptz;
begin
  if (select auth.uid()) is not null and new.raised_by is not null and new.raised_by <> (select auth.uid()) then
    raise exception 'raised_by must be the caller' using errcode = '42501';
  end if;
  if public.user_role(v_actor) is distinct from 'organizer' and public.user_role(v_actor) is distinct from 'admin' then
    raise exception 'only an organizer or an admin can flag a concern' using errcode = '42501';
  end if;
  select p.removed_at into v_removed_at from public.profiles p where p.id = new.player_id;
  if not found then
    raise exception 'no player %', new.player_id using errcode = 'P0002';
  end if;
  if v_removed_at is not null then
    raise exception 'a former player cannot be flagged' using errcode = '22023';
  end if;
  new.note := btrim(coalesce(new.note, ''));
  if char_length(new.note) = 0 then
    raise exception 'a concern needs a note' using errcode = '22023';
  end if;
  if char_length(new.note) > 500 then
    raise exception 'a note is 500 characters at most' using errcode = '22023';
  end if;
  new.raised_by := v_actor;
  new.raised_at := now();
  return new;
end;
$$;

--
-- FUNCTION: public.player_game_history(uuid, uuid, timestamp with time zone, timestamp with time zone, integer, integer)
--
CREATE FUNCTION public.player_game_history(p_player uuid, p_season uuid DEFAULT NULL::uuid, p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before timestamp with time zone DEFAULT NULL::timestamp with time zone, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0) RETURNS TABLE(game_id uuid, event_id uuid, event_name text, starts_at timestamp with time zone, season_id uuid, season_name text, round smallint, colour text, opponent_id uuid, opponent_name text, result public.game_result, kind public.game_kind, rating_before integer, rating_after integer, opponent_rating_before integer, night_place smallint, night_points numeric, total bigint)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with theirs as (
    select g.id, g.board, g.white_id, g.black_id, g.result, g.kind,
           r.number, e.id as event_id, e.name as event_name, e.starts_at, e.season_id
      from public.games g
      join public.rounds r on r.id = g.round_id
      join public.events e on e.id = r.event_id
     where (g.white_id = p_player or g.black_id = p_player)
       -- A game is history once its result is final. Until then it is tonight's, on the home screen.
       and g.result_status = 'final'
       and (p_season is null or e.season_id = p_season)
       and (p_from is null or e.starts_at >= p_from)
       and (p_before is null or e.starts_at < p_before)
  ),
  page as (
    select theirs.*,
           case when theirs.white_id = p_player then theirs.black_id else theirs.white_id end as opponent,
           count(*) over () as total
      from theirs
     -- Newest first, by where the game sits in the club's calendar, as my_game_history() orders.
     order by theirs.starts_at desc, theirs.event_id desc, theirs.number desc, theirs.board desc, theirs.id desc
     limit least(greatest(coalesce(p_limit, 50), 1), 100)
    offset greatest(coalesce(p_offset, 0), 0)
  )
  select page.id,
         page.event_id,
         page.event_name,
         page.starts_at,
         page.season_id,
         s.name,
         page.number,
         case when page.white_id = p_player then 'white' else 'black' end,
         -- Null for a bye, which has no Black. A removed opponent is their placeholder.
         page.opponent,
         o.display_name,
         page.result,
         page.kind,
         h.rating_before,
         h.rating_after,
         -- Never beside a name when the opponent hid it, for anyone.
         case when o.rating_hidden then null else oh.rating_before end,
         er.place,
         er.game_points,
         page.total
    from page
    left join public.seasons s on s.id = page.season_id
    left join public.profiles o on o.id = page.opponent
    left join public.rating_history h on h.game_id = page.id and h.user_id = p_player
    left join public.rating_history oh on oh.game_id = page.id and oh.user_id = page.opponent
    left join public.event_results er on er.event_id = page.event_id and er.user_id = p_player
   order by page.starts_at desc, page.event_id desc, page.number desc, page.board desc, page.id desc;
$$;

--
-- COMMENT: public.FUNCTION player_game_history(p_player uuid, p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone, p_limit integer, p_offset integer)
--
COMMENT ON FUNCTION public.player_game_history(p_player uuid, p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone, p_limit integer, p_offset integer) IS 'A player''s final games, newest first by night, round and board: one page of them, for the player card. As my_game_history(), for any player, with the opponent''s rating before the game (null when the opponent hid theirs) and the player''s place and points that night. p_limit is 1 to 100, 50 by default. total is how many games match, on every row. Security invoker: it reads only what the caller may read, so a hidden rating''s numbers are null for another member.';

--
-- FUNCTION: public.post_club_note(text)
--
CREATE FUNCTION public.post_club_note(p_body text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_body text := btrim(replace(coalesce(p_body, ''), E'\r\n', E'\n'), E' \t\n\r');
  v_note uuid;
begin
  if not public.is_organizer() then
    raise exception 'only an organizer or an admin can post a note' using errcode = '42501';
  end if;
  if v_body = '' or char_length(v_body) > 500 then
    raise exception 'a note is 1 to 500 characters' using errcode = '22023';
  end if;
  lock table public.club_notes in share row exclusive mode;
  update public.club_notes set taken_down_at = now() where taken_down_at is null;
  insert into public.club_notes (body, created_by) values (v_body, (select auth.uid())) returning id into v_note;
  return v_note;
end;
$$;

--
-- COMMENT: public.FUNCTION post_club_note(p_body text)
--
COMMENT ON FUNCTION public.post_club_note(p_body text) IS 'An organizer or an admin posts the note every player sees on the home screen. The note before it, if any, is taken down in the same step. 1 to 500 characters of plain text (22023 otherwise). Returns the new note''s id.';

--
-- FUNCTION: public.profiles_have_calendar_tokens()
--
CREATE FUNCTION public.profiles_have_calendar_tokens() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.removed_at is null then
    insert into public.calendar_tokens (user_id) values (new.id) on conflict (user_id) do nothing;
  end if;
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION profiles_have_calendar_tokens()
--
COMMENT ON FUNCTION public.profiles_have_calendar_tokens() IS 'Gives a new member their calendar_tokens row. Triggers only.';

--
-- FUNCTION: public.profiles_keep_calendar_emails()
--
CREATE FUNCTION public.profiles_keep_calendar_emails() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is null or caller = new.id then
    return new;
  end if;
  if new.calendar_emails is distinct from old.calendar_emails then
    raise exception 'only the player can turn their calendar emails on or off' using errcode = '42501';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION profiles_keep_calendar_emails()
--
COMMENT ON FUNCTION public.profiles_keep_calendar_emails() IS 'Refuses a change to profiles.calendar_emails by anyone signed in but the player themselves. The unsubscribe link changes it as the service role.';

--
-- FUNCTION: public.profiles_keep_end_of_night_card()
--
CREATE FUNCTION public.profiles_keep_end_of_night_card() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is null or caller = new.id then
    return new;
  end if;
  if new.end_of_night_card is distinct from old.end_of_night_card then
    raise exception 'only the player can turn their end-of-night card on or off' using errcode = '42501';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION profiles_keep_end_of_night_card()
--
COMMENT ON FUNCTION public.profiles_keep_end_of_night_card() IS 'Refuses a change to profiles.end_of_night_card by anyone signed in but the player themselves.';

--
-- FUNCTION: public.profiles_keep_outside_rating()
--
CREATE FUNCTION public.profiles_keep_outside_rating() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is null or public.is_organizer() then
    return new;
  end if;
  if (new.external_rating is distinct from old.external_rating
      or new.external_rating_source is distinct from old.external_rating_source)
     and exists (select 1 from public.ratings r where r.user_id = new.id and r.games_played > 0) then
    raise exception 'the outside rating is fixed after the first rated game; an organizer can correct it'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION profiles_keep_outside_rating()
--
COMMENT ON FUNCTION public.profiles_keep_outside_rating() IS 'Refuses a player''s own change to profiles.external_rating or external_rating_source once they have a rated game. Organizers, admins, the service role and the database owner may still change it.';

--
-- FUNCTION: public.profiles_keep_placeholders()
--
CREATE FUNCTION public.profiles_keep_placeholders() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.removed_at := null;
  elsif old.removed_at is not null then
    raise exception 'a former player''s profile cannot be changed' using errcode = '42501';
  else
    new.removed_at := null;
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION profiles_keep_placeholders()
--
COMMENT ON FUNCTION public.profiles_keep_placeholders() IS 'No client sets profiles.removed_at or edits a placeholder. The owner and the service role may.';

--
-- FUNCTION: public.profiles_keep_rating_hidden()
--
CREATE FUNCTION public.profiles_keep_rating_hidden() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is null or caller = new.id then
    return new;
  end if;
  if new.rating_hidden is distinct from old.rating_hidden then
    raise exception 'only the player can hide or show their own rating' using errcode = '42501';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION profiles_keep_rating_hidden()
--
COMMENT ON FUNCTION public.profiles_keep_rating_hidden() IS 'Refuses a change to profiles.rating_hidden by anyone signed in but the player themselves.';

--
-- FUNCTION: public.profiles_keep_terms_agreement()
--
CREATE FUNCTION public.profiles_keep_terms_agreement() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  caller uuid := (select auth.uid());
  asked integer := public.terms_version();
begin
  if caller is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.terms_version := null;
    new.terms_agreed_at := null;
    return new;
  end if;

  if caller <> new.id then
    if new.terms_version is distinct from old.terms_version or new.terms_agreed_at is distinct from old.terms_agreed_at then
      raise exception 'only the player can agree to the rules and terms' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.terms_version is distinct from old.terms_version then
    if new.terms_version is distinct from asked then
      raise exception 'the rules and terms to agree to are version %', asked using errcode = 'FST01';
    end if;
    new.terms_agreed_at := now();
  else
    new.terms_agreed_at := old.terms_agreed_at;
  end if;

  -- The save that will stamp confirmed_at (profiles_stamp_confirmed) is the player's first.
  if old.confirmed_at is null and new.terms_version is distinct from asked then
    raise exception 'a first save of the profile agrees to the rules and terms, version %', asked using errcode = 'FST01';
  end if;

  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION profiles_keep_terms_agreement()
--
COMMENT ON FUNCTION public.profiles_keep_terms_agreement() IS 'Keeps profiles.terms_version and terms_agreed_at honest: only the player agrees, only to terms_version(), at the database''s time, never taken back; a player''s own first save of their profile must agree (FST01).';

--
-- FUNCTION: public.profiles_name_is_kept_tidy()
--
CREATE FUNCTION public.profiles_name_is_kept_tidy() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  new.display_name := btrim(regexp_replace(new.display_name,
    '[\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+', ' ', 'g'), ' ');
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION profiles_name_is_kept_tidy()
--
COMMENT ON FUNCTION public.profiles_name_is_kept_tidy() IS 'Saves a name with each run of white space one space and none at either end.';

--
-- FUNCTION: public.profiles_need_an_account()
--
CREATE FUNCTION public.profiles_need_an_account() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.removed_at is null and not exists (select 1 from auth.users u where u.id = new.id) then
    raise exception 'profile % has no account', new.id using errcode = '23503';
  end if;
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION profiles_need_an_account()
--
COMMENT ON FUNCTION public.profiles_need_an_account() IS 'Every profile is an account, or a placeholder for one that was removed. Takes the place of the reference to auth.users.';

--
-- FUNCTION: public.profiles_new_name_fits()
--
CREATE FUNCTION public.profiles_new_name_fits() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_name text := coalesce(btrim(new.display_name), '');
  v_word text;
  v_cut text := '';
  v_shown integer;
begin
  if char_length(v_name) > 40 then
    foreach v_word in array regexp_split_to_array(
      v_name, '[\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+'
    ) loop
      continue when v_word = '';
      exit when char_length(v_cut) + case when v_cut = '' then 0 else 1 end + char_length(v_word) > 40;
      v_cut := case when v_cut = '' then v_word else v_cut || ' ' || v_word end;
    end loop;
  else
    v_cut := v_name;
  end if;

  select count(*) into v_shown
    from regexp_split_to_table(v_cut, '') as c(ch)
   where public.has_visible_text(c.ch);

  if v_shown < 2 then
    new.display_name := 'Player ' || left(new.id::text, 8);
  elsif v_cut <> v_name then
    new.display_name := v_cut;
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION profiles_new_name_fits()
--
COMMENT ON FUNCTION public.profiles_new_name_fits() IS 'Gives a new profile whose name the profile form would refuse (over 40 characters, or fewer than two that show) its first words that fit, or else the made-up name, so a sign-in never fails on its name.';

--
-- FUNCTION: public.profiles_new_name_shows_something()
--
CREATE FUNCTION public.profiles_new_name_shows_something() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if not coalesce(public.has_visible_text(new.display_name), false) then
    new.display_name := 'Player ' || left(new.id::text, 8);
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION profiles_new_name_shows_something()
--
COMMENT ON FUNCTION public.profiles_new_name_shows_something() IS 'Gives a new profile whose name shows nothing the made-up name, so a sign-in never fails on it.';

--
-- FUNCTION: public.profiles_one_member_to_a_name()
--
CREATE FUNCTION public.profiles_one_member_to_a_name() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_caller uuid := (select auth.uid());
begin
  if new.removed_at is not null then
    return null;
  end if;
  if new.confirmed_at is null then
    -- Not a member yet: only a new name someone else gives it is asked about.
    if not (tg_op = 'UPDATE'
            and v_caller is not null
            and v_caller <> new.id
            and public.name_key(new.display_name) <> public.name_key(old.display_name)) then
      return null;
    end if;
  elsif tg_op = 'UPDATE'
     and public.name_key(new.display_name) = public.name_key(old.display_name)
     and old.confirmed_at is not null
     and old.removed_at is null then
    return null;
  end if;

  perform pg_advisory_xact_lock(1718838116, hashtext(public.name_key(new.display_name)));
  if exists (
    select 1
      from public.profiles p
     where p.id <> new.id
       and p.confirmed_at is not null
       and p.removed_at is null
       and public.name_key(p.display_name) = public.name_key(new.display_name)
  ) then
    raise exception 'Someone else here already goes by that name.'
      using errcode = '23505',
            hint = 'Add a last initial, so the pairings can tell you apart.';
  end if;
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION profiles_one_member_to_a_name()
--
COMMENT ON FUNCTION public.profiles_one_member_to_a_name() IS 'Refuses a name another member (a saved, not removed profile) already goes by, told apart by name_key(): whatever the capitals, the spaces and the characters that draw nothing; for a member and for a name someone else gives a profile not saved yet.';

--
-- FUNCTION: public.profiles_stamp_confirmed()
--
CREATE FUNCTION public.profiles_stamp_confirmed() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.confirmed_at := null;
  elsif old.confirmed_at is not null then
    new.confirmed_at := old.confirmed_at;
  elsif caller = new.id then
    new.confirmed_at := now();
  else
    new.confirmed_at := null;
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION profiles_stamp_confirmed()
--
COMMENT ON FUNCTION public.profiles_stamp_confirmed() IS 'Keeps profiles.confirmed_at honest: stamped by the player''s own first save, never set or cleared by a client.';

--
-- FUNCTION: public.profiles_sync_rating()
--
CREATE FUNCTION public.profiles_sync_rating() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if tg_op = 'INSERT' then
    insert into public.ratings (user_id, rating, initial_rating, initial_deviation)
    values (new.id, public.rules_initial_rating(new), public.rules_initial_rating(new), public.rules_initial_deviation(new))
    on conflict (user_id) do nothing;
  elsif new.external_rating is distinct from old.external_rating then
    update public.ratings
       set initial_rating = public.rules_initial_rating(new),
           rating = public.rules_initial_rating(new),
           rating_exact = public.rules_initial_rating(new),
           initial_deviation = public.rules_initial_deviation(new),
           deviation = public.rules_initial_deviation(new),
           updated_at = now()
     where user_id = new.id and established_at is null;
  end if;
  return null;
end;
$$;

--
-- FUNCTION: public.profiles_times_are_the_databases()
--
CREATE FUNCTION public.profiles_times_are_the_databases() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := now();
  else
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION profiles_times_are_the_databases()
--
COMMENT ON FUNCTION public.profiles_times_are_the_databases() IS 'Through the API, profiles.created_at is the time of the insert and never changes.';

--
-- FUNCTION: public.raise_concern_as(uuid, uuid, text)
--
CREATE FUNCTION public.raise_concern_as(p_actor uuid, p_player uuid, p_note text) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_role text := current_setting('role');
  v_claims text := public.speak_for(p_actor);
begin
  perform set_config('role', 'authenticated', true);
  insert into public.player_concerns (player_id, note) values (p_player, p_note);
  perform set_config('role', v_role, true);
  perform public.stop_speaking(v_claims);
  return jsonb_build_object('changed', true);
end;
$$;

--
-- COMMENT: public.FUNCTION raise_concern_as(p_actor uuid, p_player uuid, p_note text)
--
COMMENT ON FUNCTION public.raise_concern_as(p_actor uuid, p_player uuid, p_note text) IS 'For the people function: p_actor raises a concern about p_player. Written as p_actor, so the concerns policy (organizers and admins) and triggers decide as they did for the browser. Answers {changed: true}. Service role only.';

--
-- FUNCTION: public.rated_games_in_order()
--
CREATE FUNCTION public.rated_games_in_order() RETURNS SETOF public.games
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select g.*
    from public.games g
    join public.rounds r on r.id = g.round_id
    join public.events e on e.id = r.event_id
   where g.result_status = 'final'
     and g.rated
     and g.black_id is not null
     and g.result in ('1-0', '0-1', '1/2-1/2')
   order by e.starts_at, r.number, g.board, g.id;
$$;

--
-- FUNCTION: public.rating_is_hidden(uuid)
--
CREATE FUNCTION public.rating_is_hidden(p_player uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce((select p.rating_hidden from public.profiles p where p.id = p_player), false);
$$;

--
-- COMMENT: public.FUNCTION rating_is_hidden(p_player uuid)
--
COMMENT ON FUNCTION public.rating_is_hidden(p_player uuid) IS 'True when the player has hidden their rating from other players. Used by the ratings and rating_history policies.';

--
-- FUNCTION: public.rating_is_provisional(uuid)
--
CREATE FUNCTION public.rating_is_provisional(p_player uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select r.deviation > 110
    from public.ratings r
   where r.user_id = p_player
     and (p_player = (select auth.uid())
          or ((select public.sees_members()) and ((select public.is_organizer()) or not public.rating_is_hidden(p_player))));
$$;

--
-- COMMENT: public.FUNCTION rating_is_provisional(p_player uuid)
--
COMMENT ON FUNCTION public.rating_is_provisional(p_player uuid) IS 'Whether a player''s club rating is still provisional (deviation above 110), for whoever may read the rating: the player, organizers and admins, and anyone when it is not hidden . Null otherwise, and when there is no rating. The deviation itself stays the player''s and staff''s.';

--
-- FUNCTION: public.ratings_before_insert()
--
CREATE FUNCTION public.ratings_before_insert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.initial_deviation is null then
    select public.rules_initial_deviation(p) into new.initial_deviation from public.profiles p where p.id = new.user_id;
    new.initial_deviation := coalesce(new.initial_deviation, 350.0);
  end if;
  new.deviation := coalesce(new.deviation, new.initial_deviation);
  new.rating_exact := coalesce(new.rating_exact, new.rating);
  return new;
end;
$$;

--
-- FUNCTION: public.rebuild_season_standings(uuid)
--
CREATE FUNCTION public.rebuild_season_standings(p_season uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  delete from public.season_standings where season_id = p_season;
  insert into public.season_standings (
    season_id, user_id, points, nights_played, quad_wins, wins, draws, losses, byes, forfeit_wins, forfeit_losses
  )
  select p_season, r.user_id, sum(r.season_points), count(*),
         count(*) filter (where e.format = 'ladder' and r.section is not null and r.place = 1),
         sum(r.wins), sum(r.draws), sum(r.losses), sum(r.byes), sum(r.forfeit_wins), sum(r.forfeit_losses)
    from public.event_results r
    join public.events e on e.id = r.event_id
   where e.season_id = p_season and e.status = 'closed'
   group by r.user_id;
end;
$$;

--
-- COMMENT: public.FUNCTION rebuild_season_standings(p_season uuid)
--
COMMENT ON FUNCTION public.rebuild_season_standings(p_season uuid) IS 'Rebuilds a season''s standings as the sum of its closed nights'' event_results, whatever section a player was in; quad_wins counts first places in a quad on Ladder nights. Internal to the closing functions.';

--
-- FUNCTION: public.recompute_ratings()
--
CREATE FUNCTION public.recompute_ratings() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  -- One writer of ratings at a time. Without this, a second replay cannot see the rows this one is
  -- writing, deletes nothing, and writes every row again.
  perform pg_advisory_xact_lock(1718838115, 1);

  -- Everyone back to their frozen starting point, an empty history, and every rated game again.
  return public.replay_ratings(true, null, null, null, null, '{}');
end;
$$;

--
-- COMMENT: public.FUNCTION recompute_ratings()
--
COMMENT ON FUNCTION public.recompute_ratings() IS 'Rebuilds ratings and rating_history from nothing: every player from their frozen starting point, every rated game in event, round, board, id order. The owner''s tool for when the ratings may not match the games (supabase/README.md). Returns the number of games replayed.';

--
-- FUNCTION: public.remove_player(uuid, text, uuid)
--
CREATE FUNCTION public.remove_player(p_player uuid, p_confirm_name text, p_actor uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
begin
  -- Who is asking. Through the API that is the signed-in admin, and p_actor may only name them.
  -- With the service role or in the SQL editor there is no signed-in user, and p_actor names the
  -- admin who took the request, so the audit log says who removed the account.
  if (select auth.uid()) is not null and p_actor is not null and p_actor <> (select auth.uid()) then
    raise exception 'p_actor must be the caller' using errcode = '42501';
  end if;
  v_role := public.user_role(v_actor);
  if v_role is distinct from 'admin' then
    raise exception 'only an admin can remove a player' using errcode = '42501';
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

  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
  values (v_actor, v_role, 'profiles', v_former_text, 'DELETE', null,
          jsonb_build_object('account_removed', true, 'placeholder', v_former, 'display_name', v_name, 'games', v_games));

  return jsonb_build_object('placeholderId', v_former, 'displayName', v_name, 'games', v_games);
end;
$$;

--
-- COMMENT: public.FUNCTION remove_player(p_player uuid, p_confirm_name text, p_actor uuid)
--
COMMENT ON FUNCTION public.remove_player(p_player uuid, p_confirm_name text, p_actor uuid) IS 'Removes a player''s account on request: their games, results and history move to a new placeholder profile, "Former player N", and the account, its email, role and profile are deleted. The notes they wrote go: their disputes'' reasons become "(removed with the account)", their no-show claims lose their notes, a club note they posted says the same and is taken down, and the words leave the audit log; the rows stay under the placeholder. p_confirm_name must be the player''s display name. An admin calls it through the API, or the service role or the SQL editor with p_actor naming the admin. Refuses an admin (FSC06) and a player in an open night (FSC05). Returns {placeholderId, displayName, games}.';

--
-- FUNCTION: public.renumber_the_ladder(uuid)
--
CREATE FUNCTION public.renumber_the_ladder(p_season uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  update public.ladder_positions p
     set rank = n.place, quad = (n.place - 1) / 4 + 1, updated_at = now()
    from (
      select user_id, row_number() over (order by rank, user_id) as place
        from public.ladder_positions
       where season_id = p_season
    ) n
   where p.season_id = p_season and p.user_id = n.user_id
     and (p.rank is distinct from n.place or p.quad <> (n.place - 1) / 4 + 1);
end;
$$;

--
-- COMMENT: public.FUNCTION renumber_the_ladder(p_season uuid)
--
COMMENT ON FUNCTION public.renumber_the_ladder(p_season uuid) IS 'Ranks a season''s ladder_positions 1, 2, 3... in their order, with each place''s quad. Internal to unseat_quads().';

--
-- FUNCTION: public.replace_night_results(uuid, jsonb)
--
CREATE FUNCTION public.replace_night_results(p_event uuid, p_results jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if jsonb_typeof(p_results) is distinct from 'array' then
    raise exception 'the results must be a list' using errcode = '22023';
  end if;
  if exists (
    select 1
      from jsonb_array_elements(p_results) row
     where not exists (
       select 1
         from public.games g join public.rounds r on r.id = g.round_id
        where r.event_id = p_event
          and (row ->> 'user_id')::uuid in (g.white_id, g.black_id)
     )
  ) then
    raise exception 'a result is for someone who did not play tonight' using errcode = '22023';
  end if;
  if exists (
    select 1
      from jsonb_array_elements(p_results) row
      join public.event_section_members m on m.event_id = p_event and m.user_id = (row ->> 'user_id')::uuid
      join public.event_sections s on s.id = m.section_id
     where (row ->> 'section')::smallint is distinct from s.number
  ) or exists (
    select 1
      from public.events e, jsonb_array_elements(p_results) row
     where e.id = p_event and e.format = 'swiss' and e.settings ? 'split_rating'
       and row ->> 'section' is null
  ) then
    raise exception 'a result is not in the section its player played in' using errcode = '22023';
  end if;

  delete from public.event_results where event_id = p_event;
  insert into public.event_results (
    event_id, user_id, section, place, games_played, game_points, season_points,
    wins, draws, losses, byes, forfeit_wins, forfeit_losses
  )
  select p_event, r.user_id, r.section, r.place, r.games_played, r.game_points, r.season_points,
         r.wins, r.draws, r.losses, r.byes, r.forfeit_wins, r.forfeit_losses
    from jsonb_to_recordset(p_results) as r(
      user_id uuid, section smallint, place integer, games_played integer, game_points numeric,
      season_points numeric, wins integer, draws integer, losses integer, byes integer,
      forfeit_wins integer, forfeit_losses integer
    );
end;
$$;

--
-- COMMENT: public.FUNCTION replace_night_results(p_event uuid, p_results jsonb)
--
COMMENT ON FUNCTION public.replace_night_results(p_event uuid, p_results jsonb) IS 'Replaces a night''s event_results with these rows, each someone who played tonight; section is the quad on a Ladder night and the rating section on a Swiss night in sections, and refused (22023) when it is not the section the player was placed in, or missing on a Swiss night in sections. Internal to close_night(), rewrite_night_results() and close_ladder_night().';

--
-- FUNCTION: public.replay_ratings(boolean, timestamp with time zone, integer, integer, uuid, uuid[])
--
CREATE FUNCTION public.replay_ratings(p_full boolean, p_starts timestamp with time zone, p_round integer, p_board integer, p_game uuid, p_players uuid[]) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  -- Everyone the replay writes, and each one's rating as it stands, by their place in v_players.
  v_players uuid[];
  v_rating integer[];
  v_exact double precision[];
  v_deviation double precision[];
  v_volatility double precision[];
  v_last timestamptz[];
  v_games integer[];
  v_established timestamptz[];
  v_broken boolean;
  -- The history lines it writes, in the order it writes them.
  h_user uuid[] := '{}';
  h_game uuid[] := '{}';
  h_rating_before integer[] := '{}';
  h_rating_after integer[] := '{}';
  h_deviation_before double precision[] := '{}';
  h_deviation_after double precision[] := '{}';
  h_exact_after double precision[] := '{}';
  h_volatility_after double precision[] := '{}';
  h_games_after integer[] := '{}';
  v_lines integer := 0;
  rated record;
  w integer;
  b integer;
  v_white_dev double precision;
  v_black_dev double precision;
  v_white_score double precision;
  v_white_next record;
  v_black_next record;
  v_count integer := 0;
begin
  -- One writer of ratings at a time, before anything is read from the history.
  perform pg_advisory_xact_lock(1718838115, 1);

  if p_full then
    insert into public.ratings (user_id, rating, initial_rating)
    select p.id, public.rules_initial_rating(p), public.rules_initial_rating(p) from public.profiles p
    on conflict (user_id) do nothing;
    delete from public.rating_history where true;
    v_players := array(select r.user_id from public.ratings r);
  else
    with gone as (
      delete from public.rating_history h
       using public.games g, public.rounds r, public.events e
       where p_starts is not null
         and g.id = h.game_id and r.id = g.round_id and e.id = r.event_id
         and (e.starts_at, r.number, g.board, g.id) >= (p_starts, p_round, p_board, p_game)
      returning h.user_id
    )
    select array(
      select distinct x.user_id
        from (
          select gone.user_id from gone
          union all
          select unnest(p_players)
          union all
          select p.user_id
            from public.games g
            join public.rounds r on r.id = g.round_id
            join public.events e on e.id = r.event_id
            cross join lateral (values (g.white_id), (g.black_id)) as p(user_id)
           where p_starts is not null
             and g.result_status = 'final' and g.rated and g.black_id is not null
             and g.result in ('1-0', '0-1', '1/2-1/2')
             and (e.starts_at, r.number, g.board, g.id) >= (p_starts, p_round, p_board, p_game)
        ) x
       where x.user_id is not null
    ) into v_players;

    -- As apply_game_rating() does for its two: anyone about to be rated has a ratings row.
    insert into public.ratings (user_id, rating, initial_rating)
    select p.id, public.rules_initial_rating(p), public.rules_initial_rating(p)
      from public.profiles p
     where p.id = any (v_players)
    on conflict (user_id) do nothing;
  end if;

  -- Where each of them stands now: after their last history line left, or at their starting point.
  -- A player's established_at is when their first rated game became final, as a full replay sets it.
  select array_agg(x.user_id order by x.n),
         array_agg(coalesce(kept.rating_after, r.initial_rating) order by x.n),
         array_agg(coalesce(kept.rating_exact_after, r.initial_rating) order by x.n),
         array_agg(coalesce(kept.deviation_after, r.initial_deviation) order by x.n),
         array_agg(coalesce(kept.volatility_after, 0.09) order by x.n),
         array_agg(kept.starts_at order by x.n),
         array_agg(coalesce(kept.games_played_after, 0) order by x.n),
         array_agg(case when kept.games_played_after is null then null
                        else coalesce(opening.finalized_at, now()) end order by x.n),
         coalesce(bool_or(kept.games_played_after <> kept.lines), false)
    into v_players, v_rating, v_exact, v_deviation, v_volatility, v_last, v_games, v_established, v_broken
    from unnest(v_players) with ordinality as x(user_id, n)
    join public.ratings r on r.user_id = x.user_id
    left join lateral (
      select h.rating_after, h.rating_exact_after, h.deviation_after, h.volatility_after, h.games_played_after,
             e.starts_at,
             (select count(*) from public.rating_history c where c.user_id = x.user_id) as lines
        from public.rating_history h
        join public.games g on g.id = h.game_id
        join public.rounds ro on ro.id = g.round_id
        join public.events e on e.id = ro.event_id
       where h.user_id = x.user_id
       order by h.id desc
       limit 1
    ) kept on true
    left join lateral (
      select g.finalized_at
        from public.rating_history h
        join public.games g on g.id = h.game_id
       where h.user_id = x.user_id
       order by h.id
       limit 1
    ) opening on true;

  -- A history that does not hang together is not one to start from.
  if v_broken then
    return public.replay_ratings(true, null, null, null, null, '{}');
  end if;

  for rated in
    select g.id, g.white_id, g.black_id, g.result, g.finalized_at, e.starts_at,
           pw.n::integer as w, pb.n::integer as b
      from public.games g
      join public.rounds r on r.id = g.round_id
      join public.events e on e.id = r.event_id
      left join unnest(v_players) with ordinality as pw(user_id, n) on pw.user_id = g.white_id
      left join unnest(v_players) with ordinality as pb(user_id, n) on pb.user_id = g.black_id
     where g.result_status = 'final' and g.rated and g.black_id is not null
       and g.result in ('1-0', '0-1', '1/2-1/2')
       and (p_full or (p_starts is not null
                       and (e.starts_at, r.number, g.board, g.id) >= (p_starts, p_round, p_board, p_game)))
     order by e.starts_at, r.number, g.board, g.id
  loop
    w := rated.w;
    b := rated.b;
    if w is null or b is null then
      raise exception 'the replay has no rating to start from for a player of game %', rated.id;
    end if;

    -- As apply_game_rating(): idle weeks first, for both, then each is rated against the other as
    -- they stood.
    v_white_dev := public.rules_inflate_deviation(v_deviation[w], v_volatility[w], public.rules_idle_periods(v_last[w], rated.starts_at));
    v_black_dev := public.rules_inflate_deviation(v_deviation[b], v_volatility[b], public.rules_idle_periods(v_last[b], rated.starts_at));

    v_white_score := case rated.result when '1-0' then 1 when '0-1' then 0 else 0.5 end;
    select * into v_white_next from public.rules_glicko_game(v_exact[w], v_white_dev, v_volatility[w], v_exact[b], v_black_dev, v_white_score);
    select * into v_black_next from public.rules_glicko_game(v_exact[b], v_black_dev, v_volatility[b], v_exact[w], v_white_dev, 1 - v_white_score);

    v_lines := v_lines + 1;
    h_user[v_lines] := rated.white_id;
    h_game[v_lines] := rated.id;
    h_rating_before[v_lines] := v_rating[w];
    h_rating_after[v_lines] := round(v_white_next.rating)::integer;
    h_deviation_before[v_lines] := v_white_dev;
    h_deviation_after[v_lines] := v_white_next.deviation;
    h_exact_after[v_lines] := v_white_next.rating;
    h_volatility_after[v_lines] := v_white_next.volatility;
    h_games_after[v_lines] := v_games[w] + 1;
    v_lines := v_lines + 1;
    h_user[v_lines] := rated.black_id;
    h_game[v_lines] := rated.id;
    h_rating_before[v_lines] := v_rating[b];
    h_rating_after[v_lines] := round(v_black_next.rating)::integer;
    h_deviation_before[v_lines] := v_black_dev;
    h_deviation_after[v_lines] := v_black_next.deviation;
    h_exact_after[v_lines] := v_black_next.rating;
    h_volatility_after[v_lines] := v_black_next.volatility;
    h_games_after[v_lines] := v_games[b] + 1;

    v_rating[w] := round(v_white_next.rating)::integer;
    v_exact[w] := v_white_next.rating;
    v_deviation[w] := v_white_next.deviation;
    v_volatility[w] := v_white_next.volatility;
    v_last[w] := rated.starts_at;
    v_games[w] := v_games[w] + 1;
    v_established[w] := coalesce(v_established[w], rated.finalized_at, now());
    v_rating[b] := round(v_black_next.rating)::integer;
    v_exact[b] := v_black_next.rating;
    v_deviation[b] := v_black_next.deviation;
    v_volatility[b] := v_black_next.volatility;
    v_last[b] := rated.starts_at;
    v_games[b] := v_games[b] + 1;
    v_established[b] := coalesce(v_established[b], rated.finalized_at, now());

    v_count := v_count + 1;
  end loop;

  -- In the order the games were applied, so each player's lines have ids in the order of their games.
  insert into public.rating_history (user_id, game_id, rating_before, rating_after, deviation_before, deviation_after,
                                     rating_exact_after, volatility_after, games_played_after)
  select x.user_id, x.game_id, x.rating_before, x.rating_after, x.deviation_before, x.deviation_after,
         x.rating_exact_after, x.volatility_after, x.games_played_after
    from unnest(h_user, h_game, h_rating_before, h_rating_after, h_deviation_before, h_deviation_after,
                h_exact_after, h_volatility_after, h_games_after)
         with ordinality as x(user_id, game_id, rating_before, rating_after, deviation_before, deviation_after,
                              rating_exact_after, volatility_after, games_played_after, n)
   order by x.n;

  update public.ratings r
     set rating = x.rating,
         rating_exact = x.rating_exact,
         deviation = x.deviation,
         volatility = x.volatility,
         last_rated_at = x.last_rated_at,
         games_played = x.games_played,
         established_at = x.established_at,
         updated_at = now()
    from unnest(v_players, v_rating, v_exact, v_deviation, v_volatility, v_last, v_games, v_established)
         as x(user_id, rating, rating_exact, deviation, volatility, last_rated_at, games_played, established_at)
   where r.user_id = x.user_id;

  return v_count;
end;
$$;

--
-- COMMENT: public.FUNCTION replay_ratings(p_full boolean, p_starts timestamp with time zone, p_round integer, p_board integer, p_game uuid, p_players uuid[])
--
COMMENT ON FUNCTION public.replay_ratings(p_full boolean, p_starts timestamp with time zone, p_round integer, p_board integer, p_game uuid, p_players uuid[]) IS 'Replays rated games in event, round, board, id order with every rating in memory: all of them from each player''s frozen starting point (p_full), or those from one place in that order on, starting each player from their last rating_history line before it. Returns how many games it replayed.';

--
-- FUNCTION: public.report_result_as(uuid, uuid, public.game_result)
--
CREATE FUNCTION public.report_result_as(p_actor uuid, p_game uuid, p_result public.game_result) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_before jsonb := public.round_ready_to_pair(p_game);
  v_role text := current_setting('role');
  v_claims text := public.speak_for(p_actor);
begin
  perform set_config('role', 'authenticated', true);
  insert into public.result_submissions (game_id, submitted_by, result) values (p_game, p_actor, p_result);
  perform set_config('role', v_role, true);
  perform public.stop_speaking(v_claims);
  return jsonb_build_object('due', public.newly_ready(v_before, public.round_ready_to_pair(p_game)));
end;
$$;

--
-- COMMENT: public.FUNCTION report_result_as(p_actor uuid, p_game uuid, p_result public.game_result)
--
COMMENT ON FUNCTION public.report_result_as(p_actor uuid, p_game uuid, p_result public.game_result) IS 'For report-result: p_actor reports their own game''s result, written as them, so the submissions policy and triggers decide as they did for the browser. Answers {due}: the round now ready to pair, if this report made it so. Service role only.';

--
-- FUNCTION: public.request_bye(uuid, integer, uuid)
--
CREATE FUNCTION public.request_bye(p_event uuid, p_round integer, p_player uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_caller uuid := (select auth.uid());
  v_player uuid := coalesce(p_player, (select auth.uid()));
begin
  if v_caller is null then
    raise exception 'sign in to ask for a bye' using errcode = '42501';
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

--
-- COMMENT: public.FUNCTION request_bye(p_event uuid, p_round integer, p_player uuid)
--
COMMENT ON FUNCTION public.request_bye(p_event uuid, p_round integer, p_player uuid) IS 'Asks for a requested bye: p_player, or the caller when left out, sits round p_round of night p_event out, for no points. A player asks for themselves, an organizer or an admin for anyone checked in, for any round not yet paired. Returns {created}; false when that request is there already. Refuses as bye_requests_follow_the_rules() does: FSC03, FSC04, FSC08.';

--
-- FUNCTION: public.restore_report(uuid, public.game_result)
--
CREATE FUNCTION public.restore_report(p_game uuid, p_result public.game_result) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_report record;
  v_change record;
  v_rows integer;
begin
  -- Through the functions alone: settle-result calls this as the organizer, and pairs
  -- the next round if it finishes one.
  if (select auth.role()) in ('anon', 'authenticated')
     and coalesce(current_setting('fscc.through_the_functions', true), '') <> 'on' then
    raise exception 'This is written through the club''s functions, not directly (%).', 'restore_report'
      using errcode = '42501';
  end if;
  if not coalesce(public.runs_game(p_game), false) then
    raise exception 'only an organizer or an admin puts a report back' using errcode = '42501';
  end if;

  -- The night before its players: pairing and closing hold the night for update, so
  -- one that has started finishes first, and what is read below is what it left.
  perform 1
     from public.events e
     join public.rounds r on r.event_id = e.id
     join public.games g on g.round_id = r.id
    where g.id = p_game
      for key share of e;
  perform 1 from public.games where id = p_game for no key update;

  select s.result, s.created_at, s.submitted_by into v_report
    from public.result_submissions s
   where s.game_id = p_game
     and s.superseded_at is null;
  if not found then
    return false;
  end if;

  select a.actor_id, a.created_at, a.new_value into v_change
    from public.audit_log a
   where a.table_name = 'games'
     and a.row_id = p_game::text
   order by a.id desc
   limit 1;
  if not found
     or v_change.actor_id is distinct from (select auth.uid())
     or v_change.created_at <= now() - interval '1 minute'
     or (v_change.new_value ->> 'result') is distinct from p_result::text then
    return false;
  end if;

  update public.games g
     set result = v_report.result,
         result_status = 'final',
         result_submitted_at = v_report.created_at,
         finalized_by = v_report.submitted_by,
         finalized_at = v_report.created_at
    from public.rounds r
    join public.events e on e.id = r.event_id
   where g.id = p_game
     and r.id = g.round_id
     and g.result_status = 'final'
     and g.result = p_result
     and e.status = 'open';
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    return false;
  end if;

  -- The dispute the organizer's result retired, if there was one: the one retired by that change.
  -- The update above retires any live one (there is none: the change retired it), so this is after.
  update public.result_flags f
     set superseded_at = null
   where f.id = (
     select retired.id from public.result_flags retired
      where retired.game_id = p_game
        and retired.superseded_at >= v_change.created_at
      order by retired.created_at desc
      limit 1
   );
  return true;
end;
$$;

--
-- COMMENT: public.FUNCTION restore_report(p_game uuid, p_result public.game_result)
--
COMMENT ON FUNCTION public.restore_report(p_game uuid, p_result public.game_result) IS 'Puts back the player''s report that the calling organizer''s own result took the place of less than a minute ago: final at the reported result, and disputed again if it was; false when the game is not as they left it. Runs as its owner, so that it alone writes a report back through the API.';

--
-- FUNCTION: public.restore_report_as(uuid, uuid, public.game_result)
--
CREATE FUNCTION public.restore_report_as(p_actor uuid, p_game uuid, p_result public.game_result) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_before jsonb := public.round_ready_to_pair(p_game);
  v_claims text := public.speak_for(p_actor);
  v_restored boolean;
begin
  v_restored := public.restore_report(p_game, p_result);
  perform public.stop_speaking(v_claims);
  return jsonb_build_object('restored', coalesce(v_restored, false),
                            'due', public.newly_ready(v_before, public.round_ready_to_pair(p_game)));
end;
$$;

--
-- COMMENT: public.FUNCTION restore_report_as(p_actor uuid, p_game uuid, p_result public.game_result)
--
COMMENT ON FUNCTION public.restore_report_as(p_actor uuid, p_game uuid, p_result public.game_result) IS 'For settle-result: restore_report() as p_actor. Answers {restored, due}. Service role only.';

--
-- FUNCTION: public.result_confirmations_after_insert()
--
CREATE FUNCTION public.result_confirmations_after_insert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  g public.games%rowtype;
  v_submitter uuid;
begin
  select * into g from public.games where id = new.game_id for no key update;
  if new.confirmed_by not in (g.white_id, g.black_id) then
    raise exception 'only a player in the game can confirm its result' using errcode = '23514';
  end if;
  if g.result_status <> 'submitted' then
    raise exception 'only a submitted result can be confirmed (game is %)', g.result_status using errcode = '23514';
  end if;
  select submitted_by into v_submitter from public.result_submissions where game_id = new.game_id and superseded_at is null;
  if v_submitter = new.confirmed_by then
    raise exception 'you cannot confirm your own submission' using errcode = '23514';
  end if;

  update public.games
     set result_status = 'final',
         finalized_by = new.confirmed_by,
         finalized_at = new.created_at
   where id = new.game_id;
  return null;
end;
$$;

--
-- FUNCTION: public.result_flags_after_insert()
--
CREATE FUNCTION public.result_flags_after_insert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  g public.games%rowtype;
begin
  select * into g from public.games where id = new.game_id for no key update;
  if new.flagged_by not in (g.white_id, g.black_id) then
    raise exception 'only a player in the game can dispute its result' using errcode = '23514';
  end if;
  if g.black_id is null then
    raise exception 'a bye has no result to dispute' using errcode = '23514';
  end if;
  if g.result is null or g.result_status not in ('submitted', 'final') then
    raise exception 'only a reported result can be disputed (game is %)', g.result_status using errcode = '23514';
  end if;
  if g.result_status = 'submitted' then
    update public.games set result_status = 'flagged' where id = new.game_id;
  end if;
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION result_flags_after_insert()
--
COMMENT ON FUNCTION public.result_flags_after_insert() IS 'A dispute: either player, about a reported result, while the night is open. On a final result it changes nothing but asks an organizer to look; on one still waiting from before a report was final at once it holds the game, as before.';

--
-- FUNCTION: public.result_submissions_after_insert()
--
CREATE FUNCTION public.result_submissions_after_insert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  g public.games%rowtype;
begin
  -- Held before it is read: an organizer's result on its way to the game
  -- is waited for and then seen, so a game made final a moment ago is not reported over.
  select * into g from public.games where id = new.game_id for no key update;
  if g.black_id is null then
    raise exception 'a bye has no result to submit' using errcode = '23514';
  end if;
  if new.submitted_by not in (g.white_id, g.black_id) then
    raise exception 'only a player in the game can submit its result' using errcode = '23514';
  end if;
  if g.result_status <> 'pending' then
    raise exception 'game % already has a result (%)', g.id, g.result_status using errcode = '23505';
  end if;

  -- Final at once: the reporter is trusted, and a mis-tap is put right by a dispute.
  update public.games
     set result = new.result,
         result_status = 'final',
         result_submitted_at = new.created_at,
         finalized_by = new.submitted_by,
         finalized_at = new.created_at
   where id = new.game_id;
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION result_submissions_after_insert()
--
COMMENT ON FUNCTION public.result_submissions_after_insert() IS 'A player''s report is final when it is saved: the game takes its result, made final by the reporter at the time of the report.';

--
-- FUNCTION: public.rewrite_night_results(uuid, jsonb, jsonb, uuid)
--
CREATE FUNCTION public.rewrite_night_results(p_event uuid, p_results jsonb, p_expected jsonb, p_actor uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_role public.app_role := public.user_role(p_actor);
  v_event public.events%rowtype;
  v_old jsonb;
  v_new jsonb;
begin
  if v_role = 'organizer' and not public.user_runs_night(p_actor, p_event) then
    raise exception 'only an admin, or an organizer listed for the night''s league, can do this' using errcode = '42501';
  end if;
  if v_role is null or v_role not in ('organizer', 'admin') then
    raise exception 'only an organizer or an admin can work a night''s results out again' using errcode = '42501';
  end if;

  select * into v_event from public.events where id = p_event for update;
  if not found then
    raise exception 'no event %', p_event using errcode = 'P0002';
  end if;
  if v_event.status <> 'closed' then
    raise exception 'only a closed night''s results are worked out again' using errcode = 'FSC04';
  end if;
  -- Every game of the night, in the order they are played, before comparing them with the ones
  -- the table was worked out from: a correction on its way is waited for
  -- and then seen, so the table is never written for a result a game no longer has.
  -- settle_night() holds them again, which changes nothing.
  perform 1
     from public.games g
     join public.rounds r on r.id = g.round_id
    where r.event_id = p_event
    order by r.number, g.board, g.id
      for no key update of g;
  if not public.night_matches(p_event, p_expected) then
    raise exception 'the night changed while its results were being worked out' using errcode = 'FSC01';
  end if;

  perform public.settle_night(p_event, p_actor, v_role);

  v_old := public.night_results(p_event);
  perform public.replace_night_results(p_event, p_results);
  v_new := public.night_results(p_event);
  if v_new is distinct from v_old then
    insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
    values (p_actor, v_role, 'event_results', p_event::text, 'UPDATE', v_old, v_new);
  end if;

  if v_event.season_id is not null then
    perform public.rebuild_season_standings(v_event.season_id);
  end if;
  return jsonb_build_object('changed', v_new is distinct from v_old);
end;
$$;

--
-- COMMENT: public.FUNCTION rewrite_night_results(p_event uuid, p_results jsonb, p_expected jsonb, p_actor uuid)
--
COMMENT ON FUNCTION public.rewrite_night_results(p_event uuid, p_results jsonb, p_expected jsonb, p_actor uuid) IS 'Replaces a closed night''s event_results with p_results after an organizer corrected a game, and rebuilds its season''s standings, for the recompute-standings edge function. Refuses while a game is not settled (FSC02) and when the night changed meanwhile (FSC01). Audits a change against p_actor. Returns {changed}. Service role only.';

--
-- FUNCTION: public.roles_a_player_runs_no_league()
--
CREATE FUNCTION public.roles_a_player_runs_no_league() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.role = 'player' then
    delete from public.league_organizers lo where lo.user_id = new.user_id;
  end if;
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION roles_a_player_runs_no_league()
--
COMMENT ON FUNCTION public.roles_a_player_runs_no_league() IS 'When someone''s role becomes player, takes them off every league''s list of organizers. Trigger only.';

--
-- FUNCTION: public.roles_granted_by_whoever_changed_it()
--
CREATE FUNCTION public.roles_granted_by_whoever_changed_it() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  -- A signed-in admin's change records them. The service role and the SQL editor have no user,
  -- and keep what they wrote.
  if auth.uid() is not null then
    new.granted_by := auth.uid();
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION roles_granted_by_whoever_changed_it()
--
COMMENT ON FUNCTION public.roles_granted_by_whoever_changed_it() IS 'Sets roles.granted_by to the signed-in user who added or changed the row, whatever the request said.';

--
-- FUNCTION: public.roles_not_while_banned()
--
CREATE FUNCTION public.roles_not_while_banned() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.role in ('organizer', 'admin') and public.ban_in_force(new.user_id) then
    raise exception 'a banned player cannot be made an organizer or an admin' using errcode = 'FSB01';
  end if;
  return new;
end;
$$;

--
-- FUNCTION: public.rotate_calendar_feed()
--
CREATE FUNCTION public.rotate_calendar_feed() RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_user uuid := (select auth.uid());
  v_token text;
begin
  if v_user is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  insert into public.calendar_tokens as t (user_id) values (v_user)
  on conflict (user_id) do update set feed_token = public.new_calendar_token(), feed_rotated_at = now()
  returning t.feed_token into v_token;
  return v_token;
end;
$$;

--
-- COMMENT: public.FUNCTION rotate_calendar_feed()
--
COMMENT ON FUNCTION public.rotate_calendar_feed() IS 'Gives the caller a new calendar feed token and answers it; the old feed address stops working.';

--
-- FUNCTION: public.round_ready_to_pair(uuid)
--
CREATE FUNCTION public.round_ready_to_pair(p_game uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case
           when r.section_id is not null then
             case when public.section_round_ready(r.section_id) then
               jsonb_build_object('eventId', r.event_id,
                                  'round', (select max(x.number) from public.rounds x where x.section_id = r.section_id) + 1,
                                  'section', s.number)
             end
           when public.next_round_ready(r.event_id) then
             jsonb_build_object('eventId', r.event_id,
                                'round', (select max(x.number) from public.rounds x where x.event_id = r.event_id) + 1)
         end
    from public.games g
    join public.rounds r on r.id = g.round_id
    left join public.event_sections s on s.id = r.section_id
   where g.id = p_game;
$$;

--
-- COMMENT: public.FUNCTION round_ready_to_pair(p_game uuid)
--
COMMENT ON FUNCTION public.round_ready_to_pair(p_game uuid) IS 'The next round a game''s night would pair by itself now, as {eventId, round, section}: the night''s, or on a night in sections the section''s. Null when nothing is ready. Internal.';

--
-- FUNCTION: public.rounds_let_the_hold_go()
--
CREATE FUNCTION public.rounds_let_the_hold_go() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_number smallint;
begin
  if new.section_id is null then
    update public.events set next_round_held = false where id = new.event_id and next_round_held;
  else
    select s.number into v_number from public.event_sections s where s.id = new.section_id;
    update public.events
       set held_sections = array_remove(held_sections, v_number), next_round_held = false
     where id = new.event_id and (v_number = any(held_sections) or next_round_held);
  end if;
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION rounds_let_the_hold_go()
--
COMMENT ON FUNCTION public.rounds_let_the_hold_go() IS 'A round paired lets go of its hold: events.next_round_held, or on a night in sections that section''s place in held_sections. Trigger function; not callable through the API.';

--
-- FUNCTION: public.rounds_of_a_closed_night_stay_as_they_are()
--
CREATE FUNCTION public.rounds_of_a_closed_night_stay_as_they_are() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_closed boolean := false;
begin
  if current_user not in ('anon', 'authenticated') then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  select coalesce(bool_or(e.status = 'closed'), false) into v_closed
    from public.events e
   where e.id in (case when tg_op <> 'INSERT' then old.event_id end,
                  case when tg_op <> 'DELETE' then new.event_id end);

  if v_closed and not (select public.is_admin()) then
    raise exception 'This night is closed. Only an admin can add, change or remove its rounds.'
      using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION rounds_of_a_closed_night_stay_as_they_are()
--
COMMENT ON FUNCTION public.rounds_of_a_closed_night_stay_as_they_are() IS 'Through the API, only an admin adds, changes or removes a round of a closed night.';

--
-- FUNCTION: public.rounds_paired_for(uuid, uuid)
--
CREATE FUNCTION public.rounds_paired_for(p_event uuid, p_player uuid) RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(max(r.number), 0)::integer
    from public.rounds r
    left join public.event_sections s on s.id = r.section_id
   where r.event_id = p_event
     and (r.section_id is null or s.number = public.night_section_of(p_event, p_player));
$$;

--
-- COMMENT: public.FUNCTION rounds_paired_for(p_event uuid, p_player uuid)
--
COMMENT ON FUNCTION public.rounds_paired_for(p_event uuid, p_player uuid) IS 'The latest round paired that a player plays in: the night''s, or on a Swiss night in sections their section''s. 0 before round 1. Internal.';

--
-- FUNCTION: public.rounds_pairing_is_fixed()
--
CREATE FUNCTION public.rounds_pairing_is_fixed() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.pairing is distinct from old.pairing then
    raise exception 'how round % was paired cannot be changed; unpair it and pair it again', old.number
      using errcode = '23514';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION rounds_pairing_is_fixed()
--
COMMENT ON FUNCTION public.rounds_pairing_is_fixed() IS 'Refuses a change to rounds.pairing. Whoever writes: an organizer through the API, or the service role.';

--
-- FUNCTION: public.rounds_replay_ratings()
--
CREATE FUNCTION public.rounds_replay_ratings() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_players uuid[];
  v_starts timestamptz;
  v_round integer;
begin
  if not exists (
    select 1 from old_rounds o join new_rounds n on n.id = o.id
     where n.number <> o.number or n.event_id <> o.event_id
  ) then
    return null;
  end if;

  with moved as (
    select n.id, o.event_id as old_event, o.number as old_number, n.event_id as new_event, n.number as new_number
      from old_rounds o
      join new_rounds n on n.id = o.id
     where (n.number <> o.number or n.event_id <> o.event_id)
       and exists (select 1 from public.games g where g.round_id = n.id and public.game_counts_for_ratings(g))
  ),
  places as (
    select e.starts_at, m.old_number as number from moved m join public.events e on e.id = m.old_event
    union all
    select e.starts_at, m.new_number from moved m join public.events e on e.id = m.new_event
  )
  select (select array_agg(distinct p.id)
            from moved m
            join public.games g on g.round_id = m.id
            cross join lateral (values (g.white_id), (g.black_id)) as p(id)
           where public.game_counts_for_ratings(g) and p.id is not null),
         earliest.starts_at, earliest.number
    into v_players, v_starts, v_round
    from (select 1) as one
    left join lateral (select pl.starts_at, pl.number from places pl order by pl.starts_at, pl.number limit 1) earliest on true;
  if v_players is null then
    return null;
  end if;

  -- Board 0 and the lowest id come before every game of that round: boards start at 1.
  perform public.replay_ratings(false, v_starts, v_round, 0, '00000000-0000-0000-0000-000000000000'::uuid, v_players);
  return null;
end;
$$;

--
-- FUNCTION: public.rounds_section_fits_the_night()
--
CREATE FUNCTION public.rounds_section_fits_the_night() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_sectioned boolean;
begin
  select e.format = 'swiss' and e.settings ? 'split_rating' into v_sectioned from public.events e where e.id = new.event_id;
  if new.section_id is not null and not coalesce(v_sectioned, false) then
    raise exception 'Only a Swiss night in sections has a round for each section.'
      using errcode = '23514';
  end if;
  if new.section_id is null and coalesce(v_sectioned, false) then
    raise exception 'Each round of a night in sections is one section''s.'
      using errcode = '23514', hint = 'Round 1 is one round for each section; from round 2 each section pairs its own.';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION rounds_section_fits_the_night()
--
COMMENT ON FUNCTION public.rounds_section_fits_the_night() IS 'Keeps every round of a Swiss night in sections in one of its sections, and every other night''s rounds in none. Trigger function; not callable through the API.';

--
-- FUNCTION: public.rules_glicko_f(double precision, double precision, double precision, double precision, double precision, double precision)
--
CREATE FUNCTION public.rules_glicko_f(p_x double precision, p_delta double precision, p_phi double precision, p_v double precision, p_a double precision, p_tau double precision) RETURNS double precision
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select exp(p_x) * (p_delta ^ 2 - p_phi ^ 2 - p_v - exp(p_x)) / (2 * (p_phi ^ 2 + p_v + exp(p_x)) ^ 2)
         - (p_x - p_a) / p_tau ^ 2;
$$;

--
-- FUNCTION: public.rules_glicko_game(double precision, double precision, double precision, double precision, double precision, double precision)
--
CREATE FUNCTION public.rules_glicko_game(p_rating double precision, p_deviation double precision, p_volatility double precision, p_opponent_rating double precision, p_opponent_deviation double precision, p_score double precision, OUT rating double precision, OUT deviation double precision, OUT volatility double precision) RETURNS record
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
declare
  c_scale constant double precision := 173.7178;
  c_tau constant double precision := 0.75;
  c_epsilon constant double precision := 0.000001;
  v_mu double precision := (p_rating - 1500) / c_scale;
  v_phi double precision := p_deviation / c_scale;
  v_mu_j double precision := (p_opponent_rating - 1500) / c_scale;
  v_phi_j double precision := p_opponent_deviation / c_scale;
  v_g double precision;
  v_e double precision;
  v_v double precision;
  v_delta double precision;
  v_a double precision;
  v_big_a double precision;
  v_big_b double precision;
  v_big_c double precision;
  v_fa double precision;
  v_fb double precision;
  v_fc double precision;
  v_k integer := 1;
  v_sigma double precision;
  v_phi_star double precision;
  v_new_phi double precision;
begin
  v_g := 1 / sqrt(1 + 3 * v_phi_j ^ 2 / pi() ^ 2);
  v_e := 1 / (1 + exp(-v_g * (v_mu - v_mu_j)));
  v_v := 1 / (v_g ^ 2 * v_e * (1 - v_e));
  v_delta := v_v * v_g * (p_score - v_e);

  -- Step 5: the new volatility, by the Illinois algorithm. f(x) is written out at each use.
  v_a := ln(p_volatility ^ 2);
  v_big_a := v_a;
  if v_delta ^ 2 > v_phi ^ 2 + v_v then
    v_big_b := ln(v_delta ^ 2 - v_phi ^ 2 - v_v);
  else
    while public.rules_glicko_f(v_a - v_k * c_tau, v_delta, v_phi, v_v, v_a, c_tau) < 0 loop
      v_k := v_k + 1;
    end loop;
    v_big_b := v_a - v_k * c_tau;
  end if;
  v_fa := public.rules_glicko_f(v_big_a, v_delta, v_phi, v_v, v_a, c_tau);
  v_fb := public.rules_glicko_f(v_big_b, v_delta, v_phi, v_v, v_a, c_tau);
  while abs(v_big_b - v_big_a) > c_epsilon loop
    v_big_c := v_big_a + (v_big_a - v_big_b) * v_fa / (v_fb - v_fa);
    v_fc := public.rules_glicko_f(v_big_c, v_delta, v_phi, v_v, v_a, c_tau);
    if v_fc * v_fb <= 0 then
      v_big_a := v_big_b;
      v_fa := v_fb;
    else
      v_fa := v_fa / 2;
    end if;
    v_big_b := v_big_c;
    v_fb := v_fc;
  end loop;
  v_sigma := exp(v_big_a / 2);

  -- Steps 6 to 8.
  v_phi_star := sqrt(v_phi ^ 2 + v_sigma ^ 2);
  v_new_phi := 1 / sqrt(1 / v_phi_star ^ 2 + 1 / v_v);

  rating := greatest((v_mu + v_new_phi ^ 2 * v_g * (p_score - v_e)) * c_scale + 1500, least(p_rating, 100.0));
  deviation := least(v_new_phi * c_scale, 350.0);
  volatility := v_sigma;
end;
$$;

--
-- COMMENT: public.FUNCTION rules_glicko_game(p_rating double precision, p_deviation double precision, p_volatility double precision, p_opponent_rating double precision, p_opponent_deviation double precision, p_score double precision, OUT rating double precision, OUT deviation double precision, OUT volatility double precision)
--
COMMENT ON FUNCTION public.rules_glicko_game(p_rating double precision, p_deviation double precision, p_volatility double precision, p_opponent_rating double precision, p_opponent_deviation double precision, p_score double precision, OUT rating double precision, OUT deviation double precision, OUT volatility double precision) IS 'One rated game for one player under Glicko-2, with the club''s cap and floor. Mirrors glickoGame() in packages/rules; both are tested against the same cases.';

--
-- FUNCTION: public.rules_idle_periods(timestamp with time zone, timestamp with time zone)
--
CREATE FUNCTION public.rules_idle_periods(p_last timestamp with time zone, p_at timestamp with time zone) RETURNS integer
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select case when p_last is null then 0
              else greatest(0, (public.club_day(p_at) - public.club_day(p_last)) / 7 - 1) end;
$$;

--
-- COMMENT: public.FUNCTION rules_idle_periods(p_last timestamp with time zone, p_at timestamp with time zone)
--
COMMENT ON FUNCTION public.rules_idle_periods(p_last timestamp with time zone, p_at timestamp with time zone) IS 'Idle weeks before a game: max(0, whole weeks between club calendar dates - 1). Mirrors idlePeriods() in packages/rules.';

--
-- FUNCTION: public.rules_inflate_deviation(double precision, double precision, integer)
--
CREATE FUNCTION public.rules_inflate_deviation(p_deviation double precision, p_volatility double precision, p_periods integer) RETURNS double precision
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select case when p_periods <= 0 then p_deviation
              else least(sqrt((p_deviation / 173.7178) ^ 2 + p_periods * p_volatility ^ 2) * 173.7178, 350.0) end;
$$;

--
-- COMMENT: public.FUNCTION rules_inflate_deviation(p_deviation double precision, p_volatility double precision, p_periods integer)
--
COMMENT ON FUNCTION public.rules_inflate_deviation(p_deviation double precision, p_volatility double precision, p_periods integer) IS 'Deviation after idle weeks, capped at 350. Mirrors inflate() in packages/rules.';

--
-- TABLE: public.profiles
--
CREATE TABLE public.profiles (
    id uuid NOT NULL,
    display_name text NOT NULL,
    external_rating integer,
    external_rating_source public.rating_source,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    confirmed_at timestamp with time zone,
    removed_at timestamp with time zone,
    rating_hidden boolean DEFAULT false NOT NULL,
    outside_rating_given boolean GENERATED ALWAYS AS ((external_rating IS NOT NULL)) STORED,
    terms_version integer,
    terms_agreed_at timestamp with time zone,
    end_of_night_card boolean DEFAULT true NOT NULL,
    calendar_emails boolean DEFAULT true NOT NULL,
    CONSTRAINT profiles_display_name_fits_the_form CHECK (((char_length(btrim(display_name)) >= 2) AND (char_length(btrim(display_name)) <= 40))),
    CONSTRAINT profiles_display_name_length CHECK (((char_length(btrim(display_name)) >= 1) AND (char_length(btrim(display_name)) <= 60))),
    CONSTRAINT profiles_display_name_visible CHECK (public.has_visible_text(display_name)),
    CONSTRAINT profiles_external_rating_range CHECK (((external_rating >= 100) AND (external_rating <= 3000))),
    CONSTRAINT profiles_rating_needs_source CHECK (((external_rating IS NULL) = (external_rating_source IS NULL))),
    CONSTRAINT profiles_terms_agreed_together CHECK (((terms_version IS NULL) = (terms_agreed_at IS NULL))),
    CONSTRAINT profiles_terms_version_positive CHECK ((terms_version > 0))
);

--
-- COMMENT: public.TABLE profiles
--
COMMENT ON TABLE public.profiles IS 'Public face of a player. Never holds an email address.';

--
-- COMMENT: public.COLUMN profiles.external_rating
--
COMMENT ON COLUMN public.profiles.external_rating IS 'Self-reported rating used to place a new player. Not the club rating; see ratings. Sets where the club rating starts until the first rated game; after it only an organizer or an admin can change it.';

--
-- COMMENT: public.COLUMN profiles.confirmed_at
--
COMMENT ON COLUMN public.profiles.confirmed_at IS 'When the player first saved their own profile. Null until then, and the app sends them to the profile screen. Set by trigger, never by the client.';

--
-- COMMENT: public.COLUMN profiles.removed_at
--
COMMENT ON COLUMN public.profiles.removed_at IS 'Set on a placeholder: a profile that stands in for an account removed on request, and holds its games. Null for every real account. Only remove_player() sets it.';

--
-- COMMENT: public.COLUMN profiles.rating_hidden
--
COMMENT ON COLUMN public.profiles.rating_hidden IS 'The player chose to hide their rating from other players. Their ratings row, their rating_history rows and their outside rating are then readable only by themselves, organizers, admins and the service role. Only the player can change it.';

--
-- COMMENT: public.COLUMN profiles.outside_rating_given
--
COMMENT ON COLUMN public.profiles.outside_rating_given IS 'Whether the player gave an outside rating. Readable by every signed-in member, unlike the rating itself.';

--
-- COMMENT: public.COLUMN profiles.terms_version
--
COMMENT ON COLUMN public.profiles.terms_version IS 'The version of the rules of engagement and terms of use (/rules and /terms) the player last agreed to. Null until they agree. Set only by the player, and only to terms_version(); readable only by the player, through my_terms_agreement().';

--
-- COMMENT: public.COLUMN profiles.terms_agreed_at
--
COMMENT ON COLUMN public.profiles.terms_agreed_at IS 'When the player agreed to terms_version. Set by trigger at the moment of the save, never by the client.';

--
-- COMMENT: public.COLUMN profiles.end_of_night_card
--
COMMENT ON COLUMN public.profiles.end_of_night_card IS 'Whether the player sees the end-of-night card on their home screen after their last game of a night. On unless they turn it off. Only the player can change it.';

--
-- COMMENT: public.COLUMN profiles.calendar_emails
--
COMMENT ON COLUMN public.profiles.calendar_emails IS 'Whether the app emails the player about the nights they sign up for: a confirmation, a night moved or cancelled. On unless they turn it off, on their profile or with the unsubscribe link in any of the emails. Only the player can change it through the API.';

--
-- COMMENT: public.CONSTRAINT profiles_display_name_fits_the_form ON profiles
--
COMMENT ON CONSTRAINT profiles_display_name_fits_the_form ON public.profiles IS 'A name is 2 to 40 characters, as the profile form allows. It holds for every row.';

--
-- FUNCTION: public.rules_initial_deviation(public.profiles)
--
CREATE FUNCTION public.rules_initial_deviation(p_profile public.profiles) RETURNS double precision
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select case when p_profile.external_rating is null then 350.0 else 200.0 end::double precision;
$$;

--
-- COMMENT: public.FUNCTION rules_initial_deviation(p_profile public.profiles)
--
COMMENT ON FUNCTION public.rules_initial_deviation(p_profile public.profiles) IS 'Starting deviation for a profile: 200 with an outside rating, 350 without. Mirrors initialGlicko() in packages/rules.';

--
-- FUNCTION: public.rules_initial_rating(public.profiles)
--
CREATE FUNCTION public.rules_initial_rating(p_profile public.profiles) RETURNS integer
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  -- The player's outside rating, or 400 when they gave none.
  select coalesce(p_profile.external_rating, 400);
$$;

--
-- COMMENT: public.FUNCTION rules_initial_rating(p_profile public.profiles)
--
COMMENT ON FUNCTION public.rules_initial_rating(p_profile public.profiles) IS 'Starting club rating for a profile: the outside rating, or 400. Mirrors DEFAULT_INITIAL_RATING in packages/rules.';

--
-- FUNCTION: public.runs_game(uuid)
--
CREATE FUNCTION public.runs_game(p_game uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select public.user_runs_night(
    (select auth.uid()),
    (select r.event_id from public.games g join public.rounds r on r.id = g.round_id where g.id = p_game)
  )
$$;

--
-- COMMENT: public.FUNCTION runs_game(p_game uuid)
--
COMMENT ON FUNCTION public.runs_game(p_game uuid) IS 'Whether the signed-in caller runs the night this game is in: runs_night() for its round''s night. A game that is not there counts as one in no league.';

--
-- FUNCTION: public.runs_league(uuid)
--
CREATE FUNCTION public.runs_league(p_league uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select public.user_runs_league((select auth.uid()), p_league)
$$;

--
-- COMMENT: public.FUNCTION runs_league(p_league uuid)
--
COMMENT ON FUNCTION public.runs_league(p_league uuid) IS 'Whether the signed-in caller runs this league: user_runs_league() for them. For policies and the web app.';

--
-- FUNCTION: public.runs_night(uuid)
--
CREATE FUNCTION public.runs_night(p_event uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select public.user_runs_night((select auth.uid()), p_event)
$$;

--
-- COMMENT: public.FUNCTION runs_night(p_event uuid)
--
COMMENT ON FUNCTION public.runs_night(p_event uuid) IS 'Whether the signed-in caller runs this night: user_runs_night() for them. For policies, functions and the web app.';

--
-- FUNCTION: public.season_signups_check_the_player()
--
CREATE FUNCTION public.season_signups_check_the_player() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.uid()) is not null then
    new.created_at := clock_timestamp();
  end if;
  -- The profile first, as the ban does (the order: the player, then nights).
  perform 1 from public.profiles p where p.id = new.user_id for key share;
  if exists (select 1 from public.profiles p where p.id = new.user_id and p.removed_at is not null) then
    raise exception 'a former player cannot be checked in, signed up or seated' using errcode = '23514';
  end if;
  if public.ban_in_force(new.user_id) then
    raise exception 'a banned player cannot be signed up, checked in or seated' using errcode = 'FSB01';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION season_signups_check_the_player()
--
COMMENT ON FUNCTION public.season_signups_check_the_player() IS 'Sets when a player signed up for a season and refuses a banned or removed player. Triggers only.';

--
-- FUNCTION: public.season_signups_leave_the_nights()
--
CREATE FUNCTION public.season_signups_leave_the_nights() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not exists (select 1 from public.seasons s where s.id = old.season_id) then
    return null;
  end if;
  delete from public.event_signups s
   using public.events e
   where s.event_id = e.id and s.user_id = old.user_id
     and e.season_id = old.season_id and e.status = 'open' and e.starts_at > now();
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION season_signups_leave_the_nights()
--
COMMENT ON FUNCTION public.season_signups_leave_the_nights() IS 'Takes a player who leaves a season off its nights that have not started. Triggers only.';

--
-- FUNCTION: public.season_signups_sign_up_for_the_nights()
--
CREATE FUNCTION public.season_signups_sign_up_for_the_nights() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform set_config('fscc.signing_up_by_season', 'on', true);
  insert into public.event_signups (event_id, user_id)
  select e.id, new.user_id
    from public.events e
   where e.season_id = new.season_id and e.status = 'open' and e.starts_at > now()
     and not exists (select 1 from public.event_signups s where s.event_id = e.id and s.user_id = new.user_id)
     and not exists (select 1 from public.event_declines d where d.event_id = e.id and d.user_id = new.user_id)
   order by e.starts_at, e.id
  on conflict (event_id, user_id) do nothing;
  perform set_config('fscc.signing_up_by_season', '', true);

  if exists (select 1 from public.profiles p where p.id = new.user_id and p.calendar_emails)
     and not exists (
       select 1 from public.email_outbox o
        where o.user_id = new.user_id and o.season_id = new.season_id and o.kind = 'season' and public.email_is_queued(o)
     ) then
    insert into public.email_outbox (user_id, kind, season_id) values (new.user_id, 'season', new.season_id);
  end if;
  return null;
end;
$$;

--
-- COMMENT: public.FUNCTION season_signups_sign_up_for_the_nights()
--
COMMENT ON FUNCTION public.season_signups_sign_up_for_the_nights() IS 'Signs a player up for each open night of the season that has not started, through event_signups, and queues the one season email. Triggers only.';

--
-- FUNCTION: public.season_takes_signups(uuid)
--
CREATE FUNCTION public.season_takes_signups(p_season uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from public.seasons s where s.id = p_season and s.ends_on >= public.club_day(now()));
$$;

--
-- COMMENT: public.FUNCTION season_takes_signups(p_season uuid)
--
COMMENT ON FUNCTION public.season_takes_signups(p_season uuid) IS 'Whether a season is not over yet on the club''s clock, so players can sign up for it or leave it.';

--
-- FUNCTION: public.seasons_belong_to_a_league()
--
CREATE FUNCTION public.seasons_belong_to_a_league() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.league_id is distinct from old.league_id
     and exists (select 1 from public.events e where e.season_id = new.id) then
    raise exception '% has nights already, so it stays in its league. Make a new season in the other league instead.', old.name
      using errcode = 'FSN01';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION seasons_belong_to_a_league()
--
COMMENT ON FUNCTION public.seasons_belong_to_a_league() IS 'A season with nights keeps its league. Trigger only.';

--
-- FUNCTION: public.seasons_hold_their_nights_and_names()
--
CREATE FUNCTION public.seasons_hold_their_nights_and_names() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_name text := public.name_key(new.name);
  v_taken text;
  v_night record;
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if tg_op = 'INSERT' or v_name <> public.name_key(old.name) or new.league_id is distinct from old.league_id then
    perform pg_advisory_xact_lock(1936027987, hashtext(coalesce(new.league_id::text, '') || v_name));
    select s.name into v_taken
      from public.seasons s
     where s.id <> new.id
       and s.league_id is not distinct from new.league_id
       and public.name_key(s.name) = v_name
     limit 1;
    if found then
      raise exception 'There is already a season called %. Give this one a name of its own.', v_taken
        using errcode = 'FSN01';
    end if;
  end if;

  if tg_op = 'UPDATE' and (new.starts_on <> old.starts_on or new.ends_on <> old.ends_on) then
    select e.name, public.club_day(e.starts_at) as day
      into v_night
      from public.events e
     where e.season_id = new.id
       and public.club_day(e.starts_at) not between new.starts_on and new.ends_on
     order by e.starts_at
     limit 1;
    if found then
      raise exception '%, on %, is in this season. Keep the season''s days around it, or move the night to another season first.',
          v_night.name, public.day_in_words(v_night.day)
        using errcode = 'FSN01';
    end if;
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION seasons_hold_their_nights_and_names()
--
COMMENT ON FUNCTION public.seasons_hold_their_nights_and_names() IS 'Through the API, a season''s days hold every night in it, and no two seasons of one league share a name, told apart by name_key().';

--
-- FUNCTION: public.seasons_keep_their_format()
--
CREATE FUNCTION public.seasons_keep_their_format() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.format is distinct from old.format
     and exists (select 1 from public.events e where e.season_id = old.id) then
    raise exception '% has nights, so its format stays as it is.', old.name
      using errcode = 'FSN01',
            hint = 'A season''s format is chosen before its first night.';
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION seasons_keep_their_format()
--
COMMENT ON FUNCTION public.seasons_keep_their_format() IS 'Refuses a change to a season''s format once a night is in it (FSN01): its nights were made, paired and tabled as Swiss or Ladder nights. For everyone, not only through the API. Trigger function; not callable through the API.';

--
-- FUNCTION: public.seat_late_arrivals(uuid)
--
CREATE FUNCTION public.seat_late_arrivals(p_event uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_event public.events%rowtype;
  v_round uuid;
  v_ids uuid[];
  v_board integer;
  i integer := 1;
begin
  -- Any other kind of night is left alone, and not locked: this runs on every check-in.
  if not exists (select 1 from public.events e where e.id = p_event and e.format = 'casual') then
    return 0;
  end if;
  -- One at a time under the night's lock, held as a check-in holds it (no key update, so a
  -- sign-up for the night is not kept waiting), and read again once it is ours.
  select * into v_event from public.events where id = p_event for no key update;
  if v_event.format <> 'casual' or v_event.status <> 'open' then
    return 0;
  end if;
  select r.id into v_round from public.rounds r where r.event_id = p_event and r.number = 1;
  if v_round is null then
    return 0;
  end if;

  -- Checked in and on no board, the longest wait first.
  select array_agg(c.user_id order by c.checked_in_at, c.user_id)
    into v_ids
    from public.event_checkins c
   where c.event_id = p_event
     and not public.ban_in_force(c.user_id)
     and not exists (
       select 1 from public.games g
        where g.round_id = v_round and c.user_id in (g.white_id, g.black_id)
     );

  while i < coalesce(array_length(v_ids, 1), 0) loop
    -- The lowest board not in use: the next one, or one taken back from a no-show.
    select min(n) into v_board
      from generate_series(1, (select count(*)::integer + 1 from public.games g where g.round_id = v_round)) n
     where not exists (select 1 from public.games g where g.round_id = v_round and g.board = n);
    insert into public.games (round_id, board, white_id, black_id, kind)
    values (v_round, v_board, v_ids[i], v_ids[i + 1], 'casual');
    i := i + 2;
  end loop;
  return i - 1;
end;
$$;

--
-- COMMENT: public.FUNCTION seat_late_arrivals(p_event uuid)
--
COMMENT ON FUNCTION public.seat_late_arrivals(p_event uuid) IS 'On an open casual night that has been paired, pairs the players checked in and on no board, two at a time in the order they checked in, on the lowest boards not in use, the longer wait White. Answers how many it seated. Called by a check-in; no API role calls it.';

--
-- FUNCTION: public.seat_quads(uuid, jsonb, jsonb, jsonb, jsonb, jsonb, uuid)
--
CREATE FUNCTION public.seat_quads(p_event uuid, p_quads jsonb, p_boards jsonb, p_ladder jsonb, p_ladder_seen jsonb, p_checked_in jsonb, p_actor uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_role public.app_role := public.user_role(p_actor);
  v_event public.events%rowtype;
  v_section public.event_sections%rowtype;
  v_member public.event_section_members%rowtype;
  v_round public.rounds%rowtype;
  v_game public.games%rowtype;
  v_quad jsonb;
  v_board jsonb;
  v_player text;
  v_seat integer;
  v_sections jsonb := '{}'::jsonb;
  v_rounds jsonb := '{}'::jsonb;
  v_old jsonb;
begin
  if v_role = 'organizer' and not public.user_runs_night(p_actor, p_event) then
    raise exception 'only an admin, or an organizer listed for the night''s league, can do this' using errcode = '42501';
  end if;
  if v_role is null or v_role not in ('organizer', 'admin') then
    raise exception 'only an organizer or an admin can seat the quads' using errcode = '42501';
  end if;

  -- One seating at a time per night: a second call waits here, then finds the quads.
  select * into v_event from public.events where id = p_event for update;
  if not found then
    raise exception 'no event %', p_event using errcode = 'P0002';
  end if;
  if exists (select 1 from public.event_sections where event_id = p_event) then
    return jsonb_build_object('created', false);
  end if;
  if v_event.status <> 'open' or v_event.format <> 'ladder' then
    raise exception 'the event is not an open Ladder night' using errcode = 'FSC04';
  end if;
  if exists (select 1 from public.rounds where event_id = p_event) then
    raise exception 'the night has rounds and no quads' using errcode = 'FSC04';
  end if;

  -- Who is checked in, leaving out anyone a ban keeps out, as write_paired_round() compares it.
  if jsonb_typeof(p_checked_in) is distinct from 'array' then
    raise exception 'who is checked in is a list of players' using errcode = '22023';
  end if;
  if exists (
       (select s.id::uuid from jsonb_array_elements_text(p_checked_in) s(id)
        except
        select c.user_id from public.event_checkins c
         where c.event_id = p_event and not public.ban_in_force(c.user_id))
       union all
       (select c.user_id from public.event_checkins c
         where c.event_id = p_event and not public.ban_in_force(c.user_id)
        except
        select s.id::uuid from jsonb_array_elements_text(p_checked_in) s(id))) then
    raise exception 'who is checked in changed while the quads were being seated' using errcode = 'FSC01';
  end if;

  -- The quads seat everyone checked in, once each.
  if jsonb_typeof(p_quads) is distinct from 'array' or jsonb_array_length(p_quads) = 0 then
    raise exception 'a seating needs at least one quad' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_array_elements(p_quads) q, jsonb_array_elements_text(q -> 'players') p)
       <> (select count(distinct p) from jsonb_array_elements(p_quads) q, jsonb_array_elements_text(q -> 'players') p)
     or exists (
       (select p::uuid from jsonb_array_elements(p_quads) q, jsonb_array_elements_text(q -> 'players') p
        except select s.id::uuid from jsonb_array_elements_text(p_checked_in) s(id))
       union all
       (select s.id::uuid from jsonb_array_elements_text(p_checked_in) s(id)
        except select p::uuid from jsonb_array_elements(p_quads) q, jsonb_array_elements_text(q -> 'players') p)) then
    raise exception 'the quads must seat everyone checked in, once each' using errcode = '22023';
  end if;
  -- Every game is between two players of the quad it names, and nobody plays twice in a round.
  if jsonb_typeof(p_boards) is distinct from 'array' or jsonb_array_length(p_boards) = 0 then
    raise exception 'a seating needs at least one game' using errcode = '22023';
  end if;
  if exists (
       select 1
         from jsonb_array_elements(p_boards) b
        where not exists (
          select 1 from jsonb_array_elements(p_quads) q
           where (q ->> 'number')::integer = (b ->> 'quad')::integer
             and q -> 'players' ? (b ->> 'white') and q -> 'players' ? (b ->> 'black')
             and b ->> 'white' <> b ->> 'black'))
     or exists (
       select 1
         from jsonb_array_elements(p_boards) b, lateral (values (b ->> 'white'), (b ->> 'black')) p(id)
        group by (b ->> 'round'), p.id
       having count(*) > 1) then
    raise exception 'a game is not between two players of its quad, or a player is on two boards in a round'
      using errcode = '22023';
  end if;

  -- The ladder: the season's as it was read, with tonight's newcomers on it. A night of no season
  -- has no ladder to join.
  if v_event.season_id is not null then
    if not public.hold_the_ladder(v_event.season_id, p_ladder_seen) then
      raise exception 'the ladder changed while the quads were being seated' using errcode = 'FSC01';
    end if;
    if exists (
      select 1 from public.events e
       where e.season_id = v_event.season_id and e.id <> p_event and e.status = 'open'
         and exists (select 1 from public.event_sections s where s.event_id = e.id)) then
      raise exception 'another night of the season is seated and not closed' using errcode = 'FSC01';
    end if;
    if jsonb_typeof(p_ladder) is distinct from 'array'
       or (select count(*) from jsonb_array_elements_text(p_ladder)) <> (select count(distinct x) from jsonb_array_elements_text(p_ladder) x)
       or exists (select x from jsonb_array_elements_text(p_ladder_seen) x except select y from jsonb_array_elements_text(p_ladder) y)
       or exists (
         select x::uuid from jsonb_array_elements_text(p_ladder) x
         except
         (select y::uuid from jsonb_array_elements_text(p_ladder_seen) y
          union
          select s.id::uuid from jsonb_array_elements_text(p_checked_in) s(id)))
       or exists (select s.id from jsonb_array_elements_text(p_checked_in) s(id) except select x from jsonb_array_elements_text(p_ladder) x) then
      raise exception 'the new ladder must be the old one with tonight''s newcomers on it' using errcode = '22023';
    end if;

    v_old := public.ladder_snapshot(v_event.season_id);
    insert into public.ladder_positions (season_id, user_id, rank, quad, as_of_event_id, missed_weeks)
    select v_event.season_id, x.id::uuid, x.place, (x.place - 1) / 4 + 1, p_event, 0
      from jsonb_array_elements_text(p_ladder) with ordinality x(id, place)
    on conflict (season_id, user_id) do update
      set rank = excluded.rank, quad = excluded.quad, updated_at = now();
    insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
    values (p_actor, v_role, 'ladder_positions', v_event.season_id::text,
            case when v_old = '[]'::jsonb then 'INSERT' else 'UPDATE' end,
            nullif(v_old, '[]'::jsonb), public.ladder_snapshot(v_event.season_id));
  end if;

  -- The quads, and who sits where in each.
  for v_quad in select value from jsonb_array_elements(p_quads) order by (value ->> 'number')::integer loop
    insert into public.event_sections (event_id, number, label)
    values (p_event, (v_quad ->> 'number')::smallint, v_quad ->> 'label')
    returning * into v_section;
    insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
    values (p_actor, v_role, 'event_sections', v_section.id::text, 'INSERT', null, to_jsonb(v_section));
    v_sections := v_sections || jsonb_build_object(v_quad ->> 'number', v_section.id);
    v_seat := 0;
    for v_player in select value from jsonb_array_elements_text(v_quad -> 'players') loop
      v_seat := v_seat + 1;
      insert into public.event_section_members (event_id, section_id, user_id, seat)
      values (p_event, v_section.id, v_player::uuid, v_seat)
      returning * into v_member;
      insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
      values (p_actor, v_role, 'event_section_members', v_section.id::text || ':' || v_player, 'INSERT', null, to_jsonb(v_member));
    end loop;
  end loop;

  -- Every round of the night, each holding every quad's games of that round. The quads play at
  -- their own pace, so every round is under way from the start. Each quad is a round robin.
  for v_seat in
    select n from generate_series(1, (select max((b ->> 'round')::integer) from jsonb_array_elements(p_boards) b)) n
  loop
    insert into public.rounds (event_id, number, status, started_at, pairing)
    values (p_event, v_seat, 'in_progress', now(), 'round_robin')
    returning * into v_round;
    insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
    values (p_actor, v_role, 'rounds', v_round.id::text, 'INSERT', null, to_jsonb(v_round));
    v_rounds := v_rounds || jsonb_build_object(v_seat::text, v_round.id);
  end loop;

  for v_board in
    select value from jsonb_array_elements(p_boards)
     order by (value ->> 'round')::integer, (value ->> 'board')::integer
  loop
    insert into public.games (round_id, board, section_id, white_id, black_id)
    values (
      (v_rounds ->> (v_board ->> 'round'))::uuid,
      (v_board ->> 'board')::smallint,
      (v_sections ->> (v_board ->> 'quad'))::uuid,
      (v_board ->> 'white')::uuid,
      (v_board ->> 'black')::uuid
    )
    returning * into v_game;
    insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
    values (p_actor, v_role, 'games', v_game.id::text, 'INSERT', null, to_jsonb(v_game));
  end loop;

  return jsonb_build_object('created', true);
end;
$$;

--
-- COMMENT: public.FUNCTION seat_quads(p_event uuid, p_quads jsonb, p_boards jsonb, p_ladder jsonb, p_ladder_seen jsonb, p_checked_in jsonb, p_actor uuid)
--
COMMENT ON FUNCTION public.seat_quads(p_event uuid, p_quads jsonb, p_boards jsonb, p_ladder jsonb, p_ladder_seen jsonb, p_checked_in jsonb, p_actor uuid) IS 'Seats an open Ladder night in one transaction, for the seat-quads edge function: p_quads [{number, label, players}] become event_sections and their members in seat order; p_boards [{quad, round, board, white, black}] become every game of the night, one rounds row per round number holding every quad''s games of it, each game naming its section; and p_ladder, the season''s ladder top first with tonight''s newcomers on it, is written to ladder_positions. Audited against p_actor. Refuses FSC01 when p_checked_in is not who is checked in, p_ladder_seen is not the season''s ladder as it is, or another night of the season is seated and open; FSC04 for a night that is not an open Ladder night. Returns {created}; false when the night was seated already, and nothing changes. Service role only.';

--
-- FUNCTION: public.section_round_ready(uuid)
--
CREATE FUNCTION public.section_round_ready(p_section uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce((
    select e.status = 'open'
       and e.format = 'swiss'
       and e.auto_rounds
       and not (s.number = any(e.held_sections))
       and latest.number is not null
       and latest.number < coalesce((e.settings ->> 'rounds')::integer, 5)
       and not exists (
         select 1
           from public.games g
           join public.rounds r on r.id = g.round_id
          where r.section_id = s.id
            and (g.result_status in ('pending', 'flagged')
                 or exists (select 1 from public.no_show_claims c where c.game_id = g.id and c.status = 'pending'))
       )
      from public.event_sections s
      join public.events e on e.id = s.event_id
      left join lateral (select max(r.number) as number from public.rounds r where r.section_id = s.id) latest on true
     where s.id = p_section
  ), false);
$$;

--
-- COMMENT: public.FUNCTION section_round_ready(p_section uuid)
--
COMMENT ON FUNCTION public.section_round_ready(p_section uuid) IS 'Whether a section''s next round would be paired by itself now: its night open, a Swiss night starting rounds by itself, the section not held, a round of it paired and another planned, and every game of its rounds settled enough to pair on. Used by round_ready_to_pair().';

--
-- FUNCTION: public.sees_members()
--
CREATE FUNCTION public.sees_members() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select (select auth.uid()) is not null
     and not exists (
       select 1 from public.player_bans b
        where b.player_id = (select auth.uid())
          and b.lifted_at is null
          and b.starts_at <= now()
          and (b.ends_at is null or b.ends_at > now())
     )
     and (
       public.is_organizer()
       or exists (select 1 from public.club_settings s where not s.first_checkin_gate)
       or exists (select 1 from public.first_checkins f where f.user_id = (select auth.uid()))
     );
$$;

--
-- COMMENT: public.FUNCTION sees_members()
--
COMMENT ON FUNCTION public.sees_members() IS 'Whether the caller reads other members'' data: not while a ban is in force; otherwise an organizer or admin, an account that has checked in to a night, or anyone signed in while the first-check-in gate is off (club_settings).';

--
-- FUNCTION: public.set_organizer_as(uuid, uuid, boolean)
--
CREATE FUNCTION public.set_organizer_as(p_actor uuid, p_player uuid, p_organizer boolean) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_role text := current_setting('role');
  v_claims text := public.speak_for(p_actor);
  v_rows integer;
begin
  perform set_config('role', 'authenticated', true);
  update public.roles r
     set role = (case when p_organizer then 'organizer' else 'player' end)::public.app_role,
         granted_by = p_actor
   where r.user_id = p_player
     and r.role = (case when p_organizer then 'player' else 'organizer' end)::public.app_role;
  get diagnostics v_rows = row_count;
  perform set_config('role', v_role, true);
  perform public.stop_speaking(v_claims);
  return jsonb_build_object('changed', v_rows = 1);
end;
$$;

--
-- COMMENT: public.FUNCTION set_organizer_as(p_actor uuid, p_player uuid, p_organizer boolean)
--
COMMENT ON FUNCTION public.set_organizer_as(p_actor uuid, p_player uuid, p_organizer boolean) IS 'For the people function: p_actor makes p_player an organizer, or a player again. Written as p_actor, so the roles policy (admins only, never an admin''s row) and triggers decide as they did for the browser. Answers {changed}: false when the row was not at the role the change starts from. Service role only.';

--
-- FUNCTION: public.set_result_as(uuid, uuid, public.result_status, public.game_result, public.game_result)
--
CREATE FUNCTION public.set_result_as(p_actor uuid, p_game uuid, p_seen_status public.result_status, p_result public.game_result DEFAULT NULL::public.game_result, p_seen_result public.game_result DEFAULT NULL::public.game_result) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_before jsonb := public.round_ready_to_pair(p_game);
  v_role text := current_setting('role');
  v_claims text := public.speak_for(p_actor);
  v_rows integer;
begin
  perform set_config('role', 'authenticated', true);
  if p_result is null then
    update public.games g set result_status = 'pending'
     where g.id = p_game and g.result_status = p_seen_status and g.result is not distinct from p_seen_result;
  else
    update public.games g set result = p_result, result_status = 'final'
     where g.id = p_game and g.result_status = p_seen_status and g.result is not distinct from p_seen_result;
  end if;
  get diagnostics v_rows = row_count;
  perform set_config('role', v_role, true);
  perform public.stop_speaking(v_claims);
  return jsonb_build_object('changed', v_rows = 1, 'due', public.newly_ready(v_before, public.round_ready_to_pair(p_game)));
end;
$$;

--
-- COMMENT: public.FUNCTION set_result_as(p_actor uuid, p_game uuid, p_seen_status public.result_status, p_result public.game_result, p_seen_result public.game_result)
--
COMMENT ON FUNCTION public.set_result_as(p_actor uuid, p_game uuid, p_seen_status public.result_status, p_result public.game_result, p_seen_result public.game_result) IS 'For settle-result: p_actor sets a game''s result as final at p_result, or with p_result null sends it back to no result, if it is still as their screen saw it (p_seen_status, p_seen_result: null for no result). Written as them, so the games policy and triggers decide as they did for the browser. Answers {changed, due}. Service role only.';

--
-- FUNCTION: public.set_updated_at()
--
CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  new.updated_at := now();
  return new;
end;
$$;

--
-- FUNCTION: public.settle_claim_as(uuid, uuid, boolean)
--
CREATE FUNCTION public.settle_claim_as(p_actor uuid, p_claim uuid, p_upheld boolean) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_game uuid := (select c.game_id from public.no_show_claims c where c.id = p_claim);
  v_before jsonb := public.round_ready_to_pair(v_game);
  v_role text := current_setting('role');
  v_claims text := public.speak_for(p_actor);
  v_rows integer;
begin
  if p_upheld is null then
    raise exception 'say whether the claim is upheld' using errcode = '22023';
  end if;
  perform set_config('role', 'authenticated', true);
  update public.no_show_claims c
     set status = case when p_upheld then 'confirmed'::public.claim_status else 'rejected'::public.claim_status end
   where c.id = p_claim and c.status = 'pending';
  get diagnostics v_rows = row_count;
  perform set_config('role', v_role, true);
  perform public.stop_speaking(v_claims);
  return jsonb_build_object('changed', v_rows = 1, 'due', public.newly_ready(v_before, public.round_ready_to_pair(v_game)));
end;
$$;

--
-- COMMENT: public.FUNCTION settle_claim_as(p_actor uuid, p_claim uuid, p_upheld boolean)
--
COMMENT ON FUNCTION public.settle_claim_as(p_actor uuid, p_claim uuid, p_upheld boolean) IS 'For settle-result: p_actor upholds (p_upheld) or rejects a pending no-show claim, written as them, so the claims policy and triggers decide as they did for the browser. Answers {changed, due}. Service role only.';

--
-- FUNCTION: public.settle_dispute(uuid)
--
CREATE FUNCTION public.settle_dispute(p_game uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_game public.games%rowtype;
  v_rows integer;
begin
  -- Through the functions alone: settle-result calls this as the organizer, and pairs
  -- the next round if it finishes one.
  if (select auth.role()) in ('anon', 'authenticated')
     and coalesce(current_setting('fscc.through_the_functions', true), '') <> 'on' then
    raise exception 'This is written through the club''s functions, not directly (%).', 'settle_dispute'
      using errcode = '42501';
  end if;
  if not coalesce(public.runs_game(p_game), false) then
    raise exception 'only an organizer or an admin settles a dispute' using errcode = '42501';
  end if;
  select * into v_game from public.games where id = p_game for no key update;
  if not found then
    raise exception 'no game %', p_game using errcode = 'P0002';
  end if;
  if v_game.result_status = 'flagged' then
    update public.games
       set result_status = 'final',
           finalized_by = (select auth.uid()),
           finalized_at = now()
     where id = p_game;
    return jsonb_build_object('settled', true);
  end if;
  update public.result_flags set superseded_at = now()
   where game_id = p_game and superseded_at is null;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('settled', v_rows > 0);
end;
$$;

--
-- COMMENT: public.FUNCTION settle_dispute(p_game uuid)
--
COMMENT ON FUNCTION public.settle_dispute(p_game uuid) IS 'An organizer or an admin keeps a disputed result as it is: the live dispute is retired. Returns {settled}; false when there was none. Setting another result retires it too (games_retire_dispute_on_change()).';

--
-- FUNCTION: public.settle_dispute_as(uuid, uuid)
--
CREATE FUNCTION public.settle_dispute_as(p_actor uuid, p_game uuid) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_before jsonb := public.round_ready_to_pair(p_game);
  v_claims text := public.speak_for(p_actor);
  v_answer jsonb;
begin
  v_answer := public.settle_dispute(p_game);
  perform public.stop_speaking(v_claims);
  return v_answer || jsonb_build_object('due', public.newly_ready(v_before, public.round_ready_to_pair(p_game)));
end;
$$;

--
-- COMMENT: public.FUNCTION settle_dispute_as(p_actor uuid, p_game uuid)
--
COMMENT ON FUNCTION public.settle_dispute_as(p_actor uuid, p_game uuid) IS 'For settle-result: settle_dispute() as p_actor. Answers {settled, due}. Service role only.';

--
-- FUNCTION: public.settle_night(uuid, uuid, public.app_role)
--
CREATE FUNCTION public.settle_night(p_event uuid, p_actor uuid, p_role public.app_role) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_unsettled text;
  v_round public.rounds%rowtype;
  v_closed public.rounds%rowtype;
  v_old jsonb;
begin
  perform 1
     from public.games g
     join public.rounds r on r.id = g.round_id
    where r.event_id = p_event
    order by r.number, g.board, g.id
      for no key update of g;

  select string_agg(format('round %s board %s', number, board), ', ' order by number, board) into v_unsettled
    from (
      select r.number, g.board
        from public.games g
        join public.rounds r on r.id = g.round_id
       where r.event_id = p_event
         and (g.result_status in ('pending', 'flagged')
              or exists (select 1 from public.no_show_claims c where c.game_id = g.id and c.status = 'pending')
              or exists (select 1 from public.result_flags f where f.game_id = g.id and f.superseded_at is null))
    ) unsettled;
  if v_unsettled is not null then
    raise exception 'the night has games that are not settled: %', v_unsettled using errcode = 'FSC02';
  end if;

  for v_round in select * from public.rounds where event_id = p_event order by number loop
    select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb) into v_old
      from public.games g
     where g.round_id = v_round.id and g.result_status = 'submitted';
    perform public.finalize_round_results(v_round.id);
    insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
    select p_actor, p_role, 'games', g.id::text, 'UPDATE', o.value, to_jsonb(g)
      from jsonb_array_elements(v_old) o
      join public.games g on g.id = (o.value ->> 'id')::uuid;

    if v_round.status <> 'complete' then
      update public.rounds set status = 'complete', completed_at = coalesce(completed_at, now())
       where id = v_round.id
      returning * into v_closed;
      insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
      values (p_actor, p_role, 'rounds', v_round.id::text, 'UPDATE', to_jsonb(v_round), to_jsonb(v_closed));
    end if;
  end loop;

  select string_agg(format('round %s board %s', number, board), ', ' order by number, board) into v_unsettled
    from (
      select r.number, g.board
        from public.games g
        join public.rounds r on r.id = g.round_id
       where r.event_id = p_event
         and (g.result_status <> 'final'
              or exists (select 1 from public.no_show_claims c where c.game_id = g.id and c.status = 'pending'))
    ) unsettled;
  if v_unsettled is not null then
    raise exception 'the night has games that are not settled: %', v_unsettled using errcode = 'FSC02';
  end if;
end;
$$;

--
-- FUNCTION: public.sign_up_as(uuid, uuid, uuid)
--
CREATE FUNCTION public.sign_up_as(p_actor uuid, p_event uuid, p_player uuid) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_role text := current_setting('role');
  v_claims text := public.speak_for(p_actor);
  v_rows integer;
begin
  perform set_config('role', 'authenticated', true);
  insert into public.event_signups (event_id, user_id) values (p_event, p_player)
  on conflict (event_id, user_id) do nothing;
  get diagnostics v_rows = row_count;
  perform set_config('role', v_role, true);
  perform public.stop_speaking(v_claims);
  return jsonb_build_object('created', v_rows = 1);
end;
$$;

--
-- COMMENT: public.FUNCTION sign_up_as(p_actor uuid, p_event uuid, p_player uuid)
--
COMMENT ON FUNCTION public.sign_up_as(p_actor uuid, p_event uuid, p_player uuid) IS 'For sign-up: p_actor signs p_player up for a night, written as p_actor, so the sign-ups policy and triggers decide as they did for the browser (the waitlist, bans, the confirmation email). Answers {created}. Service role only.';

--
-- FUNCTION: public.sign_up_for_season_as(uuid, uuid)
--
CREATE FUNCTION public.sign_up_for_season_as(p_actor uuid, p_season uuid) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_role text := current_setting('role');
  v_claims text := public.speak_for(p_actor);
  v_rows integer;
begin
  perform set_config('role', 'authenticated', true);
  insert into public.season_signups (season_id, user_id) values (p_season, p_actor)
  on conflict (season_id, user_id) do nothing;
  get diagnostics v_rows = row_count;
  perform set_config('role', v_role, true);
  perform public.stop_speaking(v_claims);
  return jsonb_build_object('created', v_rows = 1);
end;
$$;

--
-- COMMENT: public.FUNCTION sign_up_for_season_as(p_actor uuid, p_season uuid)
--
COMMENT ON FUNCTION public.sign_up_for_season_as(p_actor uuid, p_season uuid) IS 'For sign-up: p_actor signs up for a season, written as them, so the season sign-ups policy and triggers decide as they did for the browser. Answers {created}. Service role only.';

--
-- FUNCTION: public.signing_up_by_season()
--
CREATE FUNCTION public.signing_up_by_season() RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$ select coalesce(current_setting('fscc.signing_up_by_season', true), '') = 'on' $$;

--
-- COMMENT: public.FUNCTION signing_up_by_season()
--
COMMENT ON FUNCTION public.signing_up_by_season() IS 'True while a season trigger is writing sign-ups, so they send no email of their own. Triggers only.';

--
-- FUNCTION: public.skip_night_feedback(uuid)
--
CREATE FUNCTION public.skip_night_feedback(p_event uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform public.night_feedback_take_turn(p_event);
end;
$$;

--
-- COMMENT: public.FUNCTION skip_night_feedback(p_event uuid)
--
COMMENT ON FUNCTION public.skip_night_feedback(p_event uuid) IS 'A player skips the question about a night they played: their turn is used and no answer is stored. Refuses as night_feedback_take_turn() does.';

--
-- FUNCTION: public.spaces_release_at(timestamp with time zone, integer)
--
CREATE FUNCTION public.spaces_release_at(p_starts_at timestamp with time zone, p_grace_minutes integer) RETURNS timestamp with time zone
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select p_starts_at + make_interval(mins => p_grace_minutes);
$$;

--
-- COMMENT: public.FUNCTION spaces_release_at(p_starts_at timestamp with time zone, p_grace_minutes integer)
--
COMMENT ON FUNCTION public.spaces_release_at(p_starts_at timestamp with time zone, p_grace_minutes integer) IS 'When a night''s unclaimed spaces are released, given its start and its grace in minutes: the start plus the grace.';

--
-- FUNCTION: public.spaces_taken(uuid, boolean)
--
CREATE FUNCTION public.spaces_taken(p_event uuid, p_released boolean) RETURNS integer
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select count(*)::integer
    from (
      select c.user_id from public.event_checkins c where c.event_id = p_event
      union
      select s.user_id from public.event_signups s
       where s.event_id = p_event and s.place = 'in' and not p_released
    ) held;
$$;

--
-- COMMENT: public.FUNCTION spaces_taken(p_event uuid, p_released boolean)
--
COMMENT ON FUNCTION public.spaces_taken(p_event uuid, p_released boolean) IS 'How many hold a space on a night: with a space or checked in, or, once the spaces are released, checked in.';

--
-- FUNCTION: public.speak_for(uuid)
--
CREATE FUNCTION public.speak_for(p_actor uuid) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_was text := coalesce(current_setting('request.jwt.claims', true), '');
begin
  if p_actor is null then
    raise exception 'say who the write is for' using errcode = '22023';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', p_actor, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  perform set_config('fscc.through_the_functions', 'on', true);
  return v_was;
end;
$$;

--
-- COMMENT: public.FUNCTION speak_for(p_actor uuid)
--
COMMENT ON FUNCTION public.speak_for(p_actor uuid) IS 'For the functions'' writes: signs the transaction in as p_actor, so auth.uid() and every policy and trigger answer for them, and marks the writes as the functions'' own. Answers the claims there were, for stop_speaking(). Service role only.';

--
-- FUNCTION: public.stop_speaking(text)
--
CREATE FUNCTION public.stop_speaking(p_was text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  perform set_config('request.jwt.claims', coalesce(p_was, ''), true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('fscc.through_the_functions', '', true);
end;
$$;

--
-- COMMENT: public.FUNCTION stop_speaking(p_was text)
--
COMMENT ON FUNCTION public.stop_speaking(p_was text) IS 'Ends speak_for(): puts the claims back and the writes are no longer the functions'' own. Service role only.';

--
-- FUNCTION: public.swap_players(uuid, uuid, uuid, uuid)
--
CREATE FUNCTION public.swap_players(p_first_game uuid, p_first uuid, p_second_game uuid, p_second uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_role public.app_role := public.user_role((select auth.uid()));
  v_event_id uuid;
  v_event public.events%rowtype;
  v_round public.rounds%rowtype;
  v_a public.games%rowtype;
  v_b public.games%rowtype;
  v_started text;
begin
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

--
-- COMMENT: public.FUNCTION swap_players(p_first_game uuid, p_first uuid, p_second_game uuid, p_second uuid)
--
COMMENT ON FUNCTION public.swap_players(p_first_game uuid, p_first uuid, p_second_game uuid, p_second uuid) IS 'An organizer or an admin swaps two players'' seats in the latest round of an open Swiss night before either game has a result, a report, a dispute or a claim: each takes the other''s board and colour. Both players on one game flips its colours. Each game is named as the screen saw it: a player no longer on it refuses (FSC01). Other refusals: 42501, 22023, FSC02 (a game has started), FSC03 (not the latest round), FSC04 (not an open Swiss round, a bye, or games not alike). Audited by the games trigger. Returns {swapped, flipped}.';

--
-- FUNCTION: public.take_down_club_note(uuid)
--
CREATE FUNCTION public.take_down_club_note(p_note uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not public.is_organizer() then
    raise exception 'only an organizer or an admin can take a note down' using errcode = '42501';
  end if;
  update public.club_notes set taken_down_at = now() where id = p_note and taken_down_at is null;
  return found;
end;
$$;

--
-- COMMENT: public.FUNCTION take_down_club_note(p_note uuid)
--
COMMENT ON FUNCTION public.take_down_club_note(p_note uuid) IS 'An organizer or an admin takes the current note down, so nobody sees it any more. Returns false, and changes nothing, when it was already down or there is no such note.';

--
-- FUNCTION: public.terms_version()
--
CREATE FUNCTION public.terms_version() RETURNS integer
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select 1;
$$;

--
-- COMMENT: public.FUNCTION terms_version()
--
COMMENT ON FUNCTION public.terms_version() IS 'The version of the rules of engagement and terms of use players agree to now. TERMS_VERSION in apps/web/src/terms/terms.ts must say the same: a test compares them. Raising it asks every player again, once.';

--
-- FUNCTION: public.unpair_round(uuid, integer, uuid, integer)
--
CREATE FUNCTION public.unpair_round(p_event uuid, p_number integer, p_actor uuid, p_section integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_role public.app_role := public.user_role(p_actor);
  v_event public.events%rowtype;
  v_round public.rounds%rowtype;
  v_own public.event_sections%rowtype;
  v_before public.rounds%rowtype;
  v_reopened public.rounds%rowtype;
  v_ids uuid[];
  v_touched text;
  v_sectioned boolean;
begin
  if v_role = 'organizer' and not public.user_runs_night(p_actor, p_event) then
    raise exception 'only an admin, or an organizer listed for the night''s league, can do this' using errcode = '42501';
  end if;
  if v_role is null or v_role not in ('organizer', 'admin') then
    raise exception 'only an organizer or an admin can unpair a round' using errcode = '42501';
  end if;

  select * into v_event from public.events where id = p_event for update;
  if not found then
    raise exception 'no event %', p_event using errcode = 'P0002';
  end if;

  v_sectioned := v_event.format = 'swiss' and v_event.settings ? 'split_rating';
  if p_section is not null and not v_sectioned then
    raise exception 'a night of one section has no sections to unpair in' using errcode = '22023';
  end if;
  if v_sectioned and p_number > 1 then
    if p_section is null then
      raise exception 'from round 2 each section of a night in sections takes back its own rounds: name the section'
        using errcode = '22023';
    end if;
    select * into v_own from public.event_sections where event_id = p_event and number = p_section;
    select array_agg(id) into v_ids from public.rounds where section_id = v_own.id and number = p_number;
  else
    -- The night's round, or round 1 of a night in sections, which is one for each section.
    select array_agg(id) into v_ids from public.rounds where event_id = p_event and number = p_number;
  end if;
  if v_ids is null then
    -- Already gone: unpairing twice is not a failure.
    return jsonb_build_object('deleted', false);
  end if;
  select * into v_round from public.rounds where id = v_ids[1];

  if v_event.status <> 'open' then
    raise exception 'the event is not open' using errcode = 'FSC04';
  end if;
  -- A Ladder night's rounds come with its quads, and go with them (unseat_quads()).
  if v_event.format = 'ladder' then
    raise exception 'a Ladder night''s rounds are taken back with its seating' using errcode = 'FSC04';
  end if;
  if v_own.id is not null then
    if exists (select 1 from public.rounds where section_id = v_own.id and number > p_number) then
      raise exception 'only the section''s latest round can be unpaired' using errcode = 'FSC03';
    end if;
  elsif exists (select 1 from public.rounds where event_id = p_event and number > p_number) then
    if v_sectioned then
      raise exception 'round 1 of a night in sections is taken back only while neither section has paired round 2'
        using errcode = 'FSC03';
    end if;
    raise exception 'only the latest round can be unpaired' using errcode = 'FSC03';
  end if;

  -- The round's games, in board order, before looking at them. A report or
  -- a no-show claim never touches the night, so one on its way was not seen, and the delete below
  -- waited for it and then took it with the round. Held, it is waited for and then seen. For
  -- update, the lock the delete takes: a report that comes after waits at its game before it
  -- holds anything the delete would wait for, and is refused once the game is gone.
  perform 1
     from public.games g
    where g.round_id = any(v_ids)
    order by g.board, g.id
      for update of g;

  -- Untouched: no played game has a result, a report or a claim. The bye's point does not count.
  select string_agg(board::text, ', ' order by board) into v_touched
    from (
      select distinct g.board
        from public.games g
       where g.round_id = any(v_ids)
         and ((g.black_id is not null and g.result_status <> 'pending')
              or exists (select 1 from public.result_submissions s where s.game_id = g.id)
              or exists (select 1 from public.no_show_claims c where c.game_id = g.id))
    ) touched;
  if v_touched is not null then
    raise exception 'round % has started: board %', p_number, v_touched using errcode = 'FSC02';
  end if;

  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
  select p_actor, v_role, 'games', g.id::text, 'DELETE', to_jsonb(g), null
    from public.games g where g.round_id = any(v_ids);
  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
  select p_actor, v_role, 'rounds', r.id::text, 'DELETE', to_jsonb(r), null
    from public.rounds r where r.id = any(v_ids);
  delete from public.rounds where id = any(v_ids);

  -- A night in sections: a player first placed by this round has no game left, and
  -- is placed again, by their rating then, when they are next paired. With round 1 gone, so are the
  -- sections, and the split can be changed again.
  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
  select p_actor, v_role, 'event_section_members', m.section_id::text || ':' || m.user_id::text, 'DELETE', to_jsonb(m), null
    from public.event_section_members m
   where m.event_id = p_event
     and not exists (select 1 from public.games g join public.rounds r on r.id = g.round_id
                      where r.event_id = p_event and m.user_id in (g.white_id, g.black_id));
  delete from public.event_section_members m
   where m.event_id = p_event
     and not exists (select 1 from public.games g join public.rounds r on r.id = g.round_id
                      where r.event_id = p_event and m.user_id in (g.white_id, g.black_id));
  if not exists (select 1 from public.rounds r where r.event_id = p_event) then
    insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
    select p_actor, v_role, 'event_sections', s.id::text, 'DELETE', to_jsonb(s), null
      from public.event_sections s where s.event_id = p_event;
    delete from public.event_sections where event_id = p_event;
  end if;

  -- The round before is being played again, as far as the night (or the section) is concerned.
  select * into v_before from public.rounds
   where event_id = p_event and number = p_number - 1 and section_id is not distinct from v_round.section_id;
  if found and v_before.status = 'complete' then
    update public.rounds set status = 'in_progress', completed_at = null
     where id = v_before.id
    returning * into v_reopened;
    insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
    values (p_actor, v_role, 'rounds', v_before.id::text, 'UPDATE', to_jsonb(v_before), to_jsonb(v_reopened));
  end if;

  return jsonb_build_object('deleted', true);
end;
$$;

--
-- COMMENT: public.FUNCTION unpair_round(p_event uuid, p_number integer, p_actor uuid, p_section integer)
--
COMMENT ON FUNCTION public.unpair_round(p_event uuid, p_number integer, p_actor uuid, p_section integer) IS 'Deletes the latest round of an open night while none of its games has a result, a report or a no-show claim (a bye''s point does not count), for the unpair-round edge function. On a night in sections each section has rounds of its own: from round 2 p_section names the section whose latest round goes (22023 without it); round 1 goes for both sections at once, only while neither has paired round 2 (FSC03), and takes the two sections with it; players left with no game in the night lose their places. Refuses FSC04 for a night that is not open and for a Ladder night, whose rounds go with its seating (unseat_quads()); FSC03 for a round that is not the latest; FSC02 once one has started. Returns {deleted}; false when the round was already gone. Service role only.';

--
-- FUNCTION: public.unseat_quads(uuid, uuid)
--
CREATE FUNCTION public.unseat_quads(p_event uuid, p_actor uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_role public.app_role := public.user_role(p_actor);
  v_event public.events%rowtype;
  v_touched text;
  v_old jsonb;
begin
  if v_role = 'organizer' and not public.user_runs_night(p_actor, p_event) then
    raise exception 'only an admin, or an organizer listed for the night''s league, can do this' using errcode = '42501';
  end if;
  if v_role is null or v_role not in ('organizer', 'admin') then
    raise exception 'only an organizer or an admin can take the seating back' using errcode = '42501';
  end if;

  select * into v_event from public.events where id = p_event for update;
  if not found then
    raise exception 'no event %', p_event using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.event_sections where event_id = p_event) then
    return jsonb_build_object('deleted', false);
  end if;
  if v_event.status <> 'open' or v_event.format <> 'ladder' then
    raise exception 'the event is not an open Ladder night' using errcode = 'FSC04';
  end if;

  -- Every game of the night, held for update as unpair_round() holds a round's, before looking: a
  -- report on its way is waited for and then seen, and one after waits at its game and is refused
  -- once the game is gone.
  perform 1
     from public.games g
     join public.rounds r on r.id = g.round_id
    where r.event_id = p_event
    order by r.number, g.board, g.id
      for update of g;
  select string_agg(format('round %s board %s', r.number, g.board), ', ' order by r.number, g.board) into v_touched
    from public.games g
    join public.rounds r on r.id = g.round_id
   where r.event_id = p_event
     and (g.result_status <> 'pending'
          or exists (select 1 from public.result_submissions s where s.game_id = g.id)
          or exists (select 1 from public.no_show_claims c where c.game_id = g.id));
  if v_touched is not null then
    raise exception 'the night has started: %', v_touched using errcode = 'FSC02';
  end if;

  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
  select p_actor, v_role, 'games', g.id::text, 'DELETE', to_jsonb(g), null
    from public.games g join public.rounds r on r.id = g.round_id
   where r.event_id = p_event;
  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
  select p_actor, v_role, 'rounds', r.id::text, 'DELETE', to_jsonb(r), null
    from public.rounds r where r.event_id = p_event;
  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
  select p_actor, v_role, 'event_section_members', m.section_id::text || ':' || m.user_id::text, 'DELETE', to_jsonb(m), null
    from public.event_section_members m where m.event_id = p_event;
  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
  select p_actor, v_role, 'event_sections', s.id::text, 'DELETE', to_jsonb(s), null
    from public.event_sections s where s.event_id = p_event;
  delete from public.rounds where event_id = p_event;
  delete from public.event_sections where event_id = p_event;

  -- Tonight's newcomers leave the ladder again; nobody else on it moved.
  if v_event.season_id is not null then
    perform public.hold_the_ladder(v_event.season_id, null);
    v_old := public.ladder_snapshot(v_event.season_id);
    delete from public.ladder_positions where season_id = v_event.season_id and as_of_event_id = p_event;
    perform public.renumber_the_ladder(v_event.season_id);
    if public.ladder_snapshot(v_event.season_id) is distinct from v_old then
      insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
      values (p_actor, v_role, 'ladder_positions', v_event.season_id::text, 'UPDATE', v_old,
              public.ladder_snapshot(v_event.season_id));
    end if;
  end if;

  return jsonb_build_object('deleted', true);
end;
$$;

--
-- COMMENT: public.FUNCTION unseat_quads(p_event uuid, p_actor uuid)
--
COMMENT ON FUNCTION public.unseat_quads(p_event uuid, p_actor uuid) IS 'Takes an open Ladder night''s seating back in one transaction, for seat-quads with undo: every round and game, every quad and its members, and the ladder places of tonight''s newcomers, the ladder ranked again. Refuses FSC02 once any game has a result, a report or a no-show claim, FSC04 for a night that is not an open Ladder night. Audited against p_actor. Returns {deleted}; false when nothing was seated. Service role only.';

--
-- FUNCTION: public.unsubscribe_calendar_emails(text)
--
CREATE FUNCTION public.unsubscribe_calendar_emails(p_token text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_user uuid;
begin
  select t.user_id into v_user from public.calendar_tokens t where t.link_token = p_token;
  if v_user is null then
    return false;
  end if;
  update public.profiles p set calendar_emails = false where p.id = v_user and p.calendar_emails;
  return true;
end;
$$;

--
-- COMMENT: public.FUNCTION unsubscribe_calendar_emails(p_token text)
--
COMMENT ON FUNCTION public.unsubscribe_calendar_emails(p_token text) IS 'For the unsubscribe function: turns off calendar emails for the player whose link token it is; false for an unknown token. Service role only.';

--
-- FUNCTION: public.upcoming_nights()
--
CREATE FUNCTION public.upcoming_nights() RETURNS TABLE(id uuid, name text, starts_at timestamp with time zone, location text, format public.event_format, rounds integer, time_control_minutes smallint, time_control_increment smallint, coming integer, spaces integer, spaces_left integer)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select e.id,
         e.name,
         e.starts_at,
         e.location,
         e.format,
         -- A casual night has no rounds.
         case when e.format = 'swiss' then coalesce((e.settings ->> 'rounds')::integer, 5) end,
         e.time_control_minutes,
         e.time_control_increment,
         -- Who said they're coming and has a space, or is checked in, each once: a number, never a name.
         public.coming_count(e),
         e.spaces,
         case when e.spaces is null then null else greatest(e.spaces - public.coming_count(e), 0) end
    from public.events e
   -- A night under way still shows for a few hours: someone can still come late.
   where e.status = 'open' and e.starts_at > now() - interval '4 hours'
   order by e.starts_at
   limit 3;
$$;

--
-- COMMENT: public.FUNCTION upcoming_nights()
--
COMMENT ON FUNCTION public.upcoming_nights() IS 'The next open nights for the public homepage: at most three, soonest first, with how many are coming and the spaces left, and never who.';

--
-- FUNCTION: public.update_night_as(uuid, uuid, jsonb, public.event_status[])
--
CREATE FUNCTION public.update_night_as(p_actor uuid, p_event uuid, p_changes jsonb, p_from public.event_status[]) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $_$
declare
  v_columns text := public.night_columns_in(p_changes);
  v_role text := current_setting('role');
  v_claims text := public.speak_for(p_actor);
  v_rows integer;
begin
  if p_from is null or cardinality(p_from) = 0 then
    raise exception 'say which states the night may be in' using errcode = '22023';
  end if;
  perform set_config('role', 'authenticated', true);
  execute format('update public.events e set (%s) = (select %s from jsonb_populate_record(null::public.events, $1)) '
                 'where e.id = $2 and e.status = any($3)', v_columns, v_columns)
    using p_changes, p_event, p_from;
  get diagnostics v_rows = row_count;
  perform set_config('role', v_role, true);
  perform public.stop_speaking(v_claims);
  return jsonb_build_object('changed', v_rows = 1);
end;
$_$;

--
-- COMMENT: public.FUNCTION update_night_as(p_actor uuid, p_event uuid, p_changes jsonb, p_from public.event_status[])
--
COMMENT ON FUNCTION public.update_night_as(p_actor uuid, p_event uuid, p_changes jsonb, p_from public.event_status[]) IS 'For save-night: p_actor changes a night''s form fields, or its status, in p_changes (columns of events, as JSON), if it is still in one of p_from. Written as them, so the events policy and triggers decide as they did for the browser. Answers {changed}. Service role only.';

--
-- FUNCTION: public.user_role(uuid)
--
CREATE FUNCTION public.user_role(p_user uuid) RETURNS public.app_role
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select r.role from public.roles r where r.user_id = p_user;
$$;

--
-- FUNCTION: public.user_runs_league(uuid, uuid)
--
CREATE FUNCTION public.user_runs_league(p_user uuid, p_league uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce((
    select r.role = 'admin'
        or (r.role = 'organizer'
            and (p_league is null
                 or exists (select 1 from public.league_organizers lo where lo.league_id = p_league and lo.user_id = p_user)))
      from public.roles r
     where r.user_id = p_user
  ), false)
$$;

--
-- COMMENT: public.FUNCTION user_runs_league(p_user uuid, p_league uuid)
--
COMMENT ON FUNCTION public.user_runs_league(p_user uuid, p_league uuid) IS 'Whether this person runs this league: an admin runs every league, an organizer the leagues they are listed for in league_organizers, and any organizer a night in no league. Service role only: it answers for anyone.';

--
-- FUNCTION: public.user_runs_night(uuid, uuid)
--
CREATE FUNCTION public.user_runs_night(p_user uuid, p_event uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select public.user_runs_league(p_user, (select e.league_id from public.events e where e.id = p_event))
$$;

--
-- COMMENT: public.FUNCTION user_runs_night(p_user uuid, p_event uuid)
--
COMMENT ON FUNCTION public.user_runs_night(p_user uuid, p_event uuid) IS 'Whether this person runs this night: user_runs_league() for the night''s league, events.league_id, which is always its season''s. A night that is not there counts as one in no league. Service role only.';

--
-- FUNCTION: public.waits_once_spaces_are_released(uuid, uuid)
--
CREATE FUNCTION public.waits_once_spaces_are_released(p_event uuid, p_player uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1
      from public.events e
      join public.event_signups s on s.event_id = e.id
     where e.id = p_event
       and e.status = 'open'
       and e.spaces is not null
       and s.user_id = p_player
       and s.place = 'waiting'
       and now() >= public.spaces_release_at(e.starts_at, e.spaces_grace_minutes)
  );
$$;

--
-- COMMENT: public.FUNCTION waits_once_spaces_are_released(p_event uuid, p_player uuid)
--
COMMENT ON FUNCTION public.waits_once_spaces_are_released(p_event uuid, p_player uuid) IS 'Whether a player is on the waitlist of an open night with a limit whose spaces have been released (its start plus its grace): one who may check themselves in though the check-in window has closed, into a space while one is free. Whether one is free is for event_checkins_need_a_space() to say.';

--
-- FUNCTION: public.withdraw_bye(uuid, integer, uuid)
--
CREATE FUNCTION public.withdraw_bye(p_event uuid, p_round integer, p_player uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_caller uuid := (select auth.uid());
  v_player uuid := coalesce(p_player, (select auth.uid()));
  v_paired integer;
  v_deleted integer;
begin
  if v_caller is null then
    raise exception 'sign in to take a bye back' using errcode = '42501';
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

--
-- COMMENT: public.FUNCTION withdraw_bye(p_event uuid, p_round integer, p_player uuid)
--
COMMENT ON FUNCTION public.withdraw_bye(p_event uuid, p_round integer, p_player uuid) IS 'Takes a requested bye back until its round is paired, then refuses (FSC03). A player takes back their own; an organizer or an admin anyone''s. Returns {deleted}; false when there was none.';

--
-- FUNCTION: public.write_paired_round(uuid, integer, jsonb, jsonb, uuid, public.round_pairing, jsonb, integer)
--
CREATE FUNCTION public.write_paired_round(p_event uuid, p_number integer, p_boards jsonb, p_expected jsonb, p_actor uuid, p_pairing public.round_pairing DEFAULT 'swiss'::public.round_pairing, p_checked_in jsonb DEFAULT NULL::jsonb, p_section integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_role public.app_role := public.user_role(p_actor);
  v_event public.events%rowtype;
  v_existing uuid;
  v_last public.rounds%rowtype;
  v_closed public.rounds%rowtype;
  v_round public.rounds%rowtype;
  v_part public.rounds%rowtype;
  v_game public.games%rowtype;
  v_section public.event_sections%rowtype;
  v_own public.event_sections%rowtype;
  v_member public.event_section_members%rowtype;
  v_board jsonb;
  v_old jsonb;
  v_blocked text;
  v_split integer;
  v_label text;
  v_number integer;
  v_seated record;
begin
  if v_role = 'organizer' and not public.user_runs_night(p_actor, p_event) then
    raise exception 'only an admin, or an organizer listed for the night''s league, can do this' using errcode = '42501';
  end if;
  if v_role is null or v_role not in ('organizer', 'admin') then
    raise exception 'only an organizer or an admin can pair a round' using errcode = '42501';
  end if;

  -- One pairing at a time per night: a second call waits here, then finds the round and returns it.
  select * into v_event from public.events where id = p_event for update;
  if not found then
    raise exception 'no event %', p_event using errcode = 'P0002';
  end if;

  -- Which rounds this is: the night's, or on a night in sections from
  -- round 2 one section's, named by p_section. Round 1 of a night in sections is the whole room's.
  v_split := case when v_event.format = 'swiss' and v_event.settings ? 'split_rating'
                  then (v_event.settings ->> 'split_rating')::integer end;
  if p_section is not null and v_split is null then
    raise exception 'a night of one section has no sections to pair in' using errcode = '22023';
  end if;
  if p_section is not null and p_section not in (1, 2) then
    raise exception 'a night in sections has sections 1 and 2' using errcode = '22023';
  end if;
  if v_split is not null and p_number > 1 then
    if p_section is null then
      raise exception 'from round 2 each section of a night in sections pairs its own rounds: name the section'
        using errcode = '22023';
    end if;
    select * into v_own from public.event_sections where event_id = p_event and number = p_section;
    select id into v_existing from public.rounds where section_id = v_own.id and number = p_number;
  else
    select r.id into v_existing
      from public.rounds r
      left join public.event_sections s on s.id = r.section_id
     where r.event_id = p_event and r.number = p_number
     order by s.number nulls first
     limit 1;
  end if;
  if v_existing is not null then
    return jsonb_build_object('roundId', v_existing, 'created', false);
  end if;

  if v_event.status <> 'open' or v_event.format <> 'swiss' then
    raise exception 'the event is not an open Swiss night' using errcode = 'FSC04';
  end if;

  if v_split is not null and p_number > 1 then
    select * into v_last from public.rounds where section_id = v_own.id order by number desc limit 1;
  else
    select * into v_last from public.rounds where event_id = p_event order by number desc limit 1;
  end if;
  if p_number <> coalesce(v_last.number, 0) + 1
     or p_number > coalesce((v_event.settings ->> 'rounds')::integer, 5) then
    raise exception 'round % is not the next round of this night', p_number using errcode = 'FSC03';
  end if;

  -- A round comes from a round robin's schedule only while every round before it did.
  -- pair-round decides that from the same rounds; this refuses a caller that got it wrong.
  -- Each round is checked against the one before, so the rule holds all the way back to round 1.
  if p_pairing is null then
    raise exception 'a round is paired as a Swiss or as a round robin' using errcode = '22023';
  end if;
  if p_pairing = 'round_robin' and v_last.id is not null and v_last.pairing <> 'round_robin' then
    raise exception 'round % cannot come from a round robin: round % was paired as a Swiss', p_number, v_last.number
      using errcode = '22023';
  end if;

  -- Every game of the night, in the order they are played, held until this is done and before
  -- they are compared with the ones the pairing was worked out from: a
  -- report, a confirmation, a dispute or an organizer's change to any of them, in the round
  -- before or an earlier one, waits, then finds the game as pairing left it, and one already on
  -- its way is waited for and then seen. This held the round before's games only, after the
  -- comparison, so a correction on its way was not seen and the round was paired on the old
  -- result. On a night in sections the other section's games are held and compared too: the
  -- pairing was worked out from the night as it was, and the caller reads it again if it moved.
  perform 1
     from public.games g
     join public.rounds r on r.id = g.round_id
    where r.event_id = p_event
    order by r.number, g.board, g.id
      for no key update of g;

  -- The pairing was worked out from these results. If any game was added, removed or given a
  -- different result or different players since, the pairing may be wrong: refuse, and the caller
  -- pairs again.
  if not public.night_matches(p_event, p_expected) then
    raise exception 'the night changed while the round was being paired' using errcode = 'FSC01';
  end if;

  -- Who is checked in. The pairing was worked out from these players, so
  -- one who left or arrived since changes who plays: refuse, and the caller pairs again. Read
  -- under the lock on the night, which a check-in takes for key share through its foreign key and
  -- taking one back takes first (event_checkins_hold_the_night()), so neither lands between this
  -- and the round being written. Anyone a ban keeps out is not in the room, as loadNightState()
  -- has it. A caller that sends no list is not compared: pair-round from before this migration,
  -- for the minutes of a deploy.
  if p_checked_in is not null then
    if jsonb_typeof(p_checked_in) <> 'array' then
      raise exception 'who is checked in is a list of players' using errcode = '22023';
    end if;
    if exists (
         (select s.id::uuid from jsonb_array_elements_text(p_checked_in) s(id)
          except
          select c.user_id from public.event_checkins c
           where c.event_id = p_event and not public.ban_in_force(c.user_id))
         union all
         (select c.user_id from public.event_checkins c
           where c.event_id = p_event and not public.ban_in_force(c.user_id)
          except
          select s.id::uuid from jsonb_array_elements_text(p_checked_in) s(id))) then
      raise exception 'who is checked in changed while the round was being paired' using errcode = 'FSC01';
    end if;
  end if;

  if v_last.id is not null then
    select string_agg(board::text, ', ' order by board) into v_blocked
      from (
        select g.board
          from public.games g
         where g.round_id = v_last.id
           and (g.result_status in ('pending', 'flagged')
                or exists (select 1 from public.no_show_claims c where c.game_id = g.id and c.status = 'pending'))
      ) held;
    if v_blocked is not null then
      raise exception 'round % is not finished: board %', v_last.number, v_blocked using errcode = 'FSC02';
    end if;

    -- Pairing is the room agreeing the round is over: its reported results become final now.
    select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb) into v_old
      from public.games g
     where g.round_id = v_last.id and g.result_status = 'submitted';
    perform public.finalize_round_results(v_last.id);

    -- A no-show claim does not touch its game, so one can land after the check above; the
    -- settling leaves that game alone, and it holds the next round up like any other.
    select string_agg(board::text, ', ' order by board) into v_blocked
      from (
        select g.board
          from public.games g
         where g.round_id = v_last.id
           and (g.result_status <> 'final'
                or exists (select 1 from public.no_show_claims c where c.game_id = g.id and c.status = 'pending'))
      ) held;
    if v_blocked is not null then
      raise exception 'round % is not finished: board %', v_last.number, v_blocked using errcode = 'FSC02';
    end if;

    insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
    select p_actor, v_role, 'games', g.id::text, 'UPDATE', o.value, to_jsonb(g)
      from jsonb_array_elements(v_old) o
      join public.games g on g.id = (o.value ->> 'id')::uuid;

    if v_last.status <> 'complete' then
      update public.rounds set status = 'complete', completed_at = now()
       where id = v_last.id
      returning * into v_closed;
      insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
      values (p_actor, v_role, 'rounds', v_last.id::text, 'UPDATE', to_jsonb(v_last), to_jsonb(v_closed));
    end if;
  end if;

  if jsonb_typeof(p_boards) is distinct from 'array' or jsonb_array_length(p_boards) = 0 then
    raise exception 'a round needs at least one board' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_array_elements(p_boards) b, lateral (values (b ->> 'white'), (b ->> 'black')) as p(id) where p.id is not null)
     <> (select count(distinct p.id) from jsonb_array_elements(p_boards) b, lateral (values (b ->> 'white'), (b ->> 'black')) as p(id) where p.id is not null) then
    raise exception 'a player is on two boards' using errcode = '22023';
  end if;

  -- Requested byes. A requested bye is a board with no Black marked "requested".
  -- Those sitting the round out by request have to be exactly the requests standing for it, read
  -- under the lock on the night that request_bye() and withdraw_bye() also take: one asked for or
  -- taken back since the pairing was worked out changes who plays, so the caller pairs again. A
  -- section's round takes the requests of the players in that section alone.
  if exists (select 1 from jsonb_array_elements(p_boards) b where (b ->> 'requested')::boolean and b ->> 'black' is not null) then
    raise exception 'a requested bye is a board with no Black' using errcode = '22023';
  end if;
  if exists (
       (select (b ->> 'white')::uuid from jsonb_array_elements(p_boards) b where (b ->> 'requested')::boolean
        except
        select q.user_id from public.bye_requests q
         where q.event_id = p_event and q.round = p_number
           and (v_own.id is null or public.night_section_of(p_event, q.user_id) = p_section))
       union all
       (select q.user_id from public.bye_requests q
         where q.event_id = p_event and q.round = p_number
           and (v_own.id is null or public.night_section_of(p_event, q.user_id) = p_section)
        except
        select (b ->> 'white')::uuid from jsonb_array_elements(p_boards) b where (b ->> 'requested')::boolean)) then
    raise exception 'the requested byes for round % changed while it was being paired', p_number using errcode = 'FSC01';
  end if;
  -- A round robin needs everyone every round: none of its rounds has a requested bye, and none is
  -- begun while one is standing. pair-round never asks for either, so a request that landed
  -- meanwhile is what this is, and the caller reads the night again.
  if p_pairing = 'round_robin'
     and (exists (select 1 from jsonb_array_elements(p_boards) b where (b ->> 'requested')::boolean)
          or (v_last.id is null and exists (select 1 from public.bye_requests q where q.event_id = p_event))) then
    raise exception 'a round robin is not paired while a bye is asked for' using errcode = 'FSC01';
  end if;

  -- Sections. A night of one section takes no board with a section, and is written
  -- as it always was. A night in sections takes a section, 1 or 2, on every board, and is paired as
  -- a Swiss in each: the two players of a board are in its section, a player who has played tonight
  -- stays in the section they played in, and a player paired for the first time goes in the section
  -- their club rating gives them now (a newcomer with no rating is at 400), which is
  -- the rating pair-round placed them by: they have no game tonight to have moved it. From round 2
  -- every board is in the section being paired.
  if v_split is null then
    if exists (select 1 from jsonb_array_elements(p_boards) b where b ? 'section' and b -> 'section' <> 'null'::jsonb) then
      raise exception 'a night of one section has no sections to pair in' using errcode = '22023';
    end if;
  else
    if p_pairing <> 'swiss' then
      raise exception 'a night in sections is paired as a Swiss in each section' using errcode = '22023';
    end if;
    if exists (select 1 from jsonb_array_elements(p_boards) b
                where coalesce(b ->> 'section', '') not in ('1', '2')) then
      raise exception 'every board of a night in sections names its section, 1 or 2' using errcode = '22023';
    end if;
    if p_number > 1 and exists (select 1 from jsonb_array_elements(p_boards) b where (b ->> 'section')::integer <> p_section) then
      raise exception 'every board of a section''s round is in that section' using errcode = '22023';
    end if;
    -- Where everyone on the boards is going, and where they have been tonight, if anywhere.
    for v_seated in
      select p.id as player, (b ->> 'section')::integer as section,
             (select s.number from public.games g
                join public.rounds r on r.id = g.round_id
                join public.event_sections s on s.id = g.section_id
               where r.event_id = p_event and p.id in (g.white_id, g.black_id)
               limit 1) as played_in,
             exists (select 1 from public.games g join public.rounds r on r.id = g.round_id
                      where r.event_id = p_event and p.id in (g.white_id, g.black_id)) as has_played,
             coalesce((select x.rating from public.ratings x where x.user_id = p.id), 400) as rating
        from jsonb_array_elements(p_boards) b,
             lateral (values ((b ->> 'white')::uuid), ((b ->> 'black')::uuid)) as p(id)
       where p.id is not null
    loop
      if v_seated.has_played then
        if v_seated.played_in is distinct from v_seated.section then
          raise exception 'a player stays in the section they have played in tonight' using errcode = '22023';
        end if;
      elsif v_seated.section <> (2 - (v_seated.rating >= v_split)::integer) then
        raise exception 'a player''s club rating puts them in the other section: the ratings moved while the round was being paired'
          using errcode = 'FSC01';
      end if;
    end loop;

    -- The two sections, the first time round 1 is paired.
    if not exists (select 1 from public.event_sections s where s.event_id = p_event) then
      foreach v_number in array array[1, 2] loop
        v_label := case when v_number = 1 then 'Open' else 'Under ' || v_split end;
        insert into public.event_sections (event_id, number, label)
        values (p_event, v_number, v_label)
        returning * into v_section;
        insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
        values (p_actor, v_role, 'event_sections', v_section.id::text, 'INSERT', null, to_jsonb(v_section));
      end loop;
    end if;
    if (select count(*) from public.event_sections s where s.event_id = p_event and s.number in (1, 2)) <> 2 then
      raise exception 'the night''s sections are not its two' using errcode = 'FSC04';
    end if;

    -- Everyone paired for the first time takes their place in their section.
    for v_seated in
      select s.id as section_id, p.id as player
        from jsonb_array_elements(p_boards) b
        join public.event_sections s on s.event_id = p_event and s.number = (b ->> 'section')::integer,
             lateral (values ((b ->> 'white')::uuid), ((b ->> 'black')::uuid)) as p(id)
       where p.id is not null
         and not exists (select 1 from public.event_section_members m where m.event_id = p_event and m.user_id = p.id)
       order by s.number, p.id
    loop
      insert into public.event_section_members (event_id, section_id, user_id)
      values (p_event, v_seated.section_id, v_seated.player)
      returning * into v_member;
      insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
      values (p_actor, v_role, 'event_section_members', v_member.section_id::text || ':' || v_member.user_id::text,
              'INSERT', null, to_jsonb(v_member));
    end loop;
    if exists (
         select 1
           from jsonb_array_elements(p_boards) b
           join public.event_section_members m on m.event_id = p_event
            and m.user_id in ((b ->> 'white')::uuid, (b ->> 'black')::uuid)
           join public.event_sections s on s.id = m.section_id
          where s.number <> (b ->> 'section')::integer) then
      raise exception 'a player stays in the section they were placed in tonight' using errcode = '22023';
    end if;
  end if;

  -- The round: the night's, the one section's, or round 1 of a night in sections, one for each.
  if v_split is null then
    insert into public.rounds (event_id, number, status, started_at, pairing)
    values (p_event, p_number, 'in_progress', now(), p_pairing)
    returning * into v_round;
    insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
    values (p_actor, v_role, 'rounds', v_round.id::text, 'INSERT', null, to_jsonb(v_round));
  else
    for v_section in
      select * from public.event_sections s
       where s.event_id = p_event and (v_own.id is null or s.id = v_own.id)
       order by s.number
    loop
      insert into public.rounds (event_id, number, status, started_at, pairing, section_id)
      values (p_event, p_number, 'in_progress', now(), p_pairing, v_section.id)
      returning * into v_part;
      insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
      values (p_actor, v_role, 'rounds', v_part.id::text, 'INSERT', null, to_jsonb(v_part));
      if v_round.id is null then
        v_round := v_part;
      end if;
    end loop;
  end if;

  -- A bye is a game with no Black: already final, a point for White, never rated. Requested byes:
  -- one asked for is the same with half a point. On a night in sections each game goes in its
  -- section's round.
  for v_board in select value from jsonb_array_elements(p_boards) loop
    insert into public.games (round_id, board, white_id, black_id, result, result_status, finalized_by, section_id)
    select coalesce(r.id, v_round.id),
           (v_board ->> 'board')::smallint,
           (v_board ->> 'white')::uuid,
           (v_board ->> 'black')::uuid,
           case
             when v_board ->> 'black' is null and coalesce((v_board ->> 'requested')::boolean, false) then '1/2-1/2'::public.game_result
             when v_board ->> 'black' is null then '+/-'::public.game_result
           end,
           case when v_board ->> 'black' is null then 'final'::public.result_status else 'pending'::public.result_status end,
           case when v_board ->> 'black' is null then p_actor end,
           s.id
      from (select 1) one
      left join public.event_sections s
        on v_split is not null and s.event_id = p_event and s.number = (v_board ->> 'section')::integer
      left join public.rounds r on r.section_id = s.id and r.number = p_number
    returning * into v_game;
    insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, old_value, new_value)
    values (p_actor, v_role, 'games', v_game.id::text, 'INSERT', null, to_jsonb(v_game));
  end loop;

  return jsonb_build_object('roundId', v_round.id, 'created', true);
end;
$$;

--
-- COMMENT: public.FUNCTION write_paired_round(p_event uuid, p_number integer, p_boards jsonb, p_expected jsonb, p_actor uuid, p_pairing public.round_pairing, p_checked_in jsonb, p_section integer)
--
COMMENT ON FUNCTION public.write_paired_round(p_event uuid, p_number integer, p_boards jsonb, p_expected jsonb, p_actor uuid, p_pairing public.round_pairing, p_checked_in jsonb, p_section integer) IS 'Writes the next round of an open Swiss night in one transaction, for the pair-round edge function: makes the round before final, adds the round and its boards (p_boards: [{board, white, black, requested, section}], black null for a bye, requested true for a requested bye, which is written as 1/2-1/2), and audits it all against p_actor. On a night in sections (settings.split_rating) every board names its section, 1 or 2, and each section has rounds of its own: round 1 is one round for each section, written with the two event_sections, each player paired for the first time placed in their section; from round 2 p_section names the section, the round is the one after that section''s latest, every board is in it, and its requested byes are its players''. A player moved from the section they played in or were placed in is refused (22023), and a newcomer placed against their club rating refuses FSC01. A night of one section refuses a board with a section and p_section (22023), and a night in sections refuses round 2 on without p_section (22023). p_expected is every game of the night and its result, and optionally its players, as the pairing saw them (see night_matches()), compared once every game of the night is held; a difference raises FSC01, and so do requested byes that are not exactly the bye_requests standing for the round. p_checked_in is the players the pairing was worked out from; when given, a difference from those checked in (leaving out anyone a ban keeps out) raises FSC01. p_pairing is how the round was paired, swiss unless told otherwise; round_robin is refused (22023) after a round that was paired as a Swiss and on a night in sections, and (FSC01) with a requested bye in it or at round 1 while one is standing. Returns {roundId, created}; created is false when the round already existed, and nothing changes. Service role only.';

--
-- FUNCTION: public.written_through_the_functions()
--
CREATE FUNCTION public.written_through_the_functions() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if current_user in ('anon', 'authenticated')
     and coalesce(current_setting('fscc.through_the_functions', true), '') <> 'on' then
    raise exception 'This is written through the club''s functions, not directly (%).', tg_table_name
      using errcode = '42501',
            hint = 'The app sends it to an edge function, which writes it and pairs the next round when it finishes one.';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

--
-- COMMENT: public.FUNCTION written_through_the_functions()
--
COMMENT ON FUNCTION public.written_through_the_functions() IS 'Refuses a write by a signed-in request that did not come through the edge functions: the functions write as the person, through speak_for(). Trigger function; not callable through the API.';

--
-- TABLE: public.audit_log
--
CREATE TABLE public.audit_log (
    id bigint NOT NULL,
    actor_id uuid NOT NULL,
    actor_role public.app_role NOT NULL,
    table_name text NOT NULL,
    row_id text NOT NULL,
    action text NOT NULL,
    old_value jsonb,
    new_value jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT audit_log_action CHECK ((action = ANY (ARRAY['INSERT'::text, 'UPDATE'::text, 'DELETE'::text])))
);

--
-- COMMENT: public.TABLE audit_log
--
COMMENT ON TABLE public.audit_log IS 'Who changed what, when, before and after. Written only by trigger. Organizers and admins read all of it; a player reads the rows about them.';

--
-- COMMENT: public.COLUMN audit_log.row_id
--
COMMENT ON COLUMN public.audit_log.row_id IS 'Primary key of the changed row. Composite keys are joined with "/".';

--
-- SEQUENCE: public.audit_log_id_seq
--
ALTER TABLE public.audit_log ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.audit_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

--
-- TABLE: public.bye_requests
--
CREATE TABLE public.bye_requests (
    event_id uuid NOT NULL,
    user_id uuid NOT NULL,
    round integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT bye_requests_round_from_one CHECK ((round >= 1))
);

--
-- COMMENT: public.TABLE bye_requests
--
COMMENT ON TABLE public.bye_requests IS 'Requested byes: a player checked in to a night asking to sit a round out, for no points. Written only by request_bye() and withdraw_bye(); goes with the check-in. A row stays once its round is paired, where the bye is a game with no Black and the result 1/2-1/2, its mark and not its score.';

--
-- COMMENT: public.COLUMN bye_requests.round
--
COMMENT ON COLUMN public.bye_requests.round IS 'The round the player sits out: one of the night''s rounds, the last included, not yet paired when the request was made.';

--
-- TABLE: public.calendar_tokens
--
CREATE TABLE public.calendar_tokens (
    user_id uuid NOT NULL,
    feed_token text DEFAULT public.new_calendar_token() NOT NULL,
    link_token text DEFAULT public.new_calendar_token() NOT NULL,
    feed_rotated_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- COMMENT: public.TABLE calendar_tokens
--
COMMENT ON TABLE public.calendar_tokens IS 'A player''s two calendar secrets. Read by the player alone, and by the service role; nobody else, staff included.';

--
-- COMMENT: public.COLUMN calendar_tokens.feed_token
--
COMMENT ON COLUMN public.calendar_tokens.feed_token IS 'Opens the player''s calendar feed: GET /functions/v1/calendar?token=. Shows which nights they are coming to, so it is a secret. rotate_calendar_feed() replaces it, which turns the old feed off.';

--
-- COMMENT: public.COLUMN calendar_tokens.link_token
--
COMMENT ON COLUMN public.calendar_tokens.link_token IS 'Goes in the player''s emails: the one-click unsubscribe, and a single night''s .ics (GET /functions/v1/calendar?token=&event=). Not rotated: an old email''s links keep working.';

--
-- COMMENT: public.COLUMN calendar_tokens.feed_rotated_at
--
COMMENT ON COLUMN public.calendar_tokens.feed_rotated_at IS 'When the feed token was last made, by the database''s clock.';

--
-- TABLE: public.club_note_dismissals
--
CREATE TABLE public.club_note_dismissals (
    note_id uuid NOT NULL,
    user_id uuid NOT NULL
);

--
-- COMMENT: public.TABLE club_note_dismissals
--
COMMENT ON TABLE public.club_note_dismissals IS 'Who has closed which note, so it stays closed on every phone they use. A player adds and reads their own rows; nobody reads anyone else''s through the API. Goes with the profile when an account is removed.';

--
-- TABLE: public.club_notes
--
CREATE TABLE public.club_notes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    body text NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    taken_down_at timestamp with time zone,
    CONSTRAINT club_notes_body_is_short CHECK ((((char_length(body) >= 1) AND (char_length(body) <= 500)) AND (body = btrim(body))))
);

--
-- COMMENT: public.TABLE club_notes
--
COMMENT ON TABLE public.club_notes IS 'The "you said, we did" note on every player''s home screen: plain text, one current note at a time. Written by post_club_note() and take_down_club_note(), for organizers and admins. Signed-in players read the current note; organizers and admins read the earlier ones too.';

--
-- COMMENT: public.COLUMN club_notes.taken_down_at
--
COMMENT ON COLUMN public.club_notes.taken_down_at IS 'Null on the current note. Set when an organizer takes it down or posts the next one.';

--
-- TABLE: public.club_settings
--
CREATE TABLE public.club_settings (
    only_row boolean DEFAULT true NOT NULL,
    first_checkin_gate boolean DEFAULT false NOT NULL,
    name text DEFAULT 'Chess Club'::text NOT NULL,
    contact_email text DEFAULT 'club@example.com'::text NOT NULL,
    time_zone text DEFAULT 'UTC'::text NOT NULL,
    time_zone_name text DEFAULT 'UTC'::text NOT NULL,
    site_url text DEFAULT 'https://example.com'::text NOT NULL,
    sender_email text DEFAULT 'club@example.com'::text NOT NULL,
    CONSTRAINT club_settings_contact_email_is_an_address CHECK ((contact_email ~ '^[^[:space:]@<>]+@[^[:space:]@<>]+$'::text)),
    CONSTRAINT club_settings_name_is_a_plain_line CHECK (((name = btrim(name)) AND ((char_length(name) >= 1) AND (char_length(name) <= 80)) AND (name !~ '[[:cntrl:]<>"]'::text))),
    CONSTRAINT club_settings_one_row CHECK (only_row),
    CONSTRAINT club_settings_sender_email_is_an_address CHECK ((sender_email ~ '^[^[:space:]@<>]+@[^[:space:]@<>]+$'::text)),
    CONSTRAINT club_settings_site_url_is_an_origin CHECK ((site_url ~ '^https?://[^[:space:]/]+$'::text)),
    CONSTRAINT club_settings_time_zone_name_is_a_plain_line CHECK (((time_zone_name = btrim(time_zone_name)) AND ((char_length(time_zone_name) >= 1) AND (char_length(time_zone_name) <= 40)) AND (time_zone_name !~ '[[:cntrl:]<>"]'::text)))
);

--
-- COMMENT: public.TABLE club_settings
--
COMMENT ON TABLE public.club_settings IS 'The club''s settings, in one row: who the club is (its name, addresses, clock and site) and its switches. Read by the database''s own functions and by the edge functions as the service role; set by an admin in the SQL editor (docs/runbook.md). No API role reads or writes it: the browser asks club_identity().';

--
-- COMMENT: public.COLUMN club_settings.only_row
--
COMMENT ON COLUMN public.club_settings.only_row IS 'Always true, and the primary key: the table holds one row.';

--
-- COMMENT: public.COLUMN club_settings.first_checkin_gate
--
COMMENT ON COLUMN public.club_settings.first_checkin_gate IS 'Whether a new account must check in once before it reads other members. Off, every signed-in login that is not banned reads them.';

--
-- COMMENT: public.COLUMN club_settings.name
--
COMMENT ON COLUMN public.club_settings.name IS 'The club''s name, as page titles, the calendar feed and the emails print it.';

--
-- COMMENT: public.COLUMN club_settings.contact_email
--
COMMENT ON COLUMN public.club_settings.contact_email IS 'The address people write to, shown on the rules, terms, privacy and help pages.';

--
-- COMMENT: public.COLUMN club_settings.time_zone
--
COMMENT ON COLUMN public.club_settings.time_zone IS 'The IANA time zone the club''s clock runs on: the day a meetup is on, the week a rating sat idle, the times in emails and calendars. Changing it moves which day past meetups fall on.';

--
-- COMMENT: public.COLUMN club_settings.time_zone_name
--
COMMENT ON COLUMN public.club_settings.time_zone_name IS 'What people call the club''s clock, usually its city: "Rookwood" makes an email say "7:00 PM (Rookwood time)". Words only; time_zone is what the clock runs on.';

--
-- COMMENT: public.COLUMN club_settings.site_url
--
COMMENT ON COLUMN public.club_settings.site_url IS 'Where the web app lives, scheme and host only: links in emails and calendar entries start with it.';

--
-- COMMENT: public.COLUMN club_settings.sender_email
--
COMMENT ON COLUMN public.club_settings.sender_email IS 'The address the club''s emails come from, under the club''s name. The email service must be allowed to send from it.';

--
-- SEQUENCE: public.email_outbox_id_seq
--
ALTER TABLE public.email_outbox ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.email_outbox_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

--
-- TABLE: public.event_checkins
--
CREATE TABLE public.event_checkins (
    event_id uuid NOT NULL,
    user_id uuid NOT NULL,
    checked_in_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- COMMENT: public.TABLE event_checkins
--
COMMENT ON TABLE public.event_checkins IS 'Who is in the room. Players check themselves in during the window, and may leave (remove their own row) while the night is open; organizers can check anyone in or out at any time. Someone who played earlier and is no longer checked in has left.';

--
-- TABLE: public.event_declines
--
CREATE TABLE public.event_declines (
    event_id uuid NOT NULL,
    user_id uuid NOT NULL,
    said_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- COMMENT: public.TABLE event_declines
--
COMMENT ON TABLE public.event_declines IS 'A player said they can''t make it to a night. One row per player per night. Written by the player, while the night is open and they are not checked in; it takes their sign-up away. A sign-up or a check-in takes it away again, and so does a change to the night''s time or place. Read by the player and by organizers and admins.';

--
-- COMMENT: public.COLUMN event_declines.said_at
--
COMMENT ON COLUMN public.event_declines.said_at IS 'When they said it, by the database''s clock. A client cannot set it.';

--
-- TABLE: public.event_results
--
CREATE TABLE public.event_results (
    event_id uuid NOT NULL,
    user_id uuid NOT NULL,
    section smallint,
    place smallint,
    games_played integer DEFAULT 0 NOT NULL,
    game_points numeric(4,1) DEFAULT 0 NOT NULL,
    season_points numeric(4,1) DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    wins integer DEFAULT 0 NOT NULL,
    draws integer DEFAULT 0 NOT NULL,
    losses integer DEFAULT 0 NOT NULL,
    byes integer DEFAULT 0 NOT NULL,
    forfeit_wins integer DEFAULT 0 NOT NULL,
    forfeit_losses integer DEFAULT 0 NOT NULL,
    CONSTRAINT event_results_place_positive CHECK (((place IS NULL) OR (place > 0))),
    CONSTRAINT event_results_section_positive CHECK (((section IS NULL) OR (section > 0)))
);

--
-- COMMENT: public.TABLE event_results
--
COMMENT ON TABLE public.event_results IS 'One player''s night: place, points scored, how each round went, and the season points earned. Written by close-night and recompute-standings (service role) for every player who took part; season_standings is the sum of these over a season''s closed nights.';

--
-- COMMENT: public.COLUMN event_results.section
--
COMMENT ON COLUMN public.event_results.section IS 'The section the player played in, 1 the top: a Ladder night''s quad or a Swiss night''s rating section. Null for a night of one section.';

--
-- COMMENT: public.COLUMN event_results.place
--
COMMENT ON COLUMN public.event_results.place IS '1 for first among the players who took part; on a night in sections or a Ladder night, the place in the section or quad. Players level on every tiebreak share a place.';

--
-- COMMENT: public.COLUMN event_results.games_played
--
COMMENT ON COLUMN public.event_results.games_played IS 'Games played to a result. Byes and forfeits are not games.';

--
-- COMMENT: public.COLUMN event_results.game_points
--
COMMENT ON COLUMN public.event_results.game_points IS 'Points scored on the night: 1 for a win, a forfeit win or a bye, a half for a draw.';

--
-- COMMENT: public.COLUMN event_results.season_points
--
COMMENT ON COLUMN public.event_results.season_points IS 'Season points earned on the night, by the season''s scoring rule.';

--
-- TABLE: public.event_section_members
--
CREATE TABLE public.event_section_members (
    event_id uuid NOT NULL,
    section_id uuid NOT NULL,
    user_id uuid NOT NULL,
    seat smallint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    won_armageddon boolean DEFAULT false NOT NULL,
    CONSTRAINT event_section_members_seat_positive CHECK (((seat IS NULL) OR (seat > 0)))
);

--
-- COMMENT: public.TABLE event_section_members
--
COMMENT ON TABLE public.event_section_members IS 'Who plays in which section tonight. A player is in at most one section per night. seat is the order within a Ladder quad; a Swiss section has none, its pairing seeds by rating. On a Swiss night a player is placed when first paired, by club rating, and stays all night. Read by every signed-in player. Written only by the functions that seat, pair, take back, close, remove a player or ban one.';

--
-- COMMENT: public.COLUMN event_section_members.won_armageddon
--
COMMENT ON COLUMN public.event_section_members.won_armageddon IS 'This player won the armageddon game for first place in their quad (docs/the-ladder.md, "Who wins the quad"). Set by close_ladder_night() from what the organizer gave close-night.';

--
-- TABLE: public.event_sections
--
CREATE TABLE public.event_sections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    event_id uuid NOT NULL,
    number smallint NOT NULL,
    label text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT event_sections_label_length CHECK (((label IS NULL) OR (char_length(label) <= 40))),
    CONSTRAINT event_sections_number_positive CHECK ((number > 0))
);

--
-- COMMENT: public.TABLE event_sections
--
COMMENT ON TABLE public.event_sections IS 'A group within one night: a Ladder night''s quads, or a Swiss night''s two rating sections, 1 "Open" and 2 "Under <split>", each with rounds of its own. Numbered from 1, the top; the label is what the room calls it. A Swiss night''s are written by write_paired_round() when round 1 is paired.';

--
-- TABLE: public.event_signups
--
CREATE TABLE public.event_signups (
    event_id uuid NOT NULL,
    user_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    place public.signup_place DEFAULT 'in'::public.signup_place NOT NULL,
    moved_in_at timestamp with time zone
);

--
-- COMMENT: public.TABLE event_signups
--
COMMENT ON TABLE public.event_signups IS 'Intent to come. Players add and remove their own while the event is open. On a night with a limit, a sign-up has a space or waits.';

--
-- COMMENT: public.COLUMN event_signups.created_at
--
COMMENT ON COLUMN public.event_signups.created_at IS 'When they said they were coming, which is their place in the waitlist''s order. Set by the database for a signed-in caller.';

--
-- COMMENT: public.COLUMN event_signups.place
--
COMMENT ON COLUMN public.event_signups.place IS 'in: they have a space. waiting: on the waitlist, in the order of created_at. Set by the database, never by a client.';

--
-- COMMENT: public.COLUMN event_signups.moved_in_at
--
COMMENT ON COLUMN public.event_signups.moved_in_at IS 'When a waiting player got a space: moved in by the waitlist, moved up by an organizer, or checked in. Null for one who got a space when they signed up.';

--
-- TABLE: public.first_checkins
--
CREATE TABLE public.first_checkins (
    user_id uuid NOT NULL,
    first_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- COMMENT: public.TABLE first_checkins
--
COMMENT ON TABLE public.first_checkins IS 'When each account was first checked in to a night. Written by a trigger on event_checkins and never removed, so a check-in taken back later does not undo it. Read only by sees_members(). No API role reads or writes it.';

--
-- COMMENT: public.COLUMN first_checkins.first_at
--
COMMENT ON COLUMN public.first_checkins.first_at IS 'When the first check-in was made, or the earliest sign of one for an account older than this table.';

--
-- SEQUENCE: public.former_player_number
--
CREATE SEQUENCE public.former_player_number
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- COMMENT: public.SEQUENCE former_player_number
--
COMMENT ON SEQUENCE public.former_player_number IS 'Numbers the placeholders: Former player 1, 2, 3. A gap after a refused removal does not matter.';

--
-- TABLE: public.how_they_heard
--
CREATE TABLE public.how_they_heard (
    user_id uuid NOT NULL,
    source public.heard_source NOT NULL,
    answered_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- COMMENT: public.TABLE how_they_heard
--
COMMENT ON TABLE public.how_they_heard IS 'How a new player heard about the club, asked once on the first-run profile screen, optional. One row per player, written once by the player; read by the player and by organizers and admins only. Goes with the profile when an account is removed.';

--
-- TABLE: public.ladder_positions
--
CREATE TABLE public.ladder_positions (
    season_id uuid NOT NULL,
    user_id uuid NOT NULL,
    quad smallint NOT NULL,
    rank smallint,
    as_of_event_id uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    missed_weeks smallint DEFAULT 0 NOT NULL,
    CONSTRAINT ladder_positions_missed_weeks_not_negative CHECK ((missed_weeks >= 0)),
    CONSTRAINT ladder_positions_quad_positive CHECK ((quad > 0)),
    CONSTRAINT ladder_positions_rank_positive CHECK (((rank IS NULL) OR (rank > 0)))
);

--
-- COMMENT: public.TABLE ladder_positions
--
COMMENT ON TABLE public.ladder_positions IS 'Where each player sits on the season''s ladder. A player joins it when first seated in the season; close-night rewrites every row of the season when a Ladder night closes. Written only by seat_quads(), unseat_quads() and close_ladder_night().';

--
-- COMMENT: public.COLUMN ladder_positions.quad
--
COMMENT ON COLUMN public.ladder_positions.quad IS 'The quad the place is in on a full ladder: ranks 1 to 4 are Quad 1, 5 to 8 Quad 2, and so on. Who plays together on a night depends on who is there.';

--
-- COMMENT: public.COLUMN ladder_positions.rank
--
COMMENT ON COLUMN public.ladder_positions.rank IS 'The place on the ladder, 1 the top. The ladder''s order is rank, then user_id.';

--
-- COMMENT: public.COLUMN ladder_positions.as_of_event_id
--
COMMENT ON COLUMN public.ladder_positions.as_of_event_id IS 'The night that last wrote the row: the night that closed, or for a player who joined and has not played a closed night yet, the night that seated them.';

--
-- COMMENT: public.COLUMN ladder_positions.missed_weeks
--
COMMENT ON COLUMN public.ladder_positions.missed_weeks IS 'Ladder nights of the season missed in a row. Every settings.absence of them in a row drops the player a quad.';

--
-- TABLE: public.league_organizers
--
CREATE TABLE public.league_organizers (
    league_id uuid NOT NULL,
    user_id uuid NOT NULL,
    added_at timestamp with time zone DEFAULT now() NOT NULL,
    added_by uuid DEFAULT auth.uid()
);

--
-- COMMENT: public.TABLE league_organizers
--
COMMENT ON TABLE public.league_organizers IS 'Who runs a league: an organizer listed here makes, changes, opens, pairs, closes and corrects the league''s seasons and nights; an admin runs every league without a row. Shown on the league''s page so players know who to ask. Only an organizer or admin can be listed, and losing the role takes them off every list.';

--
-- COMMENT: public.COLUMN league_organizers.league_id
--
COMMENT ON COLUMN public.league_organizers.league_id IS 'The league.';

--
-- COMMENT: public.COLUMN league_organizers.user_id
--
COMMENT ON COLUMN public.league_organizers.user_id IS 'An organizer or admin who runs it. For an organizer, this row is what lets them run the league.';

--
-- COMMENT: public.COLUMN league_organizers.added_at
--
COMMENT ON COLUMN public.league_organizers.added_at IS 'When they were listed.';

--
-- COMMENT: public.COLUMN league_organizers.added_by
--
COMMENT ON COLUMN public.league_organizers.added_by IS 'Who listed them.';

--
-- TABLE: public.leagues
--
CREATE TABLE public.leagues (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    slug text DEFAULT ''::text NOT NULL,
    place text,
    description text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid DEFAULT auth.uid(),
    CONSTRAINT leagues_description_length CHECK (((description IS NULL) OR ((char_length(btrim(description)) >= 1) AND (char_length(btrim(description)) <= 1000)))),
    CONSTRAINT leagues_name_length CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 80))),
    CONSTRAINT leagues_place_length CHECK (((place IS NULL) OR ((char_length(btrim(place)) >= 1) AND (char_length(btrim(place)) <= 120)))),
    CONSTRAINT leagues_slug_format CHECK (((slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text) AND (char_length(slug) <= 80)))
);

--
-- COMMENT: public.TABLE leagues
--
COMMENT ON TABLE public.leagues IS 'A league: the group a run of seasons belongs to. Standings and season points belong to a league''s season; the club rating is one number for the whole app.';

--
-- COMMENT: public.COLUMN leagues.id
--
COMMENT ON COLUMN public.leagues.id IS 'The league.';

--
-- COMMENT: public.COLUMN leagues.name
--
COMMENT ON COLUMN public.leagues.name IS 'What the league is called, as players read it. No two leagues share a name, told apart by name_key().';

--
-- COMMENT: public.COLUMN leagues.slug
--
COMMENT ON COLUMN public.leagues.slug IS 'The league''s address, /leagues/<slug>. Saved blank (the default), it is made from the name (league_slug()), numbered when taken; never changed by renaming.';

--
-- COMMENT: public.COLUMN leagues.place
--
COMMENT ON COLUMN public.leagues.place IS 'Where the league plays, in words: a neighbourhood or a venue. Optional.';

--
-- COMMENT: public.COLUMN leagues.description
--
COMMENT ON COLUMN public.leagues.description IS 'A few sentences about the league for its page. Optional.';

--
-- COMMENT: public.COLUMN leagues.created_at
--
COMMENT ON COLUMN public.leagues.created_at IS 'When the league was made.';

--
-- COMMENT: public.COLUMN leagues.created_by
--
COMMENT ON COLUMN public.leagues.created_by IS 'Who made it: the signed-in organizer, or null for the club''s own league and for a removed account.';

--
-- TABLE: public.night_feedback
--
CREATE TABLE public.night_feedback (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    event_id uuid NOT NULL,
    choice public.night_feedback_choice NOT NULL,
    comment text,
    CONSTRAINT night_feedback_comment_is_one_short_line CHECK (((comment IS NULL) OR (((char_length(comment) >= 1) AND (char_length(comment) <= 200)) AND (comment = btrim(comment)) AND (comment !~ '[[:cntrl:]]'::text))))
);

--
-- COMMENT: public.TABLE night_feedback
--
COMMENT ON TABLE public.night_feedback IS 'How players said a night went. One row per answer, with no player and no time on it. Written only by answer_night_feedback() and add_night_feedback_line(). Organizers and admins read event_id, choice and comment; nobody reads id through the API.';

--
-- COMMENT: public.COLUMN night_feedback.id
--
COMMENT ON COLUMN public.night_feedback.id IS 'Known only to the phone that gave the answer, for the moment it takes to add the line. No API role can read it.';

--
-- COMMENT: public.COLUMN night_feedback.comment
--
COMMENT ON COLUMN public.night_feedback.comment IS 'One optional line: anything the player wishes the night or the app did. At most 200 characters.';

--
-- TABLE: public.night_feedback_done
--
CREATE TABLE public.night_feedback_done (
    event_id uuid NOT NULL,
    user_id uuid NOT NULL
);

--
-- COMMENT: public.TABLE night_feedback_done
--
COMMENT ON TABLE public.night_feedback_done IS 'Which player has answered or skipped the question about which night, and not which of the two. It stops a second answer and keeps the card from coming back. A player reads their own rows; nobody reads anyone else''s through the API. Goes with the profile when an account is removed.';

--
-- TABLE: public.no_show_claims
--
CREATE TABLE public.no_show_claims (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    game_id uuid NOT NULL,
    claimed_by uuid NOT NULL,
    absent_user_id uuid NOT NULL,
    note text,
    status public.claim_status DEFAULT 'pending'::public.claim_status NOT NULL,
    resolved_by uuid,
    resolved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT no_show_claims_distinct_people CHECK ((absent_user_id <> claimed_by)),
    CONSTRAINT no_show_claims_note_length CHECK (((note IS NULL) OR (char_length(note) <= 500))),
    CONSTRAINT no_show_claims_note_visible CHECK (((note IS NULL) OR public.has_visible_text(note)))
);

--
-- COMMENT: public.TABLE no_show_claims
--
COMMENT ON TABLE public.no_show_claims IS 'A player saying the opponent did not turn up. Nothing happens until an organizer confirms it; then the game is a forfeit.';

--
-- TABLE: public.player_bans
--
CREATE TABLE public.player_bans (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    banned_by uuid,
    reason text NOT NULL,
    rule text,
    starts_at timestamp with time zone DEFAULT now() NOT NULL,
    ends_at timestamp with time zone,
    lifted_at timestamp with time zone,
    lifted_by uuid,
    CONSTRAINT player_bans_end_after_start CHECK (((ends_at IS NULL) OR (ends_at > starts_at))),
    CONSTRAINT player_bans_lifted_after_start CHECK (((lifted_at IS NULL) OR (lifted_at >= starts_at))),
    CONSTRAINT player_bans_reason_is_short CHECK (((char_length(btrim(reason)) >= 1) AND (char_length(btrim(reason)) <= 300))),
    CONSTRAINT player_bans_rule_is_an_anchor CHECK (((rule IS NULL) OR ((rule ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text) AND (char_length(rule) <= 60))))
);

--
-- COMMENT: public.TABLE player_bans
--
COMMENT ON TABLE public.player_bans IS 'Bans an admin set on a player for bad behaviour. In force from starts_at until lifted_at or ends_at, whichever is first; null ends_at is until lifted. Only admins read or write them, and the only change is lifting. Kept a year after a ban ends, then deleted by forget_old_bans_and_concerns().';

--
-- COMMENT: public.COLUMN player_bans.banned_by
--
COMMENT ON COLUMN public.player_bans.banned_by IS 'The admin who set the ban. Set by the database: the signed-in admin, or the admin named in the SQL editor.';

--
-- COMMENT: public.COLUMN player_bans.reason
--
COMMENT ON COLUMN public.player_bans.reason IS 'Why, in the admin''s words: 1 to 300 characters, read only by admins. Never shown to the player or anyone else.';

--
-- COMMENT: public.COLUMN player_bans.rule
--
COMMENT ON COLUMN public.player_bans.rule IS 'The anchor id of the rule on /rules that was broken, such as no-outside-help, if one fits. The id, never the words, so it still points at the right line when they change.';

--
-- COMMENT: public.COLUMN player_bans.starts_at
--
COMMENT ON COLUMN public.player_bans.starts_at IS 'When the ban began: the moment it was saved, by the database''s clock.';

--
-- COMMENT: public.COLUMN player_bans.ends_at
--
COMMENT ON COLUMN public.player_bans.ends_at IS 'When it ends by itself, at the start of the chosen day on the club''s clock. Null: until an admin lifts it.';

--
-- COMMENT: public.COLUMN player_bans.lifted_at
--
COMMENT ON COLUMN public.player_bans.lifted_at IS 'When an admin lifted it, by the database''s clock. Null while it has not been lifted.';

--
-- TABLE: public.player_concerns
--
CREATE TABLE public.player_concerns (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    raised_by uuid,
    note text NOT NULL,
    raised_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT player_concerns_note_is_short CHECK (((char_length(btrim(note)) >= 1) AND (char_length(btrim(note)) <= 500)))
);

--
-- COMMENT: public.TABLE player_concerns
--
COMMENT ON TABLE public.player_concerns IS 'A concern an organizer or an admin flagged about a member, for the admins: a short private note. Only admins read them; nobody changes or deletes one through the API. Kept a year, then deleted by forget_old_bans_and_concerns().';

--
-- COMMENT: public.COLUMN player_concerns.raised_by
--
COMMENT ON COLUMN public.player_concerns.raised_by IS 'Who flagged it. Set by the database: the signed-in organizer or admin, or the one named in the SQL editor.';

--
-- COMMENT: public.COLUMN player_concerns.note
--
COMMENT ON COLUMN public.player_concerns.note IS 'What they want the admins to know: 1 to 500 characters, read only by admins.';

--
-- TABLE: public.rating_history
--
CREATE TABLE public.rating_history (
    id bigint NOT NULL,
    user_id uuid NOT NULL,
    game_id uuid NOT NULL,
    rating_before integer NOT NULL,
    rating_after integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    deviation_before double precision NOT NULL,
    deviation_after double precision NOT NULL,
    rating_exact_after double precision NOT NULL,
    volatility_after double precision NOT NULL,
    games_played_after integer NOT NULL
);

--
-- COMMENT: public.TABLE rating_history
--
COMMENT ON TABLE public.rating_history IS 'One row per player per final rated game. Derived.';

--
-- COMMENT: public.COLUMN rating_history.rating_exact_after
--
COMMENT ON COLUMN public.rating_history.rating_exact_after IS 'The player''s rating_exact after this game. With deviation_after, volatility_after and games_played_after it is their whole rating then, which a replay can start again from.';

--
-- COMMENT: public.COLUMN rating_history.volatility_after
--
COMMENT ON COLUMN public.rating_history.volatility_after IS 'The player''s volatility after this game.';

--
-- COMMENT: public.COLUMN rating_history.games_played_after
--
COMMENT ON COLUMN public.rating_history.games_played_after IS 'How many rated games the player had played after this one: 1 on their first. A gap in it is where a deleted game was.';

--
-- SEQUENCE: public.rating_history_id_seq
--
ALTER TABLE public.rating_history ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.rating_history_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

--
-- TABLE: public.ratings
--
CREATE TABLE public.ratings (
    user_id uuid NOT NULL,
    rating integer NOT NULL,
    initial_rating integer NOT NULL,
    games_played integer DEFAULT 0 NOT NULL,
    established_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    rating_exact double precision NOT NULL,
    deviation double precision NOT NULL,
    volatility double precision DEFAULT 0.09 NOT NULL,
    initial_deviation double precision NOT NULL,
    last_rated_at timestamp with time zone
);

--
-- COMMENT: public.TABLE ratings
--
COMMENT ON TABLE public.ratings IS 'The club rating. Derived from final games; never written by a client. Recoverable with recompute_ratings().';

--
-- COMMENT: public.COLUMN ratings.initial_rating
--
COMMENT ON COLUMN public.ratings.initial_rating IS 'Where every replay starts for this player. Tracks the profile''s external rating until the first rated game, then frozen.';

--
-- COMMENT: public.COLUMN ratings.established_at
--
COMMENT ON COLUMN public.ratings.established_at IS 'When the first rated game was applied. Null means the starting point may still move.';

--
-- COMMENT: public.COLUMN ratings.rating_exact
--
COMMENT ON COLUMN public.ratings.rating_exact IS 'The Glicko-2 rating the formula carries from game to game. rating is this, rounded.';

--
-- COMMENT: public.COLUMN ratings.deviation
--
COMMENT ON COLUMN public.ratings.deviation IS 'Glicko-2 rating deviation: how unsure the rating is. Provisional above 110.';

--
-- COMMENT: public.COLUMN ratings.volatility
--
COMMENT ON COLUMN public.ratings.volatility IS 'Glicko-2 volatility: how erratic the player''s results are.';

--
-- COMMENT: public.COLUMN ratings.initial_deviation
--
COMMENT ON COLUMN public.ratings.initial_deviation IS 'Where every replay starts the deviation. Frozen with initial_rating.';

--
-- COMMENT: public.COLUMN ratings.last_rated_at
--
COMMENT ON COLUMN public.ratings.last_rated_at IS 'When the event of the player''s last rated game started. Decides the idle weeks before the next one.';

--
-- TABLE: public.result_confirmations
--
CREATE TABLE public.result_confirmations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    game_id uuid NOT NULL,
    confirmed_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    superseded_at timestamp with time zone
);

--
-- COMMENT: public.TABLE result_confirmations
--
COMMENT ON TABLE public.result_confirmations IS 'The opponent agreeing with a submitted result. Makes the game final at once instead of waiting out the confirmation window.';

--
-- COMMENT: public.COLUMN result_confirmations.superseded_at
--
COMMENT ON COLUMN public.result_confirmations.superseded_at IS 'Set by trigger when an organizer sends the game back to pending.';

--
-- TABLE: public.result_flags
--
CREATE TABLE public.result_flags (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    game_id uuid NOT NULL,
    flagged_by uuid NOT NULL,
    reason text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    superseded_at timestamp with time zone,
    CONSTRAINT result_flags_reason_length CHECK (((char_length(btrim(reason)) >= 1) AND (char_length(btrim(reason)) <= 500))),
    CONSTRAINT result_flags_reason_visible CHECK (public.has_visible_text(reason))
);

--
-- COMMENT: public.TABLE result_flags
--
COMMENT ON TABLE public.result_flags IS 'A player saying a reported result is wrong. Either player, any round, while the night is open. On a final result it asks an organizer to look and changes nothing; at most one is live per game.';

--
-- COMMENT: public.COLUMN result_flags.superseded_at
--
COMMENT ON COLUMN public.result_flags.superseded_at IS 'When the dispute stopped being live: an organizer settled it (kept the result, or set another), or sent the game back to no result.';

--
-- TABLE: public.result_submissions
--
CREATE TABLE public.result_submissions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    game_id uuid NOT NULL,
    submitted_by uuid NOT NULL,
    result public.game_result NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    superseded_at timestamp with time zone,
    CONSTRAINT result_submissions_played_result CHECK ((result = ANY (ARRAY['1-0'::public.game_result, '0-1'::public.game_result, '1/2-1/2'::public.game_result])))
);

--
-- COMMENT: public.TABLE result_submissions
--
COMMENT ON TABLE public.result_submissions IS 'A player reporting the result of their own game. One live submission per game: the first stands. Forfeits go through no_show_claims.';

--
-- COMMENT: public.COLUMN result_submissions.superseded_at
--
COMMENT ON COLUMN public.result_submissions.superseded_at IS 'Set by trigger when an organizer sends the game back to pending. A superseded row is history, not the current claim.';

--
-- TABLE: public.roles
--
CREATE TABLE public.roles (
    user_id uuid NOT NULL,
    role public.app_role DEFAULT 'player'::public.app_role NOT NULL,
    granted_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- COMMENT: public.TABLE roles
--
COMMENT ON TABLE public.roles IS 'One row per user. Only admins may write it.';

--
-- TABLE: public.rounds
--
CREATE TABLE public.rounds (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    event_id uuid NOT NULL,
    number smallint NOT NULL,
    status public.round_status DEFAULT 'pending'::public.round_status NOT NULL,
    started_at timestamp with time zone,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    pairing public.round_pairing DEFAULT 'swiss'::public.round_pairing NOT NULL,
    section_id uuid,
    CONSTRAINT rounds_number_positive CHECK ((number > 0))
);

--
-- COMMENT: public.TABLE rounds
--
COMMENT ON TABLE public.rounds IS 'A round of an event. The ladder plays three; swiss plays however many the settings say.';

--
-- COMMENT: public.COLUMN rounds.number
--
COMMENT ON COLUMN public.rounds.number IS 'The round''s number in its night, or on a Swiss night in sections in its section: from 1, one round per number.';

--
-- COMMENT: public.COLUMN rounds.pairing
--
COMMENT ON COLUMN public.rounds.pairing IS 'How the round was paired. A night whose round 1 is round_robin is a round robin; a later round is round_robin only while every round before it was. Written once, by write_paired_round().';

--
-- COMMENT: public.COLUMN rounds.section_id
--
COMMENT ON COLUMN public.rounds.section_id IS 'On a Swiss night in two rating sections, the section the round is of: each section has rounds of its own, numbered from 1, and moves on its own. Null on any other night.';

--
-- TABLE: public.season_signups
--
CREATE TABLE public.season_signups (
    season_id uuid NOT NULL,
    user_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- COMMENT: public.TABLE season_signups
--
COMMENT ON TABLE public.season_signups IS '"Sign me up for the season": a sign-up for every open night of the season that has not started, and for each night opened in it later, in the order players signed up for the season. Players add and remove their own while the season is not over.';

--
-- COMMENT: public.COLUMN season_signups.created_at
--
COMMENT ON COLUMN public.season_signups.created_at IS 'When they signed up for the season, by the database''s clock: the order a newly opened night''s spaces go in.';

--
-- TABLE: public.season_standings
--
CREATE TABLE public.season_standings (
    season_id uuid NOT NULL,
    user_id uuid NOT NULL,
    points numeric(6,1) DEFAULT 0 NOT NULL,
    nights_played integer DEFAULT 0 NOT NULL,
    quad_wins integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    wins integer DEFAULT 0 NOT NULL,
    draws integer DEFAULT 0 NOT NULL,
    losses integer DEFAULT 0 NOT NULL,
    byes integer DEFAULT 0 NOT NULL,
    forfeit_wins integer DEFAULT 0 NOT NULL,
    forfeit_losses integer DEFAULT 0 NOT NULL
);

--
-- COMMENT: public.TABLE season_standings
--
COMMENT ON TABLE public.season_standings IS 'League points for the season: the sum of event_results over the season''s closed nights. Separate from ratings. Rebuilt by close-night and recompute-standings (service role).';

--
-- COMMENT: public.COLUMN season_standings.nights_played
--
COMMENT ON COLUMN public.season_standings.nights_played IS 'Closed nights of the season the player took part in.';

--
-- COMMENT: public.COLUMN season_standings.quad_wins
--
COMMENT ON COLUMN public.season_standings.quad_wins IS 'Quads won, for a Ladder season. Zero for a Swiss season.';

--
-- TABLE: public.seasons
--
CREATE TABLE public.seasons (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    starts_on date NOT NULL,
    ends_on date NOT NULL,
    scoring_rule text DEFAULT 'per_game'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    format public.event_format DEFAULT 'swiss'::public.event_format NOT NULL,
    league_id uuid DEFAULT public.only_league() NOT NULL,
    CONSTRAINT seasons_date_order CHECK ((ends_on >= starts_on)),
    CONSTRAINT seasons_name_length CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 80))),
    CONSTRAINT seasons_scoring_rule_format CHECK ((scoring_rule ~ '^[a-z0-9_]+$'::text))
);

--
-- COMMENT: public.TABLE seasons
--
COMMENT ON TABLE public.seasons IS 'A run of weekly nights scored together. League points are separate from ratings.';

--
-- COMMENT: public.COLUMN seasons.scoring_rule
--
COMMENT ON COLUMN public.seasons.scoring_rule IS 'Identifier of the season-points rule in packages/rules. per_game is 10 for a win, 6 for a draw, 2 for a loss, every game.';

--
-- COMMENT: public.COLUMN seasons.format
--
COMMENT ON COLUMN public.seasons.format IS 'The format this season is played in. A new event in the season takes it unless told otherwise. Fixed once the season has a night (seasons_keep_their_format).';

--
-- COMMENT: public.COLUMN seasons.league_id
--
COMMENT ON COLUMN public.seasons.league_id IS 'The league the season belongs to. Saved without one, it is the only league, while there is only one. Fixed once the season has a night.';

--
-- CONSTRAINT: public.audit_log audit_log_pkey
--
ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);

--
-- CONSTRAINT: public.bye_requests bye_requests_pkey
--
ALTER TABLE ONLY public.bye_requests
    ADD CONSTRAINT bye_requests_pkey PRIMARY KEY (event_id, user_id, round);

--
-- CONSTRAINT: public.calendar_tokens calendar_tokens_feed_token_key
--
ALTER TABLE ONLY public.calendar_tokens
    ADD CONSTRAINT calendar_tokens_feed_token_key UNIQUE (feed_token);

--
-- CONSTRAINT: public.calendar_tokens calendar_tokens_link_token_key
--
ALTER TABLE ONLY public.calendar_tokens
    ADD CONSTRAINT calendar_tokens_link_token_key UNIQUE (link_token);

--
-- CONSTRAINT: public.calendar_tokens calendar_tokens_pkey
--
ALTER TABLE ONLY public.calendar_tokens
    ADD CONSTRAINT calendar_tokens_pkey PRIMARY KEY (user_id);

--
-- CONSTRAINT: public.club_note_dismissals club_note_dismissals_pkey
--
ALTER TABLE ONLY public.club_note_dismissals
    ADD CONSTRAINT club_note_dismissals_pkey PRIMARY KEY (note_id, user_id);

--
-- CONSTRAINT: public.club_notes club_notes_pkey
--
ALTER TABLE ONLY public.club_notes
    ADD CONSTRAINT club_notes_pkey PRIMARY KEY (id);

--
-- CONSTRAINT: public.club_settings club_settings_pkey
--
ALTER TABLE ONLY public.club_settings
    ADD CONSTRAINT club_settings_pkey PRIMARY KEY (only_row);

--
-- CONSTRAINT: public.email_outbox email_outbox_pkey
--
ALTER TABLE ONLY public.email_outbox
    ADD CONSTRAINT email_outbox_pkey PRIMARY KEY (id);

--
-- CONSTRAINT: public.event_checkins event_checkins_pkey
--
ALTER TABLE ONLY public.event_checkins
    ADD CONSTRAINT event_checkins_pkey PRIMARY KEY (event_id, user_id);

--
-- CONSTRAINT: public.event_declines event_declines_pkey
--
ALTER TABLE ONLY public.event_declines
    ADD CONSTRAINT event_declines_pkey PRIMARY KEY (event_id, user_id);

--
-- CONSTRAINT: public.event_results event_results_pkey
--
ALTER TABLE ONLY public.event_results
    ADD CONSTRAINT event_results_pkey PRIMARY KEY (event_id, user_id);

--
-- CONSTRAINT: public.event_section_members event_section_members_event_id_user_id_key
--
ALTER TABLE ONLY public.event_section_members
    ADD CONSTRAINT event_section_members_event_id_user_id_key UNIQUE (event_id, user_id);

--
-- CONSTRAINT: public.event_section_members event_section_members_pkey
--
ALTER TABLE ONLY public.event_section_members
    ADD CONSTRAINT event_section_members_pkey PRIMARY KEY (section_id, user_id);

--
-- CONSTRAINT: public.event_sections event_sections_event_id_number_key
--
ALTER TABLE ONLY public.event_sections
    ADD CONSTRAINT event_sections_event_id_number_key UNIQUE (event_id, number);

--
-- CONSTRAINT: public.event_sections event_sections_id_event_id_key
--
ALTER TABLE ONLY public.event_sections
    ADD CONSTRAINT event_sections_id_event_id_key UNIQUE (id, event_id);

--
-- CONSTRAINT: public.event_sections event_sections_pkey
--
ALTER TABLE ONLY public.event_sections
    ADD CONSTRAINT event_sections_pkey PRIMARY KEY (id);

--
-- CONSTRAINT: public.event_signups event_signups_pkey
--
ALTER TABLE ONLY public.event_signups
    ADD CONSTRAINT event_signups_pkey PRIMARY KEY (event_id, user_id);

--
-- CONSTRAINT: public.events events_pkey
--
ALTER TABLE ONLY public.events
    ADD CONSTRAINT events_pkey PRIMARY KEY (id);

--
-- CONSTRAINT: public.first_checkins first_checkins_pkey
--
ALTER TABLE ONLY public.first_checkins
    ADD CONSTRAINT first_checkins_pkey PRIMARY KEY (user_id);

--
-- CONSTRAINT: public.games games_pkey
--
ALTER TABLE ONLY public.games
    ADD CONSTRAINT games_pkey PRIMARY KEY (id);

--
-- CONSTRAINT: public.games games_round_id_board_key
--
ALTER TABLE ONLY public.games
    ADD CONSTRAINT games_round_id_board_key UNIQUE (round_id, board);

--
-- CONSTRAINT: public.how_they_heard how_they_heard_pkey
--
ALTER TABLE ONLY public.how_they_heard
    ADD CONSTRAINT how_they_heard_pkey PRIMARY KEY (user_id);

--
-- CONSTRAINT: public.ladder_positions ladder_positions_pkey
--
ALTER TABLE ONLY public.ladder_positions
    ADD CONSTRAINT ladder_positions_pkey PRIMARY KEY (season_id, user_id);

--
-- CONSTRAINT: public.league_organizers league_organizers_pkey
--
ALTER TABLE ONLY public.league_organizers
    ADD CONSTRAINT league_organizers_pkey PRIMARY KEY (league_id, user_id);

--
-- CONSTRAINT: public.leagues leagues_pkey
--
ALTER TABLE ONLY public.leagues
    ADD CONSTRAINT leagues_pkey PRIMARY KEY (id);

--
-- CONSTRAINT: public.leagues leagues_slug_unique
--
ALTER TABLE ONLY public.leagues
    ADD CONSTRAINT leagues_slug_unique UNIQUE (slug);

--
-- CONSTRAINT: public.night_feedback_done night_feedback_done_pkey
--
ALTER TABLE ONLY public.night_feedback_done
    ADD CONSTRAINT night_feedback_done_pkey PRIMARY KEY (event_id, user_id);

--
-- CONSTRAINT: public.night_feedback night_feedback_pkey
--
ALTER TABLE ONLY public.night_feedback
    ADD CONSTRAINT night_feedback_pkey PRIMARY KEY (id);

--
-- CONSTRAINT: public.no_show_claims no_show_claims_pkey
--
ALTER TABLE ONLY public.no_show_claims
    ADD CONSTRAINT no_show_claims_pkey PRIMARY KEY (id);

--
-- CONSTRAINT: public.player_bans player_bans_pkey
--
ALTER TABLE ONLY public.player_bans
    ADD CONSTRAINT player_bans_pkey PRIMARY KEY (id);

--
-- CONSTRAINT: public.player_concerns player_concerns_pkey
--
ALTER TABLE ONLY public.player_concerns
    ADD CONSTRAINT player_concerns_pkey PRIMARY KEY (id);

--
-- CONSTRAINT: public.profiles profiles_pkey
--
ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);

--
-- CONSTRAINT: public.rating_history rating_history_pkey
--
ALTER TABLE ONLY public.rating_history
    ADD CONSTRAINT rating_history_pkey PRIMARY KEY (id);

--
-- CONSTRAINT: public.ratings ratings_pkey
--
ALTER TABLE ONLY public.ratings
    ADD CONSTRAINT ratings_pkey PRIMARY KEY (user_id);

--
-- CONSTRAINT: public.result_confirmations result_confirmations_pkey
--
ALTER TABLE ONLY public.result_confirmations
    ADD CONSTRAINT result_confirmations_pkey PRIMARY KEY (id);

--
-- CONSTRAINT: public.result_flags result_flags_pkey
--
ALTER TABLE ONLY public.result_flags
    ADD CONSTRAINT result_flags_pkey PRIMARY KEY (id);

--
-- CONSTRAINT: public.result_submissions result_submissions_pkey
--
ALTER TABLE ONLY public.result_submissions
    ADD CONSTRAINT result_submissions_pkey PRIMARY KEY (id);

--
-- CONSTRAINT: public.roles roles_pkey
--
ALTER TABLE ONLY public.roles
    ADD CONSTRAINT roles_pkey PRIMARY KEY (user_id);

--
-- CONSTRAINT: public.rounds rounds_one_per_number
--
ALTER TABLE ONLY public.rounds
    ADD CONSTRAINT rounds_one_per_number UNIQUE NULLS NOT DISTINCT (event_id, section_id, number);

--
-- COMMENT: public.CONSTRAINT rounds_one_per_number ON rounds
--
COMMENT ON CONSTRAINT rounds_one_per_number ON public.rounds IS 'One round per number: in the night, or on a Swiss night in sections in each section.';

--
-- CONSTRAINT: public.rounds rounds_pkey
--
ALTER TABLE ONLY public.rounds
    ADD CONSTRAINT rounds_pkey PRIMARY KEY (id);

--
-- CONSTRAINT: public.season_signups season_signups_pkey
--
ALTER TABLE ONLY public.season_signups
    ADD CONSTRAINT season_signups_pkey PRIMARY KEY (season_id, user_id);

--
-- CONSTRAINT: public.season_standings season_standings_pkey
--
ALTER TABLE ONLY public.season_standings
    ADD CONSTRAINT season_standings_pkey PRIMARY KEY (season_id, user_id);

--
-- CONSTRAINT: public.seasons seasons_pkey
--
ALTER TABLE ONLY public.seasons
    ADD CONSTRAINT seasons_pkey PRIMARY KEY (id);

--
-- INDEX: public.audit_log_actor_idx
--
CREATE INDEX audit_log_actor_idx ON public.audit_log USING btree (actor_id, created_at DESC);

--
-- INDEX: public.audit_log_table_row_idx
--
CREATE INDEX audit_log_table_row_idx ON public.audit_log USING btree (table_name, row_id);

--
-- INDEX: public.club_note_dismissals_user_idx
--
CREATE INDEX club_note_dismissals_user_idx ON public.club_note_dismissals USING btree (user_id);

--
-- INDEX: public.club_notes_one_current
--
CREATE UNIQUE INDEX club_notes_one_current ON public.club_notes USING btree ((true)) WHERE (taken_down_at IS NULL);

--
-- INDEX: public.email_outbox_due_idx
--
CREATE INDEX email_outbox_due_idx ON public.email_outbox USING btree (next_attempt_at) WHERE ((sent_at IS NULL) AND (failed_at IS NULL) AND (skipped_at IS NULL));

--
-- INDEX: public.email_outbox_sent_idx
--
CREATE INDEX email_outbox_sent_idx ON public.email_outbox USING btree (sent_at) WHERE (sent_at IS NOT NULL);

--
-- INDEX: public.email_outbox_user_idx
--
CREATE INDEX email_outbox_user_idx ON public.email_outbox USING btree (user_id);

--
-- INDEX: public.event_checkins_user_idx
--
CREATE INDEX event_checkins_user_idx ON public.event_checkins USING btree (user_id);

--
-- INDEX: public.event_declines_user_idx
--
CREATE INDEX event_declines_user_idx ON public.event_declines USING btree (user_id);

--
-- INDEX: public.event_results_user_idx
--
CREATE INDEX event_results_user_idx ON public.event_results USING btree (user_id);

--
-- INDEX: public.event_signups_user_idx
--
CREATE INDEX event_signups_user_idx ON public.event_signups USING btree (user_id);

--
-- INDEX: public.event_signups_waiting_idx
--
CREATE INDEX event_signups_waiting_idx ON public.event_signups USING btree (event_id, created_at, user_id) WHERE (place = 'waiting'::public.signup_place);

--
-- INDEX: public.events_league_idx
--
CREATE INDEX events_league_idx ON public.events USING btree (league_id, starts_at DESC);

--
-- INDEX: public.events_season_idx
--
CREATE INDEX events_season_idx ON public.events USING btree (season_id);

--
-- INDEX: public.events_starts_at_idx
--
CREATE INDEX events_starts_at_idx ON public.events USING btree (starts_at DESC);

--
-- INDEX: public.games_black_idx
--
CREATE INDEX games_black_idx ON public.games USING btree (black_id);

--
-- INDEX: public.games_round_idx
--
CREATE INDEX games_round_idx ON public.games USING btree (round_id);

--
-- INDEX: public.games_section_idx
--
CREATE INDEX games_section_idx ON public.games USING btree (section_id);

--
-- INDEX: public.games_white_idx
--
CREATE INDEX games_white_idx ON public.games USING btree (white_id);

--
-- INDEX: public.league_organizers_user_idx
--
CREATE INDEX league_organizers_user_idx ON public.league_organizers USING btree (user_id);

--
-- INDEX: public.night_feedback_done_user_idx
--
CREATE INDEX night_feedback_done_user_idx ON public.night_feedback_done USING btree (user_id);

--
-- INDEX: public.night_feedback_event_idx
--
CREATE INDEX night_feedback_event_idx ON public.night_feedback USING btree (event_id);

--
-- INDEX: public.no_show_claims_one_pending_per_game
--
CREATE UNIQUE INDEX no_show_claims_one_pending_per_game ON public.no_show_claims USING btree (game_id) WHERE (status = 'pending'::public.claim_status);

--
-- INDEX: public.player_bans_player_idx
--
CREATE INDEX player_bans_player_idx ON public.player_bans USING btree (player_id);

--
-- INDEX: public.player_concerns_player_idx
--
CREATE INDEX player_concerns_player_idx ON public.player_concerns USING btree (player_id);

--
-- INDEX: public.rating_history_game_idx
--
CREATE INDEX rating_history_game_idx ON public.rating_history USING btree (game_id);

--
-- INDEX: public.rating_history_one_row_per_player_per_game
--
CREATE UNIQUE INDEX rating_history_one_row_per_player_per_game ON public.rating_history USING btree (user_id, game_id);

--
-- COMMENT: public.INDEX rating_history_one_row_per_player_per_game
--
COMMENT ON INDEX public.rating_history_one_row_per_player_per_game IS 'A rated game moves a player''s rating once. The ratings lock is what keeps a second row out; this refuses one if anything ever gets past it.';

--
-- INDEX: public.rating_history_user_idx
--
CREATE INDEX rating_history_user_idx ON public.rating_history USING btree (user_id, id);

--
-- INDEX: public.result_confirmations_one_live_per_game
--
CREATE UNIQUE INDEX result_confirmations_one_live_per_game ON public.result_confirmations USING btree (game_id) WHERE (superseded_at IS NULL);

--
-- INDEX: public.result_flags_one_live_per_game
--
CREATE UNIQUE INDEX result_flags_one_live_per_game ON public.result_flags USING btree (game_id) WHERE (superseded_at IS NULL);

--
-- INDEX: public.result_submissions_one_live_per_game
--
CREATE UNIQUE INDEX result_submissions_one_live_per_game ON public.result_submissions USING btree (game_id) WHERE (superseded_at IS NULL);

--
-- INDEX: public.season_signups_user_idx
--
CREATE INDEX season_signups_user_idx ON public.season_signups USING btree (user_id);

--
-- INDEX: public.seasons_league_idx
--
CREATE INDEX seasons_league_idx ON public.seasons USING btree (league_id, starts_on DESC);

--
-- TRIGGER: auth.users on_auth_user_created
--
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

--
-- TRIGGER: auth.users on_auth_user_deleted
--
CREATE TRIGGER on_auth_user_deleted AFTER DELETE ON auth.users FOR EACH ROW EXECUTE FUNCTION public.auth_user_deleted();

--
-- TRIGGER: public.bye_requests bye_requests_audit
--
CREATE TRIGGER bye_requests_audit AFTER INSERT OR DELETE OR UPDATE ON public.bye_requests FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

--
-- TRIGGER: public.bye_requests bye_requests_follow_the_rules
--
CREATE TRIGGER bye_requests_follow_the_rules BEFORE INSERT ON public.bye_requests FOR EACH ROW EXECUTE FUNCTION public.bye_requests_follow_the_rules();

--
-- TRIGGER: public.club_notes club_notes_audit
--
CREATE TRIGGER club_notes_audit AFTER INSERT OR DELETE OR UPDATE ON public.club_notes FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

--
-- TRIGGER: public.club_settings club_settings_know_their_zone
--
CREATE TRIGGER club_settings_know_their_zone BEFORE INSERT OR UPDATE OF time_zone ON public.club_settings FOR EACH ROW EXECUTE FUNCTION public.club_settings_know_their_zone();

--
-- TRIGGER: public.event_checkins event_checkins_banned_are_refused
--
CREATE TRIGGER event_checkins_banned_are_refused BEFORE INSERT ON public.event_checkins FOR EACH ROW EXECUTE FUNCTION public.attendance_not_while_banned();

--
-- TRIGGER: public.event_checkins event_checkins_bide_their_turn
--
CREATE TRIGGER event_checkins_bide_their_turn BEFORE INSERT ON public.event_checkins FOR EACH ROW EXECUTE FUNCTION public.attendance_waits_its_turn();

--
-- TRIGGER: public.event_checkins event_checkins_fill_spaces
--
CREATE TRIGGER event_checkins_fill_spaces AFTER DELETE ON public.event_checkins FOR EACH ROW EXECUTE FUNCTION public.attendance_gone_fill_spaces();

--
-- TRIGGER: public.event_checkins event_checkins_free_a_no_shows_opponent
--
CREATE TRIGGER event_checkins_free_a_no_shows_opponent AFTER DELETE ON public.event_checkins FOR EACH ROW EXECUTE FUNCTION public.event_checkins_free_a_no_shows_opponent();

--
-- TRIGGER: public.event_checkins event_checkins_hold_the_night
--
CREATE TRIGGER event_checkins_hold_the_night BEFORE DELETE ON public.event_checkins FOR EACH ROW EXECUTE FUNCTION public.event_checkins_hold_the_night();

--
-- TRIGGER: public.event_checkins event_checkins_need_a_space
--
CREATE TRIGGER event_checkins_need_a_space BEFORE INSERT ON public.event_checkins FOR EACH ROW EXECUTE FUNCTION public.event_checkins_need_a_space();

--
-- TRIGGER: public.event_checkins event_checkins_not_for_former_players
--
CREATE TRIGGER event_checkins_not_for_former_players BEFORE INSERT ON public.event_checkins FOR EACH ROW EXECUTE FUNCTION public.attendance_not_for_former_players();

--
-- TRIGGER: public.event_checkins event_checkins_note_the_first
--
CREATE TRIGGER event_checkins_note_the_first AFTER INSERT ON public.event_checkins FOR EACH ROW EXECUTE FUNCTION public.event_checkins_note_the_first();

--
-- TRIGGER: public.event_checkins event_checkins_seat_late_arrivals
--
CREATE TRIGGER event_checkins_seat_late_arrivals AFTER INSERT ON public.event_checkins FOR EACH ROW EXECUTE FUNCTION public.event_checkins_seat_late_arrivals();

--
-- TRIGGER: public.event_checkins event_checkins_take_the_no_away
--
CREATE TRIGGER event_checkins_take_the_no_away AFTER INSERT ON public.event_checkins FOR EACH ROW EXECUTE FUNCTION public.attendance_takes_the_no_away();

--
-- TRIGGER: public.event_checkins event_checkins_time_is_the_databases
--
CREATE TRIGGER event_checkins_time_is_the_databases BEFORE INSERT ON public.event_checkins FOR EACH ROW EXECUTE FUNCTION public.attendance_times_are_the_databases();

--
-- TRIGGER: public.event_declines event_declines_bide_their_turn
--
CREATE TRIGGER event_declines_bide_their_turn BEFORE INSERT ON public.event_declines FOR EACH ROW EXECUTE FUNCTION public.event_declines_wait_their_turn();

--
-- TRIGGER: public.event_declines event_declines_take_the_sign_up_away
--
CREATE TRIGGER event_declines_take_the_sign_up_away AFTER INSERT ON public.event_declines FOR EACH ROW EXECUTE FUNCTION public.event_declines_take_the_sign_up_away();

--
-- TRIGGER: public.event_section_members event_section_members_audit
--
CREATE TRIGGER event_section_members_audit AFTER INSERT OR DELETE OR UPDATE ON public.event_section_members FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

--
-- TRIGGER: public.event_section_members event_section_members_banned_are_refused
--
CREATE TRIGGER event_section_members_banned_are_refused BEFORE INSERT OR UPDATE OF user_id ON public.event_section_members FOR EACH ROW EXECUTE FUNCTION public.attendance_not_while_banned();

--
-- TRIGGER: public.event_section_members event_section_members_not_for_former_players
--
CREATE TRIGGER event_section_members_not_for_former_players BEFORE INSERT ON public.event_section_members FOR EACH ROW EXECUTE FUNCTION public.attendance_not_for_former_players();

--
-- TRIGGER: public.event_sections event_sections_audit
--
CREATE TRIGGER event_sections_audit AFTER INSERT OR DELETE OR UPDATE ON public.event_sections FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

--
-- TRIGGER: public.event_sections event_sections_set_updated_at
--
CREATE TRIGGER event_sections_set_updated_at BEFORE UPDATE ON public.event_sections FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- TRIGGER: public.event_signups event_signups_a_write_through_the_functions
--
CREATE TRIGGER event_signups_a_write_through_the_functions BEFORE INSERT ON public.event_signups FOR EACH ROW EXECUTE FUNCTION public.written_through_the_functions();

--
-- TRIGGER: public.event_signups event_signups_banned_are_refused
--
CREATE TRIGGER event_signups_banned_are_refused BEFORE INSERT ON public.event_signups FOR EACH ROW EXECUTE FUNCTION public.attendance_not_while_banned();

--
-- TRIGGER: public.event_signups event_signups_bide_their_turn
--
CREATE TRIGGER event_signups_bide_their_turn BEFORE INSERT ON public.event_signups FOR EACH ROW EXECUTE FUNCTION public.attendance_waits_its_turn();

--
-- TRIGGER: public.event_signups event_signups_fill_spaces
--
CREATE TRIGGER event_signups_fill_spaces AFTER DELETE ON public.event_signups FOR EACH ROW EXECUTE FUNCTION public.attendance_gone_fill_spaces();

--
-- TRIGGER: public.event_signups event_signups_not_for_former_players
--
CREATE TRIGGER event_signups_not_for_former_players BEFORE INSERT ON public.event_signups FOR EACH ROW EXECUTE FUNCTION public.attendance_not_for_former_players();

--
-- TRIGGER: public.event_signups event_signups_queue_a_confirmation
--
CREATE TRIGGER event_signups_queue_a_confirmation AFTER INSERT ON public.event_signups FOR EACH ROW EXECUTE FUNCTION public.event_signups_queue_a_confirmation();

--
-- TRIGGER: public.event_signups event_signups_queue_a_youre_in
--
CREATE TRIGGER event_signups_queue_a_youre_in AFTER UPDATE OF place ON public.event_signups FOR EACH ROW WHEN (((old.place = 'waiting'::public.signup_place) AND (new.place = 'in'::public.signup_place))) EXECUTE FUNCTION public.event_signups_queue_a_youre_in();

--
-- TRIGGER: public.event_signups event_signups_take_the_no_away
--
CREATE TRIGGER event_signups_take_the_no_away AFTER INSERT ON public.event_signups FOR EACH ROW EXECUTE FUNCTION public.attendance_takes_the_no_away();

--
-- TRIGGER: public.event_signups event_signups_time_is_the_databases
--
CREATE TRIGGER event_signups_time_is_the_databases BEFORE INSERT ON public.event_signups FOR EACH ROW EXECUTE FUNCTION public.attendance_times_are_the_databases();

--
-- TRIGGER: public.event_signups event_signups_waitlist_takes_a_place
--
CREATE TRIGGER event_signups_waitlist_takes_a_place BEFORE INSERT ON public.event_signups FOR EACH ROW EXECUTE FUNCTION public.event_signups_take_a_place();

--
-- TRIGGER: public.events events_a_move_through_the_functions
--
CREATE TRIGGER events_a_move_through_the_functions BEFORE UPDATE OF status, starts_at, location, address ON public.events FOR EACH ROW EXECUTE FUNCTION public.events_move_through_the_functions();

--
-- TRIGGER: public.events events_a_write_through_the_functions
--
CREATE TRIGGER events_a_write_through_the_functions BEFORE INSERT ON public.events FOR EACH ROW EXECUTE FUNCTION public.written_through_the_functions();

--
-- TRIGGER: public.events events_accelerated_stays_once_paired
--
CREATE TRIGGER events_accelerated_stays_once_paired BEFORE UPDATE OF settings ON public.events FOR EACH ROW WHEN ((new.settings IS DISTINCT FROM old.settings)) EXECUTE FUNCTION public.events_accelerated_stays_once_paired();

--
-- TRIGGER: public.events events_ask_again_after_a_change
--
CREATE TRIGGER events_ask_again_after_a_change AFTER UPDATE OF starts_at, location, address ON public.events FOR EACH ROW WHEN (((old.starts_at IS DISTINCT FROM new.starts_at) OR (old.address IS DISTINCT FROM new.address) OR ((old.address IS NULL) AND (new.address IS NULL) AND (old.location IS DISTINCT FROM new.location)))) EXECUTE FUNCTION public.events_ask_again_after_a_change();

--
-- TRIGGER: public.events events_audit
--
CREATE TRIGGER events_audit AFTER INSERT OR DELETE OR UPDATE ON public.events FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

--
-- TRIGGER: public.events events_belong_to_a_league
--
CREATE TRIGGER events_belong_to_a_league BEFORE INSERT OR UPDATE OF season_id, league_id ON public.events FOR EACH ROW EXECUTE FUNCTION public.events_belong_to_a_league();

--
-- TRIGGER: public.events events_count_calendar_changes
--
CREATE TRIGGER events_count_calendar_changes BEFORE UPDATE ON public.events FOR EACH ROW EXECUTE FUNCTION public.events_count_calendar_changes();

--
-- TRIGGER: public.events events_fill_defaults
--
CREATE TRIGGER events_fill_defaults BEFORE INSERT ON public.events FOR EACH ROW EXECUTE FUNCTION public.events_fill_defaults();

--
-- TRIGGER: public.events events_fill_spaces
--
CREATE TRIGGER events_fill_spaces AFTER UPDATE OF spaces, starts_at ON public.events FOR EACH ROW WHEN (((old.spaces IS DISTINCT FROM new.spaces) OR (old.starts_at IS DISTINCT FROM new.starts_at))) EXECUTE FUNCTION public.events_fill_spaces();

--
-- TRIGGER: public.events events_fit_the_calendar
--
CREATE TRIGGER events_fit_the_calendar BEFORE INSERT OR UPDATE OF starts_at, season_id ON public.events FOR EACH ROW EXECUTE FUNCTION public.events_fit_the_calendar();

--
-- TRIGGER: public.events events_format_stays_once_paired
--
CREATE TRIGGER events_format_stays_once_paired BEFORE UPDATE OF format ON public.events FOR EACH ROW WHEN ((new.format IS DISTINCT FROM old.format)) EXECUTE FUNCTION public.events_format_stays_once_paired();

--
-- TRIGGER: public.events events_no_draft_once_paired
--
CREATE TRIGGER events_no_draft_once_paired BEFORE UPDATE OF status ON public.events FOR EACH ROW WHEN (((new.status = 'draft'::public.event_status) AND (old.status <> 'draft'::public.event_status))) EXECUTE FUNCTION public.events_no_draft_once_paired();

--
-- TRIGGER: public.events events_only_admins_delete_a_paired_night
--
CREATE TRIGGER events_only_admins_delete_a_paired_night BEFORE DELETE ON public.events FOR EACH ROW EXECUTE FUNCTION public.events_only_admins_delete_a_paired_night();

--
-- TRIGGER: public.events events_queue_changes
--
CREATE TRIGGER events_queue_changes AFTER UPDATE OF starts_at, location, address, status ON public.events FOR EACH ROW EXECUTE FUNCTION public.events_queue_changes();

--
-- TRIGGER: public.events events_replay_after_a_moved_start
--
CREATE TRIGGER events_replay_after_a_moved_start AFTER UPDATE ON public.events REFERENCING OLD TABLE AS old_events NEW TABLE AS new_events FOR EACH STATEMENT EXECUTE FUNCTION public.events_replay_after_a_moved_start();

--
-- TRIGGER: public.events events_season_signs_up
--
CREATE TRIGGER events_season_signs_up AFTER INSERT OR UPDATE OF status ON public.events FOR EACH ROW EXECUTE FUNCTION public.events_season_signs_up();

--
-- TRIGGER: public.events events_seated_ladder_night_keeps_its_season
--
CREATE TRIGGER events_seated_ladder_night_keeps_its_season BEFORE UPDATE OF season_id ON public.events FOR EACH ROW WHEN ((new.season_id IS DISTINCT FROM old.season_id)) EXECUTE FUNCTION public.events_seated_ladder_night_keeps_its_season();

--
-- TRIGGER: public.events events_set_updated_at
--
CREATE TRIGGER events_set_updated_at BEFORE UPDATE ON public.events FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- TRIGGER: public.events events_split_rating_stays_once_paired
--
CREATE TRIGGER events_split_rating_stays_once_paired BEFORE UPDATE OF settings ON public.events FOR EACH ROW WHEN ((new.settings IS DISTINCT FROM old.settings)) EXECUTE FUNCTION public.events_split_rating_stays_once_paired();

--
-- TRIGGER: public.events events_start_fixed_once_rated
--
CREATE TRIGGER events_start_fixed_once_rated BEFORE UPDATE OF starts_at ON public.events FOR EACH ROW WHEN ((new.starts_at IS DISTINCT FROM old.starts_at)) EXECUTE FUNCTION public.events_start_fixed_once_rated();

--
-- TRIGGER: public.games games_a_write_through_the_functions
--
CREATE TRIGGER games_a_write_through_the_functions BEFORE INSERT OR DELETE OR UPDATE ON public.games FOR EACH ROW EXECUTE FUNCTION public.games_written_through_the_functions();

--
-- TRIGGER: public.games games_after_reopen
--
CREATE TRIGGER games_after_reopen AFTER UPDATE OF result_status ON public.games FOR EACH ROW WHEN (((new.result_status = 'pending'::public.result_status) AND (old.result_status <> 'pending'::public.result_status))) EXECUTE FUNCTION public.games_after_reopen();

--
-- TRIGGER: public.games games_audit
--
CREATE TRIGGER games_audit AFTER INSERT OR DELETE OR UPDATE ON public.games FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

--
-- TRIGGER: public.games games_before_write
--
CREATE TRIGGER games_before_write BEFORE INSERT OR UPDATE ON public.games FOR EACH ROW EXECUTE FUNCTION public.games_before_write();

--
-- TRIGGER: public.games games_in_a_closed_night_take_corrections_only
--
CREATE TRIGGER games_in_a_closed_night_take_corrections_only BEFORE INSERT OR DELETE OR UPDATE ON public.games FOR EACH ROW EXECUTE FUNCTION public.games_in_a_closed_night_take_corrections_only();

--
-- TRIGGER: public.games games_not_against_former_players
--
CREATE TRIGGER games_not_against_former_players BEFORE INSERT ON public.games FOR EACH ROW EXECUTE FUNCTION public.games_not_against_former_players();

--
-- TRIGGER: public.games games_not_while_banned
--
CREATE TRIGGER games_not_while_banned BEFORE INSERT OR UPDATE OF white_id, black_id ON public.games FOR EACH ROW EXECUTE FUNCTION public.games_not_while_banned();

--
-- TRIGGER: public.games games_paired_on_results_stay
--
CREATE TRIGGER games_paired_on_results_stay BEFORE UPDATE OF result_status ON public.games FOR EACH ROW WHEN (((new.result_status = 'pending'::public.result_status) AND (old.result_status <> 'pending'::public.result_status))) EXECUTE FUNCTION public.games_paired_on_results_stay();

--
-- TRIGGER: public.games games_reject_a_claim_on_an_organizers_result
--
CREATE TRIGGER games_reject_a_claim_on_an_organizers_result AFTER UPDATE OF result, result_status ON public.games FOR EACH ROW WHEN (((new.result_status = 'final'::public.result_status) AND ((new.result IS DISTINCT FROM old.result) OR (old.result_status <> 'final'::public.result_status)))) EXECUTE FUNCTION public.games_reject_a_claim_on_an_organizers_result();

--
-- TRIGGER: public.games games_replay_after_delete
--
CREATE TRIGGER games_replay_after_delete AFTER DELETE ON public.games REFERENCING OLD TABLE AS old_games FOR EACH STATEMENT EXECUTE FUNCTION public.games_replay_ratings();

--
-- TRIGGER: public.games games_replay_after_update
--
CREATE TRIGGER games_replay_after_update AFTER UPDATE ON public.games REFERENCING OLD TABLE AS old_games NEW TABLE AS new_games FOR EACH STATEMENT EXECUTE FUNCTION public.games_replay_ratings();

--
-- TRIGGER: public.games games_reports_come_from_players
--
CREATE TRIGGER games_reports_come_from_players BEFORE INSERT OR UPDATE ON public.games FOR EACH ROW EXECUTE FUNCTION public.games_reports_come_from_players();

--
-- TRIGGER: public.games games_retire_dispute_on_change
--
CREATE TRIGGER games_retire_dispute_on_change AFTER UPDATE OF result, result_status ON public.games FOR EACH ROW WHEN (((new.result_status = 'final'::public.result_status) AND ((new.result IS DISTINCT FROM old.result) OR (old.result_status <> 'final'::public.result_status)))) EXECUTE FUNCTION public.games_retire_dispute_on_change();

--
-- TRIGGER: public.games games_section_is_the_rounds
--
CREATE TRIGGER games_section_is_the_rounds BEFORE INSERT OR UPDATE OF section_id, round_id ON public.games FOR EACH ROW EXECUTE FUNCTION public.games_section_is_the_rounds();

--
-- TRIGGER: public.games games_set_updated_at
--
CREATE TRIGGER games_set_updated_at BEFORE UPDATE ON public.games FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- TRIGGER: public.games games_sync_ratings
--
CREATE TRIGGER games_sync_ratings AFTER INSERT OR UPDATE ON public.games FOR EACH ROW EXECUTE FUNCTION public.games_sync_ratings();

--
-- TRIGGER: public.league_organizers league_organizers_audit
--
CREATE TRIGGER league_organizers_audit AFTER INSERT OR DELETE OR UPDATE ON public.league_organizers FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

--
-- TRIGGER: public.leagues leagues_audit
--
CREATE TRIGGER leagues_audit AFTER INSERT OR DELETE OR UPDATE ON public.leagues FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

--
-- TRIGGER: public.leagues leagues_list_their_maker
--
CREATE TRIGGER leagues_list_their_maker AFTER INSERT ON public.leagues FOR EACH ROW EXECUTE FUNCTION public.leagues_list_their_maker();

--
-- TRIGGER: public.leagues leagues_take_a_slug_and_a_name
--
CREATE TRIGGER leagues_take_a_slug_and_a_name BEFORE INSERT OR UPDATE OF name ON public.leagues FOR EACH ROW EXECUTE FUNCTION public.leagues_take_a_slug_and_a_name();

--
-- TRIGGER: public.no_show_claims no_show_claims_a_write_through_the_functions
--
CREATE TRIGGER no_show_claims_a_write_through_the_functions BEFORE UPDATE ON public.no_show_claims FOR EACH ROW EXECUTE FUNCTION public.written_through_the_functions();

--
-- TRIGGER: public.no_show_claims no_show_claims_after_write
--
CREATE TRIGGER no_show_claims_after_write AFTER INSERT OR UPDATE ON public.no_show_claims FOR EACH ROW EXECUTE FUNCTION public.no_show_claims_after_write();

--
-- TRIGGER: public.no_show_claims no_show_claims_audit
--
CREATE TRIGGER no_show_claims_audit AFTER INSERT OR DELETE OR UPDATE ON public.no_show_claims FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

--
-- TRIGGER: public.no_show_claims no_show_claims_before_write
--
CREATE TRIGGER no_show_claims_before_write BEFORE INSERT OR UPDATE ON public.no_show_claims FOR EACH ROW EXECUTE FUNCTION public.no_show_claims_before_write();

--
-- TRIGGER: public.no_show_claims no_show_claims_not_on_casual_games
--
CREATE TRIGGER no_show_claims_not_on_casual_games BEFORE INSERT ON public.no_show_claims FOR EACH ROW EXECUTE FUNCTION public.casual_games_take_no_results();

--
-- TRIGGER: public.no_show_claims no_show_claims_set_updated_at
--
CREATE TRIGGER no_show_claims_set_updated_at BEFORE UPDATE ON public.no_show_claims FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- TRIGGER: public.no_show_claims no_show_claims_wait_for_the_round
--
CREATE TRIGGER no_show_claims_wait_for_the_round BEFORE INSERT ON public.no_show_claims FOR EACH ROW EXECUTE FUNCTION public.no_show_claims_wait_for_the_round();

--
-- TRIGGER: public.bye_requests nudge_night
--
CREATE TRIGGER nudge_night AFTER INSERT OR DELETE OR UPDATE ON public.bye_requests FOR EACH ROW EXECUTE FUNCTION public.nudge_night();

--
-- TRIGGER: public.event_checkins nudge_night
--
CREATE TRIGGER nudge_night AFTER INSERT OR DELETE OR UPDATE ON public.event_checkins FOR EACH ROW EXECUTE FUNCTION public.nudge_night();

--
-- TRIGGER: public.event_declines nudge_night
--
CREATE TRIGGER nudge_night AFTER INSERT OR DELETE OR UPDATE ON public.event_declines FOR EACH ROW EXECUTE FUNCTION public.nudge_night();

--
-- TRIGGER: public.event_signups nudge_night
--
CREATE TRIGGER nudge_night AFTER INSERT OR DELETE OR UPDATE ON public.event_signups FOR EACH ROW EXECUTE FUNCTION public.nudge_night();

--
-- TRIGGER: public.events nudge_night
--
CREATE TRIGGER nudge_night AFTER INSERT OR DELETE OR UPDATE ON public.events FOR EACH ROW EXECUTE FUNCTION public.nudge_night();

--
-- TRIGGER: public.games nudge_night
--
CREATE TRIGGER nudge_night AFTER INSERT OR DELETE OR UPDATE ON public.games FOR EACH ROW EXECUTE FUNCTION public.nudge_night();

--
-- TRIGGER: public.no_show_claims nudge_night
--
CREATE TRIGGER nudge_night AFTER INSERT OR DELETE OR UPDATE ON public.no_show_claims FOR EACH ROW EXECUTE FUNCTION public.nudge_night();

--
-- TRIGGER: public.result_flags nudge_night
--
CREATE TRIGGER nudge_night AFTER INSERT OR DELETE OR UPDATE ON public.result_flags FOR EACH ROW EXECUTE FUNCTION public.nudge_night();

--
-- TRIGGER: public.result_submissions nudge_night
--
CREATE TRIGGER nudge_night AFTER INSERT OR DELETE OR UPDATE ON public.result_submissions FOR EACH ROW EXECUTE FUNCTION public.nudge_night();

--
-- TRIGGER: public.rounds nudge_night
--
CREATE TRIGGER nudge_night AFTER INSERT OR DELETE OR UPDATE ON public.rounds FOR EACH ROW EXECUTE FUNCTION public.nudge_night();

--
-- TRIGGER: public.player_bans player_bans_a_write_through_the_functions
--
CREATE TRIGGER player_bans_a_write_through_the_functions BEFORE INSERT OR DELETE OR UPDATE ON public.player_bans FOR EACH ROW EXECUTE FUNCTION public.written_through_the_functions();

--
-- TRIGGER: public.player_bans player_bans_audit
--
CREATE TRIGGER player_bans_audit AFTER INSERT OR DELETE OR UPDATE ON public.player_bans FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

--
-- TRIGGER: public.player_bans player_bans_audit_without_a_user
--
CREATE TRIGGER player_bans_audit_without_a_user AFTER INSERT OR UPDATE ON public.player_bans FOR EACH ROW EXECUTE FUNCTION public.bans_and_concerns_audit_without_a_user();

--
-- TRIGGER: public.player_bans player_bans_before_insert
--
CREATE TRIGGER player_bans_before_insert BEFORE INSERT ON public.player_bans FOR EACH ROW EXECUTE FUNCTION public.player_bans_before_insert();

--
-- TRIGGER: public.player_bans player_bans_before_update
--
CREATE TRIGGER player_bans_before_update BEFORE UPDATE ON public.player_bans FOR EACH ROW EXECUTE FUNCTION public.player_bans_before_update();

--
-- TRIGGER: public.player_bans player_bans_clear_what_is_to_come
--
CREATE TRIGGER player_bans_clear_what_is_to_come AFTER INSERT ON public.player_bans FOR EACH ROW EXECUTE FUNCTION public.player_bans_clear_what_is_to_come();

--
-- TRIGGER: public.player_bans player_bans_words_leave_the_log
--
CREATE TRIGGER player_bans_words_leave_the_log AFTER DELETE ON public.player_bans FOR EACH ROW EXECUTE FUNCTION public.bans_and_concerns_words_leave_the_log();

--
-- TRIGGER: public.player_concerns player_concerns_a_write_through_the_functions
--
CREATE TRIGGER player_concerns_a_write_through_the_functions BEFORE INSERT OR DELETE OR UPDATE ON public.player_concerns FOR EACH ROW EXECUTE FUNCTION public.written_through_the_functions();

--
-- TRIGGER: public.player_concerns player_concerns_audit
--
CREATE TRIGGER player_concerns_audit AFTER INSERT OR DELETE OR UPDATE ON public.player_concerns FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

--
-- TRIGGER: public.player_concerns player_concerns_audit_without_a_user
--
CREATE TRIGGER player_concerns_audit_without_a_user AFTER INSERT ON public.player_concerns FOR EACH ROW EXECUTE FUNCTION public.bans_and_concerns_audit_without_a_user();

--
-- TRIGGER: public.player_concerns player_concerns_before_insert
--
CREATE TRIGGER player_concerns_before_insert BEFORE INSERT ON public.player_concerns FOR EACH ROW EXECUTE FUNCTION public.player_concerns_before_insert();

--
-- TRIGGER: public.player_concerns player_concerns_words_leave_the_log
--
CREATE TRIGGER player_concerns_words_leave_the_log AFTER DELETE ON public.player_concerns FOR EACH ROW EXECUTE FUNCTION public.bans_and_concerns_words_leave_the_log();

--
-- TRIGGER: public.profiles profiles_audit
--
CREATE TRIGGER profiles_audit AFTER INSERT OR DELETE OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

--
-- TRIGGER: public.profiles profiles_have_calendar_tokens
--
CREATE TRIGGER profiles_have_calendar_tokens AFTER INSERT ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_have_calendar_tokens();

--
-- TRIGGER: public.profiles profiles_keep_calendar_emails
--
CREATE TRIGGER profiles_keep_calendar_emails BEFORE UPDATE OF calendar_emails ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_keep_calendar_emails();

--
-- TRIGGER: public.profiles profiles_keep_end_of_night_card
--
CREATE TRIGGER profiles_keep_end_of_night_card BEFORE UPDATE OF end_of_night_card ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_keep_end_of_night_card();

--
-- TRIGGER: public.profiles profiles_keep_outside_rating
--
CREATE TRIGGER profiles_keep_outside_rating BEFORE UPDATE OF external_rating, external_rating_source ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_keep_outside_rating();

--
-- TRIGGER: public.profiles profiles_keep_placeholders
--
CREATE TRIGGER profiles_keep_placeholders BEFORE INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_keep_placeholders();

--
-- TRIGGER: public.profiles profiles_keep_rating_hidden
--
CREATE TRIGGER profiles_keep_rating_hidden BEFORE UPDATE OF rating_hidden ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_keep_rating_hidden();

--
-- TRIGGER: public.profiles profiles_keep_terms_agreement
--
CREATE TRIGGER profiles_keep_terms_agreement BEFORE INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_keep_terms_agreement();

--
-- TRIGGER: public.profiles profiles_name_is_kept_tidy
--
CREATE TRIGGER profiles_name_is_kept_tidy BEFORE INSERT OR UPDATE OF display_name ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_name_is_kept_tidy();

--
-- TRIGGER: public.profiles profiles_need_an_account
--
CREATE TRIGGER profiles_need_an_account AFTER INSERT OR UPDATE OF id, removed_at ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_need_an_account();

--
-- TRIGGER: public.profiles profiles_new_name_fits
--
CREATE TRIGGER profiles_new_name_fits BEFORE INSERT ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_new_name_fits();

--
-- TRIGGER: public.profiles profiles_new_name_shows_something
--
CREATE TRIGGER profiles_new_name_shows_something BEFORE INSERT ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_new_name_shows_something();

--
-- TRIGGER: public.profiles profiles_one_member_to_a_name
--
CREATE TRIGGER profiles_one_member_to_a_name AFTER INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_one_member_to_a_name();

--
-- TRIGGER: public.profiles profiles_set_updated_at
--
CREATE TRIGGER profiles_set_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- TRIGGER: public.profiles profiles_stamp_confirmed
--
CREATE TRIGGER profiles_stamp_confirmed BEFORE INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_stamp_confirmed();

--
-- TRIGGER: public.profiles profiles_sync_rating
--
CREATE TRIGGER profiles_sync_rating AFTER INSERT OR UPDATE OF external_rating ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_sync_rating();

--
-- TRIGGER: public.profiles profiles_times_are_the_databases
--
CREATE TRIGGER profiles_times_are_the_databases BEFORE INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_times_are_the_databases();

--
-- TRIGGER: public.ratings ratings_before_insert
--
CREATE TRIGGER ratings_before_insert BEFORE INSERT ON public.ratings FOR EACH ROW EXECUTE FUNCTION public.ratings_before_insert();

--
-- TRIGGER: public.result_confirmations result_confirmations_after_insert
--
CREATE TRIGGER result_confirmations_after_insert AFTER INSERT ON public.result_confirmations FOR EACH ROW EXECUTE FUNCTION public.result_confirmations_after_insert();

--
-- TRIGGER: public.result_confirmations result_confirmations_audit
--
CREATE TRIGGER result_confirmations_audit AFTER INSERT OR DELETE OR UPDATE ON public.result_confirmations FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

--
-- TRIGGER: public.result_flags result_flags_after_insert
--
CREATE TRIGGER result_flags_after_insert AFTER INSERT ON public.result_flags FOR EACH ROW EXECUTE FUNCTION public.result_flags_after_insert();

--
-- TRIGGER: public.result_flags result_flags_audit
--
CREATE TRIGGER result_flags_audit AFTER INSERT OR DELETE OR UPDATE ON public.result_flags FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

--
-- TRIGGER: public.result_flags result_flags_not_on_casual_games
--
CREATE TRIGGER result_flags_not_on_casual_games BEFORE INSERT ON public.result_flags FOR EACH ROW EXECUTE FUNCTION public.casual_games_take_no_results();

--
-- TRIGGER: public.result_submissions result_submissions_a_write_through_the_functions
--
CREATE TRIGGER result_submissions_a_write_through_the_functions BEFORE INSERT ON public.result_submissions FOR EACH ROW EXECUTE FUNCTION public.written_through_the_functions();

--
-- TRIGGER: public.result_submissions result_submissions_after_insert
--
CREATE TRIGGER result_submissions_after_insert AFTER INSERT ON public.result_submissions FOR EACH ROW EXECUTE FUNCTION public.result_submissions_after_insert();

--
-- TRIGGER: public.result_submissions result_submissions_audit
--
CREATE TRIGGER result_submissions_audit AFTER INSERT OR DELETE OR UPDATE ON public.result_submissions FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

--
-- TRIGGER: public.result_submissions result_submissions_not_on_casual_games
--
CREATE TRIGGER result_submissions_not_on_casual_games BEFORE INSERT ON public.result_submissions FOR EACH ROW EXECUTE FUNCTION public.casual_games_take_no_results();

--
-- TRIGGER: public.roles roles_a_player_runs_no_league
--
CREATE TRIGGER roles_a_player_runs_no_league AFTER UPDATE OF role ON public.roles FOR EACH ROW EXECUTE FUNCTION public.roles_a_player_runs_no_league();

--
-- TRIGGER: public.roles roles_a_write_through_the_functions
--
CREATE TRIGGER roles_a_write_through_the_functions BEFORE INSERT OR DELETE OR UPDATE ON public.roles FOR EACH ROW EXECUTE FUNCTION public.written_through_the_functions();

--
-- TRIGGER: public.roles roles_audit
--
CREATE TRIGGER roles_audit AFTER INSERT OR DELETE OR UPDATE ON public.roles FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

--
-- TRIGGER: public.roles roles_granted_by_whoever_changed_it
--
CREATE TRIGGER roles_granted_by_whoever_changed_it BEFORE INSERT OR UPDATE ON public.roles FOR EACH ROW EXECUTE FUNCTION public.roles_granted_by_whoever_changed_it();

--
-- TRIGGER: public.roles roles_not_while_banned
--
CREATE TRIGGER roles_not_while_banned BEFORE INSERT OR UPDATE OF role ON public.roles FOR EACH ROW EXECUTE FUNCTION public.roles_not_while_banned();

--
-- TRIGGER: public.roles roles_set_updated_at
--
CREATE TRIGGER roles_set_updated_at BEFORE UPDATE ON public.roles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- TRIGGER: public.rounds rounds_audit
--
CREATE TRIGGER rounds_audit AFTER INSERT OR DELETE OR UPDATE ON public.rounds FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

--
-- TRIGGER: public.rounds rounds_let_the_hold_go
--
CREATE TRIGGER rounds_let_the_hold_go AFTER INSERT ON public.rounds FOR EACH ROW EXECUTE FUNCTION public.rounds_let_the_hold_go();

--
-- TRIGGER: public.rounds rounds_of_a_closed_night_stay_as_they_are
--
CREATE TRIGGER rounds_of_a_closed_night_stay_as_they_are BEFORE INSERT OR DELETE OR UPDATE ON public.rounds FOR EACH ROW EXECUTE FUNCTION public.rounds_of_a_closed_night_stay_as_they_are();

--
-- TRIGGER: public.rounds rounds_pairing_is_fixed
--
CREATE TRIGGER rounds_pairing_is_fixed BEFORE UPDATE ON public.rounds FOR EACH ROW EXECUTE FUNCTION public.rounds_pairing_is_fixed();

--
-- TRIGGER: public.rounds rounds_replay_after_update
--
CREATE TRIGGER rounds_replay_after_update AFTER UPDATE ON public.rounds REFERENCING OLD TABLE AS old_rounds NEW TABLE AS new_rounds FOR EACH STATEMENT EXECUTE FUNCTION public.rounds_replay_ratings();

--
-- TRIGGER: public.rounds rounds_section_fits_the_night
--
CREATE TRIGGER rounds_section_fits_the_night BEFORE INSERT OR UPDATE OF section_id, event_id ON public.rounds FOR EACH ROW EXECUTE FUNCTION public.rounds_section_fits_the_night();

--
-- TRIGGER: public.rounds rounds_set_updated_at
--
CREATE TRIGGER rounds_set_updated_at BEFORE UPDATE ON public.rounds FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- TRIGGER: public.season_signups season_signups_a_write_through_the_functions
--
CREATE TRIGGER season_signups_a_write_through_the_functions BEFORE INSERT ON public.season_signups FOR EACH ROW EXECUTE FUNCTION public.written_through_the_functions();

--
-- TRIGGER: public.season_signups season_signups_check_the_player
--
CREATE TRIGGER season_signups_check_the_player BEFORE INSERT ON public.season_signups FOR EACH ROW EXECUTE FUNCTION public.season_signups_check_the_player();

--
-- TRIGGER: public.season_signups season_signups_leave_the_nights
--
CREATE TRIGGER season_signups_leave_the_nights AFTER DELETE ON public.season_signups FOR EACH ROW EXECUTE FUNCTION public.season_signups_leave_the_nights();

--
-- TRIGGER: public.season_signups season_signups_sign_up_for_the_nights
--
CREATE TRIGGER season_signups_sign_up_for_the_nights AFTER INSERT ON public.season_signups FOR EACH ROW EXECUTE FUNCTION public.season_signups_sign_up_for_the_nights();

--
-- TRIGGER: public.seasons seasons_audit
--
CREATE TRIGGER seasons_audit AFTER INSERT OR DELETE OR UPDATE ON public.seasons FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

--
-- TRIGGER: public.seasons seasons_belong_to_a_league
--
CREATE TRIGGER seasons_belong_to_a_league BEFORE UPDATE OF league_id ON public.seasons FOR EACH ROW EXECUTE FUNCTION public.seasons_belong_to_a_league();

--
-- TRIGGER: public.seasons seasons_hold_their_nights_and_names
--
CREATE TRIGGER seasons_hold_their_nights_and_names BEFORE INSERT OR UPDATE OF name, starts_on, ends_on, league_id ON public.seasons FOR EACH ROW EXECUTE FUNCTION public.seasons_hold_their_nights_and_names();

--
-- TRIGGER: public.seasons seasons_keep_their_format
--
CREATE TRIGGER seasons_keep_their_format BEFORE UPDATE OF format ON public.seasons FOR EACH ROW EXECUTE FUNCTION public.seasons_keep_their_format();

--
-- TRIGGER: public.seasons seasons_set_updated_at
--
CREATE TRIGGER seasons_set_updated_at BEFORE UPDATE ON public.seasons FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- FK CONSTRAINT: public.bye_requests bye_requests_belong_to_a_checkin
--
ALTER TABLE ONLY public.bye_requests
    ADD CONSTRAINT bye_requests_belong_to_a_checkin FOREIGN KEY (event_id, user_id) REFERENCES public.event_checkins(event_id, user_id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.calendar_tokens calendar_tokens_user_id_fkey
--
ALTER TABLE ONLY public.calendar_tokens
    ADD CONSTRAINT calendar_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.club_note_dismissals club_note_dismissals_note_id_fkey
--
ALTER TABLE ONLY public.club_note_dismissals
    ADD CONSTRAINT club_note_dismissals_note_id_fkey FOREIGN KEY (note_id) REFERENCES public.club_notes(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.club_note_dismissals club_note_dismissals_user_id_fkey
--
ALTER TABLE ONLY public.club_note_dismissals
    ADD CONSTRAINT club_note_dismissals_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.club_notes club_notes_created_by_fkey
--
ALTER TABLE ONLY public.club_notes
    ADD CONSTRAINT club_notes_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

--
-- FK CONSTRAINT: public.email_outbox email_outbox_event_id_fkey
--
ALTER TABLE ONLY public.email_outbox
    ADD CONSTRAINT email_outbox_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.email_outbox email_outbox_season_id_fkey
--
ALTER TABLE ONLY public.email_outbox
    ADD CONSTRAINT email_outbox_season_id_fkey FOREIGN KEY (season_id) REFERENCES public.seasons(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.email_outbox email_outbox_user_id_fkey
--
ALTER TABLE ONLY public.email_outbox
    ADD CONSTRAINT email_outbox_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.event_checkins event_checkins_event_id_fkey
--
ALTER TABLE ONLY public.event_checkins
    ADD CONSTRAINT event_checkins_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.event_checkins event_checkins_user_id_fkey
--
ALTER TABLE ONLY public.event_checkins
    ADD CONSTRAINT event_checkins_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.event_declines event_declines_event_id_fkey
--
ALTER TABLE ONLY public.event_declines
    ADD CONSTRAINT event_declines_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.event_declines event_declines_user_id_fkey
--
ALTER TABLE ONLY public.event_declines
    ADD CONSTRAINT event_declines_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.event_results event_results_event_id_fkey
--
ALTER TABLE ONLY public.event_results
    ADD CONSTRAINT event_results_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.event_results event_results_user_id_fkey
--
ALTER TABLE ONLY public.event_results
    ADD CONSTRAINT event_results_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.event_section_members event_section_members_event_id_fkey
--
ALTER TABLE ONLY public.event_section_members
    ADD CONSTRAINT event_section_members_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.event_section_members event_section_members_section_id_event_id_fkey
--
ALTER TABLE ONLY public.event_section_members
    ADD CONSTRAINT event_section_members_section_id_event_id_fkey FOREIGN KEY (section_id, event_id) REFERENCES public.event_sections(id, event_id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.event_section_members event_section_members_user_id_fkey
--
ALTER TABLE ONLY public.event_section_members
    ADD CONSTRAINT event_section_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.event_sections event_sections_event_id_fkey
--
ALTER TABLE ONLY public.event_sections
    ADD CONSTRAINT event_sections_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.event_signups event_signups_event_id_fkey
--
ALTER TABLE ONLY public.event_signups
    ADD CONSTRAINT event_signups_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.event_signups event_signups_user_id_fkey
--
ALTER TABLE ONLY public.event_signups
    ADD CONSTRAINT event_signups_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.events events_created_by_fkey
--
ALTER TABLE ONLY public.events
    ADD CONSTRAINT events_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

--
-- FK CONSTRAINT: public.events events_league_id_fkey
--
ALTER TABLE ONLY public.events
    ADD CONSTRAINT events_league_id_fkey FOREIGN KEY (league_id) REFERENCES public.leagues(id) ON DELETE RESTRICT;

--
-- FK CONSTRAINT: public.events events_season_id_fkey
--
ALTER TABLE ONLY public.events
    ADD CONSTRAINT events_season_id_fkey FOREIGN KEY (season_id) REFERENCES public.seasons(id) ON DELETE SET NULL;

--
-- FK CONSTRAINT: public.first_checkins first_checkins_user_id_fkey
--
ALTER TABLE ONLY public.first_checkins
    ADD CONSTRAINT first_checkins_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.games games_black_id_fkey
--
ALTER TABLE ONLY public.games
    ADD CONSTRAINT games_black_id_fkey FOREIGN KEY (black_id) REFERENCES public.profiles(id) ON DELETE RESTRICT;

--
-- FK CONSTRAINT: public.games games_finalized_by_fkey
--
ALTER TABLE ONLY public.games
    ADD CONSTRAINT games_finalized_by_fkey FOREIGN KEY (finalized_by) REFERENCES auth.users(id) ON DELETE SET NULL;

--
-- FK CONSTRAINT: public.games games_round_id_fkey
--
ALTER TABLE ONLY public.games
    ADD CONSTRAINT games_round_id_fkey FOREIGN KEY (round_id) REFERENCES public.rounds(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.games games_section_id_fkey
--
ALTER TABLE ONLY public.games
    ADD CONSTRAINT games_section_id_fkey FOREIGN KEY (section_id) REFERENCES public.event_sections(id) ON DELETE SET NULL;

--
-- FK CONSTRAINT: public.games games_white_id_fkey
--
ALTER TABLE ONLY public.games
    ADD CONSTRAINT games_white_id_fkey FOREIGN KEY (white_id) REFERENCES public.profiles(id) ON DELETE RESTRICT;

--
-- FK CONSTRAINT: public.how_they_heard how_they_heard_user_id_fkey
--
ALTER TABLE ONLY public.how_they_heard
    ADD CONSTRAINT how_they_heard_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.ladder_positions ladder_positions_as_of_event_id_fkey
--
ALTER TABLE ONLY public.ladder_positions
    ADD CONSTRAINT ladder_positions_as_of_event_id_fkey FOREIGN KEY (as_of_event_id) REFERENCES public.events(id) ON DELETE SET NULL;

--
-- FK CONSTRAINT: public.ladder_positions ladder_positions_season_id_fkey
--
ALTER TABLE ONLY public.ladder_positions
    ADD CONSTRAINT ladder_positions_season_id_fkey FOREIGN KEY (season_id) REFERENCES public.seasons(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.ladder_positions ladder_positions_user_id_fkey
--
ALTER TABLE ONLY public.ladder_positions
    ADD CONSTRAINT ladder_positions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.league_organizers league_organizers_added_by_fkey
--
ALTER TABLE ONLY public.league_organizers
    ADD CONSTRAINT league_organizers_added_by_fkey FOREIGN KEY (added_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

--
-- FK CONSTRAINT: public.league_organizers league_organizers_league_id_fkey
--
ALTER TABLE ONLY public.league_organizers
    ADD CONSTRAINT league_organizers_league_id_fkey FOREIGN KEY (league_id) REFERENCES public.leagues(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.league_organizers league_organizers_user_id_fkey
--
ALTER TABLE ONLY public.league_organizers
    ADD CONSTRAINT league_organizers_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.leagues leagues_created_by_fkey
--
ALTER TABLE ONLY public.leagues
    ADD CONSTRAINT leagues_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

--
-- FK CONSTRAINT: public.night_feedback_done night_feedback_done_event_id_fkey
--
ALTER TABLE ONLY public.night_feedback_done
    ADD CONSTRAINT night_feedback_done_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.night_feedback_done night_feedback_done_user_id_fkey
--
ALTER TABLE ONLY public.night_feedback_done
    ADD CONSTRAINT night_feedback_done_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.night_feedback night_feedback_event_id_fkey
--
ALTER TABLE ONLY public.night_feedback
    ADD CONSTRAINT night_feedback_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.no_show_claims no_show_claims_absent_user_id_fkey
--
ALTER TABLE ONLY public.no_show_claims
    ADD CONSTRAINT no_show_claims_absent_user_id_fkey FOREIGN KEY (absent_user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.no_show_claims no_show_claims_claimed_by_fkey
--
ALTER TABLE ONLY public.no_show_claims
    ADD CONSTRAINT no_show_claims_claimed_by_fkey FOREIGN KEY (claimed_by) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.no_show_claims no_show_claims_game_id_fkey
--
ALTER TABLE ONLY public.no_show_claims
    ADD CONSTRAINT no_show_claims_game_id_fkey FOREIGN KEY (game_id) REFERENCES public.games(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.no_show_claims no_show_claims_resolved_by_fkey
--
ALTER TABLE ONLY public.no_show_claims
    ADD CONSTRAINT no_show_claims_resolved_by_fkey FOREIGN KEY (resolved_by) REFERENCES auth.users(id) ON DELETE SET NULL;

--
-- FK CONSTRAINT: public.player_bans player_bans_banned_by_fkey
--
ALTER TABLE ONLY public.player_bans
    ADD CONSTRAINT player_bans_banned_by_fkey FOREIGN KEY (banned_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

--
-- FK CONSTRAINT: public.player_bans player_bans_lifted_by_fkey
--
ALTER TABLE ONLY public.player_bans
    ADD CONSTRAINT player_bans_lifted_by_fkey FOREIGN KEY (lifted_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

--
-- FK CONSTRAINT: public.player_bans player_bans_player_id_fkey
--
ALTER TABLE ONLY public.player_bans
    ADD CONSTRAINT player_bans_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.player_concerns player_concerns_player_id_fkey
--
ALTER TABLE ONLY public.player_concerns
    ADD CONSTRAINT player_concerns_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.player_concerns player_concerns_raised_by_fkey
--
ALTER TABLE ONLY public.player_concerns
    ADD CONSTRAINT player_concerns_raised_by_fkey FOREIGN KEY (raised_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

--
-- FK CONSTRAINT: public.rating_history rating_history_game_id_fkey
--
ALTER TABLE ONLY public.rating_history
    ADD CONSTRAINT rating_history_game_id_fkey FOREIGN KEY (game_id) REFERENCES public.games(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.rating_history rating_history_user_id_fkey
--
ALTER TABLE ONLY public.rating_history
    ADD CONSTRAINT rating_history_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.ratings ratings_user_id_fkey
--
ALTER TABLE ONLY public.ratings
    ADD CONSTRAINT ratings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.result_confirmations result_confirmations_confirmed_by_fkey
--
ALTER TABLE ONLY public.result_confirmations
    ADD CONSTRAINT result_confirmations_confirmed_by_fkey FOREIGN KEY (confirmed_by) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.result_confirmations result_confirmations_game_id_fkey
--
ALTER TABLE ONLY public.result_confirmations
    ADD CONSTRAINT result_confirmations_game_id_fkey FOREIGN KEY (game_id) REFERENCES public.games(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.result_flags result_flags_flagged_by_fkey
--
ALTER TABLE ONLY public.result_flags
    ADD CONSTRAINT result_flags_flagged_by_fkey FOREIGN KEY (flagged_by) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.result_flags result_flags_game_id_fkey
--
ALTER TABLE ONLY public.result_flags
    ADD CONSTRAINT result_flags_game_id_fkey FOREIGN KEY (game_id) REFERENCES public.games(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.result_submissions result_submissions_game_id_fkey
--
ALTER TABLE ONLY public.result_submissions
    ADD CONSTRAINT result_submissions_game_id_fkey FOREIGN KEY (game_id) REFERENCES public.games(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.result_submissions result_submissions_submitted_by_fkey
--
ALTER TABLE ONLY public.result_submissions
    ADD CONSTRAINT result_submissions_submitted_by_fkey FOREIGN KEY (submitted_by) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.roles roles_granted_by_fkey
--
ALTER TABLE ONLY public.roles
    ADD CONSTRAINT roles_granted_by_fkey FOREIGN KEY (granted_by) REFERENCES auth.users(id) ON DELETE SET NULL;

--
-- FK CONSTRAINT: public.roles roles_user_id_fkey
--
ALTER TABLE ONLY public.roles
    ADD CONSTRAINT roles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.rounds rounds_event_id_fkey
--
ALTER TABLE ONLY public.rounds
    ADD CONSTRAINT rounds_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.rounds rounds_section_is_the_nights
--
ALTER TABLE ONLY public.rounds
    ADD CONSTRAINT rounds_section_is_the_nights FOREIGN KEY (section_id, event_id) REFERENCES public.event_sections(id, event_id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.season_signups season_signups_season_id_fkey
--
ALTER TABLE ONLY public.season_signups
    ADD CONSTRAINT season_signups_season_id_fkey FOREIGN KEY (season_id) REFERENCES public.seasons(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.season_signups season_signups_user_id_fkey
--
ALTER TABLE ONLY public.season_signups
    ADD CONSTRAINT season_signups_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.season_standings season_standings_season_id_fkey
--
ALTER TABLE ONLY public.season_standings
    ADD CONSTRAINT season_standings_season_id_fkey FOREIGN KEY (season_id) REFERENCES public.seasons(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.season_standings season_standings_user_id_fkey
--
ALTER TABLE ONLY public.season_standings
    ADD CONSTRAINT season_standings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

--
-- FK CONSTRAINT: public.seasons seasons_league_id_fkey
--
ALTER TABLE ONLY public.seasons
    ADD CONSTRAINT seasons_league_id_fkey FOREIGN KEY (league_id) REFERENCES public.leagues(id) ON DELETE RESTRICT;

--
-- ROW SECURITY: public.audit_log
--
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.audit_log audit_log: organizers and admins read
--
CREATE POLICY "audit_log: organizers and admins read" ON public.audit_log FOR SELECT TO authenticated USING (( SELECT public.is_organizer() AS is_organizer));

--
-- POLICY: public.audit_log audit_log: players read rows about themselves
--
CREATE POLICY "audit_log: players read rows about themselves" ON public.audit_log FOR SELECT TO authenticated USING (public.audit_row_is_mine(table_name, row_id, old_value, new_value));

--
-- POLICY: public.audit_log audit_log: rows about bans and concerns are for admins
--
CREATE POLICY "audit_log: rows about bans and concerns are for admins" ON public.audit_log AS RESTRICTIVE FOR SELECT TO authenticated USING (((table_name <> ALL (ARRAY['player_bans'::text, 'player_concerns'::text])) OR ( SELECT public.is_admin() AS is_admin)));

--
-- ROW SECURITY: public.bye_requests
--
ALTER TABLE public.bye_requests ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.bye_requests bye_requests: signed-in users read
--
CREATE POLICY "bye_requests: signed-in users read" ON public.bye_requests FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT public.sees_members() AS sees_members)));

--
-- ROW SECURITY: public.calendar_tokens
--
ALTER TABLE public.calendar_tokens ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.calendar_tokens calendar_tokens: players read their own
--
CREATE POLICY "calendar_tokens: players read their own" ON public.calendar_tokens FOR SELECT TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid)));

--
-- POLICY: public.event_checkins checkins: a player who left comes back while the night is open
--
CREATE POLICY "checkins: a player who left comes back while the night is open" ON public.event_checkins FOR INSERT TO authenticated WITH CHECK (((user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM public.events e
  WHERE ((e.id = event_checkins.event_id) AND (e.status = 'open'::public.event_status)))) AND public.played_tonight(event_id, user_id)));

--
-- POLICY: public.event_checkins checkins: a player with a space checks in until the spaces are 
--
CREATE POLICY "checkins: a player with a space checks in until the spaces are " ON public.event_checkins FOR INSERT TO authenticated WITH CHECK (((user_id = ( SELECT auth.uid() AS uid)) AND public.holds_a_space_in_the_grace(event_id, user_id)));

--
-- POLICY: public.event_checkins checkins: a waiting player checks in once the spaces are releas
--
CREATE POLICY "checkins: a waiting player checks in once the spaces are releas" ON public.event_checkins FOR INSERT TO authenticated WITH CHECK (((user_id = ( SELECT auth.uid() AS uid)) AND public.waits_once_spaces_are_released(event_id, user_id)));

--
-- POLICY: public.event_checkins checkins: players check in during the window, staff anyone
--
CREATE POLICY "checkins: players check in during the window, staff anyone" ON public.event_checkins FOR INSERT TO authenticated WITH CHECK ((((user_id = ( SELECT auth.uid() AS uid)) AND public.checkin_window_open(event_id)) OR public.runs_night(event_id)));

--
-- POLICY: public.event_checkins checkins: players leave while the night is open, staff remove a
--
CREATE POLICY "checkins: players leave while the night is open, staff remove a" ON public.event_checkins FOR DELETE TO authenticated USING ((((user_id = ( SELECT auth.uid() AS uid)) AND public.event_is_open(event_id)) OR public.runs_night(event_id)));

--
-- POLICY: public.event_checkins checkins: signed-in users read
--
CREATE POLICY "checkins: signed-in users read" ON public.event_checkins FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT public.sees_members() AS sees_members)));

--
-- ROW SECURITY: public.club_note_dismissals
--
ALTER TABLE public.club_note_dismissals ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.club_note_dismissals club_note_dismissals: players close a note for themselves
--
CREATE POLICY "club_note_dismissals: players close a note for themselves" ON public.club_note_dismissals FOR INSERT TO authenticated WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

--
-- POLICY: public.club_note_dismissals club_note_dismissals: players read their own
--
CREATE POLICY "club_note_dismissals: players read their own" ON public.club_note_dismissals FOR SELECT TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid)));

--
-- ROW SECURITY: public.club_notes
--
ALTER TABLE public.club_notes ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.club_notes club_notes: signed-in players read the current note, staff read
--
CREATE POLICY "club_notes: signed-in players read the current note, staff read" ON public.club_notes FOR SELECT TO authenticated USING (((taken_down_at IS NULL) OR ( SELECT public.is_organizer() AS is_organizer)));

--
-- ROW SECURITY: public.club_settings
--
ALTER TABLE public.club_settings ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.club_settings club_settings: nobody through the API
--
CREATE POLICY "club_settings: nobody through the API" ON public.club_settings FOR SELECT TO authenticated USING (false);

--
-- POLICY: public.result_confirmations confirmations: participants and staff read
--
CREATE POLICY "confirmations: participants and staff read" ON public.result_confirmations FOR SELECT TO authenticated USING (((public.is_game_participant(game_id) AND ( SELECT public.sees_members() AS sees_members)) OR ( SELECT public.is_organizer() AS is_organizer)));

--
-- POLICY: public.result_confirmations confirmations: the opponent agrees with a submitted result
--
CREATE POLICY "confirmations: the opponent agrees with a submitted result" ON public.result_confirmations FOR INSERT TO authenticated WITH CHECK (((confirmed_by = ( SELECT auth.uid() AS uid)) AND public.is_game_participant(game_id) AND (public.game_result_status(game_id) = 'submitted'::public.result_status) AND (public.game_submitter(game_id) IS DISTINCT FROM ( SELECT auth.uid() AS uid)) AND public.game_event_is_open(game_id)));

--
-- ROW SECURITY: public.email_outbox
--
ALTER TABLE public.email_outbox ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.email_outbox email_outbox: nobody through the API
--
CREATE POLICY "email_outbox: nobody through the API" ON public.email_outbox FOR SELECT TO authenticated USING (false);

--
-- ROW SECURITY: public.event_checkins
--
ALTER TABLE public.event_checkins ENABLE ROW LEVEL SECURITY;

--
-- ROW SECURITY: public.event_declines
--
ALTER TABLE public.event_declines ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.event_declines event_declines: players read their own, staff read all
--
CREATE POLICY "event_declines: players read their own, staff read all" ON public.event_declines FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT public.is_organizer() AS is_organizer)));

--
-- POLICY: public.event_declines event_declines: players say no for themselves, while the night 
--
CREATE POLICY "event_declines: players say no for themselves, while the night " ON public.event_declines FOR INSERT TO authenticated WITH CHECK (((user_id = ( SELECT auth.uid() AS uid)) AND public.event_is_open(event_id) AND (NOT (EXISTS ( SELECT 1
   FROM public.event_checkins c
  WHERE ((c.event_id = event_declines.event_id) AND (c.user_id = event_declines.user_id)))))));

--
-- ROW SECURITY: public.event_results
--
ALTER TABLE public.event_results ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.event_results event_results: signed-in players read
--
CREATE POLICY "event_results: signed-in players read" ON public.event_results FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT public.sees_members() AS sees_members)));

--
-- ROW SECURITY: public.event_section_members
--
ALTER TABLE public.event_section_members ENABLE ROW LEVEL SECURITY;

--
-- ROW SECURITY: public.event_sections
--
ALTER TABLE public.event_sections ENABLE ROW LEVEL SECURITY;

--
-- ROW SECURITY: public.event_signups
--
ALTER TABLE public.event_signups ENABLE ROW LEVEL SECURITY;

--
-- ROW SECURITY: public.events
--
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.events events: admins delete any
--
CREATE POLICY "events: admins delete any" ON public.events FOR DELETE TO authenticated USING (( SELECT public.is_admin() AS is_admin));

--
-- POLICY: public.events events: its league's organizers and admins insert, never closed
--
CREATE POLICY "events: its league's organizers and admins insert, never closed" ON public.events FOR INSERT TO authenticated WITH CHECK ((public.runs_league(league_id) AND (status <> 'closed'::public.event_status)));

--
-- POLICY: public.events events: its league's organizers and admins update, until closed
--
CREATE POLICY "events: its league's organizers and admins update, until closed" ON public.events FOR UPDATE TO authenticated USING ((public.runs_league(league_id) AND (status <> 'closed'::public.event_status))) WITH CHECK ((public.runs_league(league_id) AND (status <> 'closed'::public.event_status)));

--
-- POLICY: public.events events: its league's organizers delete drafts
--
CREATE POLICY "events: its league's organizers delete drafts" ON public.events FOR DELETE TO authenticated USING (((status = 'draft'::public.event_status) AND public.runs_league(league_id)));

--
-- POLICY: public.events events: signed-in players read all but drafts, staff read draft
--
CREATE POLICY "events: signed-in players read all but drafts, staff read draft" ON public.events FOR SELECT TO authenticated USING (((status <> 'draft'::public.event_status) OR ( SELECT public.is_organizer() AS is_organizer)));

--
-- ROW SECURITY: public.first_checkins
--
ALTER TABLE public.first_checkins ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.first_checkins first_checkins: nobody through the API
--
CREATE POLICY "first_checkins: nobody through the API" ON public.first_checkins FOR SELECT TO authenticated USING (false);

--
-- POLICY: public.result_flags flags: either player disputes a reported result while the night
--
CREATE POLICY "flags: either player disputes a reported result while the night" ON public.result_flags FOR INSERT TO authenticated WITH CHECK (((flagged_by = ( SELECT auth.uid() AS uid)) AND public.is_game_participant(game_id) AND (public.game_result_status(game_id) = ANY (ARRAY['submitted'::public.result_status, 'final'::public.result_status])) AND public.game_event_is_open(game_id)));

--
-- POLICY: public.result_flags flags: participants and staff read
--
CREATE POLICY "flags: participants and staff read" ON public.result_flags FOR SELECT TO authenticated USING (((public.is_game_participant(game_id) AND ( SELECT public.sees_members() AS sees_members)) OR ( SELECT public.is_organizer() AS is_organizer)));

--
-- ROW SECURITY: public.games
--
ALTER TABLE public.games ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.games games: organizers and admins delete
--
CREATE POLICY "games: organizers and admins delete" ON public.games FOR DELETE TO authenticated USING (public.runs_night(( SELECT r.event_id
   FROM public.rounds r
  WHERE (r.id = games.round_id))));

--
-- POLICY: public.games games: organizers and admins insert
--
CREATE POLICY "games: organizers and admins insert" ON public.games FOR INSERT TO authenticated WITH CHECK (public.runs_night(( SELECT r.event_id
   FROM public.rounds r
  WHERE (r.id = games.round_id))));

--
-- POLICY: public.games games: organizers and admins update
--
CREATE POLICY "games: organizers and admins update" ON public.games FOR UPDATE TO authenticated USING (public.runs_night(( SELECT r.event_id
   FROM public.rounds r
  WHERE (r.id = games.round_id)))) WITH CHECK (public.runs_night(( SELECT r.event_id
   FROM public.rounds r
  WHERE (r.id = games.round_id))));

--
-- POLICY: public.games games: signed-in players read
--
CREATE POLICY "games: signed-in players read" ON public.games FOR SELECT TO authenticated USING (((white_id = ( SELECT auth.uid() AS uid)) OR (black_id = ( SELECT auth.uid() AS uid)) OR ( SELECT public.sees_members() AS sees_members)));

--
-- ROW SECURITY: public.how_they_heard
--
ALTER TABLE public.how_they_heard ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.how_they_heard how_they_heard: players answer for themselves
--
CREATE POLICY "how_they_heard: players answer for themselves" ON public.how_they_heard FOR INSERT TO authenticated WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

--
-- POLICY: public.how_they_heard how_they_heard: players read their own, staff read all
--
CREATE POLICY "how_they_heard: players read their own, staff read all" ON public.how_they_heard FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT public.is_organizer() AS is_organizer)));

--
-- ROW SECURITY: public.ladder_positions
--
ALTER TABLE public.ladder_positions ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.ladder_positions ladder_positions: signed-in players read
--
CREATE POLICY "ladder_positions: signed-in players read" ON public.ladder_positions FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT public.sees_members() AS sees_members)));

--
-- POLICY: public.league_organizers league organizers: its organizers and admins list staff
--
CREATE POLICY "league organizers: its organizers and admins list staff" ON public.league_organizers FOR INSERT TO authenticated WITH CHECK ((public.runs_league(league_id) AND (EXISTS ( SELECT 1
   FROM public.roles r
  WHERE ((r.user_id = league_organizers.user_id) AND (r.role = ANY (ARRAY['organizer'::public.app_role, 'admin'::public.app_role])))))));

--
-- POLICY: public.league_organizers league organizers: its organizers and admins take off
--
CREATE POLICY "league organizers: its organizers and admins take off" ON public.league_organizers FOR DELETE TO authenticated USING (public.runs_league(league_id));

--
-- POLICY: public.league_organizers league organizers: signed-in players read
--
CREATE POLICY "league organizers: signed-in players read" ON public.league_organizers FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT public.sees_members() AS sees_members)));

--
-- ROW SECURITY: public.league_organizers
--
ALTER TABLE public.league_organizers ENABLE ROW LEVEL SECURITY;

--
-- ROW SECURITY: public.leagues
--
ALTER TABLE public.leagues ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.leagues leagues: admins delete an empty one
--
CREATE POLICY "leagues: admins delete an empty one" ON public.leagues FOR DELETE TO authenticated USING ((( SELECT public.is_admin() AS is_admin) AND (NOT (EXISTS ( SELECT 1
   FROM public.seasons s
  WHERE (s.league_id = leagues.id)))) AND (NOT (EXISTS ( SELECT 1
   FROM public.events e
  WHERE (e.league_id = leagues.id))))));

--
-- POLICY: public.leagues leagues: admins insert
--
CREATE POLICY "leagues: admins insert" ON public.leagues FOR INSERT TO authenticated WITH CHECK (( SELECT public.is_admin() AS is_admin));

--
-- POLICY: public.leagues leagues: its organizers and admins update
--
CREATE POLICY "leagues: its organizers and admins update" ON public.leagues FOR UPDATE TO authenticated USING (public.runs_league(id)) WITH CHECK (public.runs_league(id));

--
-- POLICY: public.leagues leagues: signed-in players read
--
CREATE POLICY "leagues: signed-in players read" ON public.leagues FOR SELECT TO authenticated USING (true);

--
-- ROW SECURITY: public.night_feedback
--
ALTER TABLE public.night_feedback ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.night_feedback night_feedback: organizers and admins read the answers
--
CREATE POLICY "night_feedback: organizers and admins read the answers" ON public.night_feedback FOR SELECT TO authenticated USING (( SELECT public.is_organizer() AS is_organizer));

--
-- ROW SECURITY: public.night_feedback_done
--
ALTER TABLE public.night_feedback_done ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.night_feedback_done night_feedback_done: players read their own
--
CREATE POLICY "night_feedback_done: players read their own" ON public.night_feedback_done FOR SELECT TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid)));

--
-- POLICY: public.no_show_claims no-shows: organizers and admins confirm or reject
--
CREATE POLICY "no-shows: organizers and admins confirm or reject" ON public.no_show_claims FOR UPDATE TO authenticated USING (public.runs_game(game_id)) WITH CHECK (public.runs_game(game_id));

--
-- POLICY: public.no_show_claims no-shows: participants and staff read
--
CREATE POLICY "no-shows: participants and staff read" ON public.no_show_claims FOR SELECT TO authenticated USING (((public.is_game_participant(game_id) AND ( SELECT public.sees_members() AS sees_members)) OR ( SELECT public.is_organizer() AS is_organizer)));

--
-- POLICY: public.no_show_claims no-shows: players claim against their opponent, staff any
--
CREATE POLICY "no-shows: players claim against their opponent, staff any" ON public.no_show_claims FOR INSERT TO authenticated WITH CHECK ((((claimed_by = ( SELECT auth.uid() AS uid)) AND public.is_game_participant(game_id) AND public.game_event_is_open(game_id)) OR public.runs_game(game_id)));

--
-- ROW SECURITY: public.no_show_claims
--
ALTER TABLE public.no_show_claims ENABLE ROW LEVEL SECURITY;

--
-- ROW SECURITY: public.player_bans
--
ALTER TABLE public.player_bans ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.player_bans player_bans: admins ban
--
CREATE POLICY "player_bans: admins ban" ON public.player_bans FOR INSERT TO authenticated WITH CHECK (( SELECT public.is_admin() AS is_admin));

--
-- POLICY: public.player_bans player_bans: admins lift
--
CREATE POLICY "player_bans: admins lift" ON public.player_bans FOR UPDATE TO authenticated USING (( SELECT public.is_admin() AS is_admin)) WITH CHECK (( SELECT public.is_admin() AS is_admin));

--
-- POLICY: public.player_bans player_bans: admins read
--
CREATE POLICY "player_bans: admins read" ON public.player_bans FOR SELECT TO authenticated USING (( SELECT public.is_admin() AS is_admin));

--
-- ROW SECURITY: public.player_concerns
--
ALTER TABLE public.player_concerns ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.player_concerns player_concerns: admins read
--
CREATE POLICY "player_concerns: admins read" ON public.player_concerns FOR SELECT TO authenticated USING (( SELECT public.is_admin() AS is_admin));

--
-- POLICY: public.player_concerns player_concerns: organizers and admins flag
--
CREATE POLICY "player_concerns: organizers and admins flag" ON public.player_concerns FOR INSERT TO authenticated WITH CHECK (( SELECT public.is_organizer() AS is_organizer));

--
-- ROW SECURITY: public.profiles
--
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.profiles profiles: organizers and admins update any
--
CREATE POLICY "profiles: organizers and admins update any" ON public.profiles FOR UPDATE TO authenticated USING (( SELECT public.is_organizer() AS is_organizer)) WITH CHECK (( SELECT public.is_organizer() AS is_organizer));

--
-- POLICY: public.profiles profiles: players create their own
--
CREATE POLICY "profiles: players create their own" ON public.profiles FOR INSERT TO authenticated WITH CHECK ((id = ( SELECT auth.uid() AS uid)));

--
-- POLICY: public.profiles profiles: players update their own
--
CREATE POLICY "profiles: players update their own" ON public.profiles FOR UPDATE TO authenticated USING ((id = ( SELECT auth.uid() AS uid))) WITH CHECK ((id = ( SELECT auth.uid() AS uid)));

--
-- POLICY: public.profiles profiles: signed-in players read
--
CREATE POLICY "profiles: signed-in players read" ON public.profiles FOR SELECT TO authenticated USING (((id = ( SELECT auth.uid() AS uid)) OR ( SELECT public.sees_members() AS sees_members)));

--
-- ROW SECURITY: public.rating_history
--
ALTER TABLE public.rating_history ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.rating_history rating_history: signed-in players read all but a hidden rating
--
CREATE POLICY "rating_history: signed-in players read all but a hidden rating" ON public.rating_history FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR (( SELECT public.sees_members() AS sees_members) AND (( SELECT public.is_organizer() AS is_organizer) OR (NOT public.rating_is_hidden(user_id))))));

--
-- ROW SECURITY: public.ratings
--
ALTER TABLE public.ratings ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.ratings ratings: signed-in players read all but a hidden rating
--
CREATE POLICY "ratings: signed-in players read all but a hidden rating" ON public.ratings FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR (( SELECT public.sees_members() AS sees_members) AND (( SELECT public.is_organizer() AS is_organizer) OR (NOT public.rating_is_hidden(user_id))))));

--
-- ROW SECURITY: public.result_confirmations
--
ALTER TABLE public.result_confirmations ENABLE ROW LEVEL SECURITY;

--
-- ROW SECURITY: public.result_flags
--
ALTER TABLE public.result_flags ENABLE ROW LEVEL SECURITY;

--
-- ROW SECURITY: public.result_submissions
--
ALTER TABLE public.result_submissions ENABLE ROW LEVEL SECURITY;

--
-- ROW SECURITY: public.roles
--
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.roles roles: admins delete, never an admin
--
CREATE POLICY "roles: admins delete, never an admin" ON public.roles FOR DELETE TO authenticated USING ((( SELECT public.is_admin() AS is_admin) AND (role <> 'admin'::public.app_role)));

--
-- POLICY: public.roles roles: admins grant and revoke organizer
--
CREATE POLICY "roles: admins grant and revoke organizer" ON public.roles FOR UPDATE TO authenticated USING ((( SELECT public.is_admin() AS is_admin) AND (role <> 'admin'::public.app_role))) WITH CHECK ((( SELECT public.is_admin() AS is_admin) AND (role <> 'admin'::public.app_role)));

--
-- POLICY: public.roles roles: admins insert, never an admin
--
CREATE POLICY "roles: admins insert, never an admin" ON public.roles FOR INSERT TO authenticated WITH CHECK ((( SELECT public.is_admin() AS is_admin) AND (role <> 'admin'::public.app_role)));

--
-- POLICY: public.roles roles: players read their own, staff read all
--
CREATE POLICY "roles: players read their own, staff read all" ON public.roles FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT public.is_organizer() AS is_organizer)));

--
-- ROW SECURITY: public.rounds
--
ALTER TABLE public.rounds ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.rounds rounds: organizers and admins delete
--
CREATE POLICY "rounds: organizers and admins delete" ON public.rounds FOR DELETE TO authenticated USING (public.runs_night(event_id));

--
-- POLICY: public.rounds rounds: organizers and admins insert
--
CREATE POLICY "rounds: organizers and admins insert" ON public.rounds FOR INSERT TO authenticated WITH CHECK (public.runs_night(event_id));

--
-- POLICY: public.rounds rounds: organizers and admins update
--
CREATE POLICY "rounds: organizers and admins update" ON public.rounds FOR UPDATE TO authenticated USING (public.runs_night(event_id)) WITH CHECK (public.runs_night(event_id));

--
-- POLICY: public.rounds rounds: signed-in players read
--
CREATE POLICY "rounds: signed-in players read" ON public.rounds FOR SELECT TO authenticated USING (true);

--
-- ROW SECURITY: public.season_signups
--
ALTER TABLE public.season_signups ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.season_signups season_signups: players leave while the season is on
--
CREATE POLICY "season_signups: players leave while the season is on" ON public.season_signups FOR DELETE TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) AND public.season_takes_signups(season_id)));

--
-- POLICY: public.season_signups season_signups: players sign themselves up while the season is 
--
CREATE POLICY "season_signups: players sign themselves up while the season is " ON public.season_signups FOR INSERT TO authenticated WITH CHECK (((user_id = ( SELECT auth.uid() AS uid)) AND public.season_takes_signups(season_id)));

--
-- POLICY: public.season_signups season_signups: signed-in members read
--
CREATE POLICY "season_signups: signed-in members read" ON public.season_signups FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT public.sees_members() AS sees_members)));

--
-- ROW SECURITY: public.season_standings
--
ALTER TABLE public.season_standings ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.season_standings season_standings: signed-in players read
--
CREATE POLICY "season_standings: signed-in players read" ON public.season_standings FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT public.sees_members() AS sees_members)));

--
-- ROW SECURITY: public.seasons
--
ALTER TABLE public.seasons ENABLE ROW LEVEL SECURITY;

--
-- POLICY: public.seasons seasons: admins delete
--
CREATE POLICY "seasons: admins delete" ON public.seasons FOR DELETE TO authenticated USING (( SELECT public.is_admin() AS is_admin));

--
-- POLICY: public.seasons seasons: its league's organizers and admins insert
--
CREATE POLICY "seasons: its league's organizers and admins insert" ON public.seasons FOR INSERT TO authenticated WITH CHECK (public.runs_league(league_id));

--
-- POLICY: public.seasons seasons: its league's organizers and admins update
--
CREATE POLICY "seasons: its league's organizers and admins update" ON public.seasons FOR UPDATE TO authenticated USING (public.runs_league(league_id)) WITH CHECK (public.runs_league(league_id));

--
-- POLICY: public.seasons seasons: signed-in players read
--
CREATE POLICY "seasons: signed-in players read" ON public.seasons FOR SELECT TO authenticated USING (true);

--
-- POLICY: public.event_section_members section members: signed-in players read
--
CREATE POLICY "section members: signed-in players read" ON public.event_section_members FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT public.sees_members() AS sees_members)));

--
-- POLICY: public.event_sections sections: signed-in players read
--
CREATE POLICY "sections: signed-in players read" ON public.event_sections FOR SELECT TO authenticated USING (true);

--
-- POLICY: public.event_signups signups: players add themselves while open, staff add anyone
--
CREATE POLICY "signups: players add themselves while open, staff add anyone" ON public.event_signups FOR INSERT TO authenticated WITH CHECK ((((user_id = ( SELECT auth.uid() AS uid)) AND public.event_is_open(event_id)) OR public.runs_night(event_id)));

--
-- POLICY: public.event_signups signups: players withdraw from open events, staff remove anyone
--
CREATE POLICY "signups: players withdraw from open events, staff remove anyone" ON public.event_signups FOR DELETE TO authenticated USING ((((user_id = ( SELECT auth.uid() AS uid)) AND public.event_is_open(event_id)) OR public.runs_night(event_id)));

--
-- POLICY: public.event_signups signups: signed-in users read
--
CREATE POLICY "signups: signed-in users read" ON public.event_signups FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT public.sees_members() AS sees_members)));

--
-- POLICY: public.result_submissions submissions: participants and staff read
--
CREATE POLICY "submissions: participants and staff read" ON public.result_submissions FOR SELECT TO authenticated USING (((public.is_game_participant(game_id) AND ( SELECT public.sees_members() AS sees_members)) OR ( SELECT public.is_organizer() AS is_organizer)));

--
-- POLICY: public.result_submissions submissions: players report their own pending game while open
--
CREATE POLICY "submissions: players report their own pending game while open" ON public.result_submissions FOR INSERT TO authenticated WITH CHECK (((submitted_by = ( SELECT auth.uid() AS uid)) AND public.is_game_participant(game_id) AND (public.game_result_status(game_id) = 'pending'::public.result_status) AND public.game_event_is_open(game_id)));

--
-- POLICY: realtime.messages Members hear a night's nudges
--
CREATE POLICY "Members hear a night's nudges" ON realtime.messages FOR SELECT TO authenticated USING (((extension = 'broadcast'::text) AND (( SELECT realtime.topic() AS topic) ~~ 'night:%'::text) AND (NOT (EXISTS ( SELECT 1
   FROM public.my_ban() my_ban(starts_at, ends_at))))));

--
-- ACL: public.FUNCTION add_night_feedback_line(p_answer uuid, p_line text)
--
REVOKE ALL ON FUNCTION public.add_night_feedback_line(p_answer uuid, p_line text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.add_night_feedback_line(p_answer uuid, p_line text) TO authenticated;
GRANT ALL ON FUNCTION public.add_night_feedback_line(p_answer uuid, p_line text) TO service_role;

--
-- ACL: public.FUNCTION answer_night_feedback(p_event uuid, p_choice public.night_feedback_choice)
--
REVOKE ALL ON FUNCTION public.answer_night_feedback(p_event uuid, p_choice public.night_feedback_choice) FROM PUBLIC;
GRANT ALL ON FUNCTION public.answer_night_feedback(p_event uuid, p_choice public.night_feedback_choice) TO authenticated;
GRANT ALL ON FUNCTION public.answer_night_feedback(p_event uuid, p_choice public.night_feedback_choice) TO service_role;

--
-- ACL: public.TABLE games
--
GRANT ALL ON TABLE public.games TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.games TO authenticated;

--
-- ACL: public.FUNCTION apply_game_rating(g public.games)
--
REVOKE ALL ON FUNCTION public.apply_game_rating(g public.games) FROM PUBLIC;
GRANT ALL ON FUNCTION public.apply_game_rating(g public.games) TO service_role;

--
-- ACL: public.FUNCTION attendance_gone_fill_spaces()
--
REVOKE ALL ON FUNCTION public.attendance_gone_fill_spaces() FROM PUBLIC;

--
-- ACL: public.FUNCTION attendance_lock(p_event uuid, p_user uuid)
--
REVOKE ALL ON FUNCTION public.attendance_lock(p_event uuid, p_user uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.attendance_lock(p_event uuid, p_user uuid) TO service_role;

--
-- ACL: public.FUNCTION attendance_not_for_former_players()
--
REVOKE ALL ON FUNCTION public.attendance_not_for_former_players() FROM PUBLIC;
GRANT ALL ON FUNCTION public.attendance_not_for_former_players() TO service_role;

--
-- ACL: public.FUNCTION attendance_not_while_banned()
--
REVOKE ALL ON FUNCTION public.attendance_not_while_banned() FROM PUBLIC;
GRANT ALL ON FUNCTION public.attendance_not_while_banned() TO service_role;

--
-- ACL: public.FUNCTION attendance_takes_the_no_away()
--
REVOKE ALL ON FUNCTION public.attendance_takes_the_no_away() FROM PUBLIC;

--
-- ACL: public.FUNCTION attendance_times_are_the_databases()
--
REVOKE ALL ON FUNCTION public.attendance_times_are_the_databases() FROM PUBLIC;
GRANT ALL ON FUNCTION public.attendance_times_are_the_databases() TO service_role;

--
-- ACL: public.FUNCTION attendance_waits_its_turn()
--
REVOKE ALL ON FUNCTION public.attendance_waits_its_turn() FROM PUBLIC;
GRANT ALL ON FUNCTION public.attendance_waits_its_turn() TO service_role;

--
-- ACL: public.FUNCTION audit_row_change()
--
REVOKE ALL ON FUNCTION public.audit_row_change() FROM PUBLIC;
GRANT ALL ON FUNCTION public.audit_row_change() TO service_role;

--
-- ACL: public.FUNCTION audit_row_is_mine(p_table text, p_row_id text, p_old jsonb, p_new jsonb)
--
REVOKE ALL ON FUNCTION public.audit_row_is_mine(p_table text, p_row_id text, p_old jsonb, p_new jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.audit_row_is_mine(p_table text, p_row_id text, p_old jsonb, p_new jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.audit_row_is_mine(p_table text, p_row_id text, p_old jsonb, p_new jsonb) TO service_role;

--
-- ACL: public.FUNCTION auth_user_deleted()
--
REVOKE ALL ON FUNCTION public.auth_user_deleted() FROM PUBLIC;
GRANT ALL ON FUNCTION public.auth_user_deleted() TO service_role;

--
-- ACL: public.FUNCTION ban_in_force(p_player uuid)
--
REVOKE ALL ON FUNCTION public.ban_in_force(p_player uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ban_in_force(p_player uuid) TO service_role;

--
-- ACL: public.FUNCTION ban_player_as(p_actor uuid, p_player uuid, p_reason text, p_rule text, p_ends_at timestamp with time zone)
--
REVOKE ALL ON FUNCTION public.ban_player_as(p_actor uuid, p_player uuid, p_reason text, p_rule text, p_ends_at timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ban_player_as(p_actor uuid, p_player uuid, p_reason text, p_rule text, p_ends_at timestamp with time zone) TO service_role;

--
-- ACL: public.FUNCTION banned_among(p_players uuid[])
--
REVOKE ALL ON FUNCTION public.banned_among(p_players uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.banned_among(p_players uuid[]) TO authenticated;
GRANT ALL ON FUNCTION public.banned_among(p_players uuid[]) TO service_role;

--
-- ACL: public.FUNCTION bans_and_concerns_audit_without_a_user()
--
REVOKE ALL ON FUNCTION public.bans_and_concerns_audit_without_a_user() FROM PUBLIC;
GRANT ALL ON FUNCTION public.bans_and_concerns_audit_without_a_user() TO service_role;

--
-- ACL: public.FUNCTION bans_and_concerns_words_leave_the_log()
--
REVOKE ALL ON FUNCTION public.bans_and_concerns_words_leave_the_log() FROM PUBLIC;
GRANT ALL ON FUNCTION public.bans_and_concerns_words_leave_the_log() TO service_role;

--
-- ACL: public.FUNCTION bans_in_force(p_players uuid[])
--
REVOKE ALL ON FUNCTION public.bans_in_force(p_players uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.bans_in_force(p_players uuid[]) TO service_role;

--
-- ACL: public.FUNCTION bye_requests_follow_the_rules()
--
REVOKE ALL ON FUNCTION public.bye_requests_follow_the_rules() FROM PUBLIC;
GRANT ALL ON FUNCTION public.bye_requests_follow_the_rules() TO service_role;

--
-- ACL: public.FUNCTION calendar_email_limits()
--
REVOKE ALL ON FUNCTION public.calendar_email_limits() FROM PUBLIC;
GRANT ALL ON FUNCTION public.calendar_email_limits() TO service_role;

--
-- ACL: public.FUNCTION calendar_emails_due()
--
REVOKE ALL ON FUNCTION public.calendar_emails_due() FROM PUBLIC;
GRANT ALL ON FUNCTION public.calendar_emails_due() TO service_role;

--
-- ACL: public.FUNCTION calendar_feed(p_token text)
--
REVOKE ALL ON FUNCTION public.calendar_feed(p_token text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.calendar_feed(p_token text) TO service_role;

--
-- ACL: public.FUNCTION calendar_night(p_event uuid, p_user uuid)
--
REVOKE ALL ON FUNCTION public.calendar_night(p_event uuid, p_user uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.calendar_night(p_event uuid, p_user uuid) TO service_role;

--
-- ACL: public.FUNCTION calendar_night_for_token(p_token text, p_event uuid)
--
REVOKE ALL ON FUNCTION public.calendar_night_for_token(p_token text, p_event uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.calendar_night_for_token(p_token text, p_event uuid) TO service_role;

--
-- ACL: public.FUNCTION came_back_first_timers(p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone)
--
REVOKE ALL ON FUNCTION public.came_back_first_timers(p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.came_back_first_timers(p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone) TO authenticated;
GRANT ALL ON FUNCTION public.came_back_first_timers(p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone) TO service_role;

--
-- ACL: public.FUNCTION came_back_nights(p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone)
--
REVOKE ALL ON FUNCTION public.came_back_nights(p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.came_back_nights(p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone) TO authenticated;
GRANT ALL ON FUNCTION public.came_back_nights(p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone) TO service_role;

--
-- ACL: public.FUNCTION casual_games_take_no_results()
--
REVOKE ALL ON FUNCTION public.casual_games_take_no_results() FROM PUBLIC;
GRANT ALL ON FUNCTION public.casual_games_take_no_results() TO service_role;

--
-- ACL: public.FUNCTION casual_no_show_window()
--
REVOKE ALL ON FUNCTION public.casual_no_show_window() FROM PUBLIC;
GRANT ALL ON FUNCTION public.casual_no_show_window() TO service_role;
GRANT ALL ON FUNCTION public.casual_no_show_window() TO authenticated;

--
-- ACL: public.FUNCTION checkin_window_open(p_event uuid)
--
REVOKE ALL ON FUNCTION public.checkin_window_open(p_event uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.checkin_window_open(p_event uuid) TO authenticated;
GRANT ALL ON FUNCTION public.checkin_window_open(p_event uuid) TO service_role;

--
-- ACL: public.FUNCTION claim_calendar_emails(p_limit integer)
--
REVOKE ALL ON FUNCTION public.claim_calendar_emails(p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.claim_calendar_emails(p_limit integer) TO service_role;

--
-- ACL: public.FUNCTION close_casual_night(p_event uuid)
--
REVOKE ALL ON FUNCTION public.close_casual_night(p_event uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.close_casual_night(p_event uuid) TO service_role;

--
-- ACL: public.FUNCTION close_casual_night_as(p_actor uuid, p_event uuid)
--
REVOKE ALL ON FUNCTION public.close_casual_night_as(p_actor uuid, p_event uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.close_casual_night_as(p_actor uuid, p_event uuid) TO service_role;

--
-- ACL: public.FUNCTION close_ladder_night(p_event uuid, p_results jsonb, p_ladder jsonb, p_ladder_seen jsonb, p_picks jsonb, p_expected jsonb, p_actor uuid)
--
REVOKE ALL ON FUNCTION public.close_ladder_night(p_event uuid, p_results jsonb, p_ladder jsonb, p_ladder_seen jsonb, p_picks jsonb, p_expected jsonb, p_actor uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.close_ladder_night(p_event uuid, p_results jsonb, p_ladder jsonb, p_ladder_seen jsonb, p_picks jsonb, p_expected jsonb, p_actor uuid) TO service_role;

--
-- ACL: public.FUNCTION close_night(p_event uuid, p_results jsonb, p_expected jsonb, p_actor uuid)
--
REVOKE ALL ON FUNCTION public.close_night(p_event uuid, p_results jsonb, p_expected jsonb, p_actor uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.close_night(p_event uuid, p_results jsonb, p_expected jsonb, p_actor uuid) TO service_role;

--
-- ACL: public.FUNCTION club_day(p_at timestamp with time zone)
--
REVOKE ALL ON FUNCTION public.club_day(p_at timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.club_day(p_at timestamp with time zone) TO authenticated;
GRANT ALL ON FUNCTION public.club_day(p_at timestamp with time zone) TO service_role;

--
-- ACL: public.FUNCTION club_identity()
--
REVOKE ALL ON FUNCTION public.club_identity() FROM PUBLIC;
GRANT ALL ON FUNCTION public.club_identity() TO service_role;
GRANT ALL ON FUNCTION public.club_identity() TO anon;
GRANT ALL ON FUNCTION public.club_identity() TO authenticated;

--
-- ACL: public.FUNCTION club_settings_know_their_zone()
--
REVOKE ALL ON FUNCTION public.club_settings_know_their_zone() FROM PUBLIC;
GRANT ALL ON FUNCTION public.club_settings_know_their_zone() TO service_role;

--
-- ACL: public.FUNCTION club_time_zone()
--
REVOKE ALL ON FUNCTION public.club_time_zone() FROM PUBLIC;
GRANT ALL ON FUNCTION public.club_time_zone() TO service_role;
GRANT ALL ON FUNCTION public.club_time_zone() TO authenticated;

--
-- ACL: public.FUNCTION only_league()
--
REVOKE ALL ON FUNCTION public.only_league() FROM PUBLIC;
GRANT ALL ON FUNCTION public.only_league() TO authenticated;
GRANT ALL ON FUNCTION public.only_league() TO service_role;

--
-- ACL: public.TABLE events
--
GRANT ALL ON TABLE public.events TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.events TO authenticated;

--
-- ACL: public.FUNCTION coming_count(night public.events)
--
REVOKE ALL ON FUNCTION public.coming_count(night public.events) FROM PUBLIC;
GRANT ALL ON FUNCTION public.coming_count(night public.events) TO authenticated;
GRANT ALL ON FUNCTION public.coming_count(night public.events) TO service_role;

--
-- ACL: public.FUNCTION count_final_game(p_game public.games)
--
REVOKE ALL ON FUNCTION public.count_final_game(p_game public.games) FROM PUBLIC;
GRANT ALL ON FUNCTION public.count_final_game(p_game public.games) TO service_role;

--
-- ACL: public.FUNCTION create_night_as(p_actor uuid, p_night jsonb)
--
REVOKE ALL ON FUNCTION public.create_night_as(p_actor uuid, p_night jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.create_night_as(p_actor uuid, p_night jsonb) TO service_role;

--
-- ACL: public.FUNCTION day_in_words(p_day date)
--
REVOKE ALL ON FUNCTION public.day_in_words(p_day date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.day_in_words(p_day date) TO authenticated;
GRANT ALL ON FUNCTION public.day_in_words(p_day date) TO service_role;

--
-- ACL: public.TABLE email_outbox
--
GRANT ALL ON TABLE public.email_outbox TO service_role;

--
-- ACL: public.FUNCTION email_is_queued(o public.email_outbox)
--
REVOKE ALL ON FUNCTION public.email_is_queued(o public.email_outbox) FROM PUBLIC;
GRANT ALL ON FUNCTION public.email_is_queued(o public.email_outbox) TO service_role;

--
-- ACL: public.FUNCTION event_checkins_free_a_no_shows_opponent()
--
REVOKE ALL ON FUNCTION public.event_checkins_free_a_no_shows_opponent() FROM PUBLIC;
GRANT ALL ON FUNCTION public.event_checkins_free_a_no_shows_opponent() TO service_role;

--
-- ACL: public.FUNCTION event_checkins_hold_the_night()
--
REVOKE ALL ON FUNCTION public.event_checkins_hold_the_night() FROM PUBLIC;
GRANT ALL ON FUNCTION public.event_checkins_hold_the_night() TO service_role;

--
-- ACL: public.FUNCTION event_checkins_need_a_space()
--
REVOKE ALL ON FUNCTION public.event_checkins_need_a_space() FROM PUBLIC;

--
-- ACL: public.FUNCTION event_checkins_note_the_first()
--
REVOKE ALL ON FUNCTION public.event_checkins_note_the_first() FROM PUBLIC;
GRANT ALL ON FUNCTION public.event_checkins_note_the_first() TO service_role;

--
-- ACL: public.FUNCTION event_checkins_seat_late_arrivals()
--
REVOKE ALL ON FUNCTION public.event_checkins_seat_late_arrivals() FROM PUBLIC;
GRANT ALL ON FUNCTION public.event_checkins_seat_late_arrivals() TO service_role;

--
-- ACL: public.FUNCTION event_declines_take_the_sign_up_away()
--
REVOKE ALL ON FUNCTION public.event_declines_take_the_sign_up_away() FROM PUBLIC;

--
-- ACL: public.FUNCTION event_declines_wait_their_turn()
--
REVOKE ALL ON FUNCTION public.event_declines_wait_their_turn() FROM PUBLIC;
GRANT ALL ON FUNCTION public.event_declines_wait_their_turn() TO service_role;

--
-- ACL: public.FUNCTION event_is_open(p_event uuid)
--
REVOKE ALL ON FUNCTION public.event_is_open(p_event uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.event_is_open(p_event uuid) TO authenticated;
GRANT ALL ON FUNCTION public.event_is_open(p_event uuid) TO service_role;

--
-- ACL: public.FUNCTION event_signups_queue_a_confirmation()
--
REVOKE ALL ON FUNCTION public.event_signups_queue_a_confirmation() FROM PUBLIC;
GRANT ALL ON FUNCTION public.event_signups_queue_a_confirmation() TO service_role;

--
-- ACL: public.FUNCTION event_signups_queue_a_youre_in()
--
REVOKE ALL ON FUNCTION public.event_signups_queue_a_youre_in() FROM PUBLIC;
GRANT ALL ON FUNCTION public.event_signups_queue_a_youre_in() TO service_role;

--
-- ACL: public.FUNCTION event_signups_take_a_place()
--
REVOKE ALL ON FUNCTION public.event_signups_take_a_place() FROM PUBLIC;

--
-- ACL: public.FUNCTION events_accelerated_stays_once_paired()
--
REVOKE ALL ON FUNCTION public.events_accelerated_stays_once_paired() FROM PUBLIC;
GRANT ALL ON FUNCTION public.events_accelerated_stays_once_paired() TO service_role;

--
-- ACL: public.FUNCTION events_ask_again_after_a_change()
--
REVOKE ALL ON FUNCTION public.events_ask_again_after_a_change() FROM PUBLIC;

--
-- ACL: public.FUNCTION events_belong_to_a_league()
--
REVOKE ALL ON FUNCTION public.events_belong_to_a_league() FROM PUBLIC;
GRANT ALL ON FUNCTION public.events_belong_to_a_league() TO service_role;

--
-- ACL: public.FUNCTION events_count_calendar_changes()
--
REVOKE ALL ON FUNCTION public.events_count_calendar_changes() FROM PUBLIC;
GRANT ALL ON FUNCTION public.events_count_calendar_changes() TO service_role;

--
-- ACL: public.FUNCTION events_fill_defaults()
--
REVOKE ALL ON FUNCTION public.events_fill_defaults() FROM PUBLIC;
GRANT ALL ON FUNCTION public.events_fill_defaults() TO service_role;

--
-- ACL: public.FUNCTION events_fill_spaces()
--
REVOKE ALL ON FUNCTION public.events_fill_spaces() FROM PUBLIC;

--
-- ACL: public.FUNCTION events_fit_the_calendar()
--
REVOKE ALL ON FUNCTION public.events_fit_the_calendar() FROM PUBLIC;
GRANT ALL ON FUNCTION public.events_fit_the_calendar() TO service_role;

--
-- ACL: public.FUNCTION events_format_stays_once_paired()
--
REVOKE ALL ON FUNCTION public.events_format_stays_once_paired() FROM PUBLIC;
GRANT ALL ON FUNCTION public.events_format_stays_once_paired() TO service_role;

--
-- ACL: public.FUNCTION events_move_through_the_functions()
--
REVOKE ALL ON FUNCTION public.events_move_through_the_functions() FROM PUBLIC;
GRANT ALL ON FUNCTION public.events_move_through_the_functions() TO service_role;

--
-- ACL: public.FUNCTION events_no_draft_once_paired()
--
REVOKE ALL ON FUNCTION public.events_no_draft_once_paired() FROM PUBLIC;
GRANT ALL ON FUNCTION public.events_no_draft_once_paired() TO service_role;

--
-- ACL: public.FUNCTION events_only_admins_delete_a_paired_night()
--
REVOKE ALL ON FUNCTION public.events_only_admins_delete_a_paired_night() FROM PUBLIC;
GRANT ALL ON FUNCTION public.events_only_admins_delete_a_paired_night() TO service_role;

--
-- ACL: public.FUNCTION events_queue_changes()
--
REVOKE ALL ON FUNCTION public.events_queue_changes() FROM PUBLIC;
GRANT ALL ON FUNCTION public.events_queue_changes() TO service_role;

--
-- ACL: public.FUNCTION events_replay_after_a_moved_start()
--
REVOKE ALL ON FUNCTION public.events_replay_after_a_moved_start() FROM PUBLIC;
GRANT ALL ON FUNCTION public.events_replay_after_a_moved_start() TO service_role;

--
-- ACL: public.FUNCTION events_season_signs_up()
--
REVOKE ALL ON FUNCTION public.events_season_signs_up() FROM PUBLIC;
GRANT ALL ON FUNCTION public.events_season_signs_up() TO service_role;

--
-- ACL: public.FUNCTION events_seated_ladder_night_keeps_its_season()
--
REVOKE ALL ON FUNCTION public.events_seated_ladder_night_keeps_its_season() FROM PUBLIC;
GRANT ALL ON FUNCTION public.events_seated_ladder_night_keeps_its_season() TO service_role;

--
-- ACL: public.FUNCTION events_split_rating_stays_once_paired()
--
REVOKE ALL ON FUNCTION public.events_split_rating_stays_once_paired() FROM PUBLIC;
GRANT ALL ON FUNCTION public.events_split_rating_stays_once_paired() TO service_role;

--
-- ACL: public.FUNCTION events_start_fixed_once_rated()
--
REVOKE ALL ON FUNCTION public.events_start_fixed_once_rated() FROM PUBLIC;
GRANT ALL ON FUNCTION public.events_start_fixed_once_rated() TO service_role;

--
-- ACL: public.FUNCTION exact_rating(p_player uuid)
--
REVOKE ALL ON FUNCTION public.exact_rating(p_player uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.exact_rating(p_player uuid) TO authenticated;
GRANT ALL ON FUNCTION public.exact_rating(p_player uuid) TO service_role;

--
-- ACL: public.FUNCTION exact_rating_history(p_player uuid)
--
REVOKE ALL ON FUNCTION public.exact_rating_history(p_player uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.exact_rating_history(p_player uuid) TO authenticated;
GRANT ALL ON FUNCTION public.exact_rating_history(p_player uuid) TO service_role;

--
-- ACL: public.FUNCTION fill_spaces(p_event uuid)
--
REVOKE ALL ON FUNCTION public.fill_spaces(p_event uuid) FROM PUBLIC;

--
-- ACL: public.FUNCTION finalize_due_results()
--
REVOKE ALL ON FUNCTION public.finalize_due_results() FROM PUBLIC;
GRANT ALL ON FUNCTION public.finalize_due_results() TO service_role;

--
-- ACL: public.FUNCTION finalize_round_results(p_round uuid)
--
REVOKE ALL ON FUNCTION public.finalize_round_results(p_round uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.finalize_round_results(p_round uuid) TO service_role;

--
-- ACL: public.FUNCTION finish_calendar_email(p_id bigint, p_error text, p_retry boolean)
--
REVOKE ALL ON FUNCTION public.finish_calendar_email(p_id bigint, p_error text, p_retry boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.finish_calendar_email(p_id bigint, p_error text, p_retry boolean) TO service_role;

--
-- ACL: public.FUNCTION forget_old_bans_and_concerns()
--
REVOKE ALL ON FUNCTION public.forget_old_bans_and_concerns() FROM PUBLIC;
GRANT ALL ON FUNCTION public.forget_old_bans_and_concerns() TO service_role;

--
-- ACL: public.FUNCTION game_applies_in_order(p_game public.games)
--
REVOKE ALL ON FUNCTION public.game_applies_in_order(p_game public.games) FROM PUBLIC;
GRANT ALL ON FUNCTION public.game_applies_in_order(p_game public.games) TO service_role;

--
-- ACL: public.FUNCTION game_counts_for_ratings(p_game public.games)
--
REVOKE ALL ON FUNCTION public.game_counts_for_ratings(p_game public.games) FROM PUBLIC;
GRANT ALL ON FUNCTION public.game_counts_for_ratings(p_game public.games) TO service_role;

--
-- ACL: public.FUNCTION game_event_is_open(p_game uuid)
--
REVOKE ALL ON FUNCTION public.game_event_is_open(p_game uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.game_event_is_open(p_game uuid) TO authenticated;
GRANT ALL ON FUNCTION public.game_event_is_open(p_game uuid) TO service_role;

--
-- ACL: public.FUNCTION game_result_status(p_game uuid)
--
REVOKE ALL ON FUNCTION public.game_result_status(p_game uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.game_result_status(p_game uuid) TO authenticated;
GRANT ALL ON FUNCTION public.game_result_status(p_game uuid) TO service_role;

--
-- ACL: public.FUNCTION game_submitter(p_game uuid)
--
REVOKE ALL ON FUNCTION public.game_submitter(p_game uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.game_submitter(p_game uuid) TO authenticated;
GRANT ALL ON FUNCTION public.game_submitter(p_game uuid) TO service_role;

--
-- ACL: public.FUNCTION games_after_reopen()
--
REVOKE ALL ON FUNCTION public.games_after_reopen() FROM PUBLIC;
GRANT ALL ON FUNCTION public.games_after_reopen() TO service_role;

--
-- ACL: public.FUNCTION games_before_write()
--
REVOKE ALL ON FUNCTION public.games_before_write() FROM PUBLIC;
GRANT ALL ON FUNCTION public.games_before_write() TO service_role;

--
-- ACL: public.FUNCTION games_in_a_closed_night_take_corrections_only()
--
REVOKE ALL ON FUNCTION public.games_in_a_closed_night_take_corrections_only() FROM PUBLIC;
GRANT ALL ON FUNCTION public.games_in_a_closed_night_take_corrections_only() TO service_role;

--
-- ACL: public.FUNCTION games_not_against_former_players()
--
REVOKE ALL ON FUNCTION public.games_not_against_former_players() FROM PUBLIC;
GRANT ALL ON FUNCTION public.games_not_against_former_players() TO service_role;

--
-- ACL: public.FUNCTION games_not_while_banned()
--
REVOKE ALL ON FUNCTION public.games_not_while_banned() FROM PUBLIC;
GRANT ALL ON FUNCTION public.games_not_while_banned() TO service_role;

--
-- ACL: public.FUNCTION games_paired_on_results_stay()
--
REVOKE ALL ON FUNCTION public.games_paired_on_results_stay() FROM PUBLIC;
GRANT ALL ON FUNCTION public.games_paired_on_results_stay() TO service_role;

--
-- ACL: public.FUNCTION games_reject_a_claim_on_an_organizers_result()
--
REVOKE ALL ON FUNCTION public.games_reject_a_claim_on_an_organizers_result() FROM PUBLIC;
GRANT ALL ON FUNCTION public.games_reject_a_claim_on_an_organizers_result() TO service_role;

--
-- ACL: public.FUNCTION games_replay_ratings()
--
REVOKE ALL ON FUNCTION public.games_replay_ratings() FROM PUBLIC;
GRANT ALL ON FUNCTION public.games_replay_ratings() TO service_role;

--
-- ACL: public.FUNCTION games_reports_come_from_players()
--
REVOKE ALL ON FUNCTION public.games_reports_come_from_players() FROM PUBLIC;
GRANT ALL ON FUNCTION public.games_reports_come_from_players() TO service_role;

--
-- ACL: public.FUNCTION games_retire_dispute_on_change()
--
REVOKE ALL ON FUNCTION public.games_retire_dispute_on_change() FROM PUBLIC;
GRANT ALL ON FUNCTION public.games_retire_dispute_on_change() TO service_role;

--
-- ACL: public.FUNCTION games_section_is_the_rounds()
--
REVOKE ALL ON FUNCTION public.games_section_is_the_rounds() FROM PUBLIC;
GRANT ALL ON FUNCTION public.games_section_is_the_rounds() TO service_role;

--
-- ACL: public.FUNCTION games_sync_ratings()
--
REVOKE ALL ON FUNCTION public.games_sync_ratings() FROM PUBLIC;
GRANT ALL ON FUNCTION public.games_sync_ratings() TO service_role;

--
-- ACL: public.FUNCTION games_written_through_the_functions()
--
REVOKE ALL ON FUNCTION public.games_written_through_the_functions() FROM PUBLIC;
GRANT ALL ON FUNCTION public.games_written_through_the_functions() TO service_role;

--
-- ACL: public.FUNCTION handle_new_user()
--
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC;
GRANT ALL ON FUNCTION public.handle_new_user() TO service_role;

--
-- ACL: public.FUNCTION has_visible_text(p_text text)
--
REVOKE ALL ON FUNCTION public.has_visible_text(p_text text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.has_visible_text(p_text text) TO authenticated;
GRANT ALL ON FUNCTION public.has_visible_text(p_text text) TO service_role;

--
-- ACL: public.FUNCTION here_count(night public.events)
--
REVOKE ALL ON FUNCTION public.here_count(night public.events) FROM PUBLIC;
GRANT ALL ON FUNCTION public.here_count(night public.events) TO authenticated;
GRANT ALL ON FUNCTION public.here_count(night public.events) TO service_role;

--
-- ACL: public.FUNCTION hold_section_round(p_event uuid, p_section integer, p_held boolean)
--
REVOKE ALL ON FUNCTION public.hold_section_round(p_event uuid, p_section integer, p_held boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.hold_section_round(p_event uuid, p_section integer, p_held boolean) TO service_role;
GRANT ALL ON FUNCTION public.hold_section_round(p_event uuid, p_section integer, p_held boolean) TO authenticated;

--
-- ACL: public.FUNCTION hold_the_ladder(p_season uuid, p_seen jsonb)
--
REVOKE ALL ON FUNCTION public.hold_the_ladder(p_season uuid, p_seen jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.hold_the_ladder(p_season uuid, p_seen jsonb) TO service_role;

--
-- ACL: public.FUNCTION holds_a_space_in_the_grace(p_event uuid, p_player uuid)
--
REVOKE ALL ON FUNCTION public.holds_a_space_in_the_grace(p_event uuid, p_player uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.holds_a_space_in_the_grace(p_event uuid, p_player uuid) TO service_role;
GRANT ALL ON FUNCTION public.holds_a_space_in_the_grace(p_event uuid, p_player uuid) TO authenticated;

--
-- ACL: public.FUNCTION is_admin()
--
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_admin() TO authenticated;
GRANT ALL ON FUNCTION public.is_admin() TO service_role;

--
-- ACL: public.FUNCTION is_game_participant(p_game uuid)
--
REVOKE ALL ON FUNCTION public.is_game_participant(p_game uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_game_participant(p_game uuid) TO authenticated;
GRANT ALL ON FUNCTION public.is_game_participant(p_game uuid) TO service_role;

--
-- ACL: public.FUNCTION is_organizer()
--
REVOKE ALL ON FUNCTION public.is_organizer() FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_organizer() TO authenticated;
GRANT ALL ON FUNCTION public.is_organizer() TO service_role;

--
-- ACL: public.FUNCTION keepalive()
--
REVOKE ALL ON FUNCTION public.keepalive() FROM PUBLIC;
GRANT ALL ON FUNCTION public.keepalive() TO anon;
GRANT ALL ON FUNCTION public.keepalive() TO authenticated;
GRANT ALL ON FUNCTION public.keepalive() TO service_role;

--
-- ACL: public.FUNCTION ladder_snapshot(p_season uuid)
--
REVOKE ALL ON FUNCTION public.ladder_snapshot(p_season uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ladder_snapshot(p_season uuid) TO service_role;

--
-- ACL: public.FUNCTION league_slug(p_name text)
--
REVOKE ALL ON FUNCTION public.league_slug(p_name text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.league_slug(p_name text) TO service_role;

--
-- ACL: public.FUNCTION leagues_list_their_maker()
--
REVOKE ALL ON FUNCTION public.leagues_list_their_maker() FROM PUBLIC;
GRANT ALL ON FUNCTION public.leagues_list_their_maker() TO service_role;

--
-- ACL: public.FUNCTION leagues_take_a_slug_and_a_name()
--
REVOKE ALL ON FUNCTION public.leagues_take_a_slug_and_a_name() FROM PUBLIC;
GRANT ALL ON FUNCTION public.leagues_take_a_slug_and_a_name() TO service_role;

--
-- ACL: public.FUNCTION lift_ban_as(p_actor uuid, p_ban uuid)
--
REVOKE ALL ON FUNCTION public.lift_ban_as(p_actor uuid, p_ban uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.lift_ban_as(p_actor uuid, p_ban uuid) TO service_role;

--
-- ACL: public.FUNCTION move_up(p_event uuid, p_player uuid)
--
REVOKE ALL ON FUNCTION public.move_up(p_event uuid, p_player uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.move_up(p_event uuid, p_player uuid) TO authenticated;

--
-- ACL: public.FUNCTION my_ban()
--
REVOKE ALL ON FUNCTION public.my_ban() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_ban() TO authenticated;
GRANT ALL ON FUNCTION public.my_ban() TO service_role;

--
-- ACL: public.FUNCTION my_game_history(p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone, p_limit integer, p_offset integer)
--
REVOKE ALL ON FUNCTION public.my_game_history(p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone, p_limit integer, p_offset integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_game_history(p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone, p_limit integer, p_offset integer) TO authenticated;
GRANT ALL ON FUNCTION public.my_game_history(p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone, p_limit integer, p_offset integer) TO service_role;

--
-- ACL: public.FUNCTION my_terms_agreement()
--
REVOKE ALL ON FUNCTION public.my_terms_agreement() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_terms_agreement() TO authenticated;
GRANT ALL ON FUNCTION public.my_terms_agreement() TO service_role;

--
-- ACL: public.FUNCTION name_key(p_name text)
--
REVOKE ALL ON FUNCTION public.name_key(p_name text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.name_key(p_name text) TO authenticated;
GRANT ALL ON FUNCTION public.name_key(p_name text) TO service_role;

--
-- ACL: public.FUNCTION new_calendar_token()
--
REVOKE ALL ON FUNCTION public.new_calendar_token() FROM PUBLIC;
GRANT ALL ON FUNCTION public.new_calendar_token() TO service_role;

--
-- ACL: public.FUNCTION newly_ready(p_before jsonb, p_after jsonb)
--
REVOKE ALL ON FUNCTION public.newly_ready(p_before jsonb, p_after jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.newly_ready(p_before jsonb, p_after jsonb) TO service_role;

--
-- ACL: public.FUNCTION next_round_ready(p_event uuid)
--
REVOKE ALL ON FUNCTION public.next_round_ready(p_event uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.next_round_ready(p_event uuid) TO service_role;

--
-- ACL: public.FUNCTION night_columns_in(p_fields jsonb)
--
REVOKE ALL ON FUNCTION public.night_columns_in(p_fields jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.night_columns_in(p_fields jsonb) TO service_role;

--
-- ACL: public.FUNCTION night_counts(p_event uuid)
--
REVOKE ALL ON FUNCTION public.night_counts(p_event uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.night_counts(p_event uuid) TO service_role;
GRANT ALL ON FUNCTION public.night_counts(p_event uuid) TO authenticated;

--
-- ACL: public.FUNCTION night_feedback_due()
--
REVOKE ALL ON FUNCTION public.night_feedback_due() FROM PUBLIC;
GRANT ALL ON FUNCTION public.night_feedback_due() TO authenticated;
GRANT ALL ON FUNCTION public.night_feedback_due() TO service_role;

--
-- ACL: public.FUNCTION night_feedback_take_turn(p_event uuid)
--
REVOKE ALL ON FUNCTION public.night_feedback_take_turn(p_event uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.night_feedback_take_turn(p_event uuid) TO service_role;

--
-- ACL: public.FUNCTION night_form_columns()
--
REVOKE ALL ON FUNCTION public.night_form_columns() FROM PUBLIC;
GRANT ALL ON FUNCTION public.night_form_columns() TO service_role;

--
-- ACL: public.FUNCTION night_has_a_rated_result(p_event uuid)
--
REVOKE ALL ON FUNCTION public.night_has_a_rated_result(p_event uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.night_has_a_rated_result(p_event uuid) TO authenticated;
GRANT ALL ON FUNCTION public.night_has_a_rated_result(p_event uuid) TO service_role;

--
-- ACL: public.FUNCTION night_matches(p_event uuid, p_expected jsonb)
--
REVOKE ALL ON FUNCTION public.night_matches(p_event uuid, p_expected jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.night_matches(p_event uuid, p_expected jsonb) TO service_role;

--
-- ACL: public.FUNCTION night_of_changed_row(p_table text, p_row jsonb)
--
REVOKE ALL ON FUNCTION public.night_of_changed_row(p_table text, p_row jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.night_of_changed_row(p_table text, p_row jsonb) TO service_role;

--
-- ACL: public.FUNCTION night_results(p_event uuid)
--
REVOKE ALL ON FUNCTION public.night_results(p_event uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.night_results(p_event uuid) TO service_role;

--
-- ACL: public.FUNCTION night_section_of(p_event uuid, p_player uuid)
--
REVOKE ALL ON FUNCTION public.night_section_of(p_event uuid, p_player uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.night_section_of(p_event uuid, p_player uuid) TO service_role;

--
-- ACL: public.FUNCTION night_spaces(p_event uuid)
--
REVOKE ALL ON FUNCTION public.night_spaces(p_event uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.night_spaces(p_event uuid) TO authenticated;
GRANT ALL ON FUNCTION public.night_spaces(p_event uuid) TO service_role;

--
-- ACL: public.FUNCTION night_unanswered(p_event uuid)
--
REVOKE ALL ON FUNCTION public.night_unanswered(p_event uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.night_unanswered(p_event uuid) TO authenticated;
GRANT ALL ON FUNCTION public.night_unanswered(p_event uuid) TO service_role;

--
-- ACL: public.FUNCTION no_show_claim_wait()
--
REVOKE ALL ON FUNCTION public.no_show_claim_wait() FROM PUBLIC;
GRANT ALL ON FUNCTION public.no_show_claim_wait() TO service_role;

--
-- ACL: public.FUNCTION no_show_claims_after_write()
--
REVOKE ALL ON FUNCTION public.no_show_claims_after_write() FROM PUBLIC;
GRANT ALL ON FUNCTION public.no_show_claims_after_write() TO service_role;

--
-- ACL: public.FUNCTION no_show_claims_before_write()
--
REVOKE ALL ON FUNCTION public.no_show_claims_before_write() FROM PUBLIC;
GRANT ALL ON FUNCTION public.no_show_claims_before_write() TO service_role;

--
-- ACL: public.FUNCTION no_show_claims_wait_for_the_round()
--
REVOKE ALL ON FUNCTION public.no_show_claims_wait_for_the_round() FROM PUBLIC;
GRANT ALL ON FUNCTION public.no_show_claims_wait_for_the_round() TO service_role;

--
-- ACL: public.FUNCTION nudge_night()
--
REVOKE ALL ON FUNCTION public.nudge_night() FROM PUBLIC;
GRANT ALL ON FUNCTION public.nudge_night() TO service_role;

--
-- ACL: public.FUNCTION outside_rating(p_player uuid)
--
REVOKE ALL ON FUNCTION public.outside_rating(p_player uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.outside_rating(p_player uuid) TO authenticated;
GRANT ALL ON FUNCTION public.outside_rating(p_player uuid) TO service_role;

--
-- ACL: public.FUNCTION pair_and_close_casual_nights()
--
REVOKE ALL ON FUNCTION public.pair_and_close_casual_nights() FROM PUBLIC;
GRANT ALL ON FUNCTION public.pair_and_close_casual_nights() TO service_role;

--
-- ACL: public.FUNCTION pair_casual_night(p_event uuid)
--
REVOKE ALL ON FUNCTION public.pair_casual_night(p_event uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.pair_casual_night(p_event uuid) TO service_role;

--
-- ACL: public.FUNCTION pair_casual_night_as(p_actor uuid, p_event uuid)
--
REVOKE ALL ON FUNCTION public.pair_casual_night_as(p_actor uuid, p_event uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.pair_casual_night_as(p_actor uuid, p_event uuid) TO service_role;

--
-- ACL: public.FUNCTION played_count(night public.events)
--
REVOKE ALL ON FUNCTION public.played_count(night public.events) FROM PUBLIC;
GRANT ALL ON FUNCTION public.played_count(night public.events) TO authenticated;
GRANT ALL ON FUNCTION public.played_count(night public.events) TO service_role;

--
-- ACL: public.FUNCTION played_tonight(p_event uuid, p_player uuid)
--
REVOKE ALL ON FUNCTION public.played_tonight(p_event uuid, p_player uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.played_tonight(p_event uuid, p_player uuid) TO authenticated;
GRANT ALL ON FUNCTION public.played_tonight(p_event uuid, p_player uuid) TO service_role;

--
-- ACL: public.FUNCTION player_bans_before_insert()
--
REVOKE ALL ON FUNCTION public.player_bans_before_insert() FROM PUBLIC;
GRANT ALL ON FUNCTION public.player_bans_before_insert() TO service_role;

--
-- ACL: public.FUNCTION player_bans_before_update()
--
REVOKE ALL ON FUNCTION public.player_bans_before_update() FROM PUBLIC;
GRANT ALL ON FUNCTION public.player_bans_before_update() TO service_role;

--
-- ACL: public.FUNCTION player_bans_clear_what_is_to_come()
--
REVOKE ALL ON FUNCTION public.player_bans_clear_what_is_to_come() FROM PUBLIC;
GRANT ALL ON FUNCTION public.player_bans_clear_what_is_to_come() TO service_role;

--
-- ACL: public.FUNCTION player_concerns_before_insert()
--
REVOKE ALL ON FUNCTION public.player_concerns_before_insert() FROM PUBLIC;
GRANT ALL ON FUNCTION public.player_concerns_before_insert() TO service_role;

--
-- ACL: public.FUNCTION player_game_history(p_player uuid, p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone, p_limit integer, p_offset integer)
--
REVOKE ALL ON FUNCTION public.player_game_history(p_player uuid, p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone, p_limit integer, p_offset integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.player_game_history(p_player uuid, p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone, p_limit integer, p_offset integer) TO authenticated;
GRANT ALL ON FUNCTION public.player_game_history(p_player uuid, p_season uuid, p_from timestamp with time zone, p_before timestamp with time zone, p_limit integer, p_offset integer) TO service_role;

--
-- ACL: public.FUNCTION post_club_note(p_body text)
--
REVOKE ALL ON FUNCTION public.post_club_note(p_body text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.post_club_note(p_body text) TO authenticated;
GRANT ALL ON FUNCTION public.post_club_note(p_body text) TO service_role;

--
-- ACL: public.FUNCTION profiles_have_calendar_tokens()
--
REVOKE ALL ON FUNCTION public.profiles_have_calendar_tokens() FROM PUBLIC;
GRANT ALL ON FUNCTION public.profiles_have_calendar_tokens() TO service_role;

--
-- ACL: public.FUNCTION profiles_keep_calendar_emails()
--
REVOKE ALL ON FUNCTION public.profiles_keep_calendar_emails() FROM PUBLIC;
GRANT ALL ON FUNCTION public.profiles_keep_calendar_emails() TO service_role;

--
-- ACL: public.FUNCTION profiles_keep_end_of_night_card()
--
REVOKE ALL ON FUNCTION public.profiles_keep_end_of_night_card() FROM PUBLIC;
GRANT ALL ON FUNCTION public.profiles_keep_end_of_night_card() TO service_role;

--
-- ACL: public.FUNCTION profiles_keep_outside_rating()
--
REVOKE ALL ON FUNCTION public.profiles_keep_outside_rating() FROM PUBLIC;
GRANT ALL ON FUNCTION public.profiles_keep_outside_rating() TO service_role;

--
-- ACL: public.FUNCTION profiles_keep_placeholders()
--
REVOKE ALL ON FUNCTION public.profiles_keep_placeholders() FROM PUBLIC;
GRANT ALL ON FUNCTION public.profiles_keep_placeholders() TO service_role;

--
-- ACL: public.FUNCTION profiles_keep_rating_hidden()
--
REVOKE ALL ON FUNCTION public.profiles_keep_rating_hidden() FROM PUBLIC;
GRANT ALL ON FUNCTION public.profiles_keep_rating_hidden() TO service_role;

--
-- ACL: public.FUNCTION profiles_keep_terms_agreement()
--
REVOKE ALL ON FUNCTION public.profiles_keep_terms_agreement() FROM PUBLIC;
GRANT ALL ON FUNCTION public.profiles_keep_terms_agreement() TO service_role;

--
-- ACL: public.FUNCTION profiles_name_is_kept_tidy()
--
REVOKE ALL ON FUNCTION public.profiles_name_is_kept_tidy() FROM PUBLIC;
GRANT ALL ON FUNCTION public.profiles_name_is_kept_tidy() TO service_role;

--
-- ACL: public.FUNCTION profiles_need_an_account()
--
REVOKE ALL ON FUNCTION public.profiles_need_an_account() FROM PUBLIC;
GRANT ALL ON FUNCTION public.profiles_need_an_account() TO service_role;

--
-- ACL: public.FUNCTION profiles_new_name_fits()
--
REVOKE ALL ON FUNCTION public.profiles_new_name_fits() FROM PUBLIC;
GRANT ALL ON FUNCTION public.profiles_new_name_fits() TO service_role;

--
-- ACL: public.FUNCTION profiles_new_name_shows_something()
--
REVOKE ALL ON FUNCTION public.profiles_new_name_shows_something() FROM PUBLIC;
GRANT ALL ON FUNCTION public.profiles_new_name_shows_something() TO service_role;

--
-- ACL: public.FUNCTION profiles_one_member_to_a_name()
--
REVOKE ALL ON FUNCTION public.profiles_one_member_to_a_name() FROM PUBLIC;
GRANT ALL ON FUNCTION public.profiles_one_member_to_a_name() TO service_role;

--
-- ACL: public.FUNCTION profiles_stamp_confirmed()
--
REVOKE ALL ON FUNCTION public.profiles_stamp_confirmed() FROM PUBLIC;
GRANT ALL ON FUNCTION public.profiles_stamp_confirmed() TO service_role;

--
-- ACL: public.FUNCTION profiles_sync_rating()
--
REVOKE ALL ON FUNCTION public.profiles_sync_rating() FROM PUBLIC;
GRANT ALL ON FUNCTION public.profiles_sync_rating() TO service_role;

--
-- ACL: public.FUNCTION profiles_times_are_the_databases()
--
REVOKE ALL ON FUNCTION public.profiles_times_are_the_databases() FROM PUBLIC;
GRANT ALL ON FUNCTION public.profiles_times_are_the_databases() TO service_role;

--
-- ACL: public.FUNCTION raise_concern_as(p_actor uuid, p_player uuid, p_note text)
--
REVOKE ALL ON FUNCTION public.raise_concern_as(p_actor uuid, p_player uuid, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.raise_concern_as(p_actor uuid, p_player uuid, p_note text) TO service_role;

--
-- ACL: public.FUNCTION rated_games_in_order()
--
REVOKE ALL ON FUNCTION public.rated_games_in_order() FROM PUBLIC;
GRANT ALL ON FUNCTION public.rated_games_in_order() TO service_role;

--
-- ACL: public.FUNCTION rating_is_hidden(p_player uuid)
--
REVOKE ALL ON FUNCTION public.rating_is_hidden(p_player uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.rating_is_hidden(p_player uuid) TO authenticated;
GRANT ALL ON FUNCTION public.rating_is_hidden(p_player uuid) TO service_role;

--
-- ACL: public.FUNCTION rating_is_provisional(p_player uuid)
--
REVOKE ALL ON FUNCTION public.rating_is_provisional(p_player uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.rating_is_provisional(p_player uuid) TO authenticated;
GRANT ALL ON FUNCTION public.rating_is_provisional(p_player uuid) TO service_role;

--
-- ACL: public.FUNCTION ratings_before_insert()
--
REVOKE ALL ON FUNCTION public.ratings_before_insert() FROM PUBLIC;
GRANT ALL ON FUNCTION public.ratings_before_insert() TO service_role;

--
-- ACL: public.FUNCTION rebuild_season_standings(p_season uuid)
--
REVOKE ALL ON FUNCTION public.rebuild_season_standings(p_season uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.rebuild_season_standings(p_season uuid) TO service_role;

--
-- ACL: public.FUNCTION recompute_ratings()
--
REVOKE ALL ON FUNCTION public.recompute_ratings() FROM PUBLIC;
GRANT ALL ON FUNCTION public.recompute_ratings() TO service_role;

--
-- ACL: public.FUNCTION remove_player(p_player uuid, p_confirm_name text, p_actor uuid)
--
REVOKE ALL ON FUNCTION public.remove_player(p_player uuid, p_confirm_name text, p_actor uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.remove_player(p_player uuid, p_confirm_name text, p_actor uuid) TO authenticated;
GRANT ALL ON FUNCTION public.remove_player(p_player uuid, p_confirm_name text, p_actor uuid) TO service_role;

--
-- ACL: public.FUNCTION renumber_the_ladder(p_season uuid)
--
REVOKE ALL ON FUNCTION public.renumber_the_ladder(p_season uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.renumber_the_ladder(p_season uuid) TO service_role;

--
-- ACL: public.FUNCTION replace_night_results(p_event uuid, p_results jsonb)
--
REVOKE ALL ON FUNCTION public.replace_night_results(p_event uuid, p_results jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.replace_night_results(p_event uuid, p_results jsonb) TO service_role;

--
-- ACL: public.FUNCTION replay_ratings(p_full boolean, p_starts timestamp with time zone, p_round integer, p_board integer, p_game uuid, p_players uuid[])
--
REVOKE ALL ON FUNCTION public.replay_ratings(p_full boolean, p_starts timestamp with time zone, p_round integer, p_board integer, p_game uuid, p_players uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.replay_ratings(p_full boolean, p_starts timestamp with time zone, p_round integer, p_board integer, p_game uuid, p_players uuid[]) TO service_role;

--
-- ACL: public.FUNCTION report_result_as(p_actor uuid, p_game uuid, p_result public.game_result)
--
REVOKE ALL ON FUNCTION public.report_result_as(p_actor uuid, p_game uuid, p_result public.game_result) FROM PUBLIC;
GRANT ALL ON FUNCTION public.report_result_as(p_actor uuid, p_game uuid, p_result public.game_result) TO service_role;

--
-- ACL: public.FUNCTION request_bye(p_event uuid, p_round integer, p_player uuid)
--
REVOKE ALL ON FUNCTION public.request_bye(p_event uuid, p_round integer, p_player uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_bye(p_event uuid, p_round integer, p_player uuid) TO authenticated;
GRANT ALL ON FUNCTION public.request_bye(p_event uuid, p_round integer, p_player uuid) TO service_role;

--
-- ACL: public.FUNCTION restore_report(p_game uuid, p_result public.game_result)
--
REVOKE ALL ON FUNCTION public.restore_report(p_game uuid, p_result public.game_result) FROM PUBLIC;
GRANT ALL ON FUNCTION public.restore_report(p_game uuid, p_result public.game_result) TO authenticated;
GRANT ALL ON FUNCTION public.restore_report(p_game uuid, p_result public.game_result) TO service_role;

--
-- ACL: public.FUNCTION restore_report_as(p_actor uuid, p_game uuid, p_result public.game_result)
--
REVOKE ALL ON FUNCTION public.restore_report_as(p_actor uuid, p_game uuid, p_result public.game_result) FROM PUBLIC;
GRANT ALL ON FUNCTION public.restore_report_as(p_actor uuid, p_game uuid, p_result public.game_result) TO service_role;

--
-- ACL: public.FUNCTION result_confirmations_after_insert()
--
REVOKE ALL ON FUNCTION public.result_confirmations_after_insert() FROM PUBLIC;
GRANT ALL ON FUNCTION public.result_confirmations_after_insert() TO service_role;

--
-- ACL: public.FUNCTION result_flags_after_insert()
--
REVOKE ALL ON FUNCTION public.result_flags_after_insert() FROM PUBLIC;
GRANT ALL ON FUNCTION public.result_flags_after_insert() TO service_role;

--
-- ACL: public.FUNCTION result_submissions_after_insert()
--
REVOKE ALL ON FUNCTION public.result_submissions_after_insert() FROM PUBLIC;
GRANT ALL ON FUNCTION public.result_submissions_after_insert() TO service_role;

--
-- ACL: public.FUNCTION rewrite_night_results(p_event uuid, p_results jsonb, p_expected jsonb, p_actor uuid)
--
REVOKE ALL ON FUNCTION public.rewrite_night_results(p_event uuid, p_results jsonb, p_expected jsonb, p_actor uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.rewrite_night_results(p_event uuid, p_results jsonb, p_expected jsonb, p_actor uuid) TO service_role;

--
-- ACL: public.FUNCTION roles_a_player_runs_no_league()
--
REVOKE ALL ON FUNCTION public.roles_a_player_runs_no_league() FROM PUBLIC;
GRANT ALL ON FUNCTION public.roles_a_player_runs_no_league() TO service_role;

--
-- ACL: public.FUNCTION roles_granted_by_whoever_changed_it()
--
REVOKE ALL ON FUNCTION public.roles_granted_by_whoever_changed_it() FROM PUBLIC;
GRANT ALL ON FUNCTION public.roles_granted_by_whoever_changed_it() TO service_role;

--
-- ACL: public.FUNCTION roles_not_while_banned()
--
REVOKE ALL ON FUNCTION public.roles_not_while_banned() FROM PUBLIC;
GRANT ALL ON FUNCTION public.roles_not_while_banned() TO service_role;

--
-- ACL: public.FUNCTION rotate_calendar_feed()
--
REVOKE ALL ON FUNCTION public.rotate_calendar_feed() FROM PUBLIC;
GRANT ALL ON FUNCTION public.rotate_calendar_feed() TO authenticated;
GRANT ALL ON FUNCTION public.rotate_calendar_feed() TO service_role;

--
-- ACL: public.FUNCTION round_ready_to_pair(p_game uuid)
--
REVOKE ALL ON FUNCTION public.round_ready_to_pair(p_game uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.round_ready_to_pair(p_game uuid) TO service_role;

--
-- ACL: public.FUNCTION rounds_let_the_hold_go()
--
REVOKE ALL ON FUNCTION public.rounds_let_the_hold_go() FROM PUBLIC;
GRANT ALL ON FUNCTION public.rounds_let_the_hold_go() TO service_role;

--
-- ACL: public.FUNCTION rounds_of_a_closed_night_stay_as_they_are()
--
REVOKE ALL ON FUNCTION public.rounds_of_a_closed_night_stay_as_they_are() FROM PUBLIC;
GRANT ALL ON FUNCTION public.rounds_of_a_closed_night_stay_as_they_are() TO service_role;

--
-- ACL: public.FUNCTION rounds_paired_for(p_event uuid, p_player uuid)
--
REVOKE ALL ON FUNCTION public.rounds_paired_for(p_event uuid, p_player uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.rounds_paired_for(p_event uuid, p_player uuid) TO service_role;

--
-- ACL: public.FUNCTION rounds_pairing_is_fixed()
--
REVOKE ALL ON FUNCTION public.rounds_pairing_is_fixed() FROM PUBLIC;
GRANT ALL ON FUNCTION public.rounds_pairing_is_fixed() TO service_role;

--
-- ACL: public.FUNCTION rounds_replay_ratings()
--
REVOKE ALL ON FUNCTION public.rounds_replay_ratings() FROM PUBLIC;
GRANT ALL ON FUNCTION public.rounds_replay_ratings() TO service_role;

--
-- ACL: public.FUNCTION rounds_section_fits_the_night()
--
REVOKE ALL ON FUNCTION public.rounds_section_fits_the_night() FROM PUBLIC;
GRANT ALL ON FUNCTION public.rounds_section_fits_the_night() TO service_role;

--
-- ACL: public.FUNCTION rules_glicko_f(p_x double precision, p_delta double precision, p_phi double precision, p_v double precision, p_a double precision, p_tau double precision)
--
REVOKE ALL ON FUNCTION public.rules_glicko_f(p_x double precision, p_delta double precision, p_phi double precision, p_v double precision, p_a double precision, p_tau double precision) FROM PUBLIC;
GRANT ALL ON FUNCTION public.rules_glicko_f(p_x double precision, p_delta double precision, p_phi double precision, p_v double precision, p_a double precision, p_tau double precision) TO authenticated;
GRANT ALL ON FUNCTION public.rules_glicko_f(p_x double precision, p_delta double precision, p_phi double precision, p_v double precision, p_a double precision, p_tau double precision) TO service_role;

--
-- ACL: public.FUNCTION rules_glicko_game(p_rating double precision, p_deviation double precision, p_volatility double precision, p_opponent_rating double precision, p_opponent_deviation double precision, p_score double precision, OUT rating double precision, OUT deviation double precision, OUT volatility double precision)
--
REVOKE ALL ON FUNCTION public.rules_glicko_game(p_rating double precision, p_deviation double precision, p_volatility double precision, p_opponent_rating double precision, p_opponent_deviation double precision, p_score double precision, OUT rating double precision, OUT deviation double precision, OUT volatility double precision) FROM PUBLIC;
GRANT ALL ON FUNCTION public.rules_glicko_game(p_rating double precision, p_deviation double precision, p_volatility double precision, p_opponent_rating double precision, p_opponent_deviation double precision, p_score double precision, OUT rating double precision, OUT deviation double precision, OUT volatility double precision) TO authenticated;
GRANT ALL ON FUNCTION public.rules_glicko_game(p_rating double precision, p_deviation double precision, p_volatility double precision, p_opponent_rating double precision, p_opponent_deviation double precision, p_score double precision, OUT rating double precision, OUT deviation double precision, OUT volatility double precision) TO service_role;

--
-- ACL: public.FUNCTION rules_idle_periods(p_last timestamp with time zone, p_at timestamp with time zone)
--
REVOKE ALL ON FUNCTION public.rules_idle_periods(p_last timestamp with time zone, p_at timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.rules_idle_periods(p_last timestamp with time zone, p_at timestamp with time zone) TO authenticated;
GRANT ALL ON FUNCTION public.rules_idle_periods(p_last timestamp with time zone, p_at timestamp with time zone) TO service_role;

--
-- ACL: public.FUNCTION rules_inflate_deviation(p_deviation double precision, p_volatility double precision, p_periods integer)
--
REVOKE ALL ON FUNCTION public.rules_inflate_deviation(p_deviation double precision, p_volatility double precision, p_periods integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.rules_inflate_deviation(p_deviation double precision, p_volatility double precision, p_periods integer) TO authenticated;
GRANT ALL ON FUNCTION public.rules_inflate_deviation(p_deviation double precision, p_volatility double precision, p_periods integer) TO service_role;

--
-- ACL: public.TABLE profiles
--
GRANT ALL ON TABLE public.profiles TO service_role;
GRANT INSERT,UPDATE ON TABLE public.profiles TO authenticated;

--
-- ACL: public.COLUMN profiles.id
--
GRANT SELECT(id) ON TABLE public.profiles TO authenticated;

--
-- ACL: public.COLUMN profiles.display_name
--
GRANT SELECT(display_name) ON TABLE public.profiles TO authenticated;

--
-- ACL: public.COLUMN profiles.created_at
--
GRANT SELECT(created_at) ON TABLE public.profiles TO authenticated;

--
-- ACL: public.COLUMN profiles.updated_at
--
GRANT SELECT(updated_at) ON TABLE public.profiles TO authenticated;

--
-- ACL: public.COLUMN profiles.confirmed_at
--
GRANT SELECT(confirmed_at) ON TABLE public.profiles TO authenticated;

--
-- ACL: public.COLUMN profiles.removed_at
--
GRANT SELECT(removed_at) ON TABLE public.profiles TO authenticated;

--
-- ACL: public.COLUMN profiles.rating_hidden
--
GRANT SELECT(rating_hidden) ON TABLE public.profiles TO authenticated;

--
-- ACL: public.COLUMN profiles.outside_rating_given
--
GRANT SELECT(outside_rating_given) ON TABLE public.profiles TO authenticated;

--
-- ACL: public.COLUMN profiles.end_of_night_card
--
GRANT SELECT(end_of_night_card) ON TABLE public.profiles TO authenticated;

--
-- ACL: public.COLUMN profiles.calendar_emails
--
GRANT SELECT(calendar_emails) ON TABLE public.profiles TO authenticated;

--
-- ACL: public.FUNCTION rules_initial_deviation(p_profile public.profiles)
--
REVOKE ALL ON FUNCTION public.rules_initial_deviation(p_profile public.profiles) FROM PUBLIC;
GRANT ALL ON FUNCTION public.rules_initial_deviation(p_profile public.profiles) TO authenticated;
GRANT ALL ON FUNCTION public.rules_initial_deviation(p_profile public.profiles) TO service_role;

--
-- ACL: public.FUNCTION rules_initial_rating(p_profile public.profiles)
--
REVOKE ALL ON FUNCTION public.rules_initial_rating(p_profile public.profiles) FROM PUBLIC;
GRANT ALL ON FUNCTION public.rules_initial_rating(p_profile public.profiles) TO authenticated;
GRANT ALL ON FUNCTION public.rules_initial_rating(p_profile public.profiles) TO service_role;

--
-- ACL: public.FUNCTION runs_game(p_game uuid)
--
REVOKE ALL ON FUNCTION public.runs_game(p_game uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.runs_game(p_game uuid) TO service_role;
GRANT ALL ON FUNCTION public.runs_game(p_game uuid) TO authenticated;

--
-- ACL: public.FUNCTION runs_league(p_league uuid)
--
REVOKE ALL ON FUNCTION public.runs_league(p_league uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.runs_league(p_league uuid) TO service_role;
GRANT ALL ON FUNCTION public.runs_league(p_league uuid) TO authenticated;

--
-- ACL: public.FUNCTION runs_night(p_event uuid)
--
REVOKE ALL ON FUNCTION public.runs_night(p_event uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.runs_night(p_event uuid) TO service_role;
GRANT ALL ON FUNCTION public.runs_night(p_event uuid) TO authenticated;

--
-- ACL: public.FUNCTION season_signups_check_the_player()
--
REVOKE ALL ON FUNCTION public.season_signups_check_the_player() FROM PUBLIC;
GRANT ALL ON FUNCTION public.season_signups_check_the_player() TO service_role;

--
-- ACL: public.FUNCTION season_signups_leave_the_nights()
--
REVOKE ALL ON FUNCTION public.season_signups_leave_the_nights() FROM PUBLIC;
GRANT ALL ON FUNCTION public.season_signups_leave_the_nights() TO service_role;

--
-- ACL: public.FUNCTION season_signups_sign_up_for_the_nights()
--
REVOKE ALL ON FUNCTION public.season_signups_sign_up_for_the_nights() FROM PUBLIC;
GRANT ALL ON FUNCTION public.season_signups_sign_up_for_the_nights() TO service_role;

--
-- ACL: public.FUNCTION season_takes_signups(p_season uuid)
--
REVOKE ALL ON FUNCTION public.season_takes_signups(p_season uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.season_takes_signups(p_season uuid) TO authenticated;
GRANT ALL ON FUNCTION public.season_takes_signups(p_season uuid) TO service_role;

--
-- ACL: public.FUNCTION seasons_belong_to_a_league()
--
REVOKE ALL ON FUNCTION public.seasons_belong_to_a_league() FROM PUBLIC;
GRANT ALL ON FUNCTION public.seasons_belong_to_a_league() TO service_role;

--
-- ACL: public.FUNCTION seasons_hold_their_nights_and_names()
--
REVOKE ALL ON FUNCTION public.seasons_hold_their_nights_and_names() FROM PUBLIC;
GRANT ALL ON FUNCTION public.seasons_hold_their_nights_and_names() TO service_role;

--
-- ACL: public.FUNCTION seasons_keep_their_format()
--
REVOKE ALL ON FUNCTION public.seasons_keep_their_format() FROM PUBLIC;
GRANT ALL ON FUNCTION public.seasons_keep_their_format() TO service_role;

--
-- ACL: public.FUNCTION seat_late_arrivals(p_event uuid)
--
REVOKE ALL ON FUNCTION public.seat_late_arrivals(p_event uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.seat_late_arrivals(p_event uuid) TO service_role;

--
-- ACL: public.FUNCTION seat_quads(p_event uuid, p_quads jsonb, p_boards jsonb, p_ladder jsonb, p_ladder_seen jsonb, p_checked_in jsonb, p_actor uuid)
--
REVOKE ALL ON FUNCTION public.seat_quads(p_event uuid, p_quads jsonb, p_boards jsonb, p_ladder jsonb, p_ladder_seen jsonb, p_checked_in jsonb, p_actor uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.seat_quads(p_event uuid, p_quads jsonb, p_boards jsonb, p_ladder jsonb, p_ladder_seen jsonb, p_checked_in jsonb, p_actor uuid) TO service_role;

--
-- ACL: public.FUNCTION section_round_ready(p_section uuid)
--
REVOKE ALL ON FUNCTION public.section_round_ready(p_section uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.section_round_ready(p_section uuid) TO service_role;

--
-- ACL: public.FUNCTION sees_members()
--
REVOKE ALL ON FUNCTION public.sees_members() FROM PUBLIC;
GRANT ALL ON FUNCTION public.sees_members() TO service_role;
GRANT ALL ON FUNCTION public.sees_members() TO authenticated;

--
-- ACL: public.FUNCTION set_organizer_as(p_actor uuid, p_player uuid, p_organizer boolean)
--
REVOKE ALL ON FUNCTION public.set_organizer_as(p_actor uuid, p_player uuid, p_organizer boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_organizer_as(p_actor uuid, p_player uuid, p_organizer boolean) TO service_role;

--
-- ACL: public.FUNCTION set_result_as(p_actor uuid, p_game uuid, p_seen_status public.result_status, p_result public.game_result, p_seen_result public.game_result)
--
REVOKE ALL ON FUNCTION public.set_result_as(p_actor uuid, p_game uuid, p_seen_status public.result_status, p_result public.game_result, p_seen_result public.game_result) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_result_as(p_actor uuid, p_game uuid, p_seen_status public.result_status, p_result public.game_result, p_seen_result public.game_result) TO service_role;

--
-- ACL: public.FUNCTION set_updated_at()
--
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_updated_at() TO service_role;

--
-- ACL: public.FUNCTION settle_claim_as(p_actor uuid, p_claim uuid, p_upheld boolean)
--
REVOKE ALL ON FUNCTION public.settle_claim_as(p_actor uuid, p_claim uuid, p_upheld boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.settle_claim_as(p_actor uuid, p_claim uuid, p_upheld boolean) TO service_role;

--
-- ACL: public.FUNCTION settle_dispute(p_game uuid)
--
REVOKE ALL ON FUNCTION public.settle_dispute(p_game uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.settle_dispute(p_game uuid) TO authenticated;
GRANT ALL ON FUNCTION public.settle_dispute(p_game uuid) TO service_role;

--
-- ACL: public.FUNCTION settle_dispute_as(p_actor uuid, p_game uuid)
--
REVOKE ALL ON FUNCTION public.settle_dispute_as(p_actor uuid, p_game uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.settle_dispute_as(p_actor uuid, p_game uuid) TO service_role;

--
-- ACL: public.FUNCTION settle_night(p_event uuid, p_actor uuid, p_role public.app_role)
--
REVOKE ALL ON FUNCTION public.settle_night(p_event uuid, p_actor uuid, p_role public.app_role) FROM PUBLIC;
GRANT ALL ON FUNCTION public.settle_night(p_event uuid, p_actor uuid, p_role public.app_role) TO service_role;

--
-- ACL: public.FUNCTION sign_up_as(p_actor uuid, p_event uuid, p_player uuid)
--
REVOKE ALL ON FUNCTION public.sign_up_as(p_actor uuid, p_event uuid, p_player uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.sign_up_as(p_actor uuid, p_event uuid, p_player uuid) TO service_role;

--
-- ACL: public.FUNCTION sign_up_for_season_as(p_actor uuid, p_season uuid)
--
REVOKE ALL ON FUNCTION public.sign_up_for_season_as(p_actor uuid, p_season uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.sign_up_for_season_as(p_actor uuid, p_season uuid) TO service_role;

--
-- ACL: public.FUNCTION signing_up_by_season()
--
REVOKE ALL ON FUNCTION public.signing_up_by_season() FROM PUBLIC;
GRANT ALL ON FUNCTION public.signing_up_by_season() TO service_role;

--
-- ACL: public.FUNCTION skip_night_feedback(p_event uuid)
--
REVOKE ALL ON FUNCTION public.skip_night_feedback(p_event uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.skip_night_feedback(p_event uuid) TO authenticated;
GRANT ALL ON FUNCTION public.skip_night_feedback(p_event uuid) TO service_role;

--
-- ACL: public.FUNCTION spaces_release_at(p_starts_at timestamp with time zone, p_grace_minutes integer)
--
REVOKE ALL ON FUNCTION public.spaces_release_at(p_starts_at timestamp with time zone, p_grace_minutes integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.spaces_release_at(p_starts_at timestamp with time zone, p_grace_minutes integer) TO service_role;
GRANT ALL ON FUNCTION public.spaces_release_at(p_starts_at timestamp with time zone, p_grace_minutes integer) TO authenticated;

--
-- ACL: public.FUNCTION spaces_taken(p_event uuid, p_released boolean)
--
REVOKE ALL ON FUNCTION public.spaces_taken(p_event uuid, p_released boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.spaces_taken(p_event uuid, p_released boolean) TO authenticated;
GRANT ALL ON FUNCTION public.spaces_taken(p_event uuid, p_released boolean) TO service_role;

--
-- ACL: public.FUNCTION speak_for(p_actor uuid)
--
REVOKE ALL ON FUNCTION public.speak_for(p_actor uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.speak_for(p_actor uuid) TO service_role;

--
-- ACL: public.FUNCTION stop_speaking(p_was text)
--
REVOKE ALL ON FUNCTION public.stop_speaking(p_was text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.stop_speaking(p_was text) TO service_role;

--
-- ACL: public.FUNCTION swap_players(p_first_game uuid, p_first uuid, p_second_game uuid, p_second uuid)
--
REVOKE ALL ON FUNCTION public.swap_players(p_first_game uuid, p_first uuid, p_second_game uuid, p_second uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.swap_players(p_first_game uuid, p_first uuid, p_second_game uuid, p_second uuid) TO authenticated;
GRANT ALL ON FUNCTION public.swap_players(p_first_game uuid, p_first uuid, p_second_game uuid, p_second uuid) TO service_role;

--
-- ACL: public.FUNCTION take_down_club_note(p_note uuid)
--
REVOKE ALL ON FUNCTION public.take_down_club_note(p_note uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.take_down_club_note(p_note uuid) TO authenticated;
GRANT ALL ON FUNCTION public.take_down_club_note(p_note uuid) TO service_role;

--
-- ACL: public.FUNCTION terms_version()
--
REVOKE ALL ON FUNCTION public.terms_version() FROM PUBLIC;
GRANT ALL ON FUNCTION public.terms_version() TO authenticated;
GRANT ALL ON FUNCTION public.terms_version() TO service_role;

--
-- ACL: public.FUNCTION unpair_round(p_event uuid, p_number integer, p_actor uuid, p_section integer)
--
REVOKE ALL ON FUNCTION public.unpair_round(p_event uuid, p_number integer, p_actor uuid, p_section integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.unpair_round(p_event uuid, p_number integer, p_actor uuid, p_section integer) TO service_role;

--
-- ACL: public.FUNCTION unseat_quads(p_event uuid, p_actor uuid)
--
REVOKE ALL ON FUNCTION public.unseat_quads(p_event uuid, p_actor uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.unseat_quads(p_event uuid, p_actor uuid) TO service_role;

--
-- ACL: public.FUNCTION unsubscribe_calendar_emails(p_token text)
--
REVOKE ALL ON FUNCTION public.unsubscribe_calendar_emails(p_token text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.unsubscribe_calendar_emails(p_token text) TO service_role;

--
-- ACL: public.FUNCTION upcoming_nights()
--
REVOKE ALL ON FUNCTION public.upcoming_nights() FROM PUBLIC;
GRANT ALL ON FUNCTION public.upcoming_nights() TO anon;
GRANT ALL ON FUNCTION public.upcoming_nights() TO authenticated;
GRANT ALL ON FUNCTION public.upcoming_nights() TO service_role;

--
-- ACL: public.FUNCTION update_night_as(p_actor uuid, p_event uuid, p_changes jsonb, p_from public.event_status[])
--
REVOKE ALL ON FUNCTION public.update_night_as(p_actor uuid, p_event uuid, p_changes jsonb, p_from public.event_status[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.update_night_as(p_actor uuid, p_event uuid, p_changes jsonb, p_from public.event_status[]) TO service_role;

--
-- ACL: public.FUNCTION user_role(p_user uuid)
--
REVOKE ALL ON FUNCTION public.user_role(p_user uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.user_role(p_user uuid) TO service_role;

--
-- ACL: public.FUNCTION user_runs_league(p_user uuid, p_league uuid)
--
REVOKE ALL ON FUNCTION public.user_runs_league(p_user uuid, p_league uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.user_runs_league(p_user uuid, p_league uuid) TO service_role;

--
-- ACL: public.FUNCTION user_runs_night(p_user uuid, p_event uuid)
--
REVOKE ALL ON FUNCTION public.user_runs_night(p_user uuid, p_event uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.user_runs_night(p_user uuid, p_event uuid) TO service_role;

--
-- ACL: public.FUNCTION waits_once_spaces_are_released(p_event uuid, p_player uuid)
--
REVOKE ALL ON FUNCTION public.waits_once_spaces_are_released(p_event uuid, p_player uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.waits_once_spaces_are_released(p_event uuid, p_player uuid) TO service_role;
GRANT ALL ON FUNCTION public.waits_once_spaces_are_released(p_event uuid, p_player uuid) TO authenticated;

--
-- ACL: public.FUNCTION withdraw_bye(p_event uuid, p_round integer, p_player uuid)
--
REVOKE ALL ON FUNCTION public.withdraw_bye(p_event uuid, p_round integer, p_player uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.withdraw_bye(p_event uuid, p_round integer, p_player uuid) TO authenticated;
GRANT ALL ON FUNCTION public.withdraw_bye(p_event uuid, p_round integer, p_player uuid) TO service_role;

--
-- ACL: public.FUNCTION write_paired_round(p_event uuid, p_number integer, p_boards jsonb, p_expected jsonb, p_actor uuid, p_pairing public.round_pairing, p_checked_in jsonb, p_section integer)
--
REVOKE ALL ON FUNCTION public.write_paired_round(p_event uuid, p_number integer, p_boards jsonb, p_expected jsonb, p_actor uuid, p_pairing public.round_pairing, p_checked_in jsonb, p_section integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.write_paired_round(p_event uuid, p_number integer, p_boards jsonb, p_expected jsonb, p_actor uuid, p_pairing public.round_pairing, p_checked_in jsonb, p_section integer) TO service_role;

--
-- ACL: public.FUNCTION written_through_the_functions()
--
REVOKE ALL ON FUNCTION public.written_through_the_functions() FROM PUBLIC;
GRANT ALL ON FUNCTION public.written_through_the_functions() TO service_role;

--
-- ACL: public.TABLE audit_log
--
GRANT ALL ON TABLE public.audit_log TO service_role;
GRANT SELECT ON TABLE public.audit_log TO authenticated;

--
-- ACL: public.SEQUENCE audit_log_id_seq
--
GRANT ALL ON SEQUENCE public.audit_log_id_seq TO service_role;

--
-- ACL: public.TABLE bye_requests
--
GRANT ALL ON TABLE public.bye_requests TO service_role;
GRANT SELECT ON TABLE public.bye_requests TO authenticated;

--
-- ACL: public.TABLE calendar_tokens
--
GRANT ALL ON TABLE public.calendar_tokens TO service_role;
GRANT SELECT ON TABLE public.calendar_tokens TO authenticated;

--
-- ACL: public.TABLE club_note_dismissals
--
GRANT ALL ON TABLE public.club_note_dismissals TO service_role;
GRANT SELECT,INSERT ON TABLE public.club_note_dismissals TO authenticated;

--
-- ACL: public.TABLE club_notes
--
GRANT ALL ON TABLE public.club_notes TO service_role;
GRANT SELECT ON TABLE public.club_notes TO authenticated;

--
-- ACL: public.TABLE club_settings
--
GRANT ALL ON TABLE public.club_settings TO service_role;

--
-- ACL: public.SEQUENCE email_outbox_id_seq
--
GRANT ALL ON SEQUENCE public.email_outbox_id_seq TO anon;
GRANT ALL ON SEQUENCE public.email_outbox_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.email_outbox_id_seq TO service_role;

--
-- ACL: public.TABLE event_checkins
--
GRANT ALL ON TABLE public.event_checkins TO service_role;
GRANT SELECT,INSERT,DELETE ON TABLE public.event_checkins TO authenticated;

--
-- ACL: public.TABLE event_declines
--
GRANT ALL ON TABLE public.event_declines TO service_role;
GRANT SELECT ON TABLE public.event_declines TO authenticated;

--
-- ACL: public.COLUMN event_declines.event_id
--
GRANT INSERT(event_id) ON TABLE public.event_declines TO authenticated;

--
-- ACL: public.COLUMN event_declines.user_id
--
GRANT INSERT(user_id) ON TABLE public.event_declines TO authenticated;

--
-- ACL: public.TABLE event_results
--
GRANT ALL ON TABLE public.event_results TO service_role;
GRANT SELECT ON TABLE public.event_results TO authenticated;

--
-- ACL: public.TABLE event_section_members
--
GRANT ALL ON TABLE public.event_section_members TO service_role;
GRANT SELECT ON TABLE public.event_section_members TO authenticated;

--
-- ACL: public.TABLE event_sections
--
GRANT ALL ON TABLE public.event_sections TO service_role;
GRANT SELECT ON TABLE public.event_sections TO authenticated;

--
-- ACL: public.TABLE event_signups
--
GRANT ALL ON TABLE public.event_signups TO service_role;
GRANT SELECT,INSERT,DELETE ON TABLE public.event_signups TO authenticated;

--
-- ACL: public.TABLE first_checkins
--
GRANT ALL ON TABLE public.first_checkins TO service_role;

--
-- ACL: public.SEQUENCE former_player_number
--
GRANT ALL ON SEQUENCE public.former_player_number TO service_role;

--
-- ACL: public.TABLE how_they_heard
--
GRANT ALL ON TABLE public.how_they_heard TO service_role;
GRANT SELECT ON TABLE public.how_they_heard TO authenticated;

--
-- ACL: public.COLUMN how_they_heard.user_id
--
GRANT INSERT(user_id) ON TABLE public.how_they_heard TO authenticated;

--
-- ACL: public.COLUMN how_they_heard.source
--
GRANT INSERT(source) ON TABLE public.how_they_heard TO authenticated;

--
-- ACL: public.TABLE ladder_positions
--
GRANT ALL ON TABLE public.ladder_positions TO service_role;
GRANT SELECT ON TABLE public.ladder_positions TO authenticated;

--
-- ACL: public.TABLE league_organizers
--
GRANT ALL ON TABLE public.league_organizers TO service_role;
GRANT SELECT,INSERT,DELETE ON TABLE public.league_organizers TO authenticated;

--
-- ACL: public.TABLE leagues
--
GRANT ALL ON TABLE public.leagues TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.leagues TO authenticated;

--
-- ACL: public.TABLE night_feedback
--
GRANT ALL ON TABLE public.night_feedback TO service_role;

--
-- ACL: public.COLUMN night_feedback.event_id
--
GRANT SELECT(event_id) ON TABLE public.night_feedback TO authenticated;

--
-- ACL: public.COLUMN night_feedback.choice
--
GRANT SELECT(choice) ON TABLE public.night_feedback TO authenticated;

--
-- ACL: public.COLUMN night_feedback.comment
--
GRANT SELECT(comment) ON TABLE public.night_feedback TO authenticated;

--
-- ACL: public.TABLE night_feedback_done
--
GRANT ALL ON TABLE public.night_feedback_done TO service_role;
GRANT SELECT ON TABLE public.night_feedback_done TO authenticated;

--
-- ACL: public.TABLE no_show_claims
--
GRANT ALL ON TABLE public.no_show_claims TO service_role;
GRANT SELECT,UPDATE ON TABLE public.no_show_claims TO authenticated;

--
-- ACL: public.COLUMN no_show_claims.id
--
GRANT INSERT(id) ON TABLE public.no_show_claims TO authenticated;

--
-- ACL: public.COLUMN no_show_claims.game_id
--
GRANT INSERT(game_id) ON TABLE public.no_show_claims TO authenticated;

--
-- ACL: public.COLUMN no_show_claims.claimed_by
--
GRANT INSERT(claimed_by) ON TABLE public.no_show_claims TO authenticated;

--
-- ACL: public.COLUMN no_show_claims.absent_user_id
--
GRANT INSERT(absent_user_id) ON TABLE public.no_show_claims TO authenticated;

--
-- ACL: public.COLUMN no_show_claims.note
--
GRANT INSERT(note) ON TABLE public.no_show_claims TO authenticated;

--
-- ACL: public.TABLE player_bans
--
GRANT ALL ON TABLE public.player_bans TO service_role;
GRANT SELECT ON TABLE public.player_bans TO authenticated;

--
-- ACL: public.COLUMN player_bans.player_id
--
GRANT INSERT(player_id) ON TABLE public.player_bans TO authenticated;

--
-- ACL: public.COLUMN player_bans.reason
--
GRANT INSERT(reason) ON TABLE public.player_bans TO authenticated;

--
-- ACL: public.COLUMN player_bans.rule
--
GRANT INSERT(rule) ON TABLE public.player_bans TO authenticated;

--
-- ACL: public.COLUMN player_bans.ends_at
--
GRANT INSERT(ends_at) ON TABLE public.player_bans TO authenticated;

--
-- ACL: public.COLUMN player_bans.lifted_at
--
GRANT UPDATE(lifted_at) ON TABLE public.player_bans TO authenticated;

--
-- ACL: public.TABLE player_concerns
--
GRANT ALL ON TABLE public.player_concerns TO service_role;
GRANT SELECT ON TABLE public.player_concerns TO authenticated;

--
-- ACL: public.COLUMN player_concerns.player_id
--
GRANT INSERT(player_id) ON TABLE public.player_concerns TO authenticated;

--
-- ACL: public.COLUMN player_concerns.note
--
GRANT INSERT(note) ON TABLE public.player_concerns TO authenticated;

--
-- ACL: public.TABLE rating_history
--
GRANT ALL ON TABLE public.rating_history TO service_role;

--
-- ACL: public.COLUMN rating_history.id
--
GRANT SELECT(id) ON TABLE public.rating_history TO authenticated;

--
-- ACL: public.COLUMN rating_history.user_id
--
GRANT SELECT(user_id) ON TABLE public.rating_history TO authenticated;

--
-- ACL: public.COLUMN rating_history.game_id
--
GRANT SELECT(game_id) ON TABLE public.rating_history TO authenticated;

--
-- ACL: public.COLUMN rating_history.rating_before
--
GRANT SELECT(rating_before) ON TABLE public.rating_history TO authenticated;

--
-- ACL: public.COLUMN rating_history.rating_after
--
GRANT SELECT(rating_after) ON TABLE public.rating_history TO authenticated;

--
-- ACL: public.COLUMN rating_history.created_at
--
GRANT SELECT(created_at) ON TABLE public.rating_history TO authenticated;

--
-- ACL: public.COLUMN rating_history.games_played_after
--
GRANT SELECT(games_played_after) ON TABLE public.rating_history TO authenticated;

--
-- ACL: public.SEQUENCE rating_history_id_seq
--
GRANT ALL ON SEQUENCE public.rating_history_id_seq TO service_role;

--
-- ACL: public.TABLE ratings
--
GRANT ALL ON TABLE public.ratings TO service_role;

--
-- ACL: public.COLUMN ratings.user_id
--
GRANT SELECT(user_id) ON TABLE public.ratings TO authenticated;

--
-- ACL: public.COLUMN ratings.rating
--
GRANT SELECT(rating) ON TABLE public.ratings TO authenticated;

--
-- ACL: public.COLUMN ratings.initial_rating
--
GRANT SELECT(initial_rating) ON TABLE public.ratings TO authenticated;

--
-- ACL: public.COLUMN ratings.games_played
--
GRANT SELECT(games_played) ON TABLE public.ratings TO authenticated;

--
-- ACL: public.COLUMN ratings.established_at
--
GRANT SELECT(established_at) ON TABLE public.ratings TO authenticated;

--
-- ACL: public.COLUMN ratings.updated_at
--
GRANT SELECT(updated_at) ON TABLE public.ratings TO authenticated;

--
-- ACL: public.COLUMN ratings.last_rated_at
--
GRANT SELECT(last_rated_at) ON TABLE public.ratings TO authenticated;

--
-- ACL: public.TABLE result_confirmations
--
GRANT ALL ON TABLE public.result_confirmations TO service_role;
GRANT SELECT ON TABLE public.result_confirmations TO authenticated;

--
-- ACL: public.COLUMN result_confirmations.id
--
GRANT INSERT(id) ON TABLE public.result_confirmations TO authenticated;

--
-- ACL: public.COLUMN result_confirmations.game_id
--
GRANT INSERT(game_id) ON TABLE public.result_confirmations TO authenticated;

--
-- ACL: public.COLUMN result_confirmations.confirmed_by
--
GRANT INSERT(confirmed_by) ON TABLE public.result_confirmations TO authenticated;

--
-- ACL: public.TABLE result_flags
--
GRANT ALL ON TABLE public.result_flags TO service_role;
GRANT SELECT ON TABLE public.result_flags TO authenticated;

--
-- ACL: public.COLUMN result_flags.id
--
GRANT INSERT(id) ON TABLE public.result_flags TO authenticated;

--
-- ACL: public.COLUMN result_flags.game_id
--
GRANT INSERT(game_id) ON TABLE public.result_flags TO authenticated;

--
-- ACL: public.COLUMN result_flags.flagged_by
--
GRANT INSERT(flagged_by) ON TABLE public.result_flags TO authenticated;

--
-- ACL: public.COLUMN result_flags.reason
--
GRANT INSERT(reason) ON TABLE public.result_flags TO authenticated;

--
-- ACL: public.TABLE result_submissions
--
GRANT ALL ON TABLE public.result_submissions TO service_role;
GRANT SELECT ON TABLE public.result_submissions TO authenticated;

--
-- ACL: public.COLUMN result_submissions.id
--
GRANT INSERT(id) ON TABLE public.result_submissions TO authenticated;

--
-- ACL: public.COLUMN result_submissions.game_id
--
GRANT INSERT(game_id) ON TABLE public.result_submissions TO authenticated;

--
-- ACL: public.COLUMN result_submissions.submitted_by
--
GRANT INSERT(submitted_by) ON TABLE public.result_submissions TO authenticated;

--
-- ACL: public.COLUMN result_submissions.result
--
GRANT INSERT(result) ON TABLE public.result_submissions TO authenticated;

--
-- ACL: public.TABLE roles
--
GRANT ALL ON TABLE public.roles TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.roles TO authenticated;

--
-- ACL: public.TABLE rounds
--
GRANT ALL ON TABLE public.rounds TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.rounds TO authenticated;

--
-- ACL: public.TABLE season_signups
--
GRANT ALL ON TABLE public.season_signups TO service_role;
GRANT SELECT,INSERT,DELETE ON TABLE public.season_signups TO authenticated;

--
-- ACL: public.TABLE season_standings
--
GRANT ALL ON TABLE public.season_standings TO service_role;
GRANT SELECT ON TABLE public.season_standings TO authenticated;

--
-- ACL: public.TABLE seasons
--
GRANT ALL ON TABLE public.seasons TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.seasons TO authenticated;

-- What `postgres` makes in the public schema from here on is open to these roles and no others.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO service_role;

-- The jobs the database runs by itself.
select cron.schedule('finalize-due-results', '* * * * *', $job$select public.finalize_due_results()$job$);
select cron.schedule('forget-old-bans-and-concerns', '41 8 * * *', $job$select public.forget_old_bans_and_concerns()$job$);
select cron.schedule('casual-nights', '* * * * *', $job$select public.pair_and_close_casual_nights()$job$);

-- What a new database starts with: the one row of the club's settings, holding the columns' own
-- placeholders until an admin says who the club is, and one league under a plain name, so the first
-- season has a league to be in. No trigger runs for them: nobody made these rows, so nothing is
-- written to the audit log.
set session_replication_role = replica;
insert into public.club_settings default values;
insert into public.leagues (name, slug, created_by) values ('Chess Club', public.league_slug('Chess Club'), null);
set session_replication_role = origin;

reset check_function_bodies;
reset client_min_messages;
