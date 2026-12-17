begin;

create table public.make_roles (
  profile_id text not null references public.profiles(id),
  role text not null check (role in ('engineering_lead','mechanical_engineer','electrical_engineer','software_developer','manufacturing_lead','manufacturing_operator','quality_inspector','procurement_manager','project_manager','viewer')),
  primary key (profile_id, role)
);

create function public.make_access(p_area text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.profiles p where p.id = auth.uid()::text
      and p.account_status = 'active' and p.system_role in ('admin','member')
      and (p_area = 'read' or p.system_role = 'admin' or exists (
        select 1 from public.make_roles r where r.profile_id = p.id and case p_area
          when 'project' then r.role in ('project_manager','engineering_lead')
          when 'design' then r.role in ('engineering_lead','mechanical_engineer','electrical_engineer','software_developer')
          when 'release' then r.role = 'engineering_lead'
          when 'production' then r.role in ('manufacturing_lead','manufacturing_operator')
          when 'stock' then r.role in ('manufacturing_lead','manufacturing_operator','procurement_manager')
          when 'quality' then r.role in ('quality_inspector','engineering_lead')
          when 'buy' then r.role = 'procurement_manager'
          when 'files' then r.role <> 'viewer'
          else false end
      ))
  );
$$;
revoke all on function public.make_access(text) from public;
grant execute on function public.make_access(text) to authenticated;

alter table public.make_roles enable row level security;
grant select, insert, delete on public.make_roles to authenticated;
create policy make_role_read on public.make_roles for select to authenticated
  using (public.make_access('read') and (profile_id = auth.uid()::text or public.make_access('admin')));
create policy make_role_admin on public.make_roles for all to authenticated
  using (public.make_access('admin')) with check (public.make_access('admin'));

alter table public.eng_projects add column make_number bigint generated always as identity unique,
  add column make_stage text, add column make_budget numeric(14,2) check (make_budget >= 0),
  add column make_progress integer check (make_progress between 0 and 100),
  add column make_priority text check (make_priority in ('low','medium','high')),
  add column program_project_id uuid references public.program_projects(id);
alter table public.inventory_parts add column make_description text, add column manufacturer text,
  add column manufacturer_part_number text, add column preferred_supplier_id uuid references public.inventory_suppliers(id),
  add column material text, add column mass_grams numeric check (mass_grams >= 0), add column dimensions text,
  add column unit_cost numeric(14,2) check (unit_cost >= 0), add column make_unit text not null default 'each',
  add column sourcing text check (sourcing in ('purchased','manufactured')),
  add column lifecycle text check (lifecycle in ('concept','under_development','approved','active','obsolete','discontinued'));
alter table public.inventory_suppliers add column organization_id uuid references public.crm_organizations(id);

