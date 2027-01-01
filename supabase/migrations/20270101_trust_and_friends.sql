-- Second Look: ratings per speed, live games that survive a restart, library sync, friends, error reports.
-- Only adds things; nothing existing is changed or removed. The server works without it and turns each
-- feature on by itself within ten minutes of this being applied.
alter table public.players
  add column if not exists r_bullet integer not null default 1200,
  add column if not exists r_blitz integer not null default 1200,
  add column if not exists r_rapid integer not null default 1200,
  add column if not exists r_classical integer not null default 1200;
alter table public.online_games add column if not exists signals jsonb;

create table if not exists public.live_games (
  id uuid primary key,
  w uuid not null references public.players(id) on delete cascade,
  b uuid not null references public.players(id) on delete cascade,
  state jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists live_games_w_idx on public.live_games (w);
create index if not exists live_games_b_idx on public.live_games (b);

create table if not exists public.library_games (
  player_id uuid not null references public.players(id) on delete cascade,
  game_id text not null check (char_length(game_id) between 1 and 40),
  data jsonb,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (player_id, game_id)
);
create index if not exists library_games_sync_idx on public.library_games (player_id, updated_at);

create table if not exists public.friends (
  a uuid not null references public.players(id) on delete cascade,
  b uuid not null references public.players(id) on delete cascade,
  status text not null check (status in ('pending','accepted')),
  created_at timestamptz not null default now(),
  primary key (a, b),
  check (a <> b)
);
create index if not exists friends_b_idx on public.friends (b);

create table if not exists public.client_errors (
  id bigint generated always as identity primary key,
  message text not null,
  stack text,
  version text,
  page text,
  created_at timestamptz not null default now()
);

-- Only the game server's secret key reads or writes these.
alter table public.live_games enable row level security;
alter table public.library_games enable row level security;
alter table public.friends enable row level security;
alter table public.client_errors enable row level security;
revoke all on public.live_games, public.library_games, public.friends, public.client_errors from anon, authenticated;
grant all on public.live_games, public.library_games, public.friends, public.client_errors to service_role;
