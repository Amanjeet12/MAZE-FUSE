-- Run once in the Supabase SQL Editor. Only your trusted server has access.
create table if not exists public.game_feedback (
  id uuid primary key,
  created_at timestamptz not null default now(),
  category text not null check (category in ('feature','bug','performance','maps','other')),
  message text not null check (char_length(message) between 10 and 1500),
  nickname text check (char_length(nickname) <= 14),
  status text not null default 'new' check (status in ('new','reviewed','planned')),
  metadata jsonb not null default '{}'::jsonb
);
create index if not exists game_feedback_created_at_idx on public.game_feedback(created_at desc, id desc);
alter table public.game_feedback enable row level security;
revoke all on public.game_feedback from public, anon, authenticated;
grant select, insert, update, delete on public.game_feedback to service_role;
