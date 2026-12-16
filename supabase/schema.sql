-- Dabar Study Bible: accounts, private sync and private Discipleship / Small Groups.
-- Run this once in Supabase: Dashboard -> SQL Editor -> New query -> paste -> Run.
-- Safe to re-run: it uses "if not exists" and replaces functions and policies.
--
-- Privacy rules enforced by the database (Row Level Security):
--   * profiles, user_state: each person can only read and change their own row.
--   * groups, group_members, group_posts, group_prayers, prayer_prayed:
--     only members of that group can read them. Joining needs the invite code.
--   * Members see each other's display name only, never each other's email.
--   * The admin insights page uses a server-only key to count users. It never reads
--     journals, notes or group content.

create extension if not exists pgcrypto;

-- ---------- Profiles (one per account) ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text not null,
  name text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

drop policy if exists "profiles: read own" on public.profiles;
create policy "profiles: read own" on public.profiles for select using (id = auth.uid());
drop policy if exists "profiles: update own" on public.profiles;
create policy "profiles: update own" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

-- Create a profile automatically when someone signs up.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name)
  values (new.id, new.email, nullif(trim(coalesce(new.raw_user_meta_data->>'name', '')), ''))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Private app data (journal, notes, highlights, tracker) ----------
create table if not exists public.user_state (
  user_id uuid primary key references auth.users on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.user_state enable row level security;
drop policy if exists "state: own only" on public.user_state;
create policy "state: own only" on public.user_state for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- Discipleship / Small Groups ----------
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  invite_code text not null unique,
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.group_members (
  group_id uuid not null references public.groups on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 60),
  role text not null default 'member' check (role in ('leader','member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create table if not exists public.group_posts (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  ref text check (char_length(ref) <= 80),
  kind text check (char_length(kind) <= 40),
  body text not null check (char_length(body) between 1 and 5000),
  created_at timestamptz not null default now()
);
create table if not exists public.group_prayers (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null check (char_length(title) between 1 and 140),
  body text check (char_length(body) <= 3000),
  answered boolean not null default false,
  answered_at timestamptz,
  testimony text check (char_length(testimony) <= 3000),
  created_at timestamptz not null default now()
);
create table if not exists public.prayer_prayed (
  prayer_id uuid not null references public.group_prayers on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (prayer_id, user_id)
);
create index if not exists group_members_user_idx on public.group_members (user_id);
create index if not exists group_posts_group_idx on public.group_posts (group_id, created_at desc);
create index if not exists group_prayers_group_idx on public.group_prayers (group_id, created_at desc);

alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_posts enable row level security;
alter table public.group_prayers enable row level security;
alter table public.prayer_prayed enable row level security;

-- Is the signed-in person a member of this group?
create or replace function public.is_member(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members where group_id = g and user_id = auth.uid());
$$;

drop policy if exists "groups: members read" on public.groups;
create policy "groups: members read" on public.groups for select using (public.is_member(id));
drop policy if exists "groups: leader renames" on public.groups;
create policy "groups: leader renames" on public.groups for update using (
  exists (select 1 from public.group_members m where m.group_id = id and m.user_id = auth.uid() and m.role = 'leader'));

drop policy if exists "members: members read" on public.group_members;
create policy "members: members read" on public.group_members for select using (public.is_member(group_id));
drop policy if exists "members: leave" on public.group_members;
create policy "members: leave" on public.group_members for delete using (user_id = auth.uid());
drop policy if exists "members: rename self" on public.group_members;
create policy "members: rename self" on public.group_members for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "posts: members read" on public.group_posts;
create policy "posts: members read" on public.group_posts for select using (public.is_member(group_id));
drop policy if exists "posts: members write" on public.group_posts;
create policy "posts: members write" on public.group_posts for insert with check (user_id = auth.uid() and public.is_member(group_id));
drop policy if exists "posts: author edits" on public.group_posts;
create policy "posts: author edits" on public.group_posts for update using (user_id = auth.uid());
drop policy if exists "posts: author deletes" on public.group_posts;
create policy "posts: author deletes" on public.group_posts for delete using (user_id = auth.uid());

drop policy if exists "prayers: members read" on public.group_prayers;
create policy "prayers: members read" on public.group_prayers for select using (public.is_member(group_id));
drop policy if exists "prayers: members write" on public.group_prayers;
create policy "prayers: members write" on public.group_prayers for insert with check (user_id = auth.uid() and public.is_member(group_id));
drop policy if exists "prayers: author edits" on public.group_prayers;
create policy "prayers: author edits" on public.group_prayers for update using (user_id = auth.uid());
drop policy if exists "prayers: author deletes" on public.group_prayers;
create policy "prayers: author deletes" on public.group_prayers for delete using (user_id = auth.uid());

drop policy if exists "prayed: members read" on public.prayer_prayed;
create policy "prayed: members read" on public.prayer_prayed for select using (
  exists (select 1 from public.group_prayers p where p.id = prayer_id and public.is_member(p.group_id)));
drop policy if exists "prayed: members add" on public.prayer_prayed;
create policy "prayed: members add" on public.prayer_prayed for insert with check (
  user_id = auth.uid() and exists (select 1 from public.group_prayers p where p.id = prayer_id and public.is_member(p.group_id)));
drop policy if exists "prayed: undo own" on public.prayer_prayed;
create policy "prayed: undo own" on public.prayer_prayed for delete using (user_id = auth.uid());

-- Create a group: the creator becomes its leader. Returns the group with its invite code.
create or replace function public.create_group(p_name text, p_display text)
returns table (id uuid, name text, invite_code text)
language plpgsql security definer set search_path = public as $$
declare g public.groups; code text;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  loop
    code := upper(substr(regexp_replace(trim(p_name), '[^A-Za-z]', '', 'g') || 'WORD', 1, 5))
            || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));
    exit when not exists (select 1 from public.groups where groups.invite_code = code);
  end loop;
  insert into public.groups (name, invite_code, created_by) values (trim(p_name), code, auth.uid()) returning * into g;
  insert into public.group_members (group_id, user_id, display_name, role)
    values (g.id, auth.uid(), coalesce(nullif(trim(p_display), ''), 'Member'), 'leader');
  return query select g.id, g.name, g.invite_code;
