-- Flown Legal: governance, contracts, compliance, insurance and risk, matters,
-- intellectual property, personnel records, documents, deadlines, tasks and an
-- append-only, hash-chained audit log. Every active staff member may view and
-- edit Legal; policies below enforce that on the server.

-- Access helpers -------------------------------------------------------------
create or replace function public.legal_member()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and exists (
    select 1 from public.profiles
    where id = auth.uid()::text and coalesce(account_status, 'active') = 'active'
  );
$$;
revoke all on function public.legal_member() from public, anon;
grant execute on function public.legal_member() to authenticated;

-- Contracts moved from CRM into Legal: Legal members or CRM users may work on them.
create or replace function public.legal_contract_access(p_min text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.legal_member() or public.has_app_access('customers', p_min);
$$;
revoke all on function public.legal_contract_access(text) from public, anon;
grant execute on function public.legal_contract_access(text) to authenticated;

create or replace function public.legal_touch()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Organization and governance ---------------------------------------------------
create table if not exists public.legal_entities (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 200),
  legal_name text not null default '',
  structure text not null default 'unincorporated_project' check (structure in (
    'unincorporated_project', 'fiscally_sponsored_project', 'nonprofit_corporation', 'llc', 'corporation', 'other')),
  status text not null default 'planning' check (status in (
    'planning', 'sponsored', 'formation_in_progress', 'incorporated', 'exemption_pending', 'exemption_recognized', 'inactive', 'dissolved')),
  jurisdiction text not null default '',
  formation_date date,
  ein text not null default '' check (length(ein) <= 20),
  tax_status text not null default 'not_applied' check (tax_status in (
    'not_applicable', 'not_applied', 'preparing', 'submitted', 'recognized', 'revoked')),
  irs_determination_date date,
  fiscal_sponsor_name text not null default '',
  fiscal_sponsor_org_id uuid references public.crm_organizations(id) on delete set null,
  registered_agent text not null default '',
  principal_address text not null default '',
  website text not null default '',
  is_primary boolean not null default false,
  notes text not null default '',
  created_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists legal_entities_one_primary on public.legal_entities (is_primary) where is_primary;

create table if not exists public.legal_documents (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 250),
  category text not null default 'other' check (category in (
    'governance', 'contracts', 'compliance', 'insurance', 'incidents', 'ip', 'personnel', 'aviation', 'operations', 'grants', 'other')),
  description text not null default '',
  status text not null default 'final' check (status in ('draft', 'final', 'signed', 'superseded', 'expired', 'archived')),
  tags text[] not null default '{}',
  owner_id text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  access_policy text not null default 'workspace' check (access_policy in ('workspace', 'restricted')),
  effective_date date,
  expires_on date,
  drive_item_id uuid references public.drive_items(id) on delete set null,
  current_version integer not null default 0,
  content_text text not null default '',
  created_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists legal_documents_category_idx on public.legal_documents (category, updated_at desc);

create table if not exists public.legal_document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.legal_documents(id) on delete cascade,
  version_number integer not null default 0,
  file_name text not null,
  storage_path text not null,
  mime_type text not null default 'application/octet-stream',
  file_size bigint,
  sha256 text not null default '',
  note text not null default '',
  uploaded_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (document_id, version_number)
);

create table if not exists public.legal_document_grants (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.legal_documents(id) on delete cascade,
  profile_id text not null references public.profiles(id) on delete cascade,
  level text not null default 'view' check (level in ('view', 'edit')),
  granted_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (document_id, profile_id)
);

