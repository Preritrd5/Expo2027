-- Normalized Judge-Room Assignment relationship for Innovnexus
-- Additive, non-destructive migration: preserves all existing judges, rooms, teams, and evaluations.

create table if not exists public.room_judge_assignments (
  id text primary key,
  room_id text references public.rooms (id) on delete cascade,
  room_no text not null,
  judge_id text not null references public.judges (id) on delete cascade,
  source text not null default 'manual' check (source in ('manual', 'auto')),
  assigned_by text,
  assigned_at timestamptz not null default now()
);

create unique index if not exists room_judge_assignments_room_judge_unique
  on public.room_judge_assignments (upper(room_no), judge_id);

create index if not exists room_judge_assignments_room_no_idx
  on public.room_judge_assignments (upper(room_no));

create index if not exists room_judge_assignments_judge_id_idx
  on public.room_judge_assignments (judge_id);

-- Enforce maximum of two distinct active judges per room for new auto-assignments
create or replace function public.enforce_auto_room_judge_limit()
returns trigger
language plpgsql
as $$
declare
  active_count integer;
begin
  if new.source = 'auto' then
    select count(distinct rja.judge_id)
      into active_count
      from public.room_judge_assignments rja
      join public.judges j on j.id = rja.judge_id
     where upper(rja.room_no) = upper(new.room_no)
       and rja.judge_id <> new.judge_id
       and j.is_active is distinct from false;

    if active_count >= 2 then
      raise exception 'Room % already has maximum two active judges assigned.', new.room_no
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_auto_room_judge_limit on public.room_judge_assignments;
create trigger trg_enforce_auto_room_judge_limit
  before insert or update on public.room_judge_assignments
  for each row
  execute function public.enforce_auto_room_judge_limit();

-- Non-destructive backfill from existing judges.assigned_rooms JSONB array
insert into public.room_judge_assignments (id, room_id, room_no, judge_id, source, assigned_at)
select
  'rja_' || md5(upper(trim(rm_text)) || ':' || j.id),
  r.id,
  coalesce(upper(r.room_no), upper(trim(rm_text))),
  j.id,
  'manual',
  coalesce(j.updated_at, j.created_at, now())
from public.judges j
cross join lateral jsonb_array_elements_text(coalesce(j.assigned_rooms, '[]'::jsonb)) as rm_text
left join public.rooms r on upper(r.room_no) = upper(trim(rm_text)) or r.id = trim(rm_text)
where trim(rm_text) <> ''
on conflict (upper(room_no), judge_id) do nothing;

alter table public.room_judge_assignments enable row level security;
revoke all on public.room_judge_assignments from anon, authenticated;
