-- Do. — referrals, version 1.9 (Part 11 of supabase-setup.sql).
-- Paste all of this into Supabase → SQL Editor → Run. Safe to run again.
-- Needs Parts 5, 6 and 10 first.

-- ═══ PART 11 · a friend's first month is free ═══════════════════════
-- Until 1.9 a friend who entered a code paid first, and their free month
-- came afterwards as an Apple code to redeem. From 1.9 a friend who has
-- never subscribed starts WITH the free month: the app takes one Apple
-- offer code for new subscribers (1 month free, then the plan's price),
-- and Apple's redeem page opens with it filled in. Nothing is paid today.
-- (Ahmed, 20 Dec 2026: "if anyone signup using a referral code they are
-- able to choose the free month as their 1st month".)
--
-- The referrer is counted on the friend's first PAYMENT, after the free
-- month, 14 days on, as before: a free month alone earns nothing.
--
-- Older apps, and anyone who subscribed before (Apple gives new-subscriber
-- offers only to people who never had Do.), keep the flow they had: pay,
-- then redeem the free month.
--
-- Kept, in addition to Part 6: which plan's code a friend's token was
-- given (referral_starts), and on a conversion whether it began free and
-- when its first payment came. Still no name, email or device identifier.

-- Two more kinds of Apple code: Do. Monthly / Do. Yearly, 1 month free,
-- for new subscribers.
alter table public.referral_codes drop constraint if exists referral_codes_kind_check;
alter table public.referral_codes add constraint referral_codes_kind_check
  check (kind in ('month_monthly', 'month_yearly', 'year_yearly', 'first_monthly', 'first_yearly'));

create table if not exists public.referral_starts (
  token_hash text not null,                       -- referred.token_hash
  plan       text not null check (plan in ('monthly', 'yearly')),
  apple_code text not null unique,
  created_at timestamptz not null default now(),
  primary key (token_hash, plan)
);
alter table public.referral_starts enable row level security;

alter table public.referral_conversions add column if not exists free_start    boolean not null default false;
alter table public.referral_conversions add column if not exists first_paid_at timestamptz;

-- A friend taps "Start my free month". t is the sha256 of their device's
-- token, p the plan. One code per token and plan, the same one if asked
-- again; none once they have subscribed.
create or replace function public.referral_start(t text, p text default 'monthly')
returns json language plpgsql security definer set search_path = public as $$
declare
  want text := case when p = 'yearly' then 'yearly' else 'monthly' end;
  got text;
begin
  if t is null or t !~ '^[0-9a-f]{64}$' then return json_build_object('ok', false, 'reason', 'bad'); end if;
  if not exists (select 1 from public.referred where token_hash = t) then
    return json_build_object('ok', false, 'reason', 'not_referred');
  end if;
  if exists (select 1 from public.referral_conversions where token_hash = t) then
    return json_build_object('ok', false, 'reason', 'done');
  end if;
  select apple_code into got from public.referral_starts where token_hash = t and plan = want;
  if got is null then
    -- a brake, as for codes and seats: at most 120 free starts an hour
    if (select count(*) from public.referral_starts where created_at > now() - interval '1 hour') >= 120 then
      return json_build_object('ok', false, 'reason', 'busy');
    end if;
    select code into got from public.referral_codes
     where kind = 'first_' || want and not taken
     order by code limit 1 for update skip locked;
    if got is null then return json_build_object('ok', false, 'reason', 'none_left'); end if;
    update public.referral_codes set taken = true where code = got;
    insert into public.referral_starts (token_hash, plan, apple_code) values (t, want, got);
  end if;
  return json_build_object('ok', true, 'code', got, 'redeem', (select redeem_url from public.member_settings where id));
end;
$$;

-- The friend's side (Part 6), plus "free": for which plans a free first
-- month can be started now (a code kept for them, or one in the pool),
-- and "started": they began with one.
create or replace function public.referral_friend(t text)
returns json language plpgsql security definer set search_path = public as $$
declare
  r record;
  conv boolean;
begin
  if t is null or t !~ '^[0-9a-f]{64}$' then return json_build_object('found', false); end if;
  if not exists (select 1 from public.referred where token_hash = t) then
    return json_build_object('found', false);
  end if;
  for r in select id from public.referral_rewards where holder = t and apple_code is null and not test_only loop
    perform public.referral_fill(r.id);
  end loop;
  conv := exists (select 1 from public.referral_conversions where token_hash = t);
  return json_build_object(
    'found', true,
    'code', (select code from public.referred where token_hash = t),
    'converted', conv,
    'started', exists (select 1 from public.referral_conversions where token_hash = t and free_start),
    'free', case when conv then json_build_object('monthly', false, 'yearly', false) else json_build_object(
       'monthly', exists (select 1 from public.referral_starts s where s.token_hash = t and s.plan = 'monthly')
                  or exists (select 1 from public.referral_codes where kind = 'first_monthly' and not taken),
       'yearly',  exists (select 1 from public.referral_starts s where s.token_hash = t and s.plan = 'yearly')
                  or exists (select 1 from public.referral_codes where kind = 'first_yearly' and not taken)) end,
    'rewards', coalesce((select json_agg(json_build_object('kind', kind, 'code', apple_code, 'test', test_only) order by id)
                  from public.referral_rewards where holder = t), '[]'::json),
    'redeem', (select redeem_url from public.member_settings where id));
end;
$$;

-- Called only by the server function, after Apple's signature checked out.
-- As Part 6, plus free: the subscription began with the free month (an
-- offer code, nothing paid). Then the friend is not given another month,
-- and the referrer waits for the first payment.
create or replace function public.referral_convert(t text, otx text, product text, paid bigint, sandbox boolean, free boolean)
returns json language plpgsql security definer set search_path = public as $$
declare
  c text;
  r_id bigint;
  plan text := case when product like '%.yearly' then 'yearly' else 'monthly' end;
begin
  if t is null or t !~ '^[0-9a-f]{64}$' or otx is null or otx !~ '^[0-9]{1,24}$' then
    return json_build_object('ok', false, 'reason', 'bad');
  end if;
  select code into c from public.referred where token_hash = t;
  if c is null then return json_build_object('ok', false, 'reason', 'not_referred'); end if;
  if exists (select 1 from public.referral_conversions where original_tx = otx) then
    return json_build_object('ok', true, 'reason', 'seen');
  end if;
  if exists (select 1 from public.referral_conversions where token_hash = t) then
    return json_build_object('ok', true, 'reason', 'seen');
  end if;
  insert into public.referral_conversions (original_tx, token_hash, code, product, sandbox, paid_at, free_start)
  values (otx, t, c, product, sandbox, to_timestamp(paid / 1000.0), coalesce(free, false));
  if coalesce(free, false) then return json_build_object('ok', true, 'free', true); end if;
  insert into public.referral_rewards (holder, who, kind, reason, plan, test_only)
  values (t, 'friend', 'month', otx, plan, sandbox)
  on conflict (holder, reason) do nothing
  returning id into r_id;
  if r_id is not null then perform public.referral_fill(r_id); end if;
  return json_build_object('ok', true);
end;
$$;

-- Called only by the server function that hears from Apple: a renewal
-- that was paid. For a friend who began free, the first one is the
-- payment the referrer is counted on (14 days later, in referral_mine).
create or replace function public.referral_first_paid(otx text, paid bigint)
returns json language plpgsql security definer set search_path = public as $$
begin
  if otx is null or otx !~ '^[0-9]{1,24}$' or paid is null or paid <= 0 then return json_build_object('ok', false); end if;
  update public.referral_conversions set first_paid_at = to_timestamp(paid / 1000.0)
   where original_tx = otx and free_start and first_paid_at is null and not refunded;
  return json_build_object('ok', true, 'found', found);
end;
$$;

-- ═══ referral_mine, 1.9 ═════════════════════════════════════════════
-- As in Part 10, counting a free start only from its first payment, with
-- "trying" (friends in their free month) and a friend's status "trying".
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

  -- friends whose first payment is 14 days old and was not refunded. 1.9:
  -- a friend who started with a free month has made no payment yet; they
  -- count once the first one after it is 14 days old.
  for r in
    select * from public.referral_conversions
     where code = me.code and not counted and not refunded
       and (not free_start or first_paid_at is not null)
       and coalesce(first_paid_at, paid_at) <= now() - interval '14 days'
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
    'waiting', coalesce((select json_agg(extract(epoch from coalesce(first_paid_at, paid_at) + interval '14 days')::bigint * 1000 order by paid_at)
                  from public.referral_conversions
                 where code = me.code and not counted and not refunded
                   and (not free_start or first_paid_at is not null)), '[]'::json),
    'trying', (select count(*) from public.referral_conversions
                where code = me.code and free_start and first_paid_at is null and not refunded),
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
                    when cv.free_start and cv.first_paid_at is null then 'trying'
                    when not cv.counted then 'waiting'
                    when rw.apple_code is not null then 'ready'
                    else 'earned' end as s,
               case when cv.original_tx is not null and not cv.counted and not cv.refunded
                         and (not cv.free_start or cv.first_paid_at is not null)
                    then extract(epoch from coalesce(cv.first_paid_at, cv.paid_at) + interval '14 days')::bigint * 1000 end as on_ms,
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


revoke all on function public.referral_start(text, text) from public;
revoke all on function public.referral_convert(text, text, text, bigint, boolean, boolean) from public;
revoke all on function public.referral_first_paid(text, bigint) from public;
grant execute on function public.referral_start(text, text) to anon, authenticated;
grant execute on function public.referral_friend(text) to anon, authenticated;
grant execute on function public.referral_mine(text, text) to anon, authenticated;
grant execute on function public.referral_convert(text, text, text, bigint, boolean, boolean) to service_role;
grant execute on function public.referral_first_paid(text, bigint) to service_role;
revoke execute on function public.referral_convert(text, text, text, bigint, boolean, boolean) from anon, authenticated;
revoke execute on function public.referral_first_paid(text, bigint) from anon, authenticated;

-- ═══ When the new offer codes exist ═════════════════════════════════
-- Two offers in App Store Connect → Subscriptions → Offer Codes, for NEW
-- subscribers, one-time codes: Do. Monthly, 1 month free; Do. Yearly,
-- 1 month free. Load each batch, kind first_monthly or first_yearly:
--
--   insert into public.referral_codes (code, kind)
--   select trim(x), 'first_monthly'
--     from regexp_split_to_table($$
--   PASTE CODES HERE
--   $$, '\s+') x where trim(x) <> ''
--   on conflict (code) do nothing;
