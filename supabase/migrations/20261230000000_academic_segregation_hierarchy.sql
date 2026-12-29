-- Centralized Department -> Academic Year -> Semester -> Subject Segregation Migration
-- Safe, additive, backward-compatible: preserves all existing users, rooms, teams, evaluations, attendance, and certificates.
-- Populates ONLY the confirmed 4 departments, 11 unique subjects, and 18 academic combinations.

create table if not exists public.academic_departments (
  code text primary key,
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.academic_subjects (
  code text primary key,
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.academic_offerings (
  id text primary key,
  department_code text not null references public.academic_departments (code) on update cascade on delete restrict,
  academic_year integer not null check (academic_year between 1 and 4),
  semester integer not null check (semester between 1 and 10),
  subject_code text not null references public.academic_subjects (code) on update cascade on delete restrict,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (department_code, semester, subject_code)
);

create index if not exists academic_offerings_dept_sem_idx
  on public.academic_offerings (department_code, semester, is_active);

create index if not exists academic_offerings_subject_idx
  on public.academic_offerings (subject_code);

create table if not exists public.subject_evaluation_criteria (
  id text primary key,
  subject_code text not null references public.academic_subjects (code) on update cascade on delete cascade,
  name text not null,
  description text not null default '',
  max_marks integer not null check (max_marks > 0),
  weightage numeric(6, 2) not null default 1.00,
  sort_order integer not null,
  is_active boolean not null default true,
  config_version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists subject_evaluation_criteria_subject_idx
  on public.subject_evaluation_criteria (subject_code, sort_order);

-- Additive columns on existing core tables
alter table public.teams
  add column if not exists academic_year integer,
  add column if not exists subject_code text,
  add column if not exists academic_offering_id text,
  add column if not exists academic_config_required boolean not null default false;

alter table public.team_members
  add column if not exists academic_year integer,
  add column if not exists semester integer,
  add column if not exists subject_code text;

alter table public.volunteers
  add column if not exists academic_year integer;

alter table public.judges
  add column if not exists subject_expertise jsonb not null default '[]'::jsonb,
  add column if not exists eligible_semesters jsonb not null default '[]'::jsonb;

alter table public.evaluation_criteria
  add column if not exists weightage numeric(6, 2) not null default 1.00;

alter table public.evaluations
  add column if not exists subject_code text,
  add column if not exists weighted_used boolean not null default false;

create index if not exists teams_academic_group_idx
  on public.teams (department, semester, subject_code)
  where is_active = true;

-- Support multiple subject registrations per confirmed student identity without duplicate global blocks
drop index if exists public.team_members_email_unique;
drop index if exists public.team_members_student_code_unique;

create index if not exists team_members_email_idx
  on public.team_members (lower(email));

create index if not exists team_members_student_code_idx
  on public.team_members (upper(student_code));

create unique index if not exists team_members_team_email_unique
  on public.team_members (team_id, lower(email));

create unique index if not exists team_members_team_student_code_unique
  on public.team_members (team_id, upper(student_code));

-- Populate confirmed 4 academic departments
insert into public.academic_departments (code, name, is_active)
values
  ('CSE', 'Computer Science Engineering', true),
  ('AML', 'Artificial Intelligence and Machine Learning', true),
  ('EC', 'Electronics and Communication', true),
  ('DSA', 'Data Science and Analytics', true)
on conflict (code) do nothing;

-- Populate confirmed 11 unique academic subjects
insert into public.academic_subjects (code, name, is_active)
values
  ('BEC', 'Basic Electronic Circuit', true),
  ('DTI', 'Design Thinking and Innovation', true),
  ('DBMS', 'Database Management Systems', true),
  ('OOPS', 'Object-Oriented Programming Systems', true),
  ('BDT', 'Big Data Technologies', true),
  ('ML', 'Machine Learning', true),
  ('AEC', 'Analog Electronic Circuit', true),
  ('DEC', 'Digital Electronic Circuit', true),
  ('MPMC', 'Microprocessor and Microcontroller', true),
  ('VLSI', 'Very Large Scale Integration', true),
  ('DSP', 'Digital Signal Processing', true)
on conflict (code) do nothing;

-- Populate confirmed 18 Department -> Year -> Semester -> Subject offerings
insert into public.academic_offerings (id, department_code, academic_year, semester, subject_code, is_active)
values
  ('CSE-1-BEC', 'CSE', 1, 1, 'BEC', true),
  ('CSE-1-DTI', 'CSE', 1, 1, 'DTI', true),
  ('CSE-3-DBMS', 'CSE', 2, 3, 'DBMS', true),
  ('CSE-3-OOPS', 'CSE', 2, 3, 'OOPS', true),
  ('CSE-5-BDT', 'CSE', 3, 5, 'BDT', true),
  ('CSE-5-ML', 'CSE', 3, 5, 'ML', true),
  ('AML-1-BEC', 'AML', 1, 1, 'BEC', true),
  ('AML-3-DBMS', 'AML', 2, 3, 'DBMS', true),
  ('AML-3-OOPS', 'AML', 2, 3, 'OOPS', true),
  ('AML-5-BDT', 'AML', 3, 5, 'BDT', true),
  ('AML-5-ML', 'AML', 3, 5, 'ML', true),
  ('EC-1-BEC', 'EC', 1, 1, 'BEC', true),
  ('EC-3-AEC', 'EC', 2, 3, 'AEC', true),
  ('EC-3-DEC', 'EC', 2, 3, 'DEC', true),
  ('EC-3-MPMC', 'EC', 2, 3, 'MPMC', true),
  ('EC-5-VLSI', 'EC', 3, 5, 'VLSI', true),
  ('EC-5-DSP', 'EC', 3, 5, 'DSP', true),
  ('DSA-1-DTI', 'DSA', 1, 1, 'DTI', true)
on conflict (department_code, semester, subject_code) do nothing;

-- Map ONLY unambiguous existing teams to confirmed offerings; never guess legacy placeholder subjects
update public.teams t
set
  academic_year = ao.academic_year,
  subject_code = ao.subject_code,
  academic_offering_id = ao.id,
  academic_config_required = false
from public.academic_offerings ao
join public.academic_subjects s on s.code = ao.subject_code
where upper(trim(t.department)) = ao.department_code
  and t.semester = ao.semester
  and (
    upper(trim(t.subject)) = ao.subject_code
    or lower(trim(t.subject)) = lower(s.name)
    or upper(coalesce(trim(t.subject_code), '')) = ao.subject_code
  );

update public.teams t
set
  academic_year = coalesce(t.academic_year, case when t.semester is not null and t.semester > 0 then ceil(t.semester / 2.0)::integer else null end),
  academic_config_required = true
where t.academic_offering_id is null;

update public.team_members m
set
  semester = coalesce(m.semester, t.semester),
  academic_year = coalesce(m.academic_year, t.academic_year),
  subject_code = coalesce(m.subject_code, t.subject_code)
from public.teams t
where m.team_id = t.id;

-- Strict Row Level Security on new tables
alter table public.academic_departments enable row level security;
alter table public.academic_subjects enable row level security;
alter table public.academic_offerings enable row level security;
alter table public.subject_evaluation_criteria enable row level security;

revoke all on public.academic_departments from anon, authenticated;
revoke all on public.academic_subjects from anon, authenticated;
revoke all on public.academic_offerings from anon, authenticated;
revoke all on public.subject_evaluation_criteria from anon, authenticated;
