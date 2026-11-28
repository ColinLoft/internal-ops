create table if not exists public.hardware_safety_incidents (
  id uuid primary key default gen_random_uuid(),
  incident_date date not null default current_date,
  incident_type text not null check (incident_type in ('flight', 'equipment', 'injury', 'near_miss', 'property_damage', 'environmental', 'other')),
  severity text not null check (severity in ('low', 'moderate', 'high', 'critical')),
  people_involved text not null default '' check (char_length(people_involved) <= 2000),
  description text not null check (char_length(trim(description)) between 1 and 5000),
  follow_up text not null default '' check (char_length(follow_up) <= 5000),
  status text not null default 'open' check (status in ('open', 'in_progress', 'closed')),
  created_by text not null default auth.uid()::text references public.profiles(id),
  updated_by text references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists hardware_safety_incidents_date_idx
  on public.hardware_safety_incidents (incident_date desc, created_at desc);
create index if not exists hardware_safety_incidents_status_idx
  on public.hardware_safety_incidents (status, incident_date desc);

drop trigger if exists hardware_safety_incidents_touch on public.hardware_safety_incidents;
create trigger hardware_safety_incidents_touch before update on public.hardware_safety_incidents
for each row execute function public.hardware_ops_touch();

alter table public.hardware_safety_incidents enable row level security;
revoke all on public.hardware_safety_incidents from anon, authenticated;
grant select, insert, update on public.hardware_safety_incidents to authenticated;

drop policy if exists "Staff read hardware safety incidents" on public.hardware_safety_incidents;
create policy "Staff read hardware safety incidents" on public.hardware_safety_incidents
for select to authenticated using (true);
drop policy if exists "Staff add hardware safety incidents" on public.hardware_safety_incidents;
create policy "Staff add hardware safety incidents" on public.hardware_safety_incidents
for insert to authenticated with check (created_by = auth.uid()::text);
drop policy if exists "Authors update hardware safety incidents" on public.hardware_safety_incidents;
drop policy if exists "Engineering editors update hardware safety incidents" on public.hardware_safety_incidents;
create policy "Engineering editors update hardware safety incidents" on public.hardware_safety_incidents
for update to authenticated using (true) with check (true);
drop policy if exists "Engineering access read boundary" on public.hardware_safety_incidents;
create policy "Engineering access read boundary" on public.hardware_safety_incidents
as restrictive for select to authenticated using (public.has_app_access('engineering', 'view'));
drop policy if exists "Engineering access insert boundary" on public.hardware_safety_incidents;
create policy "Engineering access insert boundary" on public.hardware_safety_incidents
as restrictive for insert to authenticated with check (public.has_app_access('engineering', 'edit'));
drop policy if exists "Engineering access update boundary" on public.hardware_safety_incidents;
create policy "Engineering access update boundary" on public.hardware_safety_incidents
as restrictive for update to authenticated using (public.has_app_access('engineering', 'edit'))
with check (public.has_app_access('engineering', 'edit'));

create table if not exists public.compliance_deadlines (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 200),
  deadline_type text not null check (deadline_type in ('sponsor_report', 'renewal', 'event')),
  due_date date not null,
  notes text not null default '' check (char_length(notes) <= 5000),
  status text not null default 'open' check (status in ('open', 'completed')),
  created_by text not null default auth.uid()::text references public.profiles(id),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'completed') = (completed_at is not null))
);

create index if not exists compliance_deadlines_due_idx
  on public.compliance_deadlines (due_date, status);

create or replace function public.compliance_deadlines_touch()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.created_by := old.created_by;
  end if;
  if new.status = 'completed' then
    new.completed_at := coalesce(new.completed_at, now());
  else
    new.completed_at := null;
  end if;
  return new;
end;
$$;
revoke all on function public.compliance_deadlines_touch() from public, anon, authenticated;

drop trigger if exists compliance_deadlines_touch on public.compliance_deadlines;
create trigger compliance_deadlines_touch before insert or update on public.compliance_deadlines
for each row execute function public.compliance_deadlines_touch();

alter table public.compliance_deadlines enable row level security;
revoke all on public.compliance_deadlines from anon, authenticated;
grant select, insert, update on public.compliance_deadlines to authenticated;

drop policy if exists "Finance staff read compliance deadlines" on public.compliance_deadlines;
create policy "Finance staff read compliance deadlines" on public.compliance_deadlines
for select to authenticated using (public.has_app_access('finance', 'view'));
drop policy if exists "Finance staff add compliance deadlines" on public.compliance_deadlines;
create policy "Finance staff add compliance deadlines" on public.compliance_deadlines
for insert to authenticated with check (
  created_by = auth.uid()::text and public.has_app_access('finance', 'edit')
);
drop policy if exists "Finance staff update compliance deadlines" on public.compliance_deadlines;
create policy "Finance staff update compliance deadlines" on public.compliance_deadlines
for update to authenticated using (public.has_app_access('finance', 'edit'))
with check (public.has_app_access('finance', 'edit'));

create or replace function public.notify_overdue_compliance_deadlines()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_created integer := 0;
begin
  if auth.uid() is null or not public.has_app_access('finance', 'view') then
    return 0;
  end if;

  insert into public.user_notifications
    (user_id, type, title, body, link_tab, link_path, target_id, dedupe_key)
  select
    d.created_by,
    'system',
    'Overdue compliance deadline: ' || d.title,
    coalesce(nullif(d.notes, ''), 'This deadline was due on ' || d.due_date::text || '.'),
    'calendar',
    '/calendar',
    d.id::text,
    'compliance-deadline:' || d.id::text || ':' || d.due_date::text
  from public.compliance_deadlines d
  join public.profiles p on p.id = d.created_by and coalesce(p.account_status, 'active') = 'active'
  where d.status = 'open' and d.due_date < current_date
  on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;

  get diagnostics v_created = row_count;
  return v_created;
end;
$$;
revoke all on function public.notify_overdue_compliance_deadlines() from public, anon;
grant execute on function public.notify_overdue_compliance_deadlines() to authenticated;

notify pgrst, 'reload schema';