create table public.make_products (
  id uuid primary key default gen_random_uuid(), number bigint generated always as identity unique,
  name text not null check (btrim(name) <> ''), project_id uuid not null references public.eng_projects(id),
  description text, owner_id text references public.profiles(id), specifications text,
  stage text not null default 'concept' check (stage in ('concept','requirements','preliminary_design','detailed_design','prototype','validation','design_approval','production','deployment')),
  status text not null default 'active' check (status in ('active','on_hold','retired')),
  created_at timestamptz not null default now()
);
create table public.make_design_revisions (
  id uuid primary key default gen_random_uuid(),
  product_id uuid references public.make_products(id), part_id uuid references public.inventory_parts(id),
  revision text not null check (btrim(revision) <> ''), description text not null check (btrim(description) <> ''),
  state text not null default 'draft' check (state in ('draft','submitted','approved','rejected')),
  requested_by text not null default auth.uid()::text references public.profiles(id),
  decided_by text references public.profiles(id), decided_at timestamptz, decision_note text,
  created_at timestamptz not null default now(),
  check (num_nonnulls(product_id, part_id) = 1), unique(product_id, revision), unique(part_id, revision)
);
create table public.make_assemblies (
  id uuid primary key default gen_random_uuid(), name text not null check (btrim(name) <> ''),
  product_id uuid not null references public.make_products(id),
  parent_id uuid, description text, created_at timestamptz not null default now(),
  unique(id, product_id), foreign key(parent_id, product_id) references public.make_assemblies(id, product_id)
);
create table public.make_boms (
  id uuid primary key default gen_random_uuid(), name text not null check (btrim(name) <> ''),
  product_id uuid not null references public.make_products(id),
  assembly_id uuid, created_at timestamptz not null default now(),
  foreign key(assembly_id, product_id) references public.make_assemblies(id, product_id)
);
create table public.make_bom_revisions (
  id uuid primary key default gen_random_uuid(), bom_id uuid not null references public.make_boms(id),
  design_revision_id uuid not null references public.make_design_revisions(id),
  revision text not null check (btrim(revision) <> ''), description text,
  state text not null default 'draft' check (state in ('draft','submitted','approved','rejected')),
  requested_by text not null default auth.uid()::text references public.profiles(id),
  decided_by text references public.profiles(id), decided_at timestamptz, decision_note text,
  created_at timestamptz not null default now(), unique(bom_id, revision)
);
create table public.make_bom_lines (
  id uuid primary key default gen_random_uuid(), bom_revision_id uuid not null references public.make_bom_revisions(id),
  part_revision_id uuid references public.make_design_revisions(id),
  sub_bom_revision_id uuid references public.make_bom_revisions(id),
  quantity numeric(14,3) not null check (quantity > 0),
  unit text not null check (btrim(unit) <> ''), unit_cost numeric(14,2) check (unit_cost >= 0),
  created_at timestamptz not null default now(),
  check (num_nonnulls(part_revision_id, sub_bom_revision_id) = 1),
  check (sub_bom_revision_id is null or (unit = 'each' and unit_cost is null))
);
create table public.make_machines (
  id uuid primary key default gen_random_uuid(), number bigint generated always as identity unique,
  name text not null check (btrim(name) <> ''), category text not null, manufacturer text, model text,
  serial_number text, location text, purchase_date date, owner_id text references public.profiles(id),
  instructions text, next_service date,
  status text not null default 'idle' check (status in ('operational','in_use','idle','maintenance','out_of_service','retired')),
  created_at timestamptz not null default now()
);
create table public.make_jobs (
  id uuid primary key default gen_random_uuid(), number bigint generated always as identity unique,
  name text not null check (btrim(name) <> ''), bom_revision_id uuid not null references public.make_bom_revisions(id),
  owner_id text references public.profiles(id), machine_id uuid references public.make_machines(id),
  quantity integer not null check (quantity > 0), completed integer not null default 0,
  scrap integer not null default 0 check (scrap >= 0), rework integer not null default 0 check (rework >= 0),
  start_date date, due_date date, instructions text, quality_requirements text,
  status text not null default 'planned' check (status in ('planned','ready','in_progress','paused','quality_inspection','completed','cancelled')),
  created_at timestamptz not null default now(),
  check (completed between 0 and quantity), check (status <> 'completed' or completed = quantity)
);
create table public.make_work_orders (
  id uuid primary key default gen_random_uuid(), number bigint generated always as identity unique,
  name text not null check (btrim(name) <> ''), job_id uuid references public.make_jobs(id),
  project_id uuid references public.eng_projects(id), part_id uuid references public.inventory_parts(id),
  machine_id uuid references public.make_machines(id), owner_id text references public.profiles(id),
  process text not null, priority text not null check (priority in ('low','medium','high','urgent')),
  start_date date, due_date date, estimated_minutes integer check (estimated_minutes >= 0),
  actual_minutes integer check (actual_minutes >= 0), materials text, instructions text, operator_notes text,
  inspection_required boolean not null default false,
  status text not null default 'open' check (status in ('open','in_progress','blocked','completed','cancelled')),
  signed_by text references public.profiles(id), signed_at timestamptz, created_at timestamptz not null default now()
);
create table public.make_maintenance (
  id uuid primary key default gen_random_uuid(), name text not null check (btrim(name) <> ''),
  machine_id uuid not null references public.make_machines(id), due_date date, serviced_on date,
  owner_id text references public.profiles(id), notes text, created_at timestamptz not null default now()
);
create table public.make_tests (
  id uuid primary key default gen_random_uuid(), number bigint generated always as identity unique,
  name text not null check (btrim(name) <> ''), project_id uuid not null references public.eng_projects(id),
  design_revision_id uuid references public.make_design_revisions(id), category text not null,
  owner_id text references public.profiles(id), due_date date, objective text, procedure text, expected text, equipment text,
  created_at timestamptz not null default now()
);
create table public.make_test_results (
  id uuid primary key default gen_random_uuid(), test_id uuid not null references public.make_tests(id),
  tested_on date not null, outcome text not null check (outcome in ('pass','fail','conditional_pass','inconclusive')),
  actual text not null check (btrim(actual) <> ''), measurements text,
  created_at timestamptz not null default now()
);
create table public.make_inspections (
  id uuid primary key default gen_random_uuid(), number bigint generated always as identity unique,
  name text not null check (btrim(name) <> ''), job_id uuid references public.make_jobs(id),
  work_order_id uuid references public.make_work_orders(id), part_id uuid references public.inventory_parts(id),
  category text not null, owner_id text references public.profiles(id), inspected_on date,
  checklist text, measurements text, findings text,
  status text not null default 'pending' check (status in ('pending','passed','failed','conditional','requires_rework')),
  created_at timestamptz not null default now(),
  check (status = 'pending' or (inspected_on is not null and owner_id is not null and nullif(btrim(findings),'') is not null))
);
create table public.make_ncrs (
  id uuid primary key default gen_random_uuid(), number bigint generated always as identity unique,
  name text not null check (btrim(name) <> ''), inspection_id uuid references public.make_inspections(id),
  project_id uuid references public.eng_projects(id), owner_id text references public.profiles(id),
  findings text not null check (btrim(findings) <> ''), corrective_action text, preventive_action text,
  due_date date, status text not null default 'open' check (status in ('open','in_progress','verification','closed')),
  created_at timestamptz not null default now(),
  check (status <> 'closed' or nullif(btrim(corrective_action),'') is not null)
);
create table public.make_changes (
  id uuid primary key default gen_random_uuid(), number bigint generated always as identity unique,
  name text not null check (btrim(name) <> ''), project_id uuid not null references public.eng_projects(id),
  current_revision_id uuid references public.make_design_revisions(id),
  proposed_revision_id uuid not null references public.make_design_revisions(id),
  reason text not null check (btrim(reason) <> ''), technical_impact text, manufacturing_impact text,
  cost_impact text, safety_impact text,
  status text not null default 'requested' check (status in ('requested','engineering_review','impact_assessment','approval','implementation','verification','closed')),
  created_at timestamptz not null default now()
);
create table public.make_software (
  id uuid primary key default gen_random_uuid(), name text not null check (btrim(name) <> ''),
  project_id uuid not null references public.eng_projects(id), owner_id text references public.profiles(id),
  category text not null check (category in ('software','firmware')),
  repository_url text not null check (repository_url ~ '^https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/?$'),
  description text, created_at timestamptz not null default now()
);
create table public.make_software_releases (
  id uuid primary key default gen_random_uuid(), software_id uuid not null references public.make_software(id),
  revision text not null check (btrim(revision) <> ''), hardware_revision_id uuid references public.make_design_revisions(id),
  commit_sha text not null check (commit_sha ~ '^[0-9a-f]{40}$'), released_on date, notes text,
  created_at timestamptz not null default now(), unique(software_id, revision)
);
create table public.make_documents (
  id uuid primary key default gen_random_uuid(), name text not null check (btrim(name) <> ''),
  kind text not null check (kind in ('cad','drawing','electrical','technical','standard','other')),
  project_id uuid references public.eng_projects(id), product_id uuid references public.make_products(id),
  revision_id uuid references public.make_design_revisions(id), machine_id uuid references public.make_machines(id),
  job_id uuid references public.make_jobs(id), test_id uuid references public.make_tests(id),
  owner_id text references public.profiles(id), category text, folder text,
  tags text, source text, published_on date, applicability text, notes text,
  created_at timestamptz not null default now()
);
create table public.make_document_versions (
  id uuid primary key default gen_random_uuid(), document_id uuid not null references public.make_documents(id),
  drive_item_id uuid references public.drive_items(id),
  storage_path text unique, file_name text, mime_type text,
  revision text not null check (btrim(revision) <> ''), notes text,
  created_at timestamptz not null default now(), unique(document_id, revision), unique(document_id, drive_item_id),
  check ((drive_item_id is not null and storage_path is null and file_name is null and mime_type is null)
    or (drive_item_id is null and storage_path is not null and nullif(btrim(file_name),'') is not null))
);
create table public.make_audit (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default clock_timestamp(), actor_id text default auth.uid()::text,
  source text not null, record_id uuid not null, action text not null, label text not null,
  before_row jsonb, after_row jsonb
);
alter table public.make_audit enable row level security;
grant select on public.make_audit to authenticated;
create policy make_audit_read on public.make_audit for select to authenticated using (public.make_access('read'));

