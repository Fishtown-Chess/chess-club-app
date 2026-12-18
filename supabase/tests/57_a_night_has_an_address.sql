-- A night's venue and its address: members read
-- the address, organizers write it, its length is held, and a change of address asks the players who
-- said "Can't make it" again, while a fix to the venue's spelling alone does not, unless the night has
-- no address to say where it is.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- A Swiss night of this file's, starting two hours from now, check-in open from an hour ago.
create or replace function tests.night(p_id uuid, p_spaces integer default null, p_status public.event_status default 'open')
returns uuid language sql as $$
  insert into public.events (id, name, format, status, starts_at, checkin_opens_at, checkin_closes_at, settings, spaces, location)
  values (p_id, 'Night ' || right(p_id::text, 4), 'swiss', p_status, now() + interval '2 hours', now() - interval '1 hour',
          now() + interval '3 hours', '{"rounds": 3}', p_spaces, 'The back room')
  returning id;
$$;

-- As the player, through the API.
create or replace function tests.say_no(p_event uuid, p_player uuid)
returns void language plpgsql as $$
begin
  perform tests.login_as(p_player);
  insert into public.event_declines (event_id, user_id) values (p_event, p_player);
  perform tests.logout();
end $$;

-- Whether a player still says they can't make it: 'no', or 'nothing' once asked again.
create or replace function tests.said_no(p_event uuid, p_player uuid)
returns text language sql security definer set search_path = '' as $$
  select case when exists (select 1 from public.event_declines d where d.event_id = p_event and d.user_id = p_player) then 'no' else 'nothing' end;
$$;

select tests.create_user('57000000-0000-4000-8000-000000000001', 'Olu Fiftyseven', 'organizer');
select tests.create_user('57000000-0000-4000-8000-000000000002', 'Pia Fiftyseven');
select tests.night('57000000-0000-4000-8000-00000000e001');
select tests.night('57000000-0000-4000-8000-00000000e002');

select has_column('public', 'events', 'address', 'a night has an address');
select col_is_null('public', 'events', 'address', 'which it may leave out');

-- Who writes it -------------------------------------------------------------------------------------
select tests.login_as('57000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ update public.events set address = '1234 Main St, Rookwood, PA 19000' where id = '57000000-0000-4000-8000-00000000e001' $$,
  'an organizer gives the night an address'
);
select throws_ok(
  $$ update public.events set address = '   ' where id = '57000000-0000-4000-8000-00000000e001' $$,
  '23514', null, 'a blank address is refused: leave it out instead'
);
select throws_ok(
  format($$ update public.events set address = %L where id = '57000000-0000-4000-8000-00000000e001' $$, repeat('a', 201)),
  '23514', null, 'and so is one longer than 200 characters'
);
select tests.login_as('57000000-0000-4000-8000-000000000002');
update public.events set address = 'Somewhere else' where id = '57000000-0000-4000-8000-00000000e001';
select is(
  (select address from public.events where id = '57000000-0000-4000-8000-00000000e001'),
  '1234 Main St, Rookwood, PA 19000',
  'a player reads the address, and their write to it changes nothing'
);
select tests.login_anon();
select throws_ok($$ select address from public.events $$, '42501', null, 'an anonymous visitor reads no night, address and all');
select tests.logout();

-- A change of place asks again ------------------------------------------------------------------------
select tests.say_no('57000000-0000-4000-8000-00000000e001', '57000000-0000-4000-8000-000000000002');
select tests.login_as('57000000-0000-4000-8000-000000000001');
update public.events set location = 'The Back Room at the Annex' where id = '57000000-0000-4000-8000-00000000e001';
select tests.logout();
select is(tests.said_no('57000000-0000-4000-8000-00000000e001', '57000000-0000-4000-8000-000000000002'), 'no',
  'with an address, a new spelling of the venue keeps the answers');
select tests.login_as('57000000-0000-4000-8000-000000000001');
update public.events set address = '41 Elm St, Rookwood, PA 19000' where id = '57000000-0000-4000-8000-00000000e001';
select tests.logout();
select is(tests.said_no('57000000-0000-4000-8000-00000000e001', '57000000-0000-4000-8000-000000000002'), 'nothing',
  'a new address asks again');

select tests.say_no('57000000-0000-4000-8000-00000000e002', '57000000-0000-4000-8000-000000000002');
select tests.login_as('57000000-0000-4000-8000-000000000001');
update public.events set address = '1234 Main St' where id = '57000000-0000-4000-8000-00000000e002';
select tests.logout();
select is(tests.said_no('57000000-0000-4000-8000-00000000e002', '57000000-0000-4000-8000-000000000002'), 'nothing',
  'giving a night with no address one asks again too');
select tests.say_no('57000000-0000-4000-8000-00000000e002', '57000000-0000-4000-8000-000000000002');
select tests.login_as('57000000-0000-4000-8000-000000000001');
update public.events set address = null where id = '57000000-0000-4000-8000-00000000e002';
select tests.logout();
select is(tests.said_no('57000000-0000-4000-8000-00000000e002', '57000000-0000-4000-8000-000000000002'), 'nothing',
  'and so does taking it away');
select tests.say_no('57000000-0000-4000-8000-00000000e002', '57000000-0000-4000-8000-000000000002');
select tests.login_as('57000000-0000-4000-8000-000000000001');
update public.events set location = 'The front room' where id = '57000000-0000-4000-8000-00000000e002';
select tests.logout();
select is(tests.said_no('57000000-0000-4000-8000-00000000e002', '57000000-0000-4000-8000-000000000002'), 'nothing',
  'with no address, a new venue is a new place, as before');

select * from finish();
rollback;
