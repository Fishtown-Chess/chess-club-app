-- The season awards.
--
-- A season recognised a player for their place in its table and nothing else. Four awards go with
-- the trophies now, worked out here when an organizer awards the season and kept as they were
-- then, so a rating replayed later or a result corrected does not change last season's winner:
--
--   rating_gain  the club rating that rose the most over the season, as a share of where it began
--   meetups      the most of the season's meetups checked in to
--   games        the most rated games played
--   nemesis      the two players whose games against each other came out closest to even
--
-- Each counts the season's closed meetups only. A social meetup is in no season, so none counts.
-- Nobody under a ban is named, nor a removed account's placeholder. A player who hides their
-- rating is left out of the two awards that are about rated play, the gain and the games, unless
-- they switch it back on before the season is awarded. An award nobody qualifies for is not given.
--
-- 1. season_awards: one row for each player an award names.
-- 2. season_rated_games() and write_season_awards(): the rules.
-- 3. award_season() gives them with the trophies, in one write.

-- 1. The awards -----------------------------------------------------------------------------------

create table public.season_awards (
    id bigint generated always as identity,
    season_id uuid not null references public.seasons(id) on delete cascade,
    award text not null,
    user_id uuid not null references public.profiles(id) on delete cascade,
    rival_id uuid references public.profiles(id) on delete cascade,
    tally integer not null,
    wins integer,
    rating_from integer,
    rating_to integer,
    awarded_at timestamp with time zone not null default now(),
    constraint season_awards_pkey primary key (id),
    constraint season_awards_once_each unique nulls not distinct (season_id, award, user_id, rival_id),
    constraint season_awards_award_is_known check (award in ('rating_gain', 'meetups', 'games', 'nemesis')),
    constraint season_awards_tally_counts_something check (tally > 0),
    constraint season_awards_a_nemesis_has_a_rival check (
      (award = 'nemesis') = (rival_id is not null) and (award = 'nemesis') = (wins is not null)
      and (rival_id is null or rival_id <> user_id) and (wins is null or wins >= 0)),
    constraint season_awards_a_gain_has_its_ratings check (
      (award = 'rating_gain') = (rating_from is not null) and (award = 'rating_gain') = (rating_to is not null)
      and (rating_from is null or (rating_from > 0 and rating_to > rating_from)))
);

comment on table public.season_awards is
  'A season award, one row for each player it names: players level on an award share it, and a nemesis is two rows, one from each side. Written once by award_season() with the trophies and never changed by the app afterwards. A removed account takes its rows with it, and a nemesis row goes when either of the pair does.';
comment on column public.season_awards.award is
  'rating_gain: the biggest rise in club rating as a share of the rating the season began on. meetups: the most meetups checked in to. games: the most rated games played. nemesis: the pair whose games against each other were closest to even.';
comment on column public.season_awards.rival_id is
  'For a nemesis, the other player of the pair. Null for every other award.';
comment on column public.season_awards.tally is
  'What was counted: for meetups, the meetups; for games and rating_gain, the player''s rated games of the season; for a nemesis, the games between the pair, draws included.';
comment on column public.season_awards.wins is
  'For a nemesis, this player''s wins over the rival. Null for every other award.';
comment on column public.season_awards.rating_from is
  'For rating_gain, the club rating before the player''s first rated game of the season. Null for every other award.';
comment on column public.season_awards.rating_to is
  'For rating_gain, the club rating after their last rated game of the season. Null for every other award.';

create index season_awards_season_idx on public.season_awards using btree (season_id);
create index season_awards_user_idx on public.season_awards using btree (user_id);
create index season_awards_rival_idx on public.season_awards using btree (rival_id) where rival_id is not null;

alter table public.season_awards enable row level security;

-- As the season's table is read, and a rating gain as the rating it shows: a player who hides
-- their rating after winning the award takes the row out of other players' sight with it.
create policy "season_awards: signed-in players read all but a hidden rating's gain" on public.season_awards
  for select to authenticated
  using ((
    (user_id = (select auth.uid()))
    or ((select public.sees_members())
        and (award <> 'rating_gain' or (select public.is_organizer()) or not public.rating_is_hidden(user_id)))
  ));

grant select on table public.season_awards to authenticated;
grant all on table public.season_awards to service_role;

-- 2. The rules ------------------------------------------------------------------------------------

create function public.season_rated_games(p_season uuid)
returns table(game_id uuid, white_id uuid, black_id uuid, result public.game_result)
    language sql stable
    set search_path to ''
    as $$
  select g.id, g.white_id, g.black_id, g.result
    from public.games g
    join public.rounds r on r.id = g.round_id
    join public.events e on e.id = r.event_id
   where e.season_id = p_season
     and e.status = 'closed'
     and g.rated
     and g.black_id is not null
     and g.result_status = 'final'
     and g.result in ('1-0', '0-1', '1/2-1/2');
$$;

comment on function public.season_rated_games(uuid) is
  'The rated games of a season''s closed meetups that were played to a result: no bye and no forfeit, which move no rating. What the season awards count. Internal.';

revoke execute on function public.season_rated_games(uuid) from public, anon, authenticated;
grant execute on function public.season_rated_games(uuid) to service_role;

create function public.write_season_awards(p_season uuid) returns void
    language plpgsql
    set search_path to ''
    as $$
