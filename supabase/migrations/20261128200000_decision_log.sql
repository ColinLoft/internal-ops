create table if not exists public.team_decisions (
  id uuid primary key default gen_random_uuid(),
  decision_date date not null check (decision_date between date '2020-01-01' and date '2100-12-31'),
  decision text not null check (char_length(trim(decision)) between 1 and 500),
  rationale text not null check (char_length(trim(rationale)) between 1 and 4000),
  decided_by text not null check (char_length(trim(decided_by)) between 1 and 500),
  created_by text not null default auth.uid()::text references public.profiles(id),
  created_at timestamptz not null default now()
);

create index if not exists team_decisions_date_idx on public.team_decisions (decision_date desc, created_at desc, id);

alter table public.team_decisions enable row level security;
revoke all on public.team_decisions from anon, authenticated;
grant select, insert on public.team_decisions to authenticated;

drop policy if exists "Program staff read decisions" on public.team_decisions;
create policy "Program staff read decisions" on public.team_decisions
for select to authenticated using (public.has_app_access('programs', 'view'));

drop policy if exists "Program staff add decisions" on public.team_decisions;
create policy "Program staff add decisions" on public.team_decisions
for insert to authenticated with check (
  public.has_app_access('programs', 'edit') and created_by = auth.uid()::text
);

notify pgrst, 'reload schema';
