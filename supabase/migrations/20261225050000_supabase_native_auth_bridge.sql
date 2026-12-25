-- Non-destructive bridge linking public.users (TEXT id) to Supabase auth.users (UUID auth_user_id).
-- Preserves all existing records, teams, judges, volunteers, rooms, evaluations, attendance, and QR passes.
-- Does NOT insert, update, or delete any rows in Supabase-managed auth.users.

alter table public.users
  add column if not exists auth_user_id uuid unique references auth.users (id) on delete set null,
  add column if not exists auth_provider text not null default 'legacy_pending'
    check (auth_provider in ('supabase', 'legacy_pending', 'demo')),
  add column if not exists migrated_to_supabase_at timestamptz;

create index if not exists users_auth_user_id_idx
  on public.users (auth_user_id)
  where auth_user_id is not null;

-- Relax legacy custom refresh columns on auth_sessions so table safely stores Supabase session_id -> role bindings
alter table public.auth_sessions
  alter column refresh_token_hash drop not null,
  alter column refresh_generation drop not null;

-- Classify legacy demo/seed records without creating unnecessary Supabase Auth users
update public.users
set auth_provider = 'demo'
where is_demo = true
  and auth_provider <> 'demo';

-- Safely map existing non-demo public.users whose email already has a confirmed identity in auth.users
update public.users u
set
  auth_user_id = au.id,
  auth_provider = 'supabase',
  migrated_to_supabase_at = coalesce(u.migrated_to_supabase_at, now()),
  account_status = coalesce(u.account_status, 'activated'),
  invitation_status = coalesce(u.invitation_status, 'activated')
from auth.users au
where u.is_demo = false
  and u.auth_user_id is null
  and lower(u.email) = lower(au.email)
  and au.email_confirmed_at is not null;
