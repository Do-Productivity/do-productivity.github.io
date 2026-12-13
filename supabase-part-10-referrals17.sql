-- Do. — referrals at the centre (Part 10), for version 1.7.
-- Paste all of this into Supabase → SQL Editor → Run. Safe to run again.
-- Needs Part 6 (referrals) first. Changes nothing in Part 6's tables except
-- two new columns; the functions below replace Part 6's referral_mine and
-- referral_use with versions that do everything they did, and a little more.
--
-- What 1.7 adds:
--   · referral_mine also says how many friends joined with your code
--     (entered it in Do.), how many of them this week, and a list of when
--     each one joined and how far they got. Dates and a status only: no
--     name, no token, nothing that tells one friend from another.
--   · a push address kept with a referral code (referral_push), so the
--     referrer's iPhone can be told "A friend just joined with your code"
--     and "Your free month is ready". Only Do.'s own server function
--     referral-push sends them, through Apple.
--
-- What is kept, in addition to Part 6 (the privacy policy says the same):
--   referral_push   sha256 of the referrer's key (as in referrers), an
--                   iPhone's push address, whether it is a test build's
--   referred.told_join, referral_conversions.told_ready
--                   whether the referrer has been told, so it is once only
-- A push address says nothing about who a person is. Stopping referrals
-- (referral_forget) deletes the code, and its push addresses with it.

alter table public.referred             add column if not exists told_join  boolean not null default false;
alter table public.referral_conversions add column if not exists told_ready boolean not null default false;

create table if not exists public.referral_push (
  key_hash text        not null references public.referrers(key_hash) on delete cascade,
  token    text        not null,
  sandbox  boolean     not null default false,
  added_at timestamptz not null default now(),
  primary key (key_hash, token)
);
alter table public.referral_push enable row level security;
-- no policies: only the functions below reach it

-- When the due pass last ran, so calls close together do the work once.
create table if not exists public.referral_push_runs (
  id     boolean primary key default true check (id),
  ran_at timestamptz not null default 'epoch'
);
insert into public.referral_push_runs (id) values (true) on conflict (id) do nothing;
alter table public.referral_push_runs enable row level security;

-- ═══ referral_mine, 1.7 ═════════════════════════════════════════════
-- Everything Part 6's referral_mine did, word for word, and three more
-- answers: joined (friends who entered the code in Do.), joined_week (of
-- them, in the last 7 days) and friends, newest first, each
--   at  when they joined (ms)
--   s   free     on the free plan (or their payment was refunded)
--       waiting  subscribed; the referrer's month comes on "on" (ms)
--       earned   subscribed; the month is earned, its App Store code on its way
--       ready    subscribed; the month's App Store code is ready
--   r   the reward's number for earned and ready, so the app can show a
--       month as redeemed once its Redeem button was tapped on the device
create or replace function public.referral_mine(k text, p text default 'monthly')
returns json language plpgsql security definer set search_path = public as $$
declare
  me public.referrers%rowtype;
  abc constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  c text;
  tries integer := 0;
  plan text := case when p = 'yearly' then 'yearly' else 'monthly' end;
  n integer;
  r record;
