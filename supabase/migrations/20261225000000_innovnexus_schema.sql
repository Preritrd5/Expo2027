-- Innovnexus Project Expo — Supabase PostgreSQL Schema
-- Normalized multi-table design with foreign keys, lookup indexes, and strict RLS.

create table if not exists public.expo_settings (
  id text primary key,
  config jsonb not null,
  certificate_settings jsonb not null,
  admin_claimed boolean not null default false,
  version integer not null default 2,
  updated_at timestamptz not null default now()
);

create table if not exists public.users (
  id text primary key,
  email text not null,
  password_hash text not null,
  role text not null check (role in ('admin', 'student', 'volunteer', 'judge')),
  authorized_roles jsonb not null default '[]'::jsonb,
  disabled_roles jsonb not null default '[]'::jsonb,
  full_name text not null,
  phone text,
  email_verified boolean not null default false,
  is_demo boolean not null default false,
  is_active boolean not null default true,
  account_status text,
  invitation_status text,
  invited_at timestamptz,
  invitation_error text,
  created_at timestamptz not null default now()
);

create unique index if not exists users_nondemo_email_unique
  on public.users (lower(email))
  where is_demo = false;

create index if not exists users_role_idx
  on public.users (role);

create table if not exists public.rooms (
  id text primary key,
  room_no text not null,
  building text not null,
  floor text not null,
  capacity integer not null check (capacity > 0)
);

create unique index if not exists rooms_room_no_unique
  on public.rooms (upper(room_no));

create table if not exists public.teams (
  id text primary key,
  team_code text not null,
  external_team_id text,
  team_name text not null,
  project_title text not null,
  project_description text not null default '',
  department text not null,
  semester integer,
  section text not null,
  subject text not null,
  class_name text not null,
  room_no text not null default '',
  leader_id text not null default '',
  qr_token text not null unique,
  certificate_approved boolean not null default false,
  certificate_approved_at timestamptz,
  student_access_disabled boolean not null default false,
  is_active boolean not null default true,
  is_sample_data boolean not null default false,
  created_at timestamptz not null default now()
);

create unique index if not exists teams_team_code_unique
  on public.teams (upper(team_code));

create index if not exists teams_room_no_idx
  on public.teams (upper(room_no));

create index if not exists teams_department_idx
  on public.teams (department);

create table if not exists public.team_members (
  id text primary key,
  team_id text not null references public.teams (id) on delete cascade,
  student_code text not null,
  user_id text references public.users (id) on delete set null,
  full_name text not null,
  email text not null,
  phone text not null default '',
  department text not null,
  section text not null,
  subject text not null,
  class_name text not null,
  is_leader boolean not null default false,
  qr_token text not null unique,
  present boolean not null default false,
  marked_at timestamptz,
  marked_by text
);

create index if not exists team_members_team_id_idx
  on public.team_members (team_id);

create index if not exists team_members_user_id_idx
  on public.team_members (user_id);

create unique index if not exists team_members_email_unique
  on public.team_members (lower(email));

create unique index if not exists team_members_student_code_unique
  on public.team_members (upper(student_code));

create table if not exists public.volunteers (
  id text primary key,
  user_id text references public.users (id) on delete set null,
  full_name text not null,
  student_code text not null,
  email text not null,
  phone text not null default '',
  department text not null,
  semester integer,
  section text not null,
  class_name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

create unique index if not exists volunteers_email_unique
  on public.volunteers (lower(email));

create unique index if not exists volunteers_student_code_unique
  on public.volunteers (upper(student_code));

create index if not exists volunteers_user_id_idx
  on public.volunteers (user_id);

create table if not exists public.judges (
  id text primary key,
  user_id text references public.users (id) on delete set null,
  full_name text not null,
  email text not null,
  phone text,
  designation text,
  organization text not null,
  department text,
  expertise text,
  specialization text not null,
  assigned_rooms jsonb not null default '[]'::jsonb,
  assigned_team_ids jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

create unique index if not exists judges_email_unique
  on public.judges (lower(email));

create index if not exists judges_user_id_idx
  on public.judges (user_id);

create table if not exists public.evaluation_criteria (
  id text primary key,
  name text not null,
  description text not null,
  max_marks integer not null check (max_marks > 0),
  sort_order integer not null
);

create index if not exists evaluation_criteria_sort_idx
  on public.evaluation_criteria (sort_order);

create table if not exists public.evaluations (
  id text primary key,
  team_id text not null references public.teams (id) on delete cascade,
  judge_id text not null references public.judges (id) on delete cascade,
  scores jsonb not null default '{}'::jsonb,
  total_score numeric(8, 2) not null,
  max_total numeric(8, 2) not null,
  comments text not null default '',
  updated_at timestamptz not null default now(),
  unique (team_id, judge_id)
);

create index if not exists evaluations_team_id_idx
  on public.evaluations (team_id);

create index if not exists evaluations_judge_id_idx
  on public.evaluations (judge_id);

create table if not exists public.activation_tokens (
  id text primary key,
  user_id text not null references public.users (id) on delete cascade,
  email text not null,
  team_id text,
  token_hash text not null,
  kind text not null check (kind in ('activation', 'password_reset')),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists activation_tokens_user_id_idx
  on public.activation_tokens (user_id);

create index if not exists activation_tokens_hash_idx
  on public.activation_tokens (token_hash);

create table if not exists public.verification_challenges (
  id text primary key,
  email text not null,
  role text not null,
  purpose text not null check (purpose in ('signup', 'password_reset')),
  registration_id text,
  team_id text,
  code_hash text not null,
  verified_token_hash text,
  attempts integer not null default 0,
  resend_count integer not null default 0,
  last_sent_at timestamptz not null,
  expires_at timestamptz not null,
  verified_at timestamptz,
  used_at timestamptz,
  revoked_reason text,
  created_at timestamptz not null default now()
);

create index if not exists verification_challenges_lookup_idx
  on public.verification_challenges (lower(email), role, purpose);

-- Enable strict Row Level Security on all public tables (server connects with privileged DB role;
-- public anon/authenticated Data API access is denied by default with no permissive policies).
alter table public.expo_settings enable row level security;
alter table public.users enable row level security;
alter table public.rooms enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.volunteers enable row level security;
alter table public.judges enable row level security;
alter table public.evaluation_criteria enable row level security;
alter table public.evaluations enable row level security;
alter table public.activation_tokens enable row level security;
alter table public.verification_challenges enable row level security;

revoke all on public.expo_settings from anon, authenticated;
revoke all on public.users from anon, authenticated;
revoke all on public.rooms from anon, authenticated;
revoke all on public.teams from anon, authenticated;
revoke all on public.team_members from anon, authenticated;
revoke all on public.volunteers from anon, authenticated;
revoke all on public.judges from anon, authenticated;
revoke all on public.evaluation_criteria from anon, authenticated;
revoke all on public.evaluations from anon, authenticated;
revoke all on public.activation_tokens from anon, authenticated;
revoke all on public.verification_challenges from anon, authenticated;
