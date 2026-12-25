-- Add timestamps and active status to public.rooms for complete Room CRUD auditing

alter table public.rooms
  add column if not exists is_active boolean not null default true,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();
