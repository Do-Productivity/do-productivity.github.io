-- Part 9 (1.7): counting, for the owner. No third party.
--
-- Run once in the Supabase SQL editor, after Part 6 (referrals) and Part 8
-- (sales_log): the owner's numbers read both. Safe to run again.
--
-- The iPhone app counts a few steps between opening Do. and paying (see
-- src/app/counts.js) and sends them here in small batches:
--
--   usage_add      the app adds a batch. It can only add: it cannot read,
--                  change or delete anything, here or anywhere else
--   owner_numbers  the owner-numbers function asks for the totals; the
--                  server only, never the app
--
-- What a row holds, and nothing else:
--   install   a random number made on the phone (32 hex characters). It is
--             not linked to sync, to a shared list, to a purchase or to Apple
--   event     one of the fixed words below
--   n, m      small numbers whose meaning belongs to the event
--   at        when it happened, by the phone's clock (kept within a week)
--   got       when it arrived
--   version   the app's version, e.g. "1.7 (11)"
--   lang      the app's language, e.g. "fr"
--   country   the country part of the phone's language setting, e.g. "US"
--             from "en-US": a setting, not a location
-- Never a word the person wrote: no task, list, note or calendar text, no
-- name, no email address, no location, no IP address.
--
-- The events, and what n and m mean:
--   app_opened          once a day per phone. n: days since this phone's
--                       first count (0 = the first day). m: 1 if that first
--                       count was on a fresh install, 0 if Do. was already
--                       there (somebody who updated from 1.6 or before)
--   tour_step           a page of the first-run tour reached. n: its number
--                       (1 = the first page). m: which page (the list is in
--                       counts.js and owner-numbers: 1 hello ... 16 calendar,
--                       17 widget, 18 three things)
--   tour_finished       the tour closed on its last page. n: how many pages
--                       it had. m: 1 if Skip was used on the way
--   tour_skipped        the tour closed before its last page. n: the page it
--                       was on. m: how many pages it had
--   first_task_added    the first task this phone added. n: days since its
--                       first count
--   task_added          how many tasks were added on one day (n), sent the
--                       next day the app is opened. One row a day, never one
--                       per task
--   list_created        a list made by the person
--   plans_seen          the plans screen opened. n: from where (1 a locked
--                       list, 2 the scheduled-task limit, 3 Menu ›
--                       Membership, 4 sharing a list, 5 refer a friend,
--                       6 a 6th to-do in Personal on the free plan (1.9),
--                       7 the "3 of 5 free to-dos used" line (1.9),
--                       0 elsewhere)
--   subscribed          a purchase on the plans screen, once per plan per
--                       phone. n: 1 monthly, 2 yearly, 3 team monthly,
--                       4 team yearly
--   referral_sent       Share my code tapped. n: 1 in the Menu, 2 on Today
--   referral_code_used  a friend's code entered and accepted
--   your_day_on         Your day's switches, when they change. n: 0 both
--                       off, 1 morning only, 2 evening only, 3 both
--   calendar_connected  the iPhone's calendars were allowed, once
--   shared_list_created a list shared with people
--   widget_step_done    Next tapped on the widget page. n: 1 in the tour,
--                       2 in What is new
--   film_played         the tutorial film started playing (1.7; 1 minute since tour2), once each
--                       time it is opened. n: from where (1 the tour's first
--                       page, 2 Menu › How to use Do.)
--   film_finished       the film played to its end. n: as for film_played
--
-- Keeping: raw rows are needed for about a year of day-7 return and the
-- funnel. Older rows can go; run this now and then (or schedule it with
-- pg_cron, if it is switched on in Database → Extensions):
--   delete from public.usage_events where got < now() - interval '400 days';
--   select cron.schedule('usage-keep-400-days', '30 3 * * *',
--     $$delete from public.usage_events where got < now() - interval '400 days'$$);

create table if not exists public.usage_events (
  id       bigint generated always as identity primary key,
  install  text        not null,
  event    text        not null,
  n        int         not null default 0,
  m        int         not null default 0,
  at       timestamptz not null,
  got      timestamptz not null default now(),
  version  text        not null default '',
  lang     text        not null default '',
  country  text        not null default ''
);
alter table public.usage_events enable row level security;
-- no policies: nobody reads or writes the table directly, only the functions below
revoke all on table public.usage_events from anon, authenticated;

create index if not exists usage_events_event_at on public.usage_events (event, at);
create index if not exists usage_events_install_event on public.usage_events (install, event, n);
create index if not exists usage_events_got on public.usage_events (got);