end $$;

-- Join a group with its invite code (case-insensitive).
create or replace function public.join_group(p_code text, p_display text)
returns table (id uuid, name text, invite_code text, role text)
language plpgsql security definer set search_path = public as $$
declare g public.groups;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  select * into g from public.groups where upper(groups.invite_code) = upper(trim(p_code));
  if g.id is null then raise exception 'That invitation code was not found'; end if;
  insert into public.group_members (group_id, user_id, display_name, role)
    values (g.id, auth.uid(), coalesce(nullif(trim(p_display), ''), 'Member'), 'member')
    on conflict (group_id, user_id) do nothing;
  return query select g.id, g.name, g.invite_code,
    (select m.role from public.group_members m where m.group_id = g.id and m.user_id = auth.uid());
end $$;

revoke all on function public.create_group(text, text) from public, anon;
revoke all on function public.join_group(text, text) from public, anon;
grant execute on function public.create_group(text, text) to authenticated;
grant execute on function public.join_group(text, text) to authenticated;

-- ---------- App opens (for the owner's Insights: visits) ----------
-- One row each time Dabar is opened, by anyone (signed in or not). Stores only when, how
-- (installed app or browser), the account if signed in, and for visitors without an account a
-- random device number (no name, no email). Nothing about what they read or write.
create table if not exists public.app_opens (
  id bigint generated always as identity primary key,
  user_id uuid default auth.uid() references auth.users on delete cascade,
  device text check (char_length(device) <= 64),
  opened_at timestamptz not null default now(),
  mode text not null default 'browser' check (mode in ('app','browser'))
);
alter table public.app_opens alter column user_id drop not null;
alter table public.app_opens add column if not exists device text check (char_length(device) <= 64);
create index if not exists app_opens_time_idx on public.app_opens (opened_at desc);
alter table public.app_opens enable row level security;
drop policy if exists "opens: record own" on public.app_opens;
create policy "opens: record own" on public.app_opens for insert to anon, authenticated
  with check (user_id is null or user_id = auth.uid());
-- No read policy: only the server (Insights page) can count these.

-- ---------------------------------------------------------------------------
-- Sign-in handoff: lets the home-screen app pick up a sign-in that finished in
-- the browser (on iPhone the home-screen app and Safari keep separate storage).
-- Only the server (service role) can touch this table. Rows last 15 minutes and
-- each one can be claimed once.
-- ---------------------------------------------------------------------------
create table if not exists public.auth_handoff (
  nonce text primary key check (nonce ~ '^[a-f0-9]{32,64}$'),
  user_id uuid not null references auth.users on delete cascade,
  refresh_token text,
  claimed boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.auth_handoff enable row level security;
revoke all on public.auth_handoff from anon, authenticated;
-- No policies on purpose: the app's users can never read or write it directly.

-- ---------------------------------------------------------------------------
-- Access grants. Since 2026, new Supabase projects no longer give the app's
-- roles automatic access to new tables, so it is granted here explicitly.
-- Row Level Security (above) still decides which rows each person can see.
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on
  public.profiles, public.user_state, public.groups, public.group_members,
  public.group_posts, public.group_prayers, public.prayer_prayed
  to authenticated;
grant insert on public.app_opens to anon, authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to anon, authenticated, service_role;
revoke all on public.auth_handoff from anon, authenticated;

-- Profile photos shown to your group (a small square image, about 15 KB, made on the phone).
alter table public.group_members add column if not exists photo text;
alter table public.group_members drop constraint if exists group_members_photo_size;
alter table public.group_members add constraint group_members_photo_size check (photo is null or length(photo) < 120000);

-- Shared journal pages keep their design (paper, fonts, colours, stickers, photos) for the group to see.
alter table public.group_posts add column if not exists page jsonb;
alter table public.group_posts drop constraint if exists group_posts_page_size;
alter table public.group_posts add constraint group_posts_page_size check (page is null or pg_column_size(page) < 600000);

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

-- ---------- Community: reactions and comments on group posts ----------
-- Only members of the group can read them. People add and remove only their own.
create table if not exists public.post_reactions (
  post_id uuid not null references public.group_posts on delete cascade,
  group_id uuid not null references public.groups on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null check (kind in ('amen','love','praise')),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id, kind)
);
create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.group_posts on delete cascade,
  group_id uuid not null references public.groups on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists post_comments_post_idx on public.post_comments (post_id, created_at);
alter table public.post_reactions enable row level security;
alter table public.post_comments enable row level security;

-- The group on a reaction or comment must be the post's own group.
create or replace function public.post_in_group(p uuid, g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_posts where id = p and group_id = g);
$$;

drop policy if exists "reactions: members read" on public.post_reactions;
create policy "reactions: members read" on public.post_reactions for select using (public.is_member(group_id));
drop policy if exists "reactions: members add own" on public.post_reactions;
create policy "reactions: members add own" on public.post_reactions for insert
  with check (user_id = auth.uid() and public.is_member(group_id) and public.post_in_group(post_id, group_id));
drop policy if exists "reactions: remove own" on public.post_reactions;
create policy "reactions: remove own" on public.post_reactions for delete using (user_id = auth.uid());

drop policy if exists "comments: members read" on public.post_comments;
create policy "comments: members read" on public.post_comments for select using (public.is_member(group_id));
drop policy if exists "comments: members add own" on public.post_comments;
create policy "comments: members add own" on public.post_comments for insert
  with check (user_id = auth.uid() and public.is_member(group_id) and public.post_in_group(post_id, group_id));
drop policy if exists "comments: author deletes" on public.post_comments;
create policy "comments: author deletes" on public.post_comments for delete using (user_id = auth.uid());

-- ---------- Community: notifications when someone shares ----------
-- profiles.group_notify: people can turn group notifications off (on by default).
alter table public.profiles add column if not exists group_notify boolean not null default true;
-- notify_log: makes sure each post or comment sends its notification only once.
-- Only the server can use it (no policies = no access from the app).
create table if not exists public.notify_log (
  id uuid primary key,
  created_at timestamptz not null default now()
);
alter table public.notify_log enable row level security;