create function public.make_audit_write() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare prev jsonb; next jsonb; entry jsonb;
begin
  if tg_op <> 'INSERT' then prev := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then next := to_jsonb(new); end if;
  entry := coalesce(next, prev);
  insert into public.make_audit(source, record_id, action, label, before_row, after_row)
  values (tg_table_name, (entry->>'id')::uuid, lower(tg_op),
    coalesce(entry->>'name',entry->>'title',entry->>'revision',entry->>'part_number',entry->>'status',entry->>'id'), prev, next);
  return null;
end;
$$;
revoke all on function public.make_audit_write() from public;

do $$
declare item record;
begin
  for item in select * from (values
    ('make_products','design',true), ('make_design_revisions','design',true), ('make_assemblies','design',true),
    ('make_boms','design',true), ('make_bom_revisions','design',true), ('make_bom_lines','design',true),
    ('make_machines','production',true), ('make_jobs','production',true), ('make_work_orders','production',true),
    ('make_maintenance','production',true), ('make_tests','quality',true), ('make_test_results','quality',false),
    ('make_inspections','quality',true), ('make_ncrs','quality',true), ('make_changes','design',true),
    ('make_software','design',true), ('make_software_releases','design',false),
    ('make_documents','files',true), ('make_document_versions','files',false)
  ) as v(t, area, editable) loop
    execute format('alter table public.%I enable row level security', item.t);
    execute format('grant select, insert on public.%I to authenticated', item.t);
    execute format('create policy make_read on public.%I for select to authenticated using (public.make_access(''read''))',item.t);
    execute format('create policy make_insert on public.%I for insert to authenticated with check (public.make_access(%L))',item.t,item.area);
    if item.editable then
      execute format('grant update on public.%I to authenticated',item.t);
      execute format('create policy make_update on public.%I for update to authenticated using (public.make_access(%L)) with check (public.make_access(%L))',item.t,item.area,item.area);
    end if;
    execute format('create trigger make_audit after insert or update or delete on public.%I for each row execute function public.make_audit_write()',item.t);
  end loop;
  for item in select * from (values
    ('eng_projects','project'),('eng_project_entries','project'),('eng_project_files','files'),
    ('eng_reviews','design'),('eng_review_votes','release'),('inventory_parts','design'),
    ('inventory_locations','stock'),('inventory_stock_movements','stock'),
    ('inventory_suppliers','buy'),('inventory_supplier_quotes','buy'),('inventory_purchase_requests','buy')
  ) as v(t, area) loop
    execute format('create policy make_staff_only on public.%I as restrictive for all to authenticated using (public.make_access(''read'')) with check (public.make_access(''read''))',item.t);
    execute format('create policy make_edit_insert on public.%I as restrictive for insert to authenticated with check (public.make_access(%L))',item.t,item.area);
    if item.t <> 'eng_reviews' then
      execute format('create policy make_edit_update on public.%I as restrictive for update to authenticated using (public.make_access(%L)) with check (public.make_access(%L))',item.t,item.area,item.area);
    end if;
    execute format('create policy make_edit_delete on public.%I as restrictive for delete to authenticated using (public.make_access(%L))',item.t,item.area);
    execute format('create trigger make_audit after insert or update or delete on public.%I for each row execute function public.make_audit_write()',item.t);
    if item.t like 'inventory_%' then
      execute format('create policy make_read on public.%I for select to authenticated using (public.make_access(''read''))',item.t);
      execute format('create policy make_role_insert on public.%I for insert to authenticated with check (public.make_access(%L) and %I = auth.uid()::text)',
        item.t,item.area,case when item.t = 'inventory_purchase_requests' then 'requested_by' else 'created_by' end);
      if item.t <> 'inventory_stock_movements' then
        execute format('create policy make_role_update on public.%I for update to authenticated using (public.make_access(%L)) with check (public.make_access(%L))',item.t,item.area,item.area);
      end if;
    end if;
  end loop;
