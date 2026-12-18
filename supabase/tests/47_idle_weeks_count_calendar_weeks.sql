-- Idle rating periods count local calendar dates in America/New_York.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

select is(public.rules_idle_periods(null, '2026-12-03 19:00:00-05'::timestamptz), 0, 'no previous game has no idle weeks');
select is(public.rules_idle_periods('2027-03-04 19:00:00-05', '2027-03-18 19:00:00-04'), 1, 'spring clock change: two weeks');
select is(public.rules_idle_periods('2027-03-04 19:00:00-05', '2027-03-25 19:00:00-04'), 2, 'spring clock change: three weeks');
select is(public.rules_idle_periods('2027-11-04 19:00:00-04', '2027-11-18 19:00:00-05'), 1, 'fall clock change: two weeks');
select is(public.rules_idle_periods('2027-11-04 19:00:00-04', '2027-11-25 19:00:00-05'), 2, 'fall clock change: three weeks');
select is(public.rules_idle_periods('2026-12-03 19:00:00-05', '2026-12-17 18:30:00-05'), 1, 'night starts half an hour earlier');
select is(public.rules_idle_periods('2026-12-03 19:00:00-05', '2026-12-05 19:00:00-05'), 0, 'two games in one week');
select is(public.rules_idle_periods('2026-12-03 19:00:00-05', '2026-12-10 19:00:00-05'), 0, 'exactly one week');
select is(public.rules_idle_periods('2026-12-03 19:00:00-05', '2026-12-17 19:00:00-05'), 1, 'exactly two weeks');
select is(public.rules_idle_periods('2026-12-03 19:00:00-05', '2026-12-24 19:00:00-05'), 2, 'exactly three weeks');

select * from finish();
rollback;