-- The app adds a batch:
--   { "i": install, "v": version, "l": lang, "c": country,
--     "e": [ [event, n, m, at in ms], ... ] }
-- Anything that does not fit is dropped quietly, row by row; the app does not
-- retry, so there is nothing to tell it.
create or replace function public.usage_add(batch jsonb)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  allowed constant text[] := array['app_opened', 'tour_step', 'tour_finished', 'tour_skipped',
    'first_task_added', 'task_added', 'list_created', 'plans_seen', 'subscribed',
    'referral_sent', 'referral_code_used', 'your_day_on', 'calendar_connected',
    'shared_list_created', 'widget_step_done', 'film_played', 'film_finished'];
  ins  text;
  ver  text;
  lng  text;
  ctry text;
  evs  jsonb;
  e    jsonb;
  num  int;
  num2 int;
  t    timestamptz;
  added int := 0;
begin
  if batch is null or jsonb_typeof(batch) <> 'object' then return json_build_object('ok', false); end if;
  ins := batch->>'i';
  evs := batch->'e';
  if ins is null or ins !~ '^[0-9a-f]{32}$' then return json_build_object('ok', false); end if;
  if evs is null or jsonb_typeof(evs) <> 'array' then return json_build_object('ok', false); end if;
  -- a phone sends a few at a time; a big batch is not from Do.
  if jsonb_array_length(evs) > 50 then return json_build_object('ok', false, 'reason', 'big'); end if;
  if jsonb_array_length(evs) = 0 then return json_build_object('ok', true, 'added', 0); end if;

  -- rate: at most 300 counts an hour from one phone, and 6000 a minute from everyone
  if (select count(*) from public.usage_events where install = ins and got > now() - interval '1 hour') >= 300 then
    return json_build_object('ok', false, 'reason', 'slow');
  end if;
  if (select count(*) from public.usage_events where got > now() - interval '1 minute') >= 6000 then
    return json_build_object('ok', false, 'reason', 'busy');
  end if;

  ver  := coalesce(batch->>'v', '');
  lng  := coalesce(batch->>'l', '');
  ctry := coalesce(batch->>'c', '');
  if ver !~ '^[0-9A-Za-z .()-]{0,24}$' then ver := ''; end if;
  if lng !~ '^([a-z]{2,3}(-[A-Za-z0-9]{2,8})?)?$' then lng := ''; end if;
  if ctry !~ '^([A-Z]{2})?$' then ctry := ''; end if;

  for e in select value from jsonb_array_elements(evs) loop
    if jsonb_typeof(e) <> 'array' or jsonb_typeof(e->0) <> 'string' then continue; end if;
    if not ((e->>0) = any (allowed)) then continue; end if;
    num  := case when jsonb_typeof(e->1) = 'number' then greatest(-1000000, least(1000000, round((e->>1)::numeric)))::int else 0 end;
    num2 := case when jsonb_typeof(e->2) = 'number' then greatest(-1000000, least(1000000, round((e->>2)::numeric)))::int else 0 end;
    t := now();
    if jsonb_typeof(e->3) = 'number' and (e->>3)::numeric between 0 and 32503680000000 then
      t := to_timestamp((e->>3)::numeric / 1000.0);
      -- the phone's clock is believed for a week back and an hour ahead
      if t < now() - interval '8 days' or t > now() + interval '1 hour' then t := now(); end if;
    end if;
    insert into public.usage_events (install, event, n, m, at, version, lang, country)
    values (ins, e->>0, num, num2, t, ver, lng, ctry);
    added := added + 1;
  end loop;
  return json_build_object('ok', true, 'added', added);
end;
$$;

-- The owner's numbers for the last `days` days (1 to 400), already added up.
-- No install id leaves this function: only counts.
--   new phones   a fresh install's first day (app_opened with n = 0, m = 1)
--   day 1        of the new phones at least two days old, those opened the
--                next day (app_opened n = 1)
--   day 7        of the new phones at least eight days old, those opened
--                seven or more days later (app_opened n >= 7)
--   funnel       of the new phones, how many did each step (at any time)
--   tour         of the new phones, how many reached each page number, and
--                which page that number most often was
create or replace function public.owner_numbers(days int default 30)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  d     int := greatest(1, least(coalesce(days, 30), 400));
  since timestamptz := date_trunc('day', now()) - make_interval(days => greatest(1, least(coalesce(days, 30), 400)) - 1);
  out   json;