end $$;

create policy make_file_staff on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'engineering-files' or public.make_access('read'));
create policy make_file_upload on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'engineering-files' or public.make_access('files'));
create policy make_file_delete on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'engineering-files' or public.make_access('files'));

create function public.make_revision_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if new.requested_by is distinct from auth.uid()::text or new.state <> 'draft'
      or num_nonnulls(new.decided_by,new.decided_at,new.decision_note) <> 0 then
      raise exception 'Revisions start as drafts owned by the requester.';
    end if;
  else
    if old.state in ('approved','rejected') then raise exception 'Decided revisions are immutable.'; end if;
    if new.requested_by <> old.requested_by or new.id <> old.id or new.created_at <> old.created_at then
      raise exception 'Revision provenance cannot be changed.';
    end if;
    if old.state = 'submitted' and (to_jsonb(new) - array['state','decided_by','decided_at','decision_note'])
        is distinct from (to_jsonb(old) - array['state','decided_by','decided_at','decision_note']) then
      raise exception 'Submitted revision content is frozen.';
    end if;
    if new.state in ('approved','rejected') then
      if old.state <> 'submitted' or not public.make_access('release')
        or auth.uid()::text = old.requested_by or nullif(btrim(new.decision_note),'') is null then
        raise exception 'A separate authorized engineering reviewer must decide a submitted revision and record a reason.';
      end if;
      new.decided_by := auth.uid()::text; new.decided_at := statement_timestamp();
    elsif num_nonnulls(new.decided_by,new.decided_at,new.decision_note) <> 0
      or (old.state = 'submitted' and new.state <> 'submitted')
      or (old.state = 'draft' and new.state = 'submitted' and auth.uid()::text <> old.requested_by) then
      raise exception 'Only the requester can submit a draft. Decisions must use the approval workflow.';
    end if;
  end if;
  return new;