begin
  if k is null or k !~ '^[0-9a-f]{64}$' then
    return json_build_object('ok', false, 'reason', 'bad');
  end if;
  select * into me from public.referrers where key_hash = k;
  if not found then
    -- a brake, as for founding seats: codes are made at most 600 an hour
    if (select count(*) from public.referrers where created_at > now() - interval '1 hour') >= 600 then
      return json_build_object('ok', false, 'reason', 'busy');
    end if;
    loop
      select string_agg(substr(abc, 1 + floor(random() * 32)::int, 1), '')
        into c from generate_series(1, 8);
      exit when not exists (select 1 from public.referrers where code = c)
            and not exists (select 1 from public.founders where invite = c);
      tries := tries + 1;
      if tries > 20 then return json_build_object('ok', false, 'reason', 'busy'); end if;
    end loop;
    insert into public.referrers (key_hash, code) values (k, c) returning * into me;
  elsif me.seen_on < current_date then
    update public.referrers set seen_on = current_date where key_hash = k;
  end if;

  -- friends whose first payment is 14 days old and was not refunded
  for r in
    select * from public.referral_conversions
     where code = me.code and not counted and not refunded
       and paid_at <= now() - interval '14 days'
     for update
  loop
    update public.referral_conversions set counted = true where original_tx = r.original_tx;
    insert into public.referral_rewards (holder, who, kind, reason, plan, test_only)
    values (k, 'referrer', 'month', r.original_tx, plan, r.sandbox)
    on conflict (holder, reason) do nothing;
  end loop;

  -- every 10 counted friends, a free year (TestFlight friends count only
  -- towards TestFlight years)
  select count(*) into n from public.referral_conversions
   where code = me.code and counted and not refunded and not sandbox;
  for i in 1 .. (n / 10) loop
    insert into public.referral_rewards (holder, who, kind, reason, plan)
    values (k, 'referrer', 'year', 'ten:' || i, 'yearly')
    on conflict (holder, reason) do nothing;
  end loop;

  for r in select id from public.referral_rewards where holder = k and apple_code is null and not test_only loop
    perform public.referral_fill(r.id);
  end loop;

  return json_build_object(
    'ok', true,
    'code', me.code,
    'counted', (select count(*) from public.referral_conversions
                 where code = me.code and counted and not refunded),
    'waiting', coalesce((select json_agg(extract(epoch from paid_at + interval '14 days')::bigint * 1000 order by paid_at)
                  from public.referral_conversions
                 where code = me.code and not counted and not refunded), '[]'::json),
    'rewards', coalesce((select json_agg(json_build_object('id', id, 'kind', kind, 'code', apple_code, 'test', test_only) order by id)
                  from public.referral_rewards where holder = k), '[]'::json),
    'redeem', (select redeem_url from public.member_settings where id),
    'joined', (select count(*) from public.referred where code = me.code),
    'joined_week', (select count(*) from public.referred
                     where code = me.code and created_at > now() - interval '7 days'),
    'friends', coalesce((select json_agg(json_build_object('at', f.at, 's', f.s, 'on', f.on_ms, 'r', f.rid) order by f.at desc)
      from (
        select extract(epoch from rf.created_at)::bigint * 1000 as at,
               case when cv.original_tx is null or cv.refunded then 'free'
                    when not cv.counted then 'waiting'
                    when rw.apple_code is not null then 'ready'
                    else 'earned' end as s,
               case when cv.original_tx is not null and not cv.counted and not cv.refunded
                    then extract(epoch from cv.paid_at + interval '14 days')::bigint * 1000 end as on_ms,
               case when cv.counted and not cv.refunded then rw.id end as rid
          from public.referred rf
          left join public.referral_conversions cv on cv.token_hash = rf.token_hash
          left join public.referral_rewards rw on rw.holder = k and rw.reason = cv.original_tx
         where rf.code = me.code
         order by rf.created_at desc
         limit 100
      ) f), '[]'::json)
  );
end;
$$;

-- ═══ referral_use, 1.7 ══════════════════════════════════════════════
-- As in Part 6. One change: a friend who switches to another code before
-- subscribing is news for the new code's owner, so "told" starts again.
create or replace function public.referral_use(c text, t text, k text default null)
returns json language plpgsql security definer set search_path = public as $$
declare
  owner text;
  prev text;
