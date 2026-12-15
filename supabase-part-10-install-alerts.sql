-- Do. part 10: a phone alert for each new install (15 Dec 2026)
--
-- When a phone opens Do. for the first time on a fresh install, the app's
-- counting sends "app_opened" with n = 0 (its first day) and m = 1 (a fresh
-- install, not an update from 1.6 or before): see supabase-part-9-usage.sql.
-- This trigger notices that row and asks the install-alert function to send
-- the owner's iPhone "New install", with the country part of the phone's
-- language setting, the app's language and its version. Nothing else.
--
-- Each phone is told once: its random number goes in install_alerts. The
-- number survives a reinstall (Keychain), so a reinstall is not news.
-- At most 30 alerts an hour, so a flood of made-up counts cannot flood the
-- phone; the counts themselves are kept either way.
--
-- The key that lets the database call the function is kept in Supabase Vault
-- (name install_alert_key) and as the function's secret INSTALL_ALERT_KEY.
-- It is set outside this file, which is public:
--   select vault.create_secret('<key>', 'install_alert_key');
--   supabase secrets set INSTALL_ALERT_KEY=<key>
-- The alert can never hold up the count: any failure here is swallowed.

create extension if not exists pg_net with schema extensions;

create table if not exists public.install_alerts (
  install text        primary key,
  at      timestamptz not null default now()
);
alter table public.install_alerts enable row level security;
revoke all on table public.install_alerts from anon, authenticated;

-- the phones already counted are not news
insert into public.install_alerts (install, at)
  select install, min(got) from public.usage_events
  where event = 'app_opened' and n = 0 and m = 1
  group by install
on conflict do nothing;

create or replace function public.install_alert_tell()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  added  int;
  hour   int;
  today  int;
  k      text;
begin
  begin
    insert into public.install_alerts (install) values (new.install) on conflict do nothing;
    get diagnostics added = row_count;
    if added = 0 then return new; end if;
    select count(*) into hour from public.install_alerts where at > now() - interval '1 hour';
    if hour > 30 then return new; end if;
    select count(*) into today from public.install_alerts
      where (at at time zone 'Africa/Cairo')::date = (now() at time zone 'Africa/Cairo')::date;
    select decrypted_secret into k from vault.decrypted_secrets where name = 'install_alert_key' limit 1;
    if k is null then return new; end if;
    perform net.http_post(
      url     := 'https://mxlbafuzdbnypexhgptw.supabase.co/functions/v1/install-alert',
      body    := jsonb_build_object('country', new.country, 'lang', new.lang, 'version', new.version, 'today', today),
      headers := jsonb_build_object('content-type', 'application/json', 'x-alert-key', k)
    );
  exception when others then
    null;
  end;
  return new;
end;
$$;
revoke all on function public.install_alert_tell() from public, anon, authenticated;

drop trigger if exists usage_events_install_alert on public.usage_events;
create trigger usage_events_install_alert
  after insert on public.usage_events
  for each row
  when (new.event = 'app_opened' and new.n = 0 and new.m = 1)
  execute function public.install_alert_tell();
