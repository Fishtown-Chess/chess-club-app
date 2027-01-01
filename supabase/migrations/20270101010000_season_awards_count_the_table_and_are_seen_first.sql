-- The season awards count meetups as the season's table does, can be seen before they are
-- written, and all ask for fifteen rated games.
--
-- 1. "Most meetups attended" counted check-ins. A player who says they are leaving removes their
--    own check-in, so someone who came, played and left properly lost that meetup, and the award
--    could disagree with the meetups beside their name in the season's table. It now counts what
--    that column counts: a player's rows in the tables of the season's closed meetups.
-- 2. The awards were worked out and written in one go, so the organizer who awards a season saw
--    its trophies first and its awards only afterwards. season_awards_of() now works them out
--    without writing, write_season_awards() writes what it answers, and season_awards_due() gives
--    the same rows to someone who could award that season, for the sheet that asks them first.
--
-- 3. Every award now asks what the rating gain asked: at least fifteen rated games in the season.
--    A player with fewer is named in none of the four, and a nemesis needs it of both players.
--
-- Every other rule is as it was: how the rating gain and the nemesis are worked out, and who is
-- left out (a hidden rating from the gain and the games; a ban in force and a removed account
-- from all four).

-- 1 and 2. The awards, worked out and not written ---------------------------------------------------

create function public.season_awards_of(p_season uuid)
returns table(award text, user_id uuid, rival_id uuid, tally integer, wins integer, rating_from integer, rating_to integer)
    language sql stable
    set search_path to ''
    as $$
  with
  -- Who an award may name at all: a player with at least fifteen rated games in the season.
  eligible as (
    select s.user_id
      from (
        select g.white_id as user_id from public.season_rated_games(p_season) g
        union all
        select g.black_id from public.season_rated_games(p_season) g
      ) s
     group by s.user_id
    having count(*) >= 15
  ),
  -- The biggest rise in club rating, as a share of the rating the season began on, so a rise of
  -- 100 from 1000 beats one of 100 from 2000. Fifteen rated games matter most here: fewer is a new
  -- rating finding its level, not a player improving.
  gains as (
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
  ),
  -- The most of the season's closed meetups played in: a row in a meetup's table, which is what
  -- the season's table adds up for its meetups column (season_standings.nights_played).
  meetups as (
    select x.*, rank() over (order by x.meetups desc) as place
      from (
        select r.user_id, count(*)::integer as meetups
          from public.event_results r
          join public.events e on e.id = r.event_id
          join public.profiles p on p.id = r.user_id
         where e.season_id = p_season and e.status = 'closed'
           and r.user_id in (select el.user_id from eligible el)
           and p.removed_at is null and not public.ban_in_force(p.id)
         group by r.user_id
      ) x
  ),
  -- The most rated games played.
  games as (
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
        having count(*) >= 15
      ) x
  ),
  -- The pair whose games against each other came out closest to even: at least three of them won
  -- by one or the other, and the wins no more than one apart. Of those, the pair with the most
  -- games, draws included; then the smaller difference.
  pairs as (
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
       and x.one in (select el.user_id from eligible el)
       and x.other in (select el.user_id from eligible el)
       and a.removed_at is null and not public.ban_in_force(a.id)
       and b.removed_at is null and not public.ban_in_force(b.id)
  )
  select 'rating_gain', y.user_id, null::uuid, y.games, null::integer, y.rating_from, y.rating_to from gains y where y.place = 1
  union all
  select 'meetups', y.user_id, null, y.meetups, null, null, null from meetups y where y.place = 1
  union all
  select 'games', y.user_id, null, y.games, null, null, null from games y where y.place = 1
  union all
  select 'nemesis', c.one, c.other, c.games, c.one_won, null, null from close c where c.place = 1
  union all
  select 'nemesis', c.other, c.one, c.games, c.other_won, null, null from close c where c.place = 1;
$$;

comment on function public.season_awards_of(uuid) is
  'A season''s four awards as they would be written now, a row for each player named, from its closed meetups, each for a player with at least fifteen rated games in the season: the biggest rating gain as a share of where it began, the most meetups played in as the season''s table counts them, the most rated games, and the closest pair. Players level on an award share it; an award nobody qualifies for has no row. A hidden rating is left out of the gain and the games, a ban in force and a removed account out of all four. It writes nothing. Internal: it answers for any season to whoever calls it, a hidden rating''s opponents included, so no API role can.';

revoke execute on function public.season_awards_of(uuid) from public, anon, authenticated;
grant execute on function public.season_awards_of(uuid) to service_role;

-- The write is what the function answers, so what the organizer was shown and what is kept cannot
-- differ by a rule, only by something that changed in between.
create or replace function public.write_season_awards(p_season uuid) returns void
    language sql
    set search_path to ''
    as $$
  insert into public.season_awards (season_id, award, user_id, rival_id, tally, wins, rating_from, rating_to)
  select p_season, a.award, a.user_id, a.rival_id, a.tally, a.wins, a.rating_from, a.rating_to
    from public.season_awards_of(p_season) a;
$$;

comment on function public.write_season_awards(uuid) is
  'Writes a season''s four awards: season_awards_of(), kept. Internal to award_season().';

create function public.season_awards_due(p_season uuid)
returns table(award text, user_id uuid, rival_id uuid, tally integer, wins integer, rating_from integer, rating_to integer)
    language sql stable security definer
    set search_path to ''
    as $$
  select a.award, a.user_id, a.rival_id, a.tally, a.wins, a.rating_from, a.rating_to
    from public.seasons s
   cross join lateral public.season_awards_of(s.id) a
   where s.id = p_season
     and (select auth.uid()) is not null
     and public.runs_league(s.league_id);
$$;

comment on function public.season_awards_due(uuid) is
  'The awards a season would get if it were awarded now, for the sheet that asks the organizer first: season_awards_of(), for a caller who could award that season, an organizer listed for its league or an admin. Nothing for anyone else: until the award is made it is nobody else''s to see.';

revoke execute on function public.season_awards_due(uuid) from public, anon;
grant execute on function public.season_awards_due(uuid) to authenticated, service_role;

comment on column public.season_awards.award is
  'rating_gain: the biggest rise in club rating as a share of the rating the season began on. meetups: the most of the season''s closed meetups played in, as the season''s table counts them. games: the most rated games played. nemesis: the pair whose games against each other were closest to even.';
comment on column public.season_awards.tally is
  'What was counted: for meetups, the closed meetups the player has a row in the table of; for games and rating_gain, the player''s rated games of the season; for a nemesis, the games between the pair, draws included.';