create table if not exists public.legal_governance_records (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid references public.legal_entities(id) on delete set null,
  kind text not null check (kind in (
    'formation_document', 'articles', 'bylaws', 'board_meeting', 'resolution', 'officer_appointment',
    'membership_record', 'fiscal_sponsorship', 'tax_exemption', 'state_registration', 'annual_filing', 'policy', 'other')),
  title text not null check (length(trim(title)) between 1 and 250),
  description text not null default '',
  status text not null default 'draft' check (status in (
    'draft', 'pending', 'adopted', 'filed', 'active', 'superseded', 'expired', 'not_applicable')),
  authority text not null default '',
  reference text not null default '',
  effective_date date,
  due_date date,
  filed_date date,
  expires_on date,
  meeting_id uuid references public.meetings(id) on delete set null,
  document_id uuid references public.legal_documents(id) on delete set null,
  owner_id text references public.profiles(id) on delete set null,
  notes text not null default '',
  created_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists legal_governance_kind_idx on public.legal_governance_records (kind, updated_at desc);

create table if not exists public.legal_board_members (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid references public.legal_entities(id) on delete set null,
  person_name text not null check (length(trim(person_name)) between 1 and 200),
  profile_id text references public.profiles(id) on delete set null,
  body text not null default 'board' check (body in ('board', 'officer', 'member', 'advisory')),
  position text not null default 'director' check (position in (
    'director', 'chair', 'vice_chair', 'secretary', 'treasurer', 'president', 'executive_director', 'officer', 'member', 'advisor')),
  term_start date,
  term_end date,
  status text not null default 'active' check (status in ('nominated', 'active', 'former')),
  appointment_record_id uuid references public.legal_governance_records(id) on delete set null,
  notes text not null default '',
  created_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (term_start is null or term_end is null or term_end >= term_start)
);

-- Contracts: extend the existing contract records and their signing flow --------
create sequence if not exists public.legal_contract_ref_seq;

alter table public.customer_contracts
  add column if not exists reference_number text,
  add column if not exists notes text not null default '',
  add column if not exists grant_id uuid references public.grants(id) on delete set null,
  add column if not exists project_id uuid references public.program_projects(id) on delete set null;

alter table public.customer_contracts drop constraint if exists customer_contracts_contract_type_check;
alter table public.customer_contracts add constraint customer_contracts_contract_type_check check (contract_type in (
  'partnership', 'vendor', 'sponsorship', 'grant', 'nda', 'mou', 'service', 'equipment_loan', 'software_license',
  'contractor', 'employment', 'volunteer', 'property_access', 'research_development', 'other'));
alter table public.customer_contracts drop constraint if exists customer_contracts_status_check;
alter table public.customer_contracts add constraint customer_contracts_status_check check (status in (
  'draft', 'internal_review', 'legal_review', 'pending_signature', 'active', 'renewal_due', 'expired', 'ended'));

create or replace function public.legal_contract_reference()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.reference_number is null or trim(new.reference_number) = '' then
    new.reference_number := 'CTR-' || to_char(coalesce(new.created_at, now()), 'YYYY') || '-'
      || lpad(nextval('public.legal_contract_ref_seq')::text, 4, '0');
  end if;
  return new;
end;
$$;
drop trigger if exists legal_contract_reference on public.customer_contracts;
create trigger legal_contract_reference before insert or update of reference_number on public.customer_contracts
  for each row execute function public.legal_contract_reference();
update public.customer_contracts set reference_number = null where reference_number is null;
create unique index if not exists customer_contracts_reference_idx on public.customer_contracts (reference_number);

-- Review stages may go straight to signature; the signing functions accepted only drafts.
do $$
declare
  fn record;
  definition text;
begin
  for fn in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('create_customer_contract_signature_request', 'create_customer_contract_signature_request_v2',
        'mark_customer_contract_signature_request_sent', 'mark_customer_contract_signature_request_sent_v2')
  loop
    definition := pg_get_functiondef(fn.oid);
    if position($q$status not in ('draft', 'pending_signature')$q$ in definition) > 0 then
      execute replace(definition, $q$status not in ('draft', 'pending_signature')$q$,
        $q$status not in ('draft', 'internal_review', 'legal_review', 'pending_signature')$q$);
    end if;
  end loop;
end;
$$;

create table if not exists public.legal_contract_parties (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null references public.customer_contracts(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 200),
  party_role text not null default 'counterparty' check (party_role in ('flown', 'counterparty', 'guarantor', 'witness', 'other')),
  organization_id uuid references public.crm_organizations(id) on delete set null,
  contact_id uuid references public.crm_contacts(id) on delete set null,
  email text not null default '',
  signatory_name text not null default '',
  signatory_title text not null default '',
  signature_status text not null default 'pending' check (signature_status in ('not_required', 'pending', 'signed', 'declined')),
  signature_method text check (signature_method is null or signature_method in ('in_app', 'wet_ink', 'external', 'other')),
  signed_at timestamptz,
  notes text not null default '',
  created_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (signature_status <> 'signed' or signed_at is not null)
);

create table if not exists public.legal_contract_reviews (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null references public.customer_contracts(id) on delete cascade,
  reviewer_id text not null references public.profiles(id) on delete cascade,
  stage text not null default 'internal' check (stage in ('internal', 'legal')),
  status text not null default 'requested' check (status in ('requested', 'approved', 'changes_requested')),
  comment text not null default '',
  requested_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.legal_contract_amendments (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null references public.customer_contracts(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 250),
  summary text not null default '',
  effective_date date,
  file_id uuid references public.customer_contract_files(id) on delete set null,
  created_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.legal_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 200),
  kind text not null default 'contract' check (kind in ('contract', 'document')),
  category text not null default 'other',
  description text not null default '',
  body text not null check (length(body) between 1 and 200000),
  active boolean not null default true,
  created_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Regulatory compliance ---------------------------------------------------------
create table if not exists public.legal_compliance_requirements (
  id uuid primary key default gen_random_uuid(),
  area text not null check (area in ('organizational', 'aviation', 'operational')),
  topic text not null default '',
  name text not null check (length(trim(name)) between 1 and 250),
  authority text not null default '',
  reference text not null default '',
  description text not null default '',
  applicability text not null default 'not_reviewed' check (applicability in ('not_reviewed', 'applies_now', 'future_operations', 'not_applicable')),
  status text not null default 'not_reviewed' check (status in (
    'not_reviewed', 'applicable', 'in_progress', 'compliant', 'non_compliant', 'not_applicable', 'awaiting_verification')),
  owner_id text references public.profiles(id) on delete set null,
  due_date date,
  renewal_date date,
  notes text not null default '',
  last_reviewed_at timestamptz,
  last_reviewed_by text references public.profiles(id) on delete set null,
  verified_at timestamptz,
  verified_by text references public.profiles(id) on delete set null,
  verification_note text not null default '',
  created_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.legal_compliance_reviews (
  id uuid primary key default gen_random_uuid(),
  requirement_id uuid not null references public.legal_compliance_requirements(id) on delete cascade,
  reviewer_id text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  from_status text,
  to_status text not null,
  from_applicability text,
  to_applicability text not null,
  note text not null default '',
  evidence_document_id uuid references public.legal_documents(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Status and applicability change only through legal_review_requirement(), which
-- records who reviewed it and why. Compliance is never inferred from documents.
create or replace function public.legal_compliance_guard()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('legal.review', true), '') = 'on' then return new; end if;
  if tg_op = 'INSERT' then
    new.status := 'not_reviewed';
    new.applicability := 'not_reviewed';
    new.verified_at := null; new.verified_by := null; new.verification_note := '';
    new.last_reviewed_at := null; new.last_reviewed_by := null;
  else
    new.status := old.status;
    new.applicability := old.applicability;
    new.verified_at := old.verified_at; new.verified_by := old.verified_by;
    new.verification_note := old.verification_note;
    new.last_reviewed_at := old.last_reviewed_at; new.last_reviewed_by := old.last_reviewed_by;
  end if;
  return new;
end;
$$;
drop trigger if exists legal_compliance_guard on public.legal_compliance_requirements;
create trigger legal_compliance_guard before insert or update on public.legal_compliance_requirements
  for each row execute function public.legal_compliance_guard();

create or replace function public.legal_review_requirement(
  p_requirement_id uuid, p_status text, p_applicability text, p_note text, p_evidence_document_id uuid default null)
returns public.legal_compliance_requirements
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  current_row public.legal_compliance_requirements;
  result public.legal_compliance_requirements;
  note text := trim(coalesce(p_note, ''));
begin
  if not public.legal_member() then raise exception 'Legal access is required.' using errcode = '42501'; end if;
  select * into current_row from public.legal_compliance_requirements where id = p_requirement_id for update;
  if not found then raise exception 'Compliance requirement not found.'; end if;
  if p_status not in ('not_reviewed', 'applicable', 'in_progress', 'compliant', 'non_compliant', 'not_applicable', 'awaiting_verification') then
    raise exception 'Unknown compliance status.';
  end if;
  if p_applicability not in ('not_reviewed', 'applies_now', 'future_operations', 'not_applicable') then
    raise exception 'Unknown applicability.';
  end if;
  if length(note) < 10 then raise exception 'Describe what you reviewed (at least 10 characters).'; end if;
  if p_status = 'not_applicable' and p_applicability <> 'not_applicable' then
    raise exception 'A requirement marked Not Applicable must also be determined not to apply.';
  end if;
  if p_applicability = 'not_applicable' and p_status <> 'not_applicable' then
    raise exception 'Set the status to Not Applicable when the requirement does not apply.';
  end if;
  if p_status = 'compliant' and p_applicability = 'not_reviewed' then
    raise exception 'Determine applicability before verifying compliance.';
  end if;
  if p_evidence_document_id is not null and not exists (select 1 from public.legal_documents where id = p_evidence_document_id) then
    raise exception 'Evidence document not found.';
  end if;

  perform set_config('legal.review', 'on', true);
  update public.legal_compliance_requirements set
    status = p_status,
    applicability = p_applicability,
    last_reviewed_at = now(),
    last_reviewed_by = auth.uid()::text,
    verified_at = case when p_status = 'compliant' then now() else null end,
    verified_by = case when p_status = 'compliant' then auth.uid()::text else null end,
    verification_note = case when p_status = 'compliant' then note else '' end
  where id = p_requirement_id
  returning * into result;
  perform set_config('legal.review', 'off', true);

  insert into public.legal_compliance_reviews (requirement_id, from_status, to_status, from_applicability, to_applicability, note, evidence_document_id)
  values (p_requirement_id, current_row.status, p_status, current_row.applicability, p_applicability, note, p_evidence_document_id);
  return result;
end;
$$;
revoke all on function public.legal_review_requirement(uuid, text, text, text, uuid) from public, anon;
grant execute on function public.legal_review_requirement(uuid, text, text, text, uuid) to authenticated;

-- Insurance and risk ---------------------------------------------------------------
create table if not exists public.legal_insurance_policies (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in (
    'general_liability', 'aviation_liability', 'aircraft_hull', 'directors_officers', 'cyber', 'workers_comp', 'equipment', 'property', 'other')),
  provider text not null check (length(trim(provider)) between 1 and 200),
  policy_number text not null default '',
  policy_type text not null default '',
  coverage_limits text not null default '',
  deductible text not null default '',
  premium numeric(14,2) check (premium is null or premium >= 0),
  effective_date date,
  expiration_date date,
  named_insured text not null default '',
  agent_name text not null default '',
  agent_email text not null default '',
  agent_phone text not null default '',
  renewal_status text not null default 'not_started' check (renewal_status in ('not_started', 'in_progress', 'renewed', 'not_renewing')),
  status text not null default 'pending' check (status in ('quote', 'pending', 'active', 'expired', 'cancelled')),
  related_assets text not null default '',
  owner_id text references public.profiles(id) on delete set null,
  notes text not null default '',
  created_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (effective_date is null or expiration_date is null or expiration_date >= effective_date)
);

create table if not exists public.legal_risks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 250),
  description text not null default '',
  category text not null default 'operational' check (category in (
    'aviation', 'operational', 'legal', 'financial', 'safety', 'privacy', 'reputational', 'environmental', 'other')),
  likelihood integer not null default 3 check (likelihood between 1 and 5),
  severity integer not null default 3 check (severity between 1 and 5),
  score integer generated always as (likelihood * severity) stored,
  risk_level text generated always as (case
    when likelihood * severity >= 15 then 'critical'
    when likelihood * severity >= 10 then 'high'
    when likelihood * severity >= 5 then 'medium'
    else 'low' end) stored,
  mitigation text not null default '',
  owner_id text references public.profiles(id) on delete set null,
  review_date date,
  status text not null default 'open' check (status in ('open', 'mitigating', 'accepted', 'closed')),
  created_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Incidents and legal matters ------------------------------------------------------
create sequence if not exists public.legal_matter_ref_seq;
create table if not exists public.legal_matters (
  id uuid primary key default gen_random_uuid(),
  reference_number text unique,
  kind text not null default 'incident' check (kind in ('incident', 'matter')),
  category text not null default 'other' check (category in (
    'aircraft_incident', 'property_damage', 'personal_injury', 'equipment_failure', 'operational_dispute', 'privacy_incident',
    'contract_dispute', 'insurance_claim', 'regulatory_inquiry', 'complaint', 'other')),
  title text not null check (length(trim(title)) between 1 and 250),
  occurred_on date,
  location text not null default '',
  description text not null default '',
  people_involved text not null default '',
  related_operation text not null default '',
  flown_record_id uuid references public.flown_records(id) on delete set null,
  insurance_claim_ref text not null default '',
  owner_id text references public.profiles(id) on delete set null,
  severity text not null default 'medium' check (severity in ('low', 'medium', 'high', 'critical')),
  status text not null default 'open' check (status in ('open', 'investigating', 'awaiting_response', 'resolved', 'closed')),
  follow_up text not null default '',
  notes text not null default '',
  closed_at timestamptz,
  created_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.legal_matter_reference()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.reference_number is null or trim(new.reference_number) = '' then
    new.reference_number := case when new.kind = 'incident' then 'INC-' else 'MAT-' end
      || to_char(coalesce(new.created_at, now()), 'YYYY') || '-' || lpad(nextval('public.legal_matter_ref_seq')::text, 4, '0');
  end if;
  if new.status in ('resolved', 'closed') and new.closed_at is null then new.closed_at := now(); end if;
  if new.status not in ('resolved', 'closed') then new.closed_at := null; end if;
  return new;
end;
$$;
drop trigger if exists legal_matter_reference on public.legal_matters;
create trigger legal_matter_reference before insert or update on public.legal_matters
  for each row execute function public.legal_matter_reference();

create table if not exists public.legal_claims (
  id uuid primary key default gen_random_uuid(),
  policy_id uuid references public.legal_insurance_policies(id) on delete set null,
  matter_id uuid references public.legal_matters(id) on delete set null,
  title text not null check (length(trim(title)) between 1 and 250),
  claim_number text not null default '',
  date_of_loss date,
  reported_on date,
  status text not null default 'preparing' check (status in ('preparing', 'filed', 'open', 'paid', 'denied', 'closed')),
  amount_claimed numeric(14,2) check (amount_claimed is null or amount_claimed >= 0),
  amount_paid numeric(14,2) check (amount_paid is null or amount_paid >= 0),
  adjuster text not null default '',
  notes text not null default '',
  created_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.legal_holds (
  id uuid primary key default gen_random_uuid(),
  matter_id uuid references public.legal_matters(id) on delete restrict,
  title text not null check (length(trim(title)) between 1 and 250),
  scope text not null default '',
  custodians text not null default '',
  status text not null default 'active' check (status in ('active', 'released')),
  issued_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  issued_at timestamptz not null default now(),
  released_by text references public.profiles(id) on delete set null,
  released_at timestamptz,
  release_reason text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status = 'active' or length(trim(release_reason)) >= 5)
);

create table if not exists public.legal_hold_items (
  id uuid primary key default gen_random_uuid(),
  hold_id uuid not null references public.legal_holds(id) on delete restrict,
  record_type text not null check (record_type in ('document', 'contract', 'matter', 'contract_file')),
  record_id uuid not null,
  added_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (hold_id, record_type, record_id)
);

create or replace function public.legal_hold_blocks_delete()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  kind text := tg_argv[0];
  held_type text := case when tg_argv[0] = 'document_version' then 'document' else tg_argv[0] end;
  held_id uuid;
begin
  if kind = 'document_version' then held_id := old.document_id; else held_id := old.id; end if;
  if exists (
    select 1 from public.legal_hold_items item join public.legal_holds hold on hold.id = item.hold_id
    where hold.status = 'active' and item.record_type = held_type and item.record_id = held_id
  ) then
    raise exception 'This record is preserved under an active legal hold and cannot be deleted.' using errcode = '42501';
  end if;
  if kind = 'matter' and exists (select 1 from public.legal_holds where matter_id = held_id and status = 'active') then
    raise exception 'This matter has an active legal hold and cannot be deleted.' using errcode = '42501';
  end if;
  return old;
end;
$$;
drop trigger if exists legal_hold_documents on public.legal_documents;
create trigger legal_hold_documents before delete on public.legal_documents for each row execute function public.legal_hold_blocks_delete('document');
drop trigger if exists legal_hold_document_versions on public.legal_document_versions;
create trigger legal_hold_document_versions before delete on public.legal_document_versions for each row execute function public.legal_hold_blocks_delete('document_version');
drop trigger if exists legal_hold_matters on public.legal_matters;
create trigger legal_hold_matters before delete on public.legal_matters for each row execute function public.legal_hold_blocks_delete('matter');
drop trigger if exists legal_hold_contracts on public.customer_contracts;
create trigger legal_hold_contracts before delete on public.customer_contracts for each row execute function public.legal_hold_blocks_delete('contract');

-- Intellectual property --------------------------------------------------------------
create table if not exists public.legal_ip_records (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in (
    'trademark', 'brand_asset', 'patent_application', 'invention_disclosure', 'copyright', 'software', 'engineering_design',
    'cad_file', 'technical_documentation', 'license', 'confidential_information')),
  title text not null check (length(trim(title)) between 1 and 250),
  description text not null default '',
  creators text not null default '',
  ownership text not null default '',
  created_on date,
  filing_date date,
  registration_number text not null default '',
  jurisdiction text not null default '',
  status text not null default 'documented' check (status in (
    'documented', 'pending', 'filed', 'registered', 'granted', 'active', 'licensed', 'abandoned', 'expired')),
  licensing text not null default '',
  renewal_date date,
  project_id uuid references public.program_projects(id) on delete set null,
  confidential boolean not null default false,
  disclosure_status text check (disclosure_status is null or disclosure_status in ('draft', 'submitted', 'under_review', 'decided')),
  public_disclosure_planned date,
  prior_disclosures text not null default '',
  decision text check (decision is null or decision in ('file_patent', 'trade_secret', 'publish', 'defer', 'abandon')),
  decision_note text not null default '',
  submitted_at timestamptz,
  decided_by text references public.profiles(id) on delete set null,
  decided_at timestamptz,
  owner_id text references public.profiles(id) on delete set null,
  notes text not null default '',
  created_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Invention disclosures move draft -> submitted -> under review -> decided.
create or replace function public.legal_ip_disclosure_guard()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare
  old_step text := case when tg_op = 'UPDATE' then old.disclosure_status else null end;
begin
  if new.category = 'invention_disclosure' and new.disclosure_status is null then new.disclosure_status := 'draft'; end if;
  if new.disclosure_status is distinct from old_step and old_step is not null then
    if not ((old_step = 'draft' and new.disclosure_status = 'submitted')
      or (old_step = 'submitted' and new.disclosure_status in ('under_review', 'draft'))
      or (old_step = 'under_review' and new.disclosure_status in ('decided', 'submitted'))
      or (old_step = 'decided' and new.disclosure_status = 'under_review')) then
      raise exception 'Invention disclosures move draft, submitted, under review, then decided.';
    end if;
  end if;
  if new.disclosure_status = 'submitted' and old_step is distinct from 'submitted' then new.submitted_at := now(); end if;
  if new.disclosure_status = 'decided' then
    if new.decision is null or length(trim(new.decision_note)) < 5 then
      raise exception 'Record the decision and its reasoning before closing a disclosure.';
    end if;
    if old_step is distinct from 'decided' then new.decided_by := auth.uid()::text; new.decided_at := now(); end if;
  elsif new.disclosure_status is not null then
    new.decision := null; new.decided_by := null; new.decided_at := null;
  end if;
  return new;
end;
$$;
drop trigger if exists legal_ip_disclosure_guard on public.legal_ip_records;
create trigger legal_ip_disclosure_guard before insert or update on public.legal_ip_records
  for each row execute function public.legal_ip_disclosure_guard();

create table if not exists public.legal_ip_contributors (
  id uuid primary key default gen_random_uuid(),
  ip_id uuid not null references public.legal_ip_records(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 200),
  profile_id text references public.profiles(id) on delete set null,
  contribution text not null default '',
  assignment_status text not null default 'missing' check (assignment_status in ('not_required', 'missing', 'requested', 'signed')),
  assignment_document_id uuid references public.legal_documents(id) on delete set null,
  signed_on date,
  created_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- People and personnel (no sensitive personal identifiers are collected) ----------------
create table if not exists public.legal_people (
  id uuid primary key default gen_random_uuid(),
  profile_id text unique references public.profiles(id) on delete set null,
  full_name text not null check (length(trim(full_name)) between 1 and 200),
  category text not null check (category in ('leadership', 'officer', 'board', 'employee', 'contractor', 'volunteer', 'advisor', 'intern')),
  title text not null default '',
  email text not null default '',
  start_date date,
  end_date date,
  status text not null default 'active' check (status in ('onboarding', 'active', 'former')),
  notes text not null default '',
  created_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.legal_person_requirements (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.legal_people(id) on delete cascade,
  kind text not null check (kind in (
    'appointment', 'confidentiality', 'ip_assignment', 'volunteer_agreement', 'contractor_agreement', 'conflict_of_interest',
    'code_of_conduct', 'certification', 'training', 'other')),
  title text not null check (length(trim(title)) between 1 and 250),
  status text not null default 'missing' check (status in ('missing', 'requested', 'received', 'expired', 'not_required')),
  document_id uuid references public.legal_documents(id) on delete set null,
  contract_id uuid references public.customer_contracts(id) on delete set null,
  completed_on date,
  expires_on date,
  notes text not null default '',
  created_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Links between legal records and the rest of Flown ------------------------------------
create table if not exists public.legal_links (
  id uuid primary key default gen_random_uuid(),
  source_type text not null check (source_type in (
    'contract', 'governance', 'board_member', 'entity', 'compliance', 'policy', 'risk', 'claim', 'matter', 'hold', 'ip', 'person', 'document')),
  source_id uuid not null,
  target_type text not null check (target_type in (
    'contract', 'governance', 'compliance', 'policy', 'risk', 'claim', 'matter', 'ip', 'person', 'document',
    'crm_organization', 'crm_contact', 'grant', 'project', 'meeting', 'flown_record', 'drive_item', 'profile')),
  target_id text not null,
  note text not null default '',
  created_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (source_type, source_id, target_type, target_id)
);
create index if not exists legal_links_target_idx on public.legal_links (target_type, target_id);

-- Deadlines, tasks and reminders -----------------------------------------------------------
create table if not exists public.legal_deadlines (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 250),
  kind text not null default 'other' check (kind in (
    'contract_expiration', 'contract_renewal', 'insurance_renewal', 'regulatory_filing', 'annual_report',
    'certification_renewal', 'compliance_review', 'ip_renewal', 'risk_review', 'other')),
  due_on date not null,
  source_type text,
  source_id uuid,
  owner_id text references public.profiles(id) on delete set null,
  status text not null default 'open' check (status in ('open', 'done', 'dismissed')),
  reminder_days integer[] not null default '{30,7,1}' check (cardinality(reminder_days) <= 8),
  auto boolean not null default false,
  notes text not null default '',
  completed_at timestamptz,
  completed_by text references public.profiles(id) on delete set null,
  created_by text references public.profiles(id) on delete set null default auth.uid()::text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists legal_deadlines_auto_idx on public.legal_deadlines (source_type, source_id, kind) where auto;
create index if not exists legal_deadlines_due_idx on public.legal_deadlines (status, due_on);

create table if not exists public.legal_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 250),
  description text not null default '',
  source_type text,
  source_id uuid,
  owner_id text references public.profiles(id) on delete set null,
  due_on date,
  priority text not null default 'normal' check (priority in ('normal', 'high')),
  status text not null default 'open' check (status in ('open', 'done')),
  completed_at timestamptz,
  completed_by text references public.profiles(id) on delete set null,
  created_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.legal_completion_stamp()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.status = 'done' and (tg_op = 'INSERT' or old.status is distinct from 'done') then
    new.completed_at := now(); new.completed_by := auth.uid()::text;
  elsif new.status <> 'done' then
    new.completed_at := null; new.completed_by := null;
  end if;
  return new;
end;
$$;
drop trigger if exists legal_tasks_completion on public.legal_tasks;
create trigger legal_tasks_completion before insert or update on public.legal_tasks for each row execute function public.legal_completion_stamp();
drop trigger if exists legal_deadlines_completion on public.legal_deadlines;
create trigger legal_deadlines_completion before insert or update on public.legal_deadlines for each row execute function public.legal_completion_stamp();

-- Dated fields on legal records keep a matching deadline up to date.
create or replace function public.legal_sync_deadline(
  p_source_type text, p_source_id uuid, p_kind text, p_title text, p_due date, p_owner text, p_active boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_due is null or not p_active then
    update public.legal_deadlines set status = 'dismissed', updated_at = now()
    where auto and source_type = p_source_type and source_id = p_source_id and kind = p_kind and status = 'open';
    return;
  end if;
  insert into public.legal_deadlines (title, kind, due_on, source_type, source_id, owner_id, auto, created_by)
  values (left(p_title, 250), p_kind, p_due, p_source_type, p_source_id, p_owner, true, p_owner)
  on conflict (source_type, source_id, kind) where auto do update set
    title = excluded.title,
    owner_id = coalesce(excluded.owner_id, legal_deadlines.owner_id),
    status = case when legal_deadlines.due_on <> excluded.due_on or legal_deadlines.status = 'dismissed' then 'open' else legal_deadlines.status end,
    due_on = excluded.due_on,
    updated_at = now();
end;
$$;
revoke all on function public.legal_sync_deadline(text, uuid, text, text, date, text, boolean) from public, anon, authenticated;

create or replace function public.legal_deadline_triggers()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    delete from public.legal_deadlines where auto and source_id = old.id;
    return old;
  end if;
  if tg_table_name = 'customer_contracts' then
    perform public.legal_sync_deadline('contract', new.id, 'contract_expiration', 'Contract expires: ' || new.name, new.end_date,
      coalesce(new.owner_id, new.created_by), new.status not in ('ended', 'expired'));
    perform public.legal_sync_deadline('contract', new.id, 'contract_renewal', 'Contract renewal: ' || new.name, new.renewal_date,
      coalesce(new.owner_id, new.created_by), new.status not in ('ended', 'expired'));
  elsif tg_table_name = 'legal_insurance_policies' then
    perform public.legal_sync_deadline('policy', new.id, 'insurance_renewal', 'Insurance renewal: ' || new.provider
      || case when new.policy_number <> '' then ' ' || new.policy_number else '' end, new.expiration_date,
      coalesce(new.owner_id, new.created_by), new.status not in ('cancelled') and new.renewal_status <> 'not_renewing');
  elsif tg_table_name = 'legal_compliance_requirements' then
    perform public.legal_sync_deadline('compliance', new.id, 'regulatory_filing', 'Compliance due: ' || new.name, new.due_date,
      coalesce(new.owner_id, new.created_by), new.status <> 'not_applicable');
    perform public.legal_sync_deadline('compliance', new.id, 'compliance_review', 'Compliance renewal: ' || new.name, new.renewal_date,
      coalesce(new.owner_id, new.created_by), new.status <> 'not_applicable');
  elsif tg_table_name = 'legal_governance_records' then
    perform public.legal_sync_deadline('governance', new.id,
      case when new.kind in ('annual_filing', 'state_registration') then 'annual_report' else 'regulatory_filing' end,
      'Filing due: ' || new.title, new.due_date, coalesce(new.owner_id, new.created_by), new.status not in ('filed', 'superseded', 'not_applicable'));
  elsif tg_table_name = 'legal_ip_records' then
    perform public.legal_sync_deadline('ip', new.id, 'ip_renewal', 'IP renewal: ' || new.title, new.renewal_date,
      coalesce(new.owner_id, new.created_by), new.status not in ('abandoned', 'expired'));
  elsif tg_table_name = 'legal_person_requirements' then
    perform public.legal_sync_deadline('person_requirement', new.id, 'certification_renewal', 'Renewal: ' || new.title, new.expires_on,
      (select coalesce(p.profile_id, p.created_by) from public.legal_people p where p.id = new.person_id), new.status <> 'not_required');
  elsif tg_table_name = 'legal_risks' then
    perform public.legal_sync_deadline('risk', new.id, 'risk_review', 'Risk review: ' || new.title, new.review_date,
      coalesce(new.owner_id, new.created_by), new.status <> 'closed');
  end if;
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['customer_contracts', 'legal_insurance_policies', 'legal_compliance_requirements', 'legal_governance_records',
    'legal_ip_records', 'legal_person_requirements', 'legal_risks'] loop
    execute format('drop trigger if exists legal_deadlines_sync on public.%I', t);
    execute format('create trigger legal_deadlines_sync after insert or update or delete on public.%I for each row execute function public.legal_deadline_triggers()', t);
  end loop;
end;
$$;

do $$
declare c record;
begin
  for c in select * from public.customer_contracts loop
    perform public.legal_sync_deadline('contract', c.id, 'contract_expiration', 'Contract expires: ' || c.name, c.end_date,
      coalesce(c.owner_id, c.created_by), c.status not in ('ended', 'expired'));
    perform public.legal_sync_deadline('contract', c.id, 'contract_renewal', 'Contract renewal: ' || c.name, c.renewal_date,
      coalesce(c.owner_id, c.created_by), c.status not in ('ended', 'expired'));
  end loop;
end;
$$;

-- Notifications: reviewers and task owners hear about new work; owners get reminders.
create or replace function public.legal_notify(p_user text, p_title text, p_body text, p_path text, p_key text, p_type text default 'task')
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_user is null then return; end if;
  insert into public.user_notifications (user_id, type, title, body, link_tab, link_path, actor_id, actor_name, dedupe_key)
  values (p_user, p_type, left(p_title, 200), left(coalesce(p_body, ''), 500), 'company', p_path, auth.uid()::text,
    (select name from public.profiles where id = auth.uid()::text), p_key)
  on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
end;
$$;
revoke all on function public.legal_notify(text, text, text, text, text, text) from public, anon, authenticated;

create or replace function public.legal_assignment_notify()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_table_name = 'legal_contract_reviews' then
    if tg_op = 'INSERT' and new.reviewer_id is distinct from auth.uid()::text then
      perform public.legal_notify(new.reviewer_id, 'Contract review requested',
        (select name from public.customer_contracts where id = new.contract_id), '/legal/contracts/' || new.contract_id, 'legal-review:' || new.id);
    elsif tg_op = 'UPDATE' and new.status is distinct from old.status and new.requested_by is distinct from auth.uid()::text then
      perform public.legal_notify(new.requested_by, 'Contract review ' || replace(new.status, '_', ' '),
        (select name from public.customer_contracts where id = new.contract_id), '/legal/contracts/' || new.contract_id, 'legal-review:' || new.id || ':' || new.status);
    end if;
  elsif tg_table_name = 'legal_tasks' then
    if new.owner_id is not null and new.owner_id is distinct from auth.uid()::text
      and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id) then
      perform public.legal_notify(new.owner_id, 'Legal task assigned to you', new.title, '/legal/attention', 'legal-task:' || new.id || ':' || new.owner_id);
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists legal_reviews_notify on public.legal_contract_reviews;
create trigger legal_reviews_notify after insert or update on public.legal_contract_reviews for each row execute function public.legal_assignment_notify();
drop trigger if exists legal_tasks_notify on public.legal_tasks;
create trigger legal_tasks_notify after insert or update on public.legal_tasks for each row execute function public.legal_assignment_notify();

-- Only the assigned reviewer records a decision.
create or replace function public.legal_review_guard()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.status is distinct from old.status then
    if new.reviewer_id is distinct from auth.uid()::text then raise exception 'Only the assigned reviewer can record a decision.' using errcode = '42501'; end if;
    new.decided_at := case when new.status = 'requested' then null else now() end;
  end if;
  new.reviewer_id := old.reviewer_id;
  new.contract_id := old.contract_id;
  new.requested_by := old.requested_by;
  return new;
end;
$$;
drop trigger if exists legal_review_guard on public.legal_contract_reviews;
create trigger legal_review_guard before update on public.legal_contract_reviews for each row execute function public.legal_review_guard();

create or replace function public.legal_send_deadline_reminders()
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  d record;
  days integer;
  sent integer := 0;
begin
  for d in select * from public.legal_deadlines where status = 'open' and due_on <= current_date + 120 loop
    days := d.due_on - current_date;
    if days < 0 then
      -- Overdue items repeat weekly so they stay visible without flooding inboxes.
      if (-days) % 7 = 1 then
        perform public.legal_notify(coalesce(d.owner_id, d.created_by), 'Overdue: ' || d.title,
          'Was due ' || to_char(d.due_on, 'Mon DD, YYYY'), '/legal/deadlines', 'legal-deadline:' || d.id || ':overdue:' || current_date, 'calendar');
        sent := sent + 1;
      end if;
    elsif days = any(d.reminder_days) or days = 0 then
      perform public.legal_notify(coalesce(d.owner_id, d.created_by),
        case when days = 0 then 'Due today: ' else 'Due in ' || days || ' day' || case when days = 1 then '' else 's' end || ': ' end || d.title,
        'Due ' || to_char(d.due_on, 'Mon DD, YYYY'), '/legal/deadlines', 'legal-deadline:' || d.id || ':' || d.due_on || ':' || days, 'calendar');
      sent := sent + 1;
    end if;
  end loop;
  return sent;
end;
$$;
revoke all on function public.legal_send_deadline_reminders() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'legal-deadline-reminders';
    perform cron.schedule('legal-deadline-reminders', '0 15 * * *', 'select public.legal_send_deadline_reminders()');
  end if;
end;
$$;

-- Audit log: append-only and hash-chained ----------------------------------------------
create table if not exists public.legal_audit_events (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default clock_timestamp(),
  actor_id text,
  actor_name text not null default '',
  action text not null,
  record_type text not null,
  record_id text,
  record_label text not null default '',
  changes jsonb not null default '{}'::jsonb,
  prev_hash text not null default '',
  hash text not null
);
create index if not exists legal_audit_record_idx on public.legal_audit_events (record_type, record_id, occurred_at desc);
create index if not exists legal_audit_time_idx on public.legal_audit_events (occurred_at desc);

create or replace function public.legal_audit_write(
  p_action text, p_record_type text, p_record_id text, p_label text, p_changes jsonb)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  previous text;
  actor text := auth.uid()::text;
  actor_label text;
  stamp timestamptz := clock_timestamp();
  digest_input text;
begin
  perform pg_advisory_xact_lock(hashtext('legal_audit_events'));
  select hash into previous from public.legal_audit_events order by id desc limit 1;
  previous := coalesce(previous, '');
  select name into actor_label from public.profiles where id = actor;
  actor_label := coalesce(actor_label, case when actor is null then 'System' else 'Unknown user' end);
  digest_input := concat_ws('|', previous, stamp::text, coalesce(actor, ''), p_action, p_record_type, coalesce(p_record_id, ''),
    coalesce(p_label, ''), coalesce(p_changes, '{}'::jsonb)::text);
  insert into public.legal_audit_events (occurred_at, actor_id, actor_name, action, record_type, record_id, record_label, changes, prev_hash, hash)
  values (stamp, actor, actor_label, p_action, p_record_type, p_record_id, left(coalesce(p_label, ''), 250), coalesce(p_changes, '{}'::jsonb),
    previous, encode(extensions.digest(digest_input, 'sha256'), 'hex'));
end;
$$;
revoke all on function public.legal_audit_write(text, text, text, text, jsonb) from public, anon, authenticated;

create or replace function public.legal_audit_immutable()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'Legal audit events cannot be changed or deleted.' using errcode = '42501';
end;
$$;
drop trigger if exists legal_audit_immutable on public.legal_audit_events;
create trigger legal_audit_immutable before update or delete on public.legal_audit_events
  for each row execute function public.legal_audit_immutable();
drop trigger if exists legal_audit_no_truncate on public.legal_audit_events;
create trigger legal_audit_no_truncate before truncate on public.legal_audit_events
  for each statement execute function public.legal_audit_immutable();

create or replace function public.legal_audit_trigger()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  record_type text := tg_argv[0];
  row_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) else null end;
  row_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) else null end;
  row_any jsonb := coalesce(row_new, row_old);
  label text := coalesce(row_any->>'title', row_any->>'name', row_any->>'full_name', row_any->>'person_name',
    row_any->>'file_name', row_any->>'provider', row_any->>'signer_name', row_any->>'target_type', '');
  changes jsonb := '{}'::jsonb;
  action text;
  key text;
begin
  if tg_op = 'UPDATE' then
    for key in select jsonb_object_keys(row_new) loop
      if key not in ('updated_at', 'content_text', 'search') and row_new->key is distinct from row_old->key then
        changes := changes || jsonb_build_object(key, jsonb_build_object('from', row_old->key, 'to', row_new->key));
      end if;
    end loop;
    if changes = '{}'::jsonb then return new; end if;
    action := case
      when record_type = 'contract_review' and changes ? 'status' then 'approval'
      when changes ? 'status' then 'status_change'
      else 'update' end;
  elsif tg_op = 'INSERT' then
    action := case record_type
      when 'document_version' then 'upload'
      when 'contract_file' then 'upload'
      when 'signature' then 'signature'
      when 'document_grant' then 'permission_change'
      when 'compliance_review' then 'compliance_review'
      else 'create' end;
    changes := jsonb_strip_nulls(row_new - 'content_text');
  else
    action := case when record_type = 'document_grant' then 'permission_change' else 'delete' end;
    changes := jsonb_strip_nulls(row_old - 'content_text');
  end if;
  perform public.legal_audit_write(action, record_type, row_any->>'id', label, changes);
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

do $$
declare
  pair text[];
begin
  foreach pair slice 1 in array array[
    array['legal_entities', 'entity'], array['legal_governance_records', 'governance'], array['legal_board_members', 'board_member'],
    array['customer_contracts', 'contract'], array['customer_contract_files', 'contract_file'], array['customer_contract_signature_events', 'signature'],
    array['legal_contract_parties', 'contract_party'], array['legal_contract_reviews', 'contract_review'], array['legal_contract_amendments', 'contract_amendment'],
    array['legal_templates', 'template'], array['legal_compliance_requirements', 'compliance'], array['legal_compliance_reviews', 'compliance_review'],
    array['legal_insurance_policies', 'policy'], array['legal_risks', 'risk'], array['legal_claims', 'claim'], array['legal_matters', 'matter'],
    array['legal_holds', 'hold'], array['legal_hold_items', 'hold_item'], array['legal_ip_records', 'ip'], array['legal_ip_contributors', 'ip_contributor'],
    array['legal_people', 'person'], array['legal_person_requirements', 'person_requirement'], array['legal_documents', 'document'],
    array['legal_document_versions', 'document_version'], array['legal_document_grants', 'document_grant'], array['legal_links', 'link'],
    array['legal_deadlines', 'deadline'], array['legal_tasks', 'task']
  ] loop
    execute format('drop trigger if exists legal_audit on public.%I', pair[1]);
    execute format('create trigger legal_audit after insert or update or delete on public.%I for each row execute function public.legal_audit_trigger(%L)', pair[1], pair[2]);
  end loop;
end;
$$;

-- Viewing a restricted document or sharing records with the Legal Assistant is logged.
create or replace function public.legal_log_access(p_record_type text, p_record_id text, p_label text, p_purpose text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.legal_member() then raise exception 'Legal access is required.' using errcode = '42501'; end if;
  if p_purpose not in ('view', 'download', 'assistant') then raise exception 'Unknown access purpose.'; end if;
  perform public.legal_audit_write('access', left(p_record_type, 40), left(p_record_id, 80), left(coalesce(p_label, ''), 250),
    jsonb_build_object('purpose', p_purpose));
end;
$$;
revoke all on function public.legal_log_access(text, text, text, text) from public, anon;
grant execute on function public.legal_log_access(text, text, text, text) to authenticated;

create or replace function public.legal_verify_audit_chain()
returns table (checked bigint, first_broken_id bigint)
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  e record;
  previous text := '';
  n bigint := 0;
begin
  if not public.legal_member() then raise exception 'Legal access is required.' using errcode = '42501'; end if;
  for e in select * from public.legal_audit_events order by id loop
    n := n + 1;
    if e.prev_hash <> previous or e.hash <> encode(extensions.digest(concat_ws('|', e.prev_hash, e.occurred_at::text, coalesce(e.actor_id, ''),
      e.action, e.record_type, coalesce(e.record_id, ''), e.record_label, e.changes::text), 'sha256'), 'hex') then
      checked := n; first_broken_id := e.id; return next; return;
    end if;
    previous := e.hash;
  end loop;
  checked := n; first_broken_id := null; return next;
end;
$$;
revoke all on function public.legal_verify_audit_chain() from public, anon;
grant execute on function public.legal_verify_audit_chain() to authenticated;

-- Document versions number themselves and keep the document's current version.
create or replace function public.legal_document_version_number()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform 1 from public.legal_documents where id = new.document_id for update;
  select coalesce(max(version_number), 0) + 1 into new.version_number from public.legal_document_versions where document_id = new.document_id;
  update public.legal_documents set current_version = new.version_number, updated_at = now() where id = new.document_id;
  return new;
end;
$$;
drop trigger if exists legal_document_version_number on public.legal_document_versions;
create trigger legal_document_version_number before insert on public.legal_document_versions
  for each row execute function public.legal_document_version_number();

create or replace function public.legal_can_read_document(p_document_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.legal_member() and exists (
    select 1 from public.legal_documents d where d.id = p_document_id and (
      d.access_policy = 'workspace' or d.owner_id = auth.uid()::text or public.is_workspace_admin()
      or exists (select 1 from public.legal_document_grants g where g.document_id = d.id and g.profile_id = auth.uid()::text)));
$$;
create or replace function public.legal_can_edit_document(p_document_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.legal_member() and exists (
    select 1 from public.legal_documents d where d.id = p_document_id and (
      d.access_policy = 'workspace' or d.owner_id = auth.uid()::text or public.is_workspace_admin()
      or exists (select 1 from public.legal_document_grants g where g.document_id = d.id and g.profile_id = auth.uid()::text and g.level = 'edit')));
$$;
revoke all on function public.legal_can_read_document(uuid), public.legal_can_edit_document(uuid) from public, anon;
grant execute on function public.legal_can_read_document(uuid), public.legal_can_edit_document(uuid) to authenticated;

-- Storage paths are "<document id>/<file>"; anything else is refused without casting.
create or replace function public.legal_storage_access(p_name text, p_edit boolean)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  folder text := split_part(coalesce(p_name, ''), '/', 1);
begin
  if folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return case when p_edit then public.legal_can_edit_document(folder::uuid) else public.legal_can_read_document(folder::uuid) end;
end;
$$;
revoke all on function public.legal_storage_access(text, boolean) from public, anon;
grant execute on function public.legal_storage_access(text, boolean) to authenticated;

-- Touch triggers ------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['legal_entities', 'legal_documents', 'legal_governance_records', 'legal_board_members', 'legal_contract_parties',
    'legal_contract_reviews', 'legal_contract_amendments', 'legal_templates', 'legal_compliance_requirements', 'legal_insurance_policies',
    'legal_risks', 'legal_matters', 'legal_claims', 'legal_holds', 'legal_ip_records', 'legal_ip_contributors', 'legal_people',
    'legal_person_requirements', 'legal_deadlines', 'legal_tasks'] loop
    execute format('drop trigger if exists legal_touch on public.%I', t);
    execute format('create trigger legal_touch before update on public.%I for each row execute function public.legal_touch()', t);
  end loop;
end;
$$;

-- Row level security ------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['legal_entities', 'legal_governance_records', 'legal_board_members', 'legal_contract_parties',
    'legal_contract_amendments', 'legal_templates', 'legal_compliance_requirements', 'legal_insurance_policies',
    'legal_risks', 'legal_matters', 'legal_claims', 'legal_ip_records', 'legal_ip_contributors', 'legal_people',
    'legal_person_requirements', 'legal_links', 'legal_deadlines', 'legal_tasks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists "Legal members manage" on public.%I', t);
    execute format('create policy "Legal members manage" on public.%I for all to authenticated using (public.legal_member()) with check (public.legal_member())', t);
  end loop;
end;
$$;

alter table public.legal_contract_reviews enable row level security;
grant select, insert, update, delete on public.legal_contract_reviews to authenticated;
drop policy if exists "Legal members read reviews" on public.legal_contract_reviews;
create policy "Legal members read reviews" on public.legal_contract_reviews for select to authenticated using (public.legal_member());
drop policy if exists "Legal members request reviews" on public.legal_contract_reviews;
create policy "Legal members request reviews" on public.legal_contract_reviews for insert to authenticated
  with check (public.legal_member() and requested_by = auth.uid()::text and status = 'requested');
drop policy if exists "Legal members update reviews" on public.legal_contract_reviews;
create policy "Legal members update reviews" on public.legal_contract_reviews for update to authenticated
  using (public.legal_member()) with check (public.legal_member());
drop policy if exists "Requesters withdraw reviews" on public.legal_contract_reviews;
create policy "Requesters withdraw reviews" on public.legal_contract_reviews for delete to authenticated
  using (public.legal_member() and (requested_by = auth.uid()::text or reviewer_id = auth.uid()::text) and status = 'requested');

alter table public.legal_compliance_reviews enable row level security;
grant select on public.legal_compliance_reviews to authenticated;
drop policy if exists "Legal members read compliance reviews" on public.legal_compliance_reviews;
create policy "Legal members read compliance reviews" on public.legal_compliance_reviews for select to authenticated using (public.legal_member());

alter table public.legal_holds enable row level security;
grant select, insert, update on public.legal_holds to authenticated;
drop policy if exists "Legal members read holds" on public.legal_holds;
create policy "Legal members read holds" on public.legal_holds for select to authenticated using (public.legal_member());
drop policy if exists "Legal members issue holds" on public.legal_holds;
create policy "Legal members issue holds" on public.legal_holds for insert to authenticated
  with check (public.legal_member() and issued_by = auth.uid()::text and status = 'active');
drop policy if exists "Legal members update holds" on public.legal_holds;
create policy "Legal members update holds" on public.legal_holds for update to authenticated
  using (public.legal_member()) with check (public.legal_member());

alter table public.legal_hold_items enable row level security;
grant select, insert on public.legal_hold_items to authenticated;
drop policy if exists "Legal members read hold items" on public.legal_hold_items;
create policy "Legal members read hold items" on public.legal_hold_items for select to authenticated using (public.legal_member());
drop policy if exists "Legal members add hold items" on public.legal_hold_items;
create policy "Legal members add hold items" on public.legal_hold_items for insert to authenticated
  with check (public.legal_member() and added_by = auth.uid()::text
    and exists (select 1 from public.legal_holds h where h.id = hold_id and h.status = 'active'));

create or replace function public.legal_hold_release_guard()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if old.status = 'released' then raise exception 'A released hold cannot be reopened or edited.' using errcode = '42501'; end if;
  if new.status = 'released' then
    new.released_by := auth.uid()::text; new.released_at := now();
  end if;
  new.issued_by := old.issued_by; new.issued_at := old.issued_at; new.matter_id := old.matter_id;
  return new;
end;
$$;
drop trigger if exists legal_hold_release_guard on public.legal_holds;
create trigger legal_hold_release_guard before update on public.legal_holds for each row execute function public.legal_hold_release_guard();

alter table public.legal_documents enable row level security;
grant select, insert, update, delete on public.legal_documents to authenticated;
drop policy if exists "Legal members read documents" on public.legal_documents;
create policy "Legal members read documents" on public.legal_documents for select to authenticated
  using (public.legal_member() and (access_policy = 'workspace' or owner_id = auth.uid()::text or public.is_workspace_admin()
    or exists (select 1 from public.legal_document_grants g where g.document_id = legal_documents.id and g.profile_id = auth.uid()::text)));
drop policy if exists "Legal members add documents" on public.legal_documents;
create policy "Legal members add documents" on public.legal_documents for insert to authenticated
  with check (public.legal_member() and created_by = auth.uid()::text);
drop policy if exists "Legal editors update documents" on public.legal_documents;
create policy "Legal editors update documents" on public.legal_documents for update to authenticated
  using (public.legal_can_edit_document(id)) with check (public.legal_member());
drop policy if exists "Owners delete documents" on public.legal_documents;
create policy "Owners delete documents" on public.legal_documents for delete to authenticated
  using (public.legal_can_edit_document(id));

-- Only the owner or an admin may change who can see a document.
create or replace function public.legal_document_owner_guard()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if (new.access_policy is distinct from old.access_policy or new.owner_id is distinct from old.owner_id)
    and old.owner_id <> auth.uid()::text and not public.is_workspace_admin() then
    raise exception 'Only the document owner can change its access policy or owner.' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists legal_document_owner_guard on public.legal_documents;
create trigger legal_document_owner_guard before update on public.legal_documents for each row execute function public.legal_document_owner_guard();

alter table public.legal_document_versions enable row level security;
grant select, insert on public.legal_document_versions to authenticated;
drop policy if exists "Legal members read versions" on public.legal_document_versions;
create policy "Legal members read versions" on public.legal_document_versions for select to authenticated
  using (public.legal_can_read_document(document_id));
drop policy if exists "Legal editors add versions" on public.legal_document_versions;
create policy "Legal editors add versions" on public.legal_document_versions for insert to authenticated
  with check (public.legal_can_edit_document(document_id) and uploaded_by = auth.uid()::text
    and split_part(storage_path, '/', 1) = document_id::text);

alter table public.legal_document_grants enable row level security;
grant select, insert, delete on public.legal_document_grants to authenticated;
drop policy if exists "Legal members read grants" on public.legal_document_grants;
create policy "Legal members read grants" on public.legal_document_grants for select to authenticated
  using (public.legal_can_read_document(document_id));
drop policy if exists "Owners manage grants" on public.legal_document_grants;
create policy "Owners manage grants" on public.legal_document_grants for insert to authenticated
  with check (granted_by = auth.uid()::text and exists (select 1 from public.legal_documents d where d.id = document_id
    and (d.owner_id = auth.uid()::text or public.is_workspace_admin())));
drop policy if exists "Owners revoke grants" on public.legal_document_grants;
create policy "Owners revoke grants" on public.legal_document_grants for delete to authenticated
  using (exists (select 1 from public.legal_documents d where d.id = document_id and (d.owner_id = auth.uid()::text or public.is_workspace_admin())));

alter table public.legal_audit_events enable row level security;
revoke insert, update, delete, truncate on public.legal_audit_events from authenticated, anon;
grant select on public.legal_audit_events to authenticated;
drop policy if exists "Legal members read audit" on public.legal_audit_events;
create policy "Legal members read audit" on public.legal_audit_events for select to authenticated using (public.legal_member());

-- Contracts now live in Legal; CRM keeps its existing access alongside.
drop policy if exists "Legal members read contracts" on public.customer_contracts;
create policy "Legal members read contracts" on public.customer_contracts for select to authenticated using (public.legal_member());
drop policy if exists "Legal members create contracts" on public.customer_contracts;
create policy "Legal members create contracts" on public.customer_contracts for insert to authenticated
  with check (public.legal_member() and created_by = auth.uid()::text);
drop policy if exists "Legal members update contracts" on public.customer_contracts;
create policy "Legal members update contracts" on public.customer_contracts for update to authenticated
  using (public.legal_member()) with check (public.legal_member());
drop policy if exists "Legal members delete contracts" on public.customer_contracts;
create policy "Legal members delete contracts" on public.customer_contracts for delete to authenticated using (public.legal_member());
drop policy if exists "Legal members read contract files" on public.customer_contract_files;
create policy "Legal members read contract files" on public.customer_contract_files for select to authenticated using (public.legal_member());
drop policy if exists "Legal members add contract files" on public.customer_contract_files;
create policy "Legal members add contract files" on public.customer_contract_files for insert to authenticated
  with check (public.legal_member() and uploaded_by = auth.uid()::text);
drop policy if exists "Legal members read contract events" on public.customer_contract_events;
create policy "Legal members read contract events" on public.customer_contract_events for select to authenticated using (public.legal_member());
drop policy if exists "Legal members add contract events" on public.customer_contract_events;
create policy "Legal members add contract events" on public.customer_contract_events for insert to authenticated
  with check (public.legal_member() and actor_id = auth.uid()::text);
drop policy if exists "Legal members read signature events" on public.customer_contract_signature_events;
create policy "Legal members read signature events" on public.customer_contract_signature_events for select to authenticated using (public.legal_member());

-- Storage: one private bucket, folders keyed by document id --------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('legal-documents', 'legal-documents', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

drop policy if exists "Legal members read legal storage" on storage.objects;
create policy "Legal members read legal storage" on storage.objects for select to authenticated
  using (bucket_id = 'legal-documents' and public.legal_storage_access(name, false));
drop policy if exists "Legal editors upload legal storage" on storage.objects;
create policy "Legal editors upload legal storage" on storage.objects for insert to authenticated
  with check (bucket_id = 'legal-documents' and public.legal_storage_access(name, true));
drop policy if exists "Legal editors remove orphaned legal storage" on storage.objects;
create policy "Legal editors remove orphaned legal storage" on storage.objects for delete to authenticated
  using (bucket_id = 'legal-documents' and public.legal_storage_access(name, true)
    and not exists (select 1 from public.legal_document_versions v where v.storage_path = name));

-- Realtime so open Legal screens refresh ----------------------------------------------------
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['legal_deadlines', 'legal_tasks', 'legal_compliance_requirements', 'legal_matters', 'legal_documents'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end;
$$;
