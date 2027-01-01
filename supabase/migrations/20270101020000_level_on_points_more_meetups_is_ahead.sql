-- Level on season points, the player who played more meetups is placed ahead.
--
-- A season's top three went by points and then by the fewer meetups those points took, which
-- rewards the better rate. The club would sooner reward turning up, as the season's points already
-- do with two for a loss. So the order is points, then the more meetups played. Players level on
-- both still share a place, and the next place is still skipped.
--
-- Trophies already awarded stay as they were written: only the ranking changes.

create or replace function public.season_podium_of(p_season uuid)
returns table(user_id uuid, place smallint, points numeric, nights_played integer)
    language sql stable
    set search_path to ''
    as $$
  select t.user_id, t.place::smallint, t.points, t.nights_played
    from (
      select s.user_id, s.points, s.nights_played,
             rank() over (order by s.points desc, s.nights_played desc) as place
        from public.season_standings s
       where s.season_id = p_season and s.points > 0
    ) t
   where t.place <= 3;
$$;

comment on function public.season_podium_of(uuid) is
  'A season''s top three from its table: most points first, then the more meetups played. Players level on both share the place and the next place is skipped, so two firsts are followed by a third. Someone with no points is not placed. Internal: it answers for any season to whoever calls it, so no API role can.';