begin
  -- The biggest rise in club rating, as a share of the rating the season began on, so a rise of
  -- 100 from 1000 beats one of 100 from 2000. At least fifteen rated games in the season: fewer is
  -- a new rating finding its level, not a player improving.
  insert into public.season_awards (season_id, award, user_id, tally, rating_from, rating_to)
  select p_season, 'rating_gain', y.user_id, y.games, y.rating_from, y.rating_to
    from (
      select x.*, rank() over (order by (x.rating_to - x.rating_from)::numeric / x.rating_from desc) as place
        from (
          select h.user_id,
                 count(*)::integer as games,
                 (array_agg(h.rating_before order by h.games_played_after asc))[1] as rating_from,
                 (array_agg(h.rating_after order by h.games_played_after desc))[1] as rating_to
            from public.rating_history h
            join public.season_rated_games(p_season) g on g.game_id = h.game_id
            join public.profiles p on p.id = h.user_id
           where p.removed_at is null and not p.rating_hidden and not public.ban_in_force(p.id)
           group by h.user_id
          having count(*) >= 15
        ) x
       where x.rating_from > 0 and x.rating_to > x.rating_from
    ) y
   where y.place = 1;

  -- The most meetups checked in to.
  insert into public.season_awards (season_id, award, user_id, tally)
  select p_season, 'meetups', y.user_id, y.meetups
    from (
      select x.*, rank() over (order by x.meetups desc) as place
        from (
          select c.user_id, count(*)::integer as meetups
            from public.event_checkins c
            join public.events e on e.id = c.event_id
            join public.profiles p on p.id = c.user_id
           where e.season_id = p_season and e.status = 'closed'
             and p.removed_at is null and not public.ban_in_force(p.id)
           group by c.user_id
        ) x
    ) y
   where y.place = 1;

  -- The most rated games played.
  insert into public.season_awards (season_id, award, user_id, tally)
  select p_season, 'games', y.user_id, y.games
    from (
      select x.*, rank() over (order by x.games desc) as place
        from (
          select s.user_id, count(*)::integer as games
            from (
              select g.white_id as user_id from public.season_rated_games(p_season) g
              union all
              select g.black_id from public.season_rated_games(p_season) g
            ) s
            join public.profiles p on p.id = s.user_id
           where p.removed_at is null and not p.rating_hidden and not public.ban_in_force(p.id)
           group by s.user_id
        ) x
    ) y
   where y.place = 1;

  -- The pair whose games against each other came out closest to even: at least three of them won
  -- by one or the other, and the wins no more than one apart. Of those, the pair with the most
  -- games, draws included; then the smaller difference.
  with pairs as (
    select least(g.white_id, g.black_id) as one,
           greatest(g.white_id, g.black_id) as other,
           count(*)::integer as games,
           (count(*) filter (where (g.result = '1-0' and g.white_id < g.black_id) or (g.result = '0-1' and g.black_id < g.white_id)))::integer as one_won,
           (count(*) filter (where (g.result = '1-0' and g.white_id > g.black_id) or (g.result = '0-1' and g.black_id > g.white_id)))::integer as other_won
      from public.season_rated_games(p_season) g
     group by 1, 2
  ),
  close as (
    select x.*, rank() over (order by x.games desc, abs(x.one_won - x.other_won) asc) as place
      from pairs x
      join public.profiles a on a.id = x.one
      join public.profiles b on b.id = x.other
     where x.one_won + x.other_won >= 3
       and abs(x.one_won - x.other_won) <= 1
       and a.removed_at is null and not public.ban_in_force(a.id)
       and b.removed_at is null and not public.ban_in_force(b.id)
  )
  insert into public.season_awards (season_id, award, user_id, rival_id, tally, wins)
  select p_season, 'nemesis', c.one, c.other, c.games, c.one_won from close c where c.place = 1
  union all
  select p_season, 'nemesis', c.other, c.one, c.games, c.other_won from close c where c.place = 1;
end;
$$;

comment on function public.write_season_awards(uuid) is
  'Works out a season''s four awards from its closed meetups and writes them: see the top of the migration that made it for each rule. Players level on an award share it; an award nobody qualifies for writes nothing. Internal to award_season().';

revoke execute on function public.write_season_awards(uuid) from public, anon, authenticated;
grant execute on function public.write_season_awards(uuid) to service_role;

-- 3. Given with the trophies ----------------------------------------------------------------------

create or replace function public.award_season(p_season uuid) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_actor uuid := (select auth.uid());
  v_season public.seasons;
  v_trophies jsonb;
  v_awards jsonb;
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
  perform public.write_season_awards(p_season);

  select jsonb_agg(jsonb_build_object('user_id', t.user_id, 'place', t.place, 'points', t.points) order by t.place, t.user_id)
    into v_trophies
    from public.season_trophies t
   where t.season_id = p_season;
  select coalesce(jsonb_agg(jsonb_build_object('award', a.award, 'user_id', a.user_id) order by a.award, a.user_id), '[]'::jsonb)
    into v_awards
    from public.season_awards a
   where a.season_id = p_season;
  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, new_value)
  values (v_actor, public.user_role(v_actor), 'season_trophies', p_season::text, 'INSERT',
          jsonb_build_object('season', v_season.name, 'trophies', v_trophies, 'awards', v_awards));
end;
$$;

comment on function public.award_season(uuid) is
  'An organizer of the season''s league, or an admin, awards a Swiss season: season_podium_of() written to season_trophies and the four season awards to season_awards, once and together. Refused before the season''s last day on the club''s clock (FSN12), while one of its meetups is a draft or open (FSN13), a second time (FSN14), for a season with nobody in its table (FSN15) and for a Ladder season (FSN11). Audited as one row.';
