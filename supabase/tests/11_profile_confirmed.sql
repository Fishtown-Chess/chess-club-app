-- The profile's confirmed stamp: set by the player's own first save, never by a client.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

select tests.create_user('b0000000-0000-4000-8000-000000000001', 'Gina From Google');
select tests.create_user('b0000000-0000-4000-8000-000000000002', 'Bob');
select tests.create_user('b0000000-0000-4000-8000-000000000003', 'Olive Organizer', 'organizer');
-- They have agreed to the rules and terms already: a player's own first save of their profile
-- is refused without it, which 35_players_agree_to_the_rules_and_terms.sql tests.
update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now() where id::text like 'b0000000-%';

select has_column('public', 'profiles', 'confirmed_at', 'profiles has a confirmed_at column');
select col_type_is('public', 'profiles', 'confirmed_at', 'timestamp with time zone', 'confirmed_at is a timestamp');
select ok(
  not has_function_privilege('anon', 'public.profiles_stamp_confirmed()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.profiles_stamp_confirmed()', 'EXECUTE'),
  'no API role can execute the trigger function'
);

-- A new account, with a name from the sign-in provider, has not confirmed anything.
select is(
  (select confirmed_at from public.profiles where id = 'b0000000-0000-4000-8000-000000000001'),
  null,
  'a new account that arrived with a name is not confirmed'
);

-- An organizer correcting the name does not confirm it for the player ------------------
select tests.login_as('b0000000-0000-4000-8000-000000000003');

update public.profiles set display_name = 'Gina G' where id = 'b0000000-0000-4000-8000-000000000001';
select is(
  (select display_name from public.profiles where id = 'b0000000-0000-4000-8000-000000000001'),
  'Gina G',
  'an organizer can still correct a player''s name'
);
select is(
  (select confirmed_at from public.profiles where id = 'b0000000-0000-4000-8000-000000000001'),
  null,
  'an organizer editing a profile does not confirm it for the player'
);

update public.profiles set confirmed_at = now() where id = 'b0000000-0000-4000-8000-000000000001';
select is(
  (select confirmed_at from public.profiles where id = 'b0000000-0000-4000-8000-000000000001'),
  null,
  'an organizer cannot set confirmed_at on someone else''s profile'
);

-- The player's own first save stamps it ------------------------------------------------
select tests.login_as('b0000000-0000-4000-8000-000000000001');

update public.profiles
   set display_name = 'Gina', confirmed_at = '2001-01-01T00:00:00Z'
 where id = 'b0000000-0000-4000-8000-000000000001';
select is(
  (select confirmed_at from public.profiles where id = 'b0000000-0000-4000-8000-000000000001'),
  now(),
  'a player''s own first save stamps confirmed_at with the time of the save, not a time they sent'
);

update public.profiles set confirmed_at = null where id = 'b0000000-0000-4000-8000-000000000001';
select is(
  (select confirmed_at from public.profiles where id = 'b0000000-0000-4000-8000-000000000001'),
  now(),
  'a player cannot clear confirmed_at'
);

update public.profiles set confirmed_at = '2001-01-01T00:00:00Z' where id = 'b0000000-0000-4000-8000-000000000001';
select is(
  (select confirmed_at from public.profiles where id = 'b0000000-0000-4000-8000-000000000001'),
  now(),
  'a player cannot move confirmed_at once it is set'
);

-- Saving without changing anything still counts: a Google player who accepts their name as it is.
select tests.login_as('b0000000-0000-4000-8000-000000000002');
update public.profiles set display_name = display_name where id = 'b0000000-0000-4000-8000-000000000002';
select is(
  (select confirmed_at from public.profiles where id = 'b0000000-0000-4000-8000-000000000002'),
  now(),
  'saving the profile unchanged confirms it'
);

-- A player cannot confirm somebody else, and RLS already stops the write.
update public.profiles set confirmed_at = now() where id = 'b0000000-0000-4000-8000-000000000003';
select tests.logout();
select is(
  (select confirmed_at from public.profiles where id = 'b0000000-0000-4000-8000-000000000003'),
  null,
  'a player cannot confirm another player''s profile'
);

-- An organizer cannot clear a stamp either.
select tests.login_as('b0000000-0000-4000-8000-000000000003');
update public.profiles set confirmed_at = null, display_name = 'Bobby' where id = 'b0000000-0000-4000-8000-000000000002';
select tests.logout();
select is(
  (select display_name from public.profiles where id = 'b0000000-0000-4000-8000-000000000002'),
  'Bobby',
  'the organizer''s correction to a confirmed profile is kept'
);
select isnt(
  (select confirmed_at from public.profiles where id = 'b0000000-0000-4000-8000-000000000002'),
  null,
  'an organizer cannot clear a player''s confirmed_at'
);

-- A profile row a player inserts for themselves is never born confirmed.
select tests.create_user('b0000000-0000-4000-8000-000000000004', 'Ira Inserts');
delete from public.profiles where id = 'b0000000-0000-4000-8000-000000000004';
select tests.login_as('b0000000-0000-4000-8000-000000000004');
insert into public.profiles (id, display_name, confirmed_at)
values ('b0000000-0000-4000-8000-000000000004', 'Ira Inserts', now());
select is(
  (select confirmed_at from public.profiles where id = 'b0000000-0000-4000-8000-000000000004'),
  null,
  'a profile a player inserts for themselves is not confirmed, whatever they send'
);

-- The database owner (migrations, the seed) and the service role may set it directly.
select tests.logout();
update public.profiles set confirmed_at = '2026-01-01T00:00:00Z' where id = 'b0000000-0000-4000-8000-000000000004';
select is(
  (select confirmed_at from public.profiles where id = 'b0000000-0000-4000-8000-000000000004'),
  '2026-01-01T00:00:00Z'::timestamptz,
  'the database owner can set confirmed_at, as the seed does'
);
select tests.login_service_role();
update public.profiles set confirmed_at = null where id = 'b0000000-0000-4000-8000-000000000004';
select tests.logout();
select is(
  (select confirmed_at from public.profiles where id = 'b0000000-0000-4000-8000-000000000004'),
  null,
  'the service role can reset confirmed_at'
);

select * from finish();
rollback;