end $$;
create trigger a_make_revision before insert or update on public.make_design_revisions for each row execute function public.make_revision_guard();
create trigger a_make_revision before insert or update on public.make_bom_revisions for each row execute function public.make_revision_guard();

create function public.make_bom_guard() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.make_boms b join public.make_design_revisions d on d.product_id = b.product_id
    where b.id = new.bom_id and d.id = new.design_revision_id and (new.state = 'draft' or d.state = 'approved')) then
    raise exception 'The BOM must refer to a design revision of its own product. Approve the design before submitting the BOM.';
  end if;
  if new.state <> 'draft' and not exists(select 1 from public.make_bom_lines l where l.bom_revision_id = new.id) then
    raise exception 'Add at least one BOM line before submission.';
  end if;
  return new;
end $$;
create trigger b_make_bom before insert or update on public.make_bom_revisions for each row execute function public.make_bom_guard();

create function public.make_bom_line_guard() returns trigger language plpgsql set search_path = public, pg_temp as $$
declare parent_state text;
begin
  if tg_op = 'UPDATE' and new.bom_revision_id <> old.bom_revision_id then
    raise exception 'BOM lines cannot be moved between revisions.';
  end if;
  select state into parent_state from public.make_bom_revisions where id = new.bom_revision_id for update;
  if parent_state is distinct from 'draft' then raise exception 'Only draft BOM lines can be edited.'; end if;
  if new.part_revision_id is not null and not exists (select 1 from public.make_design_revisions r
    join public.inventory_parts p on p.id = r.part_id
    where r.id = new.part_revision_id and r.state = 'approved' and p.make_unit = new.unit) then
    raise exception 'Select an approved part revision and use its stock unit.';
  end if;
  if new.sub_bom_revision_id is not null and not exists (select 1 from public.make_bom_revisions r
    where r.id = new.sub_bom_revision_id and r.state = 'approved') then
    raise exception 'Subassemblies must use approved BOM revisions.';
  end if;
  return new;
end $$;
create trigger make_line_guard before insert or update on public.make_bom_lines for each row execute function public.make_bom_line_guard();

