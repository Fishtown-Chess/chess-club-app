-- A season, a league with who runs it, and the deletion of a draft are written through an edge
-- function, not by the browser: an organizer's writes go through functions, one group at a
-- time, and this is the third group.
--
-- Four writes were the browser's own: a season made or changed (seasons), a league made or changed
-- (leagues), who runs a league (league_organizers), and a draft night deleted (events). Now the
-- `leagues` function saves a season or a league, and `save-night` deletes a draft, each for the
-- person: a service-role SQL function signs the transaction in as them (speak_for()) and writes as
-- `authenticated`, so the policies still decide who may, the triggers still write who did it and
-- when, and the audit log still names them.
--
-- 1. The writes, for the functions: save_season_as(), save_league_as() and delete_draft_as().
--    A league and its list of organizers were two writes from the browser, so a league could be
--    saved and its list not. Here they are one statement's transaction: both, or neither.
-- 2. The browser's own write to the three tables, and its deletion of a draft, are refused (42501),
--    as it is for results (written_through_the_functions()). What the database itself writes there
--    is not the browser's and passes: a league's maker listed for it, a player taken off every list,
--    a row removed with the league or the night it hangs from.
--
-- An admin's deletion of a night that is not a draft is left as it is: it was never
-- a button in the app, it is how a rehearsal's night is removed with one replay of the ratings, and
-- nothing here asked for it to move.
--
-- Nothing is granted to anon. pgTAP 91.

-- 1. The writes ----------------------------------------------------------------------------------------------

