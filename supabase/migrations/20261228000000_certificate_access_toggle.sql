-- Add global Student Certificate Access control to public.expo_settings
-- Safe, non-destructive migration: defaults to TRUE so existing behavior is preserved.
-- Row Level Security remains restricted (revoked from anon and authenticated; modified strictly via Admin API).

alter table public.expo_settings
  add column if not exists certificate_access_enabled boolean not null default true,
  add column if not exists certificate_access_updated_at timestamptz not null default now(),
  add column if not exists certificate_access_updated_by text;