create function public.make_operational_guard() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_table_name = 'make_jobs' then
    if not exists (select 1 from public.make_bom_revisions where id = new.bom_revision_id and state = 'approved') then
      raise exception 'Production jobs must reference an approved BOM revision.';
    end if;
    if tg_op = 'UPDATE' and new.bom_revision_id <> old.bom_revision_id then
      raise exception 'The production BOM revision cannot be changed.';
    end if;
    if new.status = 'completed' and not exists (select 1 from public.make_inspections where job_id = new.id and status = 'passed') then
      raise exception 'A passed inspection is required before completing a production job.';
    end if;
  elsif tg_table_name = 'make_work_orders' then
    if tg_op = 'UPDATE' and old.status = 'completed' then raise exception 'Signed work orders are immutable.'; end if;
    if new.status = 'completed' then
      if new.inspection_required and not exists (select 1 from public.make_inspections where work_order_id = new.id and status = 'passed') then
        raise exception 'A passed inspection is required for this work order.';
      end if;
      new.signed_by := auth.uid()::text; new.signed_at := statement_timestamp();
    else new.signed_by := null; new.signed_at := null;
    end if;
  elsif tg_table_name = 'make_inspections' then
    if tg_op = 'UPDATE' and old.status <> 'pending' then raise exception 'Record a new inspection instead of editing a completed result.'; end if;
    if new.status <> 'pending' then new.owner_id := auth.uid()::text; end if;
  elsif tg_table_name = 'eng_reviews' then
    if tg_op = 'INSERT' then
      if num_nonnulls(new.outcome,new.decided_by,new.decided_at,new.decision_note) <> 0 then raise exception 'Submit reviews without a decision.'; end if;
    elsif old.status = 'decided' then raise exception 'Review decisions are immutable.';
    elsif new.submitted_by <> old.submitted_by or new.project_id <> old.project_id then raise exception 'Review provenance cannot change.';
    elsif new.status = 'decided' then
      if not public.make_access('release') or auth.uid()::text = old.submitted_by then
        raise exception 'Only a separate authorized engineering reviewer can decide this review.';
      end if;
      if nullif(btrim(new.outcome),'') is null or not exists (
        select 1 from public.eng_review_votes v where v.review_id = old.id and v.reviewer_id <> old.submitted_by
      ) then raise exception 'Record an outcome after at least one independent reviewer votes.'; end if;
      new.decided_by := auth.uid()::text; new.decided_at := statement_timestamp();
    elsif num_nonnulls(new.outcome,new.decided_by,new.decided_at,new.decision_note) <> 0 then
      raise exception 'Review decisions must be recorded using the decision workflow.';
    end if;
  elsif tg_table_name = 'inventory_purchase_requests' then
    if tg_op = 'INSERT' then
      if new.status <> 'requested' or num_nonnulls(new.approved_by,new.approved_at,new.received_at) <> 0 then
        raise exception 'A purchase request must start unapproved.';
      end if;
    elsif new.requested_by <> old.requested_by then raise exception 'The requester cannot be changed.';
    elsif new.status = 'approved' and old.status = 'requested' then
      if auth.uid()::text = old.requested_by then raise exception 'A separate procurement approver is required.'; end if;
      new.approved_by := auth.uid()::text; new.approved_at := statement_timestamp();
    elsif new.approved_by is distinct from old.approved_by or new.approved_at is distinct from old.approved_at then
      raise exception 'Purchase approval cannot be replaced.';
    end if;
    if tg_op = 'UPDATE' and new.status = 'received' and old.status <> 'received'
      and current_user in ('authenticated','anon') then
      raise exception 'Use the receiving action to record a stock receipt.';
    end if;
  end if;
  return new;
end $$;
create trigger make_job_guard before insert or update on public.make_jobs for each row execute function public.make_operational_guard();
create trigger make_order_guard before insert or update on public.make_work_orders for each row execute function public.make_operational_guard();
create trigger make_inspection_guard before insert or update on public.make_inspections for each row execute function public.make_operational_guard();
create trigger make_review_guard before insert or update on public.eng_reviews for each row execute function public.make_operational_guard();
create trigger make_purchase_guard before insert or update on public.inventory_purchase_requests for each row execute function public.make_operational_guard();

-- Keep the existing review queue, but move decision authority away from the requester.
drop policy "Owners decide eng reviews" on public.eng_reviews;
create policy make_review_update on public.eng_reviews for update to authenticated
  using (public.make_access('release')) with check (public.make_access('release'));
create policy make_decided_review_retention on public.eng_reviews as restrictive for delete to authenticated using (status <> 'decided');
create policy make_independent_vote on public.eng_review_votes as restrictive for all to authenticated
  using (not exists (select 1 from public.eng_reviews r where r.id = review_id and r.submitted_by = auth.uid()::text))
  with check (not exists (select 1 from public.eng_reviews r where r.id = review_id and r.submitted_by = auth.uid()::text));
create policy make_role_vote on public.eng_review_votes for insert to authenticated
  with check (public.make_access('release') and reviewer_id = auth.uid()::text
    and exists (select 1 from public.eng_reviews r where r.id = review_id and r.status <> 'decided'));

