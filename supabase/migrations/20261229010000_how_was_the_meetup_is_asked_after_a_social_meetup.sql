-- "How was the meetup?" is asked after a social meetup too.
--
-- The question goes to whoever played a closed night, and "played" meant a row in event_results.
-- Closing a social meetup writes none, since it has no results, so nobody who came to one was ever
-- asked and nobody could answer. Here a social meetup's players are the ones who were given a
-- board there: a game with an opponent. Being checked in is not enough, since that would ask
-- someone who never got a game. Nothing changes for a night with results.

create function public.played_night(p_event uuid) returns boolean
    language sql stable
    set search_path to ''
    as $$
  select exists (
           select 1 from public.event_results r
            where r.event_id = p_event and r.user_id = (select auth.uid()))
      or exists (
           select 1
             from public.events e
             join public.rounds r on r.event_id = e.id
             join public.games g on g.round_id = r.id
            where e.id = p_event
              and e.format = 'casual'
              and g.black_id is not null
              and (select auth.uid()) in (g.white_id, g.black_id));
$$;

comment on function public.played_night(uuid) is
  'Whether the caller played a night, for the "How was the meetup?" question: a row in event_results, or at a social meetup a game with an opponent. Answers for the caller only, so it tells nobody where someone else was.';

revoke execute on function public.played_night(uuid) from public, anon;
grant execute on function public.played_night(uuid) to authenticated, service_role;

create or replace function public.night_feedback_due() returns table(event_id uuid, name text, starts_at timestamp with time zone)
    language sql stable
    set search_path to ''
    as $$
  select e.id, e.name, e.starts_at
    from public.events e
   where e.status = 'closed'
     and public.played_night(e.id)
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

create or replace function public.night_feedback_take_turn(p_event uuid) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'sign in to say how a night went' using errcode = '42501';
  end if;
  if not exists (select 1 from public.events e where e.id = p_event and e.status = 'closed')
     or not public.played_night(p_event) then
    raise exception 'only someone who played a night that has closed can say how it went' using errcode = '42501';
  end if;
  if exists (select 1 from public.night_feedback_done d where d.event_id = p_event and d.user_id = v_user) then
    raise exception 'this player has already answered or skipped for this night' using errcode = '23505';
  end if;
  -- Two taps at the same moment both get this far; the primary key refuses the second.
  insert into public.night_feedback_done (event_id, user_id) values (p_event, v_user);
end;
$$;