begin
  with cohort as (
    select install, min(at) as first_at
      from public.usage_events
     where event = 'app_opened' and n = 0 and m = 1 and at >= since
     group by install
  ), per as (
    select c.install, c.first_at,
           bool_or(u.event = 'tour_finished')               as tour_done,
           bool_or(u.event = 'first_task_added')            as first_task,
           bool_or(u.event = 'app_opened' and u.n = 1)      as day1,
           bool_or(u.event = 'app_opened' and u.n >= 7)     as day7,
           bool_or(u.event = 'plans_seen')                  as plans,
           bool_or(u.event = 'subscribed')                  as paid,
           coalesce(max(u.n) filter (where u.event = 'tour_step'), 0) as tour_max
      from cohort c join public.usage_events u on u.install = c.install
     group by c.install, c.first_at
  ), tour_pages as (
    select u.n as step, mode() within group (order by u.m) as page
      from public.usage_events u join cohort c on c.install = u.install
     where u.event = 'tour_step' and u.n between 1 and 40
     group by u.n
  )
  select json_build_object(
    'days', d,
    'from', to_char(since, 'YYYY-MM-DD'),
    'to', to_char(now(), 'YYYY-MM-DD'),
    'new_phones', (select count(*) from per),
    'new_per_day', coalesce((
        select json_agg(json_build_object('d', day, 'n', cnt) order by day)
          from (select to_char(first_at, 'YYYY-MM-DD') as day, count(*) as cnt from per group by 1) x), '[]'::json),
    'active', (select count(distinct install) from public.usage_events where event = 'app_opened' and at >= since),
    'day1', json_build_object(
        'of',   (select count(*) from per where first_at < now() - interval '2 days'),
        'back', (select count(*) from per where first_at < now() - interval '2 days' and day1)),
    'day7', json_build_object(
        'of',   (select count(*) from per where first_at < now() - interval '8 days'),
        'back', (select count(*) from per where first_at < now() - interval '8 days' and day7)),
    'funnel', json_build_object(
        'opened',        (select count(*) from per),
        'tour_finished', (select count(*) from per where tour_done),
        'first_task',    (select count(*) from per where first_task),
        'day1',          (select count(*) from per where day1),
        'day7',          (select count(*) from per where day7),
        'plans_seen',    (select count(*) from per where plans),
        'subscribed',    (select count(*) from per where paid)),
    'tour', coalesce((
        select json_agg(json_build_object('step', s.step, 'page', s.page,
                                          'reached', (select count(*) from per where tour_max >= s.step)) order by s.step)
          from tour_pages s), '[]'::json),
    'plans_from', coalesce((
        select json_agg(json_build_object('from', n, 'count', cnt) order by n)
          from (select n, count(*) as cnt from public.usage_events where event = 'plans_seen' and at >= since group by n) x), '[]'::json),
    'referrals', json_build_object(
        'sent',       (select count(*) from public.usage_events where event = 'referral_sent' and at >= since),
        'senders',    (select count(distinct install) from public.usage_events where event = 'referral_sent' and at >= since),
        'used',       (select count(*) from public.referred where created_at >= since),
        'subscribed', (select count(*) from public.referral_conversions where not sandbox and created_at >= since)),
    'sales_by_kind', coalesce((
        select json_agg(json_build_object('kind', kind, 'currency', currency, 'count', cnt, 'total', total) order by kind, currency)
          from (select kind, coalesce(currency, '') as currency, count(*) as cnt, coalesce(sum(price), 0) as total
                  from public.sales_log where not test and at >= since group by kind, coalesce(currency, '')) x), '[]'::json),
    'sales', coalesce((
        select json_agg(json_build_object('at', at, 'kind', kind, 'plan', plan, 'country', country,
                                          'price', price, 'currency', currency, 'offer_code', offer_code) order by at desc)
          from (select * from public.sales_log where not test and at >= since order by at desc limit 50) x), '[]'::json)
  ) into out;
  return out;
end;
$$;

revoke all on function public.usage_add(jsonb) from public;
revoke all on function public.owner_numbers(int) from public;
-- Supabase grants new functions to anon and authenticated separately from
-- "public", so the owner's numbers are taken back from them by name.
revoke execute on function public.owner_numbers(int) from anon, authenticated;
grant execute on function public.usage_add(jsonb) to anon, authenticated;
grant execute on function public.owner_numbers(int) to service_role;
