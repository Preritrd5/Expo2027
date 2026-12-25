-- Tab-isolated authentication sessions with rotating refresh tokens and revocation support.
-- Strict RLS enabled with zero public/anon/authenticated permissive policies.

create table if not exists public.auth_sessions (
  id text primary key,
  user_id text not null references public.users (id) on delete cascade,
  role text not null,
  refresh_token_hash text not null,
  refresh_generation integer not null default 1 check (refresh_generation >= 1),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists auth_sessions_user_id_idx
  on public.auth_sessions (user_id);

create index if not exists auth_sessions_active_idx
  on public.auth_sessions (id)
  where revoked_at is null;

alter table public.auth_sessions enable row level security;
