-- A name that comes with a sign-in and does not fit is made to fit, so the account is always made.
-- Every account here arrives as a sign-in does, by an insert into
-- auth.users with the name in its sign-up metadata, which runs handle_new_user() and the profile
-- triggers. A name fits when the profile form would take it: 2 to 40 characters, counted as the
-- length check counts them, in code points (an emoji is one, a combining accent another), with at
-- least two that show. One that does not keeps its first words that fit, or gets the made-up name.
--
-- It does not assume empty tables: its accounts have ids of their own, and it looks only at them.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\ir helpers.psql

-- Test helpers, rolled back with the test.

-- An account arriving with this sign-up metadata, as Auth makes one.
create or replace function tests.arrive(p_id uuid, p_meta jsonb)
returns uuid language plpgsql as $$
begin
  insert into auth.users (
    instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    email_change_token_current, phone_change, phone_change_token, reauthentication_token
  ) values (
    '00000000-0000-0000-0000-000000000000', p_id, 'authenticated', 'authenticated',
    replace(p_id::text, '-', '') || '@test.local',
    '{"provider": "email", "providers": ["email"]}'::jsonb, p_meta, now(), now(),
    '', '', '', '', '', '', '', ''
  );
  return p_id;
end $$;

-- The player saves their profile with this name, as the profile screen does, and is back to the
-- owner afterwards. They have agreed to the rules and terms first, which their first save needs;
-- the owner marks it, as the other files do.
create or replace function tests.save_as(p_id uuid, p_name text)
returns void language plpgsql as $$
begin
  update public.profiles set terms_version = public.terms_version(), terms_agreed_at = now()
   where id = p_id and terms_version is null;
  perform tests.login_as(p_id);
  update public.profiles set display_name = p_name where id = p_id;
  perform tests.logout();
end $$;

-- Ids for this file's rows: tests.id(4) is 39000000-0000-4000-8000-000000000004.
create or replace function tests.id(p_n integer)
returns uuid language sql immutable as $$
  select ('39000000-0000-4000-8000-' || lpad(p_n::text, 12, '0'))::uuid;
$$;
grant execute on function tests.id(integer) to authenticated;

-- How many characters of a name show, one at a time through has_visible_text(): the database's side
-- of the profile form's visibleLength().
create or replace function tests.shown(p_text text)
returns bigint language sql as $$
  select count(*) from regexp_split_to_table(p_text, '') as c(ch) where public.has_visible_text(c.ch);
$$;