create or replace function public.receive_inventory_purchase_request(p_request_id uuid, p_location_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare purchase public.inventory_purchase_requests%rowtype;
begin
  if not public.make_access('stock') then raise exception 'You do not have permission to receive inventory.'; end if;
  select * into purchase from public.inventory_purchase_requests where id = p_request_id for update;
  if not found or purchase.status <> 'shipped' then raise exception 'Only shipped purchase requests can be received.'; end if;
  if not exists (select 1 from public.inventory_locations where id = p_location_id and active) then
    raise exception 'Choose an active stock location.';
  end if;
  update public.inventory_purchase_requests set status = 'received' where id = p_request_id;
  insert into public.inventory_stock_movements(part_id,location_id,quantity_change,movement_type,note,source_type,source_id)
    values(purchase.part_id,p_location_id,purchase.quantity,'received','Received from purchase request','purchase_request',purchase.id);
end $$;

create policy make_task_create on public.program_tasks for insert to authenticated
  with check (eng_project_id is not null and created_by = auth.uid()::text and public.make_access('project'));
create policy make_task_edit on public.program_tasks for update to authenticated
  using (eng_project_id is not null and public.make_access('project'))
  with check (eng_project_id is not null and public.make_access('project'));

create function public.make_notify_assignment() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare recipient text; item jsonb := to_jsonb(new);
begin
  recipient := item->>'owner_id';
  if recipient is not null and recipient is distinct from auth.uid()::text
    and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id) then
    insert into public.user_notifications(user_id,type,title,link_tab,link_path,target_id,actor_id)
    values(recipient,'task','Make assignment: ' || new.name,'engineering','/make/' || tg_argv[0] || '/' || new.id,new.id::text,auth.uid()::text);
  end if;
  return new;
end $$;
revoke all on function public.make_notify_assignment() from public;
create trigger make_assignment after insert or update of owner_id on public.make_work_orders for each row execute function public.make_notify_assignment('work-orders');
create trigger make_assignment after insert or update of owner_id on public.make_jobs for each row execute function public.make_notify_assignment('production');
create trigger make_assignment after insert or update of owner_id on public.make_tests for each row execute function public.make_notify_assignment('testing');
create trigger make_assignment after insert or update of owner_id on public.make_ncrs for each row execute function public.make_notify_assignment('ncrs');

create function public.make_bom_rollup(p_revision uuid)
returns table (part_number text, part_name text, unit text, required numeric, on_hand numeric, shortage numeric, cost numeric)
language sql stable set search_path = public, pg_temp as $$
  with recursive tree as (
    select l.part_revision_id, l.sub_bom_revision_id, l.quantity::numeric as quantity, l.unit_cost
    from public.make_bom_lines l where l.bom_revision_id = p_revision
    union all
    select l.part_revision_id, l.sub_bom_revision_id, t.quantity * l.quantity, l.unit_cost
    from tree t join public.make_bom_lines l on l.bom_revision_id = t.sub_bom_revision_id
  ), needs as (
    select r.part_id, sum(t.quantity) as quantity,
      case when bool_and(t.unit_cost is not null) then round(sum(t.quantity*t.unit_cost),2) end as cost
    from tree t join public.make_design_revisions r on r.id = t.part_revision_id group by r.part_id
  ), stock as (
    select m.part_id,sum(m.quantity_change) as available from public.inventory_stock_movements m
      join needs n on n.part_id = m.part_id group by m.part_id
  )
  select p.part_number,p.name,p.make_unit,n.quantity,s.available,
    case when s.available is not null then greatest(n.quantity-s.available,0) end,n.cost
  from needs n join public.inventory_parts p on p.id = n.part_id
  left join stock s on s.part_id = n.part_id order by p.part_number;
$$;
revoke all on function public.make_bom_rollup(uuid) from public;
grant execute on function public.make_bom_rollup(uuid) to authenticated;

create view public.make_calendar_deadlines with (security_invoker = true) as
  select id,name as title,'production'::text as section,due_date,owner_id from public.make_jobs
    where due_date is not null and status not in ('completed','cancelled')
  union all select id,name,'work-orders',due_date,owner_id from public.make_work_orders
    where due_date is not null and status not in ('completed','cancelled')
  union all select id,name,'testing',due_date,owner_id from public.make_tests
    where due_date is not null and not exists(select 1 from public.make_test_results r where r.test_id = make_tests.id)
  union all select id,name,'maintenance',due_date,owner_id from public.make_maintenance
    where due_date is not null and serviced_on is null
  union all select id,name,'machines',next_service,owner_id from public.make_machines
    where next_service is not null and status <> 'retired';
