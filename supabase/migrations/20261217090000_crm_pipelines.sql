-- CRM pipelines: one opportunity record for customers and pilot sites, sponsors and in-kind donors,
-- grant funders and partners, each with its own stages. Builds on crm_organizations, crm_contacts
-- and crm_interactions so existing companies, contacts and activity stay where they are.
begin;

alter table public.crm_contacts
  add column if not exists lifecycle text not null default 'active',
  add column if not exists source text check (source is null or char_length(source) <= 120),
  add column if not exists pipeline text,
  add column if not exists location text check (location is null or char_length(location) <= 200);

alter table public.crm_contacts drop constraint if exists crm_contacts_lifecycle_check;
alter table public.crm_contacts add constraint crm_contacts_lifecycle_check
  check (lifecycle in ('lead', 'qualified', 'active', 'inactive'));
alter table public.crm_contacts drop constraint if exists crm_contacts_pipeline_check;
alter table public.crm_contacts add constraint crm_contacts_pipeline_check
  check (pipeline is null or pipeline in ('customer', 'sponsor', 'grant', 'partner'));

create or replace function public.crm_stage_valid(pipeline text, stage text) returns boolean
language sql immutable as $$
  select case pipeline
    when 'customer' then stage in ('lead', 'qualified', 'site_visit', 'proposal', 'agreement', 'installed', 'lost')
    when 'sponsor' then stage in ('prospect', 'contacted', 'pitched', 'committed', 'received', 'lost')
    when 'grant' then stage in ('researching', 'preparing', 'submitted', 'awarded', 'reporting', 'declined')
    when 'partner' then stage in ('prospect', 'intro', 'discussing', 'agreement', 'active', 'ended')
    else false
  end
$$;

create table if not exists public.crm_opportunities (
  id uuid primary key default gen_random_uuid(),
  pipeline text not null check (pipeline in ('customer', 'sponsor', 'grant', 'partner')),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  stage text not null,
  organization_id uuid references public.crm_organizations(id) on delete set null,
  contact_id uuid references public.crm_contacts(id) on delete set null,
  grant_id uuid references public.grants(id) on delete set null,
  amount numeric(16,2) check (amount is null or amount >= 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  in_kind text check (in_kind is null or char_length(in_kind) <= 1000),
  expected_close date,
  next_step text check (next_step is null or char_length(next_step) <= 300),
  next_step_due date,
  source text check (source is null or char_length(source) <= 120),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  lost_reason text check (lost_reason is null or char_length(lost_reason) <= 1000),
  notes text check (notes is null or char_length(notes) <= 10000),
  owner_id text references public.profiles(id) on delete set null,
  stage_changed_at timestamptz not null default now(),
  created_by text not null default auth.uid()::text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint crm_opportunities_stage_check check (public.crm_stage_valid(pipeline, stage))
);

create index if not exists crm_opportunities_pipeline_idx on public.crm_opportunities(pipeline, stage);
create index if not exists crm_opportunities_org_idx on public.crm_opportunities(organization_id);
create index if not exists crm_opportunities_contact_idx on public.crm_opportunities(contact_id);
create index if not exists crm_opportunities_next_idx on public.crm_opportunities(next_step_due) where next_step_due is not null;

create table if not exists public.crm_opportunity_contacts (
  opportunity_id uuid not null references public.crm_opportunities(id) on delete cascade,
  contact_id uuid not null references public.crm_contacts(id) on delete cascade,
  role text not null default 'Stakeholder' check (char_length(btrim(role)) between 1 and 80),
  created_by text not null default auth.uid()::text,
  created_at timestamptz not null default now(),
  primary key (opportunity_id, contact_id)
);

alter table public.crm_interactions
  add column if not exists opportunity_id uuid references public.crm_opportunities(id) on delete cascade;
create index if not exists crm_interactions_opportunity_idx on public.crm_interactions(opportunity_id, occurred_at desc);
alter table public.crm_interactions drop constraint if exists crm_interactions_kind_check;
alter table public.crm_interactions add constraint crm_interactions_kind_check
  check (kind in ('note', 'call', 'email', 'meeting', 'follow_up', 'stage_change'));

-- A contract can belong to the opportunity it closes.
alter table public.customer_contracts
  add column if not exists opportunity_id uuid references public.crm_opportunities(id) on delete set null;
create index if not exists customer_contracts_opportunity_idx on public.customer_contracts(opportunity_id);

create or replace function public.crm_opportunity_stage_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.stage is distinct from old.stage then
    new.stage_changed_at = now();
    insert into public.crm_interactions (organization_id, contact_id, opportunity_id, kind, subject, created_by)
    values (new.organization_id, new.contact_id, new.id, 'stage_change',
      'Stage changed to ' || initcap(replace(new.stage, '_', ' ')), coalesce(auth.uid()::text, new.created_by));
  end if;
  return new;
end $$;

drop trigger if exists crm_opportunities_touch on public.crm_opportunities;
create trigger crm_opportunities_touch before update on public.crm_opportunities
  for each row execute function public.crm_touch_updated_at();
drop trigger if exists crm_opportunities_stage_log on public.crm_opportunities;
create trigger crm_opportunities_stage_log before update on public.crm_opportunities
  for each row execute function public.crm_opportunity_stage_log();

alter table public.crm_opportunities enable row level security;
alter table public.crm_opportunity_contacts enable row level security;
grant select, insert, update, delete on public.crm_opportunities to authenticated;
grant select, insert, update, delete on public.crm_opportunity_contacts to authenticated;

drop policy if exists "CRM opportunities read" on public.crm_opportunities;
create policy "CRM opportunities read" on public.crm_opportunities for select to authenticated
  using (public.has_app_access('customers', 'view'));
drop policy if exists "CRM opportunities create" on public.crm_opportunities;
create policy "CRM opportunities create" on public.crm_opportunities for insert to authenticated
  with check (public.has_app_access('customers', 'edit') and created_by = auth.uid()::text);
drop policy if exists "CRM opportunities edit" on public.crm_opportunities;
create policy "CRM opportunities edit" on public.crm_opportunities for update to authenticated
  using (public.has_app_access('customers', 'edit'))
  with check (public.has_app_access('customers', 'edit'));
drop policy if exists "CRM opportunities delete" on public.crm_opportunities;
create policy "CRM opportunities delete" on public.crm_opportunities for delete to authenticated
  using (public.has_app_access('customers', 'manage') or
    (public.has_app_access('customers', 'edit') and created_by = auth.uid()::text));

drop policy if exists "CRM stakeholders read" on public.crm_opportunity_contacts;
create policy "CRM stakeholders read" on public.crm_opportunity_contacts for select to authenticated
  using (public.has_app_access('customers', 'view'));
drop policy if exists "CRM stakeholders create" on public.crm_opportunity_contacts;
create policy "CRM stakeholders create" on public.crm_opportunity_contacts for insert to authenticated
  with check (public.has_app_access('customers', 'edit') and created_by = auth.uid()::text);
drop policy if exists "CRM stakeholders edit" on public.crm_opportunity_contacts;
create policy "CRM stakeholders edit" on public.crm_opportunity_contacts for update to authenticated
  using (public.has_app_access('customers', 'edit'))
  with check (public.has_app_access('customers', 'edit'));
drop policy if exists "CRM stakeholders delete" on public.crm_opportunity_contacts;
create policy "CRM stakeholders delete" on public.crm_opportunity_contacts for delete to authenticated
  using (public.has_app_access('customers', 'edit'));

commit;

notify pgrst, 'reload schema';