-- What each account brings, and what its profile should be called. A null expected name is the
-- made-up one, "Player " and the first eight characters of the id.
create table tests.arrivals (n integer primary key, label text not null, meta jsonb not null, expected text);
insert into tests.arrivals (n, label, meta, expected)
select n, label, case when name is null then '{}'::jsonb else jsonb_build_object(key, name) end, expected
  from (values
    -- Lengths around the form's limit and past the database's.
    (1, 'a name of 39 characters', 'full_name', 'Juan Carlos de la Cruz Hernandez Moreno', 'Juan Carlos de la Cruz Hernandez Moreno'),
    (2, 'a name of 40 characters', 'full_name', 'Juan Carlos de la Cruz Hernandez Morales', 'Juan Carlos de la Cruz Hernandez Morales'),
    (3, 'a name of 41 characters', 'full_name', 'Juan Carlos de la Cruz Hernandez Martinez', 'Juan Carlos de la Cruz Hernandez'),
    (4, 'a name of 61 characters', 'full_name', 'Juan Carlos de la Cruz Hernandez Morales y Gutierrez de Lopez',
        'Juan Carlos de la Cruz Hernandez Morales'),
    (5, 'a name of 300 characters', 'full_name', repeat('Bartholomew ', 24) || 'Bartholomews', 'Bartholomew Bartholomew Bartholomew'),
    (6, 'a single word of 61 characters', 'full_name', repeat('Abcdefghij', 6) || 'k', null),
    (7, 'a first word of one letter, then one too long to fit', 'full_name', 'A ' || repeat('b', 45), null),
    (8, 'a name of 71 characters, most of them spaces', 'full_name', 'Ada' || repeat(' ', 60) || 'Lovelace', 'Ada Lovelace'),
    (9, 'a name of 61 characters given as "name", as Google sends it', 'name',
        'Juan Carlos de la Cruz Hernandez Morales y Gutierrez de Lopez', 'Juan Carlos de la Cruz Hernandez Morales'),
    -- Accents: precomposed, one code point a letter; decomposed, two.
    (10, 'accented letters, precomposed, 35 characters', 'full_name',
        U&'Josu\00E9 Mar\00EDa N\00FA\00F1ez de la Pe\00F1a Garc\00EDa', U&'Josu\00E9 Mar\00EDa N\00FA\00F1ez de la Pe\00F1a Garc\00EDa'),
    (11, 'the same with combining accents, 41 characters', 'full_name',
        U&'Josue\0301 Mari\0301a Nu\0301n\0303ez de la Pen\0303a Garci\0301a', U&'Josue\0301 Mari\0301a Nu\0301n\0303ez de la Pen\0303a'),
    (12, 'combining accents, 40 characters', 'full_name',
        U&'Jose\0301 Mari\0301a Nu\0301n\0303ez de la Pen\0303a Garci\0301a', U&'Jose\0301 Mari\0301a Nu\0301n\0303ez de la Pen\0303a Garci\0301a'),
    (13, 'two letters under 60 combining marks, one word', 'full_name',
        'Z' || repeat(U&'\0337\031B', 15) || 'a' || repeat(U&'\0335\0336', 15), null),
    -- Emoji: four bytes and two UTF-16 units each, and one character to the length check.
    (14, '40 emoji', 'full_name', repeat(U&'\+01F600', 40), repeat(U&'\+01F600', 40)),
    (15, '41 emoji', 'full_name', repeat(U&'\+01F600', 41), null),
    (16, 'a name and 30 emoji, 43 characters', 'full_name', 'Ada Lovelace ' || repeat(U&'\+01F600', 30), 'Ada Lovelace'),
    (17, 'one emoji', 'full_name', U&'\+01F600', null),
    -- CJK: three bytes each, no spaces between the characters of a name.
    (18, 'a name of three CJK characters', 'full_name', U&'\674E\5C0F\9F8D', U&'\674E\5C0F\9F8D'),
    (19, '40 CJK characters', 'full_name', repeat(U&'\674E\5C0F\9F8D\5973', 10), repeat(U&'\674E\5C0F\9F8D\5973', 10)),
    (20, '41 CJK characters', 'full_name', repeat(U&'\674E\5C0F\9F8D\5973', 10) || U&'\674E', null),
    (21, '16 CJK names, 63 characters', 'full_name', rtrim(repeat(U&'\674E\5C0F\9F8D ', 16)), rtrim(repeat(U&'\674E\5C0F\9F8D ', 10))),
    (22, 'one CJK character', 'full_name', U&'\674E', null),
    -- Short, and nothing that shows.
    (23, 'one letter', 'full_name', 'A', null),
    (24, 'one letter and a zero-width space', 'full_name', U&'A\200B', null),
    (25, 'three zero-width spaces', 'full_name', U&'\200B\200B\200B', null),
    (26, 'two Hangul fillers', 'full_name', U&'\3164\3164', null),
    (27, 'two blank braille cells with spaces between', 'full_name', U&'\2800   \2800', null),
    (28, '61 zero-width spaces', 'full_name', repeat(U&'\200B', 61), null),
    (29, '31 zero-width spaces with spaces between, 61 characters', 'full_name', rtrim(repeat(U&'\200B ', 31)), null),
    (30, 'no name at all', 'full_name', null, null)
  ) v(n, label, key, name, expected);

-- The names are as long as their labels say, as the length check counts -----------------------------
select results_eq(
  $$ select n, char_length(btrim(coalesce(meta ->> 'full_name', meta ->> 'name')))
       from tests.arrivals where n in (1, 2, 3, 4, 5, 6, 8, 10, 11, 12, 13, 14, 15, 16, 19, 20, 21, 28, 29) order by n $$,
  $$ values (1, 39), (2, 40), (3, 41), (4, 61), (5, 300), (6, 61), (8, 71), (10, 35), (11, 41), (12, 40), (13, 62),
            (14, 40), (15, 41), (16, 43), (19, 40), (20, 41), (21, 63), (28, 61), (29, 61) $$,
  'the names are as long as their labels say, in code points'
);
select results_eq(
  $$ select n, octet_length(meta ->> 'full_name') from tests.arrivals where n in (14, 19) order by n $$,
  $$ values (14, 160), (19, 120) $$,
  'and longer in bytes: 40 emoji are 160, 40 CJK characters 120'
);

-- Every account is made --------------------------------------------------------------------------------
select lives_ok(format('select tests.arrive(%L, %L)', tests.id(n), meta), 'an account arriving with ' || label || ' is made')
  from tests.arrivals order by n;
