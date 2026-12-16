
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
