-- Extend evaluation_criteria, evaluations, and expo_settings for full Judge/Admin workflow
-- Backward-compatible: preserves all existing rows and defaults historical rows cleanly.

alter table public.expo_settings
  add column if not exists evaluation_config jsonb not null default '{"version":1,"published":true,"allowDecimals":false,"roundName":"Final Evaluation Round"}'::jsonb;

alter table public.evaluation_criteria
  add column if not exists is_active boolean not null default true,
  add column if not exists config_version integer not null default 1;

alter table public.evaluations
  add column if not exists evaluation_round text not null default 'Final Evaluation Round',
  add column if not exists criteria_version integer not null default 1,
  add column if not exists criteria_snapshot jsonb not null default '[]'::jsonb,
  add column if not exists status text not null default 'submitted' check (status in ('draft', 'submitted', 'reopened')),
  add column if not exists percentage numeric(6, 2) not null default 0,
  add column if not exists suggestions text not null default '',
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists submitted_at timestamptz,
  add column if not exists reopened_at timestamptz,
  add column if not exists reopened_by text,
  add column if not exists reopened_reason text,
  add column if not exists revision_count integer not null default 1,
  add column if not exists history jsonb not null default '[]'::jsonb;

update public.evaluations
set
  submitted_at = coalesce(submitted_at, updated_at),
  percentage = case
    when max_total > 0 then round((total_score / max_total) * 100.0, 2)
    else 0
  end
where submitted_at is null and status = 'submitted';

create index if not exists evaluations_status_idx
  on public.evaluations (status);

create index if not exists evaluations_judge_status_idx
  on public.evaluations (judge_id, status);