select is(
  (select count(*) from public.profiles where id in (select tests.id(n) from tests.arrivals)),
  (select count(*) from tests.arrivals),
  'each has a profile'
);
select is(
  (select count(*) from public.roles where role = 'player' and user_id in (select tests.id(n) from tests.arrivals)),
  (select count(*) from tests.arrivals),
  'and is a player'
);

-- With a name that fits, kept, cut, or made up ----------------------------------------------------------
select is(
  p.display_name,
  coalesce(a.expected, 'Player ' || left(p.id::text, 8)),
  a.label || case
    when a.expected is null then ': the made-up name'
    when a.expected = coalesce(a.meta ->> 'full_name', a.meta ->> 'name') then ': kept as it came'
    else ': cut to the words that fit'
  end
)
  from tests.arrivals a
  join public.profiles p on p.id = tests.id(a.n)
 order by a.n;

select is(
  (select array_agg(a.n order by a.n) from tests.arrivals a join public.profiles p on p.id = tests.id(a.n)
    where not (char_length(p.display_name) <= 40 and tests.shown(p.display_name) >= 2
               and char_length(btrim(p.display_name)) between 1 and 60 and public.has_visible_text(p.display_name))),
  null,
  'every name made here is one the profile form takes: at most 40 characters, at least two that show'
);
select is(
  (select array_agg(a.n order by a.n) from tests.arrivals a join public.profiles p on p.id = tests.id(a.n)
    where p.confirmed_at is not null),
  null,
  'and none is confirmed, so the app sends each player to the profile screen first'
);

-- The player changes it on their first visit, as with any name a sign-in brings -------------------------
-- Tapping Save with a cut name as it stands keeps it, and the profile is the player's own from then on.
select lives_ok(format('select tests.save_as(%L, %L)', tests.id(4), 'Juan Carlos de la Cruz Hernandez Morales'),
  'the player whose 61 characters were cut can save the cut name as it stands');
select lives_ok(format('select tests.save_as(%L, %L)', tests.id(16), 'Ada Lovelace'),
  'so can the one whose emoji did not fit');
select results_eq(
  $$ select n, p.display_name, p.confirmed_at is not null from tests.arrivals a join public.profiles p on p.id = tests.id(a.n)
      where a.n in (4, 16) order by n $$,
  $$ values (4, 'Juan Carlos de la Cruz Hernandez Morales', true), (16, 'Ada Lovelace', true) $$,
  'and those profiles are now confirmed under it'
);
-- Everyone else chooses a name of their own.
select lives_ok(format('select tests.save_as(%L, %L)', tests.id(n), 'Rosa Thirtynine ' || n), label || ': the player can choose another name')
  from tests.arrivals where n not in (4, 16) order by n;
select is(
  (select array_agg(a.n order by a.n) from tests.arrivals a join public.profiles p on p.id = tests.id(a.n)
    where a.n not in (4, 16) and (p.display_name <> 'Rosa Thirtynine ' || a.n or p.confirmed_at is null)),
  null,
  'and each of them now goes by the name they chose'
);

-- Only a new profile is made to fit ----------------------------------------------------------------------
-- A name saved later is the player's, inside the length check, which is the form's 2 to 40:
-- a longer one is refused, not cut.
select throws_ok(format('select tests.save_as(%L, %L)', tests.id(1), 'Juan Carlos de la Cruz Hernandez Morales y Gutierrez'),
  '23514', null, 'a later save of 52 characters is refused, as the form refuses it');
select lives_ok(format('select tests.save_as(%L, %L)', tests.id(1), 'Juana Maria de la Cruz Hernandez Moreno'),
  'and one of 39 goes through');
select is((select display_name from public.profiles where id = tests.id(1)), 'Juana Maria de la Cruz Hernandez Moreno',
  'kept as it was typed');

-- Who can call it ----------------------------------------------------------------------------------------
select ok(
  not has_function_privilege('anon', 'public.profiles_new_name_fits()', 'execute')
  and not has_function_privilege('authenticated', 'public.profiles_new_name_fits()', 'execute'),
  'the trigger function cannot be called through the API'
);
select is(
  (select array_agg(tgname::text order by tgname) from pg_trigger
    where tgrelid = 'public.profiles'::regclass and tgname like 'profiles_new_name_%'),
  array['profiles_new_name_fits', 'profiles_new_name_shows_something'],
  'it sits beside profiles_new_name_shows_something() and runs first, as triggers of one kind run in the order of their names'
);

select * from finish();
rollback;
