-- Trophies for a season's top three.
--
-- A season stopped and nothing said who won it. Now an organizer of the season's league awards a
-- gold, a silver and a bronze trophy from the season's page once it is over, and each stays with
-- its player for good.
--
-- 1. season_trophies: one row a trophy. Members read them as they read the season's table.
-- 2. season_podium(): who would get which, for the sheet that asks the organizer first. The same
--    ranking writes the rows, so the sheet and the award cannot disagree.
-- 3. award_season(): the award itself. Written once: nothing in the app takes a trophy back or
--    moves it, a result corrected later included. A mistake is an admin's to put right by hand
--    (docs/runbook.md).
-- 4. A trophy follows its row of the season's table when an account is removed, so the placeholder
--    that keeps the player's place keeps what the place won.

-- 1. The trophies ---------------------------------------------------------------------------------

create table public.season_trophies (
    season_id uuid not null references public.seasons(id) on delete cascade,
    user_id uuid not null references public.profiles(id) on delete cascade,
    place smallint not null,
    points numeric(6,1) not null,
    nights_played integer not null,
    awarded_at timestamp with time zone not null default now(),
    awarded_by uuid references public.profiles(id) on delete set null,
    constraint season_trophies_pkey primary key (season_id, user_id),
    constraint season_trophies_place_is_a_podium_place check (place between 1 and 3)
);

comment on table public.season_trophies is
  'A trophy for a place in a season''s top three: 1 gold, 2 silver, 3 bronze. Written once by award_season(), when an organizer of the season''s league awards them, and never changed by the app afterwards. Players level on points and meetups share a place, so a place can have more than one row and the next place none.';
comment on column public.season_trophies.points is
  'The player''s season points when the trophies were awarded. Kept here, so the trophy says what it was won with whatever the table says later.';
comment on column public.season_trophies.nights_played is
  'The closed meetups of the season the player had taken part in when the trophies were awarded.';
comment on column public.season_trophies.awarded_by is
  'The organizer or admin who awarded them. Null once that account is gone.';

create index season_trophies_user_idx on public.season_trophies using btree (user_id);
create index season_trophies_awarded_idx on public.season_trophies using btree (awarded_at desc);

alter table public.season_trophies enable row level security;

create policy "season_trophies: signed-in players read" on public.season_trophies
  for select to authenticated
  using (((user_id = (select auth.uid())) or (select public.sees_members())));

-- Read only: award_season() is the one writer, and it writes as the database owner.
grant select on table public.season_trophies to authenticated;
grant all on table public.season_trophies to service_role;

-- 2. Who would get which --------------------------------------------------------------------------

create function public.season_podium_of(p_season uuid)
returns table(user_id uuid, place smallint, points numeric, nights_played integer)
    language sql stable
    set search_path to ''
    as $$
  select t.user_id, t.place::smallint, t.points, t.nights_played
    from (
      select s.user_id, s.points, s.nights_played,
             rank() over (order by s.points desc, s.nights_played asc) as place
        from public.season_standings s
       where s.season_id = p_season and s.points > 0
    ) t
   where t.place <= 3;
$$;

comment on function public.season_podium_of(uuid) is
  'A season''s top three from its table: most points first, then the fewer meetups those points took. Players level on both share the place and the next place is skipped, so two firsts are followed by a third. Someone with no points is not placed. Internal: it answers for any season to whoever calls it, so no API role can.';

revoke execute on function public.season_podium_of(uuid) from public, anon, authenticated;
grant execute on function public.season_podium_of(uuid) to service_role;

create function public.season_podium(p_season uuid)
returns table(user_id uuid, place smallint, points numeric, nights_played integer)
    language sql stable security definer
    set search_path to ''
    as $$
  select p.user_id, p.place, p.points, p.nights_played
    from public.season_podium_of(p_season) p
   where (select public.sees_members());
$$;