grant select on public.make_calendar_deadlines to authenticated;

create function public.make_assembly_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  -- Serialize hierarchy edits so concurrent moves cannot introduce a cycle.
  perform pg_advisory_xact_lock(278399871);
  if new.parent_id = new.id or exists (
    with recursive ancestors(id,parent_id) as (
      select id,parent_id from public.make_assemblies where id = new.parent_id
      union
      select p.id,p.parent_id from ancestors a join public.make_assemblies p on p.id = a.parent_id
    ) select 1 from ancestors where id = new.id
  ) then raise exception 'An assembly cannot contain itself.'; end if;
  return new;
end $$;
create trigger make_assembly_guard before insert or update on public.make_assemblies for each row execute function public.make_assembly_guard();

create function public.make_change_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare steps text[] := array['requested','engineering_review','impact_assessment','approval','implementation','verification','closed'];
begin
  if tg_op = 'INSERT' then
    if new.status <> 'requested' then raise exception 'Change orders start as requested.'; end if;
  else
    if old.status = 'closed' then raise exception 'Closed change orders are immutable.'; end if;
    if new.status <> old.status and array_position(steps,new.status) <> array_position(steps,old.status)+1 then
      raise exception 'Change orders move one step at a time.';
    end if;
    if array_position(steps,old.status) >= 4
      and (to_jsonb(new)-'status') is distinct from (to_jsonb(old)-'status') then
      raise exception 'The change scope is frozen once approval is requested.';
    end if;
    if array_position(steps,new.status) >= 5 and not exists (
      select 1 from public.make_design_revisions r where r.id = new.proposed_revision_id and r.state='approved'
    ) then raise exception 'Approve the proposed revision before implementation.'; end if;
  end if;
  return new;
end $$;
create trigger make_change_guard before insert or update on public.make_changes for each row execute function public.make_change_guard();

insert into storage.buckets(id,name,public,file_size_limit)
  values('make-files','make-files',false,52428800);
create policy make_files_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'make-files' and (storage.foldername(name))[1] = auth.uid()::text and public.make_access('files'));
create policy make_files_read on storage.objects for select to authenticated
  using (bucket_id = 'make-files' and public.make_access('read') and (
    (storage.foldername(name))[1] = auth.uid()::text or exists (
      select 1 from public.make_document_versions where storage_path = storage.objects.name
    )
  ));

create function public.make_check_file_link() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.storage_path is not null then
    if split_part(new.storage_path,'/',1) is distinct from auth.uid()::text or not exists (
      select 1 from storage.objects where bucket_id = 'make-files' and name = new.storage_path
    ) then raise exception 'An uploaded file owned by you is required.'; end if;
  elsif not exists (select 1 from public.drive_items where id = new.drive_item_id and item_type = 'file' and deleted_at is null) then
    raise exception 'Choose a file you can open from Flown Files.';
  end if;
  return new;
end $$;
create trigger make_check_file_link before insert on public.make_document_versions for each row execute function public.make_check_file_link();

create function public.make_dashboard() returns jsonb language sql stable set search_path = public, pg_temp as $$
  select case when public.make_access('read') then jsonb_build_object(
    'projects',(select count(*) from public.eng_projects where status not in ('completed','archived','on_hold')),
    'tasks',(select count(*) from public.program_tasks where eng_project_id is not null and status <> 'completed'),
    'stock',(select count(*) from (select part_id from public.inventory_stock_movements group by part_id having sum(quantity_change)>0) x),
    'jobs',(select count(*) from public.make_work_orders where status not in ('completed','cancelled')),
    'reviews',(select count(*) from public.eng_reviews where status <> 'decided') +
      (select count(*) from public.make_design_revisions where state = 'submitted') +
      (select count(*) from public.make_bom_revisions where state = 'submitted'),
    'quality',(select count(*) from public.make_ncrs where status <> 'closed')
  ) end;
$$;
revoke all on function public.make_dashboard() from public;
grant execute on function public.make_dashboard() to authenticated;

notify pgrst, 'reload schema';
commit;
