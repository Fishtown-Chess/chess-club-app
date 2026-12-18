-- An outside rating is 100 to 3000.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

\ir helpers.psql

select tests.create_user('48000000-0000-4000-8000-000000000001', 'Ada Limits');
update public.profiles
   set terms_version = public.terms_version(), terms_agreed_at = now()
 where id = '48000000-0000-4000-8000-000000000001';
select tests.login_as('48000000-0000-4000-8000-000000000001');

select throws_ok(
  $$ update public.profiles set external_rating = 99, external_rating_source = 'uscf' where id = '48000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'a player cannot save an outside rating below 100'
);
select throws_ok(
  $$ update public.profiles set external_rating = 3001, external_rating_source = 'uscf' where id = '48000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'a player cannot save an outside rating above 3000'
);
select throws_ok(
  $$ update public.profiles set external_rating = 0, external_rating_source = 'uscf' where id = '48000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'a player cannot save zero as an outside rating'
);
select throws_ok(
  $$ update public.profiles set external_rating = 4000, external_rating_source = 'uscf' where id = '48000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'a player cannot save 4000 as an outside rating'
);
select lives_ok(
  $$ update public.profiles set external_rating = 100, external_rating_source = 'uscf' where id = '48000000-0000-4000-8000-000000000001' $$,
  'a player can save an outside rating of 100'
);
select lives_ok(
  $$ update public.profiles set external_rating = 3000, external_rating_source = 'uscf' where id = '48000000-0000-4000-8000-000000000001' $$,
  'a player can save an outside rating of 3000'
);
select lives_ok(
  $$ update public.profiles set display_name = 'Ab' where id = '48000000-0000-4000-8000-000000000001';
     update public.profiles set display_name = repeat('a', 40) where id = '48000000-0000-4000-8000-000000000001' $$,
  'the display-name rule accepts two and 40 characters, as the form does'
);

select * from finish();
rollback;
