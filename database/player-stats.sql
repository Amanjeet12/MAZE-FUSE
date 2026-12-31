-- Additive migration: does not change game_feedback or any existing records.
-- A row is a single guest's participation in a round, not a global room match.
create table if not exists public.game_player_rounds (
 id uuid primary key,
 guest_id uuid not null,
 nickname text not null check (char_length(nickname) between 1 and 14),
 layout text not null check (layout in ('classic','maze')),
 theme text not null check (theme in ('temple','neon','christmas')),
 game_mode text not null check (game_mode in ('battle','escape')),
 online boolean not null,
 seq integer not null check (seq between 1 and 100000),
 active_seconds integer not null check (active_seconds between 0 and 600),
 status text not null check (status in ('active','paused','ended')),
 outcome text check (outcome in ('win','loss','draw','quit')),
 knockouts integer not null default 0 check (knockouts between 0 and 100),
 crates integer not null default 0 check (crates between 0 and 500),
 started_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check ((status='ended' and outcome is not null) or (status<>'ended' and outcome is null))
);
create index if not exists game_player_rounds_guest_idx on public.game_player_rounds(guest_id, updated_at desc);
create index if not exists game_player_rounds_updated_idx on public.game_player_rounds(updated_at desc);
alter table public.game_player_rounds enable row level security;
revoke all on public.game_player_rounds from public, anon, authenticated;
grant select, insert, update, delete on public.game_player_rounds to service_role;

-- Atomic and idempotent: late/duplicate messages don't regress the stats.
create or replace function public.record_maze_player_round(p_round jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
 insert into public.game_player_rounds as existing (
  id,guest_id,nickname,layout,theme,game_mode,online,seq,active_seconds,status,outcome,knockouts,crates
 ) values (
  (p_round->>'id')::uuid,(p_round->>'guest_id')::uuid,p_round->>'nickname',
  p_round->>'layout',p_round->>'theme',p_round->>'game_mode',(p_round->>'online')::boolean,
  (p_round->>'seq')::integer,(p_round->>'active_seconds')::integer,p_round->>'status',p_round->>'outcome',
  (p_round->>'knockouts')::integer,(p_round->>'crates')::integer
 )
 on conflict (id) do update set
  seq=excluded.seq, active_seconds=greatest(existing.active_seconds,excluded.active_seconds),
  status=excluded.status,outcome=excluded.outcome,
  knockouts=greatest(existing.knockouts,excluded.knockouts),crates=greatest(existing.crates,excluded.crates),
  updated_at=now()
 where existing.guest_id=excluded.guest_id and existing.seq<excluded.seq and existing.status<>'ended';
 return true;
end;
$$;

create or replace function public.maze_player_stats_admin(p_offset integer default 0,p_limit integer default 50)
returns jsonb language sql stable security invoker set search_path = '' as $$
 with bounds as (
  select greatest(0,least(coalesce(p_offset,0),100000)) as skip_n,
         greatest(1,least(coalesce(p_limit,50),50)) as take_n
 ), rounds as (
  select r.*,
   case when theme='christmas' then 'Christmas maze'
        when theme='neon' then 'Neon maze'
        when layout='classic' then 'Classic ruins' else 'Labyrinth' end as map_name,
   (status='active' and updated_at >= now()-interval '90 seconds') as is_active
  from public.game_player_rounds r
 ), grouped as (
  select guest_id,
   (array_agg(nickname order by updated_at desc,id desc))[1] as nickname,
   min(started_at) as first_played,max(updated_at) as last_seen,
   (array_agg(map_name order by updated_at desc,id desc))[1] as last_map,
   count(*) as rounds,count(*) filter(where outcome in ('win','loss','draw')) as completed,
   coalesce(sum(active_seconds),0) as active_seconds,
   count(*) filter(where outcome='win') as wins,count(*) filter(where outcome='loss') as losses,
   count(*) filter(where outcome='draw') as draws,count(*) filter(where not online) as solo,
   count(*) filter(where online) as multiplayer,coalesce(sum(knockouts),0) as knockouts,
   coalesce(sum(crates),0) as crates,bool_or(is_active) as active
  from rounds group by guest_id
 ), summary as (
  select count(*) as players,count(*) filter(where active) as active,
   coalesce(sum(rounds),0) as rounds,coalesce(sum(completed),0) as completed,
   coalesce(sum(active_seconds),0) as active_seconds,count(*) filter(where rounds>1) as repeat,
   coalesce(sum(solo),0) as solo,coalesce(sum(multiplayer),0) as multiplayer
  from grouped
 ), page as (
  select * from grouped order by last_seen desc,guest_id
  limit (select take_n from bounds) offset (select skip_n from bounds)
 ), map_counts as (
  select map_name,count(*) as n from rounds group by map_name
 )
 select jsonb_build_object(
  'summary',(select to_jsonb(summary) from summary),
  'maps',coalesce((select jsonb_object_agg(map_name,n) from map_counts),'{}'::jsonb),
  'items',coalesce((select jsonb_agg(to_jsonb(page) order by last_seen desc,guest_id) from page),'[]'::jsonb),
  'hasMore',(select players from summary)>(select skip_n+take_n from bounds)
 );
$$;
revoke all on function public.record_maze_player_round(jsonb) from public, anon, authenticated;
revoke all on function public.maze_player_stats_admin(integer,integer) from public, anon, authenticated;
grant execute on function public.record_maze_player_round(jsonb) to service_role;
grant execute on function public.maze_player_stats_admin(integer,integer) to service_role;
notify pgrst, 'reload schema';
