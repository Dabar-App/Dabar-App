-- Run this once in Supabase → SQL Editor → New query → paste → Run.
-- It adds push notifications, email updates, and where people are (country and city) for Insights. Safe to run again.
-- ---------------------------------------------------------------------------
-- Updates: push notifications and email updates (for example "a new study is here").
-- * Each person can turn email updates off in Profile, or with the link in any email.
-- * Push needs the person's permission on their own device; turning it off removes the row.
-- * Only the server (the admin "Send an update" panel) can read the lists to send.
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists updates_email boolean not null default true;
alter table public.profiles add column if not exists unsub_token text not null default replace(gen_random_uuid()::text, '-', '');
create unique index if not exists profiles_unsub_token_idx on public.profiles (unsub_token);

create table if not exists public.push_subscriptions (
  endpoint text primary key check (char_length(endpoint) between 20 and 1000),
  user_id uuid not null references auth.users on delete cascade,
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
-- No policies: people add or remove their own device only through the two functions below.

create or replace function public.save_push(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth)
    values (p_endpoint, auth.uid(), p_p256dh, p_auth)
    on conflict (endpoint) do update set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
end $$;
create or replace function public.remove_push(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;
revoke all on function public.save_push(text, text, text) from public, anon;
revoke all on function public.remove_push(text) from public, anon;
grant execute on function public.save_push(text, text, text) to authenticated;
grant execute on function public.remove_push(text) to authenticated;

-- A record of each update the admin sends (what, how, how many). No personal data.
create table if not exists public.broadcasts (
  id bigint generated always as identity primary key,
  channel text not null check (channel in ('push','email','both')),
  title text not null check (char_length(title) <= 120),
  body text check (char_length(body) <= 4000),
  url text check (char_length(url) <= 300),
  push_sent int not null default 0,
  email_sent int not null default 0,
  sent_by text,
  created_at timestamptz not null default now()
);
alter table public.broadcasts enable row level security;
revoke all on public.broadcasts from anon, authenticated;
grant all on public.push_subscriptions, public.broadcasts to service_role;
-- ---------------------------------------------------------------------------
-- Where people are (for the owner's Insights): approximate country and city, worked out by
-- Vercel from the internet connection when Dabar is opened. The IP address is never stored.
-- ---------------------------------------------------------------------------
alter table public.app_opens add column if not exists country text check (char_length(country) <= 2);
alter table public.app_opens add column if not exists city text check (char_length(city) <= 80);
alter table public.profiles add column if not exists country text check (char_length(country) <= 2);
alter table public.profiles add column if not exists city text check (char_length(city) <= 80);