comment on function public.season_podium(uuid) is
  'Who would get which trophy if the season''s trophies were awarded now, for the sheet that asks the organizer first: season_podium_of(), for a caller who reads members'' data. Nothing for anyone else.';

revoke execute on function public.season_podium(uuid) from public, anon;
grant execute on function public.season_podium(uuid) to authenticated, service_role;

-- 3. Awarding them --------------------------------------------------------------------------------

create function public.award_season(p_season uuid) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_actor uuid := (select auth.uid());
  v_season public.seasons;
  v_trophies jsonb;
begin
  if v_actor is null then
    raise exception 'sign in to award a season''s trophies' using errcode = '42501';
  end if;
  select * into v_season from public.seasons s where s.id = p_season;
  if not found then
    raise exception 'no season %', p_season using errcode = 'P0002';
  end if;
  if not public.runs_league(v_season.league_id) then
    raise exception 'only an organizer of the season''s league awards its trophies' using errcode = '42501';
  end if;
  -- Two organizers tapping at the same moment: the second waits here, then finds them awarded.
  perform 1 from public.seasons s where s.id = p_season for update;
  if v_season.format <> 'swiss' then
    raise exception 'trophies are for a Swiss season' using errcode = 'FSN11';
  end if;
  if public.club_day(now()) < v_season.ends_on then
    raise exception 'the season''s last day has not come' using errcode = 'FSN12';
  end if;
  if exists (select 1 from public.events e where e.season_id = p_season and e.status in ('draft', 'open')) then
    raise exception 'a meetup of the season is not closed' using errcode = 'FSN13';
  end if;
  if exists (select 1 from public.season_trophies t where t.season_id = p_season) then
    raise exception 'the season''s trophies have been awarded' using errcode = 'FSN14';
  end if;

  insert into public.season_trophies (season_id, user_id, place, points, nights_played, awarded_by)
  select p_season, p.user_id, p.place, p.points, p.nights_played, v_actor
    from public.season_podium_of(p_season) p;
  if not found then
    raise exception 'nobody is in the season''s table' using errcode = 'FSN15';
  end if;

  select jsonb_agg(jsonb_build_object('user_id', t.user_id, 'place', t.place, 'points', t.points) order by t.place, t.user_id)
    into v_trophies
    from public.season_trophies t
   where t.season_id = p_season;
  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, new_value)
  values (v_actor, public.user_role(v_actor), 'season_trophies', p_season::text, 'INSERT',
          jsonb_build_object('season', v_season.name, 'trophies', v_trophies));
end;
$$;

comment on function public.award_season(uuid) is
  'An organizer of the season''s league, or an admin, awards a Swiss season''s trophies: season_podium_of() written to season_trophies, once. Refused before the season''s last day on the club''s clock (FSN12), while one of its meetups is a draft or open (FSN13), a second time (FSN14), for a season with nobody in its table (FSN15) and for a Ladder season (FSN11). Audited as one row.';

revoke execute on function public.award_season(uuid) from public, anon;
grant execute on function public.award_season(uuid) to authenticated, service_role;

-- 4. A trophy follows its place in the table ------------------------------------------------------

create function public.trophies_follow_the_table() returns trigger
    language plpgsql
    set search_path to ''
    as $$
begin
  update public.season_trophies
     set user_id = new.user_id
   where season_id = old.season_id and user_id = old.user_id;
  return null;
end;
$$;

comment on function public.trophies_follow_the_table() is
  'When a row of a season''s table is handed to another profile, which is how a removed account''s record moves to its placeholder, the trophy that row won goes with it. Trigger function; not callable through the API.';

revoke execute on function public.trophies_follow_the_table() from public, anon, authenticated;
grant execute on function public.trophies_follow_the_table() to service_role;

create trigger season_standings_trophies_follow
  after update of user_id on public.season_standings
  for each row when (new.user_id is distinct from old.user_id)
  execute function public.trophies_follow_the_table();