begin
  if c is null or c !~ '^[A-Z2-9]{8}$' or t is null or t !~ '^[0-9a-f]{64}$' then
    return json_build_object('ok', false, 'reason', 'bad');
  end if;
  select key_hash into owner from public.referrers where code = c;
  if owner is null then return json_build_object('ok', false, 'reason', 'unknown'); end if;
  if k is not null and owner = k then return json_build_object('ok', false, 'reason', 'own'); end if;
  if exists (select 1 from public.referral_conversions where token_hash = t) then
    return json_build_object('ok', false, 'reason', 'done');
  end if;
  select code into prev from public.referred where token_hash = t;
  if prev is null then
    insert into public.referred (token_hash, code) values (t, c);
  elsif prev <> c then
    -- not yet subscribed: the latest code entered is the one that counts
    update public.referred set code = c, created_at = now(), told_join = false where token_hash = t;
  end if;
  return json_build_object('ok', true);
end;
$$;

-- ═══ Push addresses ═════════════════════════════════════════════════
-- The referrer's iPhone gives its push address, or takes it back (keep =
-- false). k is the same sha256 referral_mine is asked with: holding the
-- key behind a code is the proof.
create or replace function public.referral_push_set(k text, token text, sandbox boolean default false, keep boolean default true)
returns json language plpgsql security definer set search_path = public as $$
begin
  if k is null or k !~ '^[0-9a-f]{64}$' or token is null or token !~ '^[0-9a-f]{64,200}$' then
    return json_build_object('ok', false, 'reason', 'bad');
  end if;
  if not coalesce(keep, true) then
    delete from public.referral_push rp where rp.key_hash = k and rp.token = referral_push_set.token;
    return json_build_object('ok', true);
  end if;
  if not exists (select 1 from public.referrers where key_hash = k) then
    return json_build_object('ok', false, 'reason', 'unknown');
  end if;
  insert into public.referral_push as rp (key_hash, token, sandbox)
    values (k, referral_push_set.token, coalesce(referral_push_set.sandbox, false))
    on conflict on constraint referral_push_pkey do update set sandbox = excluded.sandbox, added_at = now();
  -- one person's iPhones and iPads: ten is plenty
  delete from public.referral_push d where d.key_hash = k and d.token in (
    select x.token from public.referral_push x where x.key_hash = k order by x.added_at desc offset 10);
  return json_build_object('ok', true);
end;
$$;

-- A friend has just entered a code (t is their token's sha256, as given to
-- referral_use). Once per friend and code: who to tell, and how many have
-- joined with that code now. For the referral-push function only.
-- A brake: at most 10 of these a day for one code, so nobody can make
-- someone else's phone ring by entering their code over and over.
create or replace function public.referral_push_join(t text)
returns json language plpgsql security definer set search_path = public as $$
declare
  c text;
  owner text;
  n integer;
begin
  if t is null or t !~ '^[0-9a-f]{64}$' then return json_build_object('ok', false); end if;
  update public.referred set told_join = true
   where token_hash = t and not told_join and created_at > now() - interval '1 day'
   returning code into c;
  if c is null then return json_build_object('ok', true, 'targets', '[]'::json); end if;
  select key_hash into owner from public.referrers where code = c;
  if owner is null then return json_build_object('ok', true, 'targets', '[]'::json); end if;
  if (select count(*) from public.referred
       where code = c and told_join and created_at > now() - interval '1 day') > 10 then
    return json_build_object('ok', true, 'targets', '[]'::json);
  end if;
  select count(*) into n from public.referred where code = c;
  return json_build_object('ok', true, 'joined', n,
    'targets', coalesce((select json_agg(json_build_object('token', p.token, 'sandbox', p.sandbox))
                           from public.referral_push p where p.key_hash = owner), '[]'::json));
end;
$$;

