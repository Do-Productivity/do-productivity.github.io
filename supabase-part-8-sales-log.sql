-- Part 8 (10 Dec 2026): a log of sales, for the owner.
--
-- apple-notifications writes one row for each purchase, renewal, offer code
-- and refund that Apple reports, the same moments as the sale alert on the
-- owner's iPhone. It keeps what Apple says about the sale, never who: Apple
-- does not tell us, and no transaction or account id is kept either.
--
-- See it in Supabase → Table Editor → sales_log, newest first.
-- Each Apple notice has its own id, so a notice Apple sends twice is kept once.

create table if not exists public.sales_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),   -- when Apple told us
  kind        text        not null,                 -- New subscriber, Renewal, Founding member, Refund ...
  plan        text,                                 -- Monthly, Yearly, Team monthly, Team yearly, Founding member
  country     text,                                 -- e.g. United States
  price       numeric(12, 2),                       -- in the buyer's currency; 0 for a free code
  currency    text,
  offer_code  boolean     not null default false,   -- an offer code was used (referral or founder)
  test        boolean     not null default false,   -- a test purchase (sandbox), not real money
  notice      uuid        unique                    -- Apple's notificationUUID, so a repeat is kept once
);
alter table public.sales_log enable row level security;
-- no policies: only the server (service role) can read or write it

-- Handy views of the same table, in the SQL Editor:
--   select * from public.sales_log where not test order by at desc;
--   select plan, count(*), sum(price), currency from public.sales_log
--    where not test and kind <> 'Refund' group by plan, currency;

-- 21 Dec 2026 (Ahmed's yes): whether Apple said the subscription came by
-- Family Sharing. Such a row is a family member given access, not a payment.
alter table public.sales_log add column if not exists family boolean not null default false;
