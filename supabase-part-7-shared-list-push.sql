-- Part 7 (1.5): a notification on the phone when something is added to a shared list.
--
-- Run once in the Supabase SQL editor, after supabase-setup.sql. Nothing in
-- it reads a list: a shared list stays a scrambled copy the server cannot
-- open. What is kept here is, for each shared copy, the push addresses
-- ("device tokens") of the iPhones in that list that asked to be told.
--
--   vault_push_add     an iPhone in the list asks to be told (it proves it
--                      holds the list's key, as for vault_put)
--   vault_push_drop    it asks to stop (Leave, switch off, a new key)
--   vault_push_targets the team-push function asks who to tell; the server
--                      only, never the app
--   vault_push_forget  the team-push function drops an address Apple says
--                      is dead; the server only
--
-- A token says nothing about who a person is. When the shared copy is
-- deleted (the list stops being shared, or moves to a new key), its
-- addresses go with it.

create table if not exists public.vault_push (
  vault    uuid        not null references public.vaults(id) on delete cascade,
  token    text        not null,
  sandbox  boolean     not null default false,
  added_at timestamptz not null default now(),
  primary key (vault, token)
);
alter table public.vault_push enable row level security;
-- no policies: only the functions below reach it

create or replace function public.vault_push_add(v uuid, auth text, token text, sandbox boolean default false)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  h    text := encode(sha256(convert_to(coalesce(auth, ''), 'utf8')), 'hex');
  held text;
begin
  if auth is null or length(auth) <> 64 or token is null or token !~ '^[0-9a-f]{64,200}$' then
    raise exception 'vault_push_add: bad request' using errcode = '22023';
  end if;
  select auth_hash into held from public.vaults where id = v;
  if held is null then
    return false;
  end if;
  if held <> h then
    raise exception 'vault_push_add: this key does not match the copy' using errcode = '42501';
  end if;
  -- every column is named with its table: "token" and "sandbox" alone would
  -- also be this function's own inputs, and Postgres refuses to guess
  insert into public.vault_push as vp (vault, token, sandbox)
    values (v, vault_push_add.token, coalesce(vault_push_add.sandbox, false))
    on conflict on constraint vault_push_pkey do update set sandbox = excluded.sandbox, added_at = now();
  -- a list holds ten people; thirty addresses leaves room for their iPads
  delete from public.vault_push d where d.vault = v and d.token in (
    select p.token from public.vault_push p where p.vault = v order by p.added_at desc offset 30);
  return true;
end;
$$;

create or replace function public.vault_push_drop(v uuid, auth text, token text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  h    text := encode(sha256(convert_to(coalesce(auth, ''), 'utf8')), 'hex');
  held text;
begin
  select auth_hash into held from public.vaults where id = v;
  if held is null then
    return false;
  end if;
  if held <> h then
    raise exception 'vault_push_drop: this key does not match the copy' using errcode = '42501';
  end if;
  delete from public.vault_push where vault = v and vault_push.token = vault_push_drop.token;
  return true;
end;
$$;

-- Who to tell: everyone registered for the copy except the device that made
-- the change. Checked against the copy's key like the rest, so only someone
-- in the list can make the others' phones ring.
create or replace function public.vault_push_targets(v uuid, auth text, skip text default null)
returns table (token text, sandbox boolean)
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  h    text := encode(sha256(convert_to(coalesce(auth, ''), 'utf8')), 'hex');
  held text;
begin
  select auth_hash into held from public.vaults where id = v;
  if held is null or held <> h then
    raise exception 'vault_push_targets: this key does not match the copy' using errcode = '42501';
  end if;
  return query select p.token, p.sandbox from public.vault_push p
    where p.vault = v and p.token is distinct from skip;
end;
$$;

create or replace function public.vault_push_forget(token text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.vault_push where vault_push.token = vault_push_forget.token;
$$;

revoke all on function public.vault_push_add(uuid, text, text, boolean) from public;
revoke all on function public.vault_push_drop(uuid, text, text) from public;
revoke all on function public.vault_push_targets(uuid, text, text) from public;
revoke all on function public.vault_push_forget(text) from public;
grant execute on function public.vault_push_add(uuid, text, text, boolean) to anon, authenticated;
grant execute on function public.vault_push_drop(uuid, text, text) to anon, authenticated;
-- the two below are for the team-push function (service role) only
grant execute on function public.vault_push_targets(uuid, text, text) to service_role;
grant execute on function public.vault_push_forget(text) to service_role;