-- A season made (p_season null) or changed. The league and the format may be left out, as the form
-- leaves them out: a new season is then in the only league and Swiss, which are the columns' own
-- defaults, and a changed one keeps what it has.
create function public.save_season_as(
  p_actor uuid,
  p_season uuid,
  p_name text,
  p_league uuid,
  p_starts_on date,
  p_ends_on date,
  p_format public.event_format
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_role text := current_setting('role');
  v_claims text := public.speak_for(p_actor);
  v_id uuid := p_season;
  v_rows integer;
begin
  perform set_config('role', 'authenticated', true);
  if p_season is null then
    insert into public.seasons (name, league_id, starts_on, ends_on, format)
    values (p_name, coalesce(p_league, public.only_league()), p_starts_on, p_ends_on, coalesce(p_format, 'swiss'))
    returning id into v_id;
    v_rows := 1;
  else
    update public.seasons s
       set name = p_name,
           league_id = coalesce(p_league, s.league_id),
           starts_on = p_starts_on,
           ends_on = p_ends_on,
           format = coalesce(p_format, s.format)
     where s.id = p_season;
    get diagnostics v_rows = row_count;
  end if;
  perform set_config('role', v_role, true);
  perform public.stop_speaking(v_claims);
  return jsonb_build_object('seasonId', v_id, 'changed', v_rows = 1);
end;
$$;
comment on function public.save_season_as(uuid, uuid, text, uuid, date, date, public.event_format) is
  'For the leagues function: p_actor makes a season (p_season null) or changes one. Written as p_actor, so the seasons policies (the league''s organizers and the admins) and triggers decide as they did for the browser. p_league and p_format may be null: the column''s default for a new season, unchanged for an old one. Answers {seasonId, changed}: changed is false when the policy gave them no such season. Service role only.';
revoke execute on function public.save_season_as(uuid, uuid, text, uuid, date, date, public.event_format) from public, anon, authenticated;
grant execute on function public.save_season_as(uuid, uuid, text, uuid, date, date, public.event_format) to service_role;

-- A league made (p_league null) or changed, with its list of who runs it made p_organizers in the
-- same transaction. The list is added to before it is taken from, so an organizer can hand a league
-- to another in one save: taken off first, they would no longer run it when the other was added.
-- A change the policy gives no row for writes nothing, the list included.
create function public.save_league_as(
  p_actor uuid,
  p_league uuid,
  p_name text,
  p_place text,
  p_description text,
  p_organizers uuid[]
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_role text := current_setting('role');
  v_claims text := public.speak_for(p_actor);
  v_wanted uuid[] := coalesce(p_organizers, '{}');
  v_league public.leagues%rowtype;
begin
  perform set_config('role', 'authenticated', true);
  if p_league is null then
    insert into public.leagues (name, place, description)
    values (p_name, p_place, p_description)
    returning * into v_league;
  else
    update public.leagues l
       set name = p_name, place = p_place, description = p_description
     where l.id = p_league
    returning * into v_league;
  end if;
  if v_league.id is not null then
    -- Only who is not listed yet, as the browser added only what differed: someone already on the
    -- list is not asked about again.
    insert into public.league_organizers (league_id, user_id)
    select distinct v_league.id, wanted.user_id
      from unnest(v_wanted) as wanted (user_id)
     where not exists (
       select 1 from public.league_organizers lo
        where lo.league_id = v_league.id and lo.user_id = wanted.user_id
     )
    on conflict (league_id, user_id) do nothing;
    delete from public.league_organizers lo
     where lo.league_id = v_league.id
       and lo.user_id <> all (v_wanted);
  end if;
  perform set_config('role', v_role, true);
  perform public.stop_speaking(v_claims);
  if v_league.id is null then
    return jsonb_build_object('changed', false, 'league', null);
  end if;
  return jsonb_build_object(
    'changed', true,
    'league', jsonb_build_object(
      'id', v_league.id,
      'name', v_league.name,
      'slug', v_league.slug,
      'place', v_league.place,
      'description', v_league.description
    )
  );
end;
$$;
comment on function public.save_league_as(uuid, uuid, text, text, text, uuid[]) is
  'For the leagues function: p_actor makes a league (p_league null) or changes one, and its list of organizers becomes p_organizers, in one transaction. Written as p_actor, so the policies decide as they did for the browser: admins make a league, its organizers and the admins change it and its list, and only an organizer or admin can be listed (42501). Answers {changed, league}: changed false and league null when the policy gave them no such league, and then nothing is written. Service role only.';
revoke execute on function public.save_league_as(uuid, uuid, text, text, text, uuid[]) from public, anon, authenticated;
grant execute on function public.save_league_as(uuid, uuid, text, text, text, uuid[]) to service_role;

-- A draft night deleted. Only a draft: a night opened meanwhile is left, and {changed: false} says
-- the screen was out of date.
create function public.delete_draft_as(p_actor uuid, p_event uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_role text := current_setting('role');
  v_claims text := public.speak_for(p_actor);
  v_rows integer;
begin
  perform set_config('role', 'authenticated', true);
  delete from public.events e where e.id = p_event and e.status = 'draft';
  get diagnostics v_rows = row_count;
  perform set_config('role', v_role, true);
  perform public.stop_speaking(v_claims);
  return jsonb_build_object('changed', v_rows = 1);
end;
$$;
comment on function public.delete_draft_as(uuid, uuid) is
  'For save-night: p_actor deletes a draft night. Written as p_actor, so the events policy (the league''s organizers and the admins, drafts only) decides as it did for the browser. Answers {changed}: false when it was no longer a draft, or not theirs to delete. Service role only.';
revoke execute on function public.delete_draft_as(uuid, uuid) from public, anon, authenticated;
grant execute on function public.delete_draft_as(uuid, uuid) to service_role;

-- 2. The browser's own write is refused ------------------------------------------------------------------------

create trigger seasons_a_write_through_the_functions
  before insert or update or delete on public.seasons
  for each row execute function public.written_through_the_functions();
create trigger leagues_a_write_through_the_functions
  before insert or update or delete on public.leagues
  for each row execute function public.written_through_the_functions();
create trigger league_organizers_a_write_through_the_functions
  before insert or update or delete on public.league_organizers
  for each row execute function public.written_through_the_functions();
-- A night made, moved, opened or cancelled already comes through save-night. The
-- deletion of a draft was the one write to events the app still made by itself. Only a draft: an
-- admin deletes a night that has been opened as before.
create function public.events_a_draft_is_deleted_through_the_functions()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'draft'
     and current_user in ('anon', 'authenticated')
     and coalesce(current_setting('fscc.through_the_functions', true), '') <> 'on' then
    raise exception 'This is written through the club''s functions, not directly (events).'
      using errcode = '42501',
            hint = 'The app sends a draft''s deletion to save-night, which deletes it as the organizer.';
  end if;
  return old;
end;
$$;
comment on function public.events_a_draft_is_deleted_through_the_functions() is
  'Refuses the deletion of a draft night by a signed-in request that did not come through the edge functions. A night that is not a draft is not this trigger''s: an admin deletes one as before. Trigger function; not callable through the API.';
revoke execute on function public.events_a_draft_is_deleted_through_the_functions() from public, anon, authenticated;
create trigger events_a_draft_is_deleted_through_the_functions
  before delete on public.events
  for each row execute function public.events_a_draft_is_deleted_through_the_functions();
