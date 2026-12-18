-- Roles: only admins hand them out.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

select tests.create_user('30000000-0000-4000-8000-000000000001', 'Ada Admin', 'admin');
select tests.create_user('30000000-0000-4000-8000-000000000002', 'Olive Organizer', 'organizer');
select tests.create_user('30000000-0000-4000-8000-000000000003', 'Alice');
select tests.create_user('30000000-0000-4000-8000-000000000004', 'Bob');

-- An organizer cannot change roles ----------------------------------------------------
select tests.login_as('30000000-0000-4000-8000-000000000002');

update public.roles set role = 'organizer' where user_id = '30000000-0000-4000-8000-000000000003';
select is(
  (select role from public.roles where user_id = '30000000-0000-4000-8000-000000000003'),
  'player'::public.app_role,
  'an organizer promoting a player changes nothing'
);

update public.roles set role = 'admin' where user_id = '30000000-0000-4000-8000-000000000002';
select is(
  (select role from public.roles where user_id = '30000000-0000-4000-8000-000000000002'),
  'organizer'::public.app_role,
  'an organizer promoting themselves changes nothing'
);

delete from public.roles where user_id = '30000000-0000-4000-8000-000000000003';
select is(
  (select count(*) from public.roles where user_id = '30000000-0000-4000-8000-000000000003'),
  1::bigint,
  'an organizer deleting a role changes nothing'
);

select throws_ok(
  $$ insert into public.roles (user_id, role) values ('30000000-0000-4000-8000-000000000099', 'admin') $$,
  '42501', null,
  'an organizer cannot insert a role row'
);

select ok(
  (select count(*) from public.roles) >= 4,
  'an organizer can see everyone''s role'
);

-- A player cannot either -------------------------------------------------------------------
select tests.login_as('30000000-0000-4000-8000-000000000003');

update public.roles set role = 'admin' where user_id = '30000000-0000-4000-8000-000000000003';
select is(
  (select role from public.roles where user_id = '30000000-0000-4000-8000-000000000003'),
  'player'::public.app_role,
  'a player promoting themselves changes nothing'
);

select is(
  (select count(*) from public.roles),
  1::bigint,
  'a player sees only their own role row'
);
select is(
  (select role from public.roles where user_id = '30000000-0000-4000-8000-000000000003'),
  'player'::public.app_role,
  'a player can read their own role'
);
select throws_ok(
  $$ select public.user_role('30000000-0000-4000-8000-000000000001') $$,
  '42501', null,
  'a player cannot look up someone else''s role through user_role()'
);
select is(public.is_admin(), false, 'is_admin() still answers for the player who asks');
select is(public.is_organizer(), false, 'and so does is_organizer()');

-- Anonymous visitors see nothing ------------------------------------------------------------
select tests.login_anon();
select throws_ok(
  $$ select * from public.roles $$,
  '42501', null,
  'anonymous visitors cannot read roles'
);

-- An admin can ----------------------------------------------------------------------------------
select tests.login_as('30000000-0000-4000-8000-000000000001');

select lives_ok(
  $$ update public.roles set role = 'organizer', granted_by = '30000000-0000-4000-8000-000000000001' where user_id = '30000000-0000-4000-8000-000000000003' $$,
  'an admin can promote a player'
);
select is(
  (select role from public.roles where user_id = '30000000-0000-4000-8000-000000000003'),
  'organizer'::public.app_role,
  'the promotion stuck'
);

select tests.logout();
select is(
  (select count(*) from public.audit_log
    where table_name = 'roles' and action = 'UPDATE'
      and actor_id = '30000000-0000-4000-8000-000000000001' and actor_role = 'admin'
      and row_id = '30000000-0000-4000-8000-000000000003'
      and old_value ->> 'role' = 'player' and new_value ->> 'role' = 'organizer'),
  1::bigint,
  'the role change is audited with actor, old and new value'
);

-- Newly promoted organizer now has organizer powers -----------------------------------------
select tests.login_as('30000000-0000-4000-8000-000000000003');
select lives_ok(
  $$ update public.profiles set display_name = 'Bobby' where id = '30000000-0000-4000-8000-000000000004' $$,
  'the promoted user can now edit another player''s profile'
);

select * from finish();
rollback;