-- The pass that finds what nobody has been told yet, for the referral-push
-- function only: friends who joined in the last day without a push (an app
-- older than 1.7 does not ask for one), and referrers whose free month has
-- become ready (a friend's payment 14 days old and not refunded). Each is
-- marked told as it is found, so it is told once. Runs at most every 10
-- minutes, however often it is asked.
create or replace function public.referral_push_due()
returns json language plpgsql security definer set search_path = public as $$
declare
  last timestamptz;
  out_rows json := '[]'::json;
  r record;
  items jsonb := '[]'::jsonb;
begin
  select ran_at into last from public.referral_push_runs where id for update;
  if last > now() - interval '10 minutes' then return json_build_object('ok', true, 'items', '[]'::json); end if;
  update public.referral_push_runs set ran_at = now() where id;

  for r in
    update public.referred rf set told_join = true
     where rf.token_hash in (select x.token_hash from public.referred x
                              where not x.told_join and x.created_at > now() - interval '1 day'
                              order by x.created_at limit 200)
    returning rf.code
  loop
    items := items || jsonb_build_object('kind', 'joined', 'code', r.code);
  end loop;

  for r in
    update public.referral_conversions cv set told_ready = true
     where cv.original_tx in (select x.original_tx from public.referral_conversions x
                               where not x.told_ready and not x.refunded and not x.sandbox
                                 and x.paid_at <= now() - interval '14 days'
                               order by x.paid_at limit 200)
    returning cv.code
  loop
    items := items || jsonb_build_object('kind', 'ready', 'code', r.code);
  end loop;

  -- each item with the code's push addresses, and for "joined" the count now
  select coalesce(json_agg(json_build_object(
           'kind', i->>'kind',
           'joined', (select count(*) from public.referred q where q.code = i->>'code'),
           'targets', coalesce((select json_agg(json_build_object('token', p.token, 'sandbox', p.sandbox))
                                  from public.referrers f join public.referral_push p on p.key_hash = f.key_hash
                                 where f.code = i->>'code'), '[]'::json))), '[]'::json)
    into out_rows
    from jsonb_array_elements(items) i;
  return json_build_object('ok', true, 'items', out_rows);
end;
$$;

-- Apple says an address is dead: it goes. For the referral-push function only.
create or replace function public.referral_push_forget(token text)
returns void language sql security definer set search_path = public as $$
  delete from public.referral_push where referral_push.token = referral_push_forget.token;
$$;

revoke all on function public.referral_mine(text, text) from public;
revoke all on function public.referral_use(text, text, text) from public;
revoke all on function public.referral_push_set(text, text, boolean, boolean) from public;
revoke all on function public.referral_push_join(text) from public;
revoke all on function public.referral_push_due() from public;
revoke all on function public.referral_push_forget(text) from public;
grant execute on function public.referral_mine(text, text) to anon, authenticated;
grant execute on function public.referral_use(text, text, text) to anon, authenticated;
grant execute on function public.referral_push_set(text, text, boolean, boolean) to anon, authenticated;
grant execute on function public.referral_push_join(text) to service_role;
grant execute on function public.referral_push_due() to service_role;
grant execute on function public.referral_push_forget(text) to service_role;
-- Supabase grants every new function to anon and authenticated by default,
-- separately from "public", so those grants are taken back by name.
revoke execute on function public.referral_push_join(text) from anon, authenticated;
revoke execute on function public.referral_push_due() from anon, authenticated;
revoke execute on function public.referral_push_forget(text) from anon, authenticated;

-- ═══ Optional: the due pass on a clock ══════════════════════════════
-- "Your free month is ready" goes out when the due pass runs. The
-- referral-push function runs it each time a friend joins anywhere; to be
-- told on time on quiet days too, ask Supabase to call it every 30 minutes
-- (Database → Extensions: switch on pg_cron and pg_net, then run this with
-- the project's URL and its service role key put in):
--
--   select cron.schedule('referral-push-due', '*/30 * * * *', $$
--     select net.http_post(
--       url := 'https://<project>.supabase.co/functions/v1/referral-push',
--       headers := jsonb_build_object('Content-Type', 'application/json',
--                                     'Authorization', 'Bearer <service role key>'),
--       body := '{"due": true}'::jsonb);
--   $$);
