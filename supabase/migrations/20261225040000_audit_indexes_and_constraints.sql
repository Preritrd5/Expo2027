-- Comprehensive audit indexes, single-leader constraint, and strict RLS privileges
-- Backward-compatible: preserves all existing rows.

create unique index if not exists team_members_team_leader_unique
  on public.team_members (team_id)
  where is_leader = true;

create index if not exists teams_is_active_idx
  on public.teams (is_active)
  where is_active = true;

create index if not exists judges_is_active_idx
  on public.judges (is_active)
  where is_active = true;

create index if not exists volunteers_is_active_idx
  on public.volunteers (is_active)
  where is_active = true;

create index if not exists evaluations_submitted_team_idx
  on public.evaluations (team_id)
  where status = 'submitted';

revoke all on public.auth_sessions from anon, authenticated;
