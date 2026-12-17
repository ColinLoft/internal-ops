-- Flown no longer uses a fiscal sponsor. Finance now runs on Stripe (payments, Treasury and Issuing), with
-- Flown-owned records for the organisation profile, documents, check deposits and reimbursements.
begin;

-- Fiscal sponsor module ------------------------------------------------------------------------
delete from public.flown_records where module_key = 'fiscal-sponsor';
delete from public.profile_module_visibility where module_key = 'fiscal-sponsor';

create or replace function public.flown_access_app(p_module_key text)
returns text
language sql
immutable
set search_path = public
as $$
  select case p_module_key
    when 'home-inbox' then 'programs'
    when 'requests' then 'programs'
    when 'projects-tasks' then 'programs'
    when 'calendar' then 'programs'
    when 'contacts' then 'customers'
    when 'sponsor-outreach' then 'finance'
    when 'customers-sites' then 'customers'
    when 'support' then 'customers'
    when 'grants' then 'finance'
    when 'budget-expenses' then 'finance'
    when 'donations' then 'finance'
    when 'space-legal' then 'legal'
    when 'station-designs' then 'engineering'
    when 'parts-inventory' then 'engineering'
    when 'build-jobs' then 'engineering'
    when 'machines' then 'engineering'
    when 'station-deployments' then 'wildfire'
    when 'monitoring' then 'wildfire'
    when 'field-tests' then 'engineering'
    when 'aircraft' then 'engineering'
    when 'compliance' then 'wildfire'
    when 'engineering' then 'engineering'
    when 'files' then 'engineering'
    when 'templates-knowledge' then 'company'
    when 'search-history' then 'engineering'
    when 'people-roles' then 'settings'
    when 'platform' then 'settings'
    else null
  end;
$$;

create or replace function public.flown_module_keys()
returns text[]
language sql
immutable
as $$
  select array[
    'home-inbox', 'requests', 'projects-tasks', 'calendar',
    'contacts', 'sponsor-outreach', 'customers-sites', 'support',
    'grants', 'budget-expenses', 'donations', 'space-legal',
    'station-designs', 'parts-inventory', 'build-jobs', 'machines', 'station-deployments',
    'monitoring', 'field-tests', 'aircraft', 'compliance', 'engineering',
    'files', 'templates-knowledge', 'search-history', 'people-roles', 'platform'
  ];
$$;

-- Helpers --------------------------------------------------------------------------------------
create or replace function public.finance_can(p_level text)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    and exists (select 1 from public.profiles where id = auth.uid()::text and coalesce(account_status, 'active') = 'active' and system_role in ('admin', 'member'))
    and public.has_app_access('finance', p_level);
$$;

-- Any active staff member (not a guest) may request a reimbursement.
create or replace function public.finance_is_staff()
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and exists (
    select 1 from public.profiles where id = auth.uid()::text and coalesce(account_status, 'active') = 'active' and system_role in ('admin', 'member')
  );
$$;
revoke all on function public.finance_can(text) from public, anon;
revoke all on function public.finance_is_staff() from public, anon;
grant execute on function public.finance_can(text) to authenticated;
grant execute on function public.finance_is_staff() to authenticated;

create or replace function public.finance_touch()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin new.updated_at := now(); return new; end $$;

-- Organisation profile (one row) ---------------------------------------------------------------
create table public.finance_profile (
  id boolean primary key default true check (id),
  legal_name text not null default '' check (length(legal_name) <= 200),
  ein text not null default '' check (ein = '' or ein ~ '^\d{2}-\d{7}$'),
  address text not null default '' check (length(address) <= 400),
  phone text not null default '' check (length(phone) <= 40),
  email text not null default '' check (length(email) <= 200),
  notes text not null default '' check (length(notes) <= 2000),
  updated_by text default auth.uid()::text references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.finance_profile (id) values (true);
create trigger finance_profile_touch before update on public.finance_profile for each row execute function public.finance_touch();
alter table public.finance_profile enable row level security;
grant select, update on public.finance_profile to authenticated;
create policy finance_profile_read on public.finance_profile for select to authenticated using (public.finance_can('view'));
create policy finance_profile_write on public.finance_profile for update to authenticated
  using (public.finance_can('manage')) with check (public.finance_can('manage') and updated_by = auth.uid()::text);

-- Files ----------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('finance-files', 'finance-files', false, 26214400,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/webp', 'text/csv',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do nothing;

-- Paths: <uploader id>/<area>/<uuid>-<name>. Receipts may be uploaded by any staff member.
create policy finance_files_upload on storage.objects for insert to authenticated
  with check (
    bucket_id = 'finance-files' and (storage.foldername(name))[1] = auth.uid()::text
    and case (storage.foldername(name))[2]
      when 'receipts' then public.finance_is_staff()
      when 'documents' then public.finance_can('edit')
      when 'checks' then public.finance_can('edit')
      else false
    end
  );

-- Documents ------------------------------------------------------------------------------------
create table public.finance_documents (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 160),
  category text not null default 'other' check (category in ('tax', 'banking', 'stripe', 'legal', 'policy', 'grant', 'other')),
  description text not null default '' check (length(description) <= 1000),
  created_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create table public.finance_document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.finance_documents(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null check (length(file_name) between 1 and 240),
  size_bytes bigint not null check (size_bytes > 0),
  mime_type text not null default '',
  note text not null default '' check (length(note) <= 500),
  uploaded_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);
create index finance_document_versions_doc on public.finance_document_versions (document_id, created_at desc);
create trigger finance_documents_touch before update on public.finance_documents for each row execute function public.finance_touch();

-- A version must point at a file the uploader put in the documents folder.
create or replace function public.finance_document_version_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if split_part(new.storage_path, '/', 1) is distinct from auth.uid()::text
    or split_part(new.storage_path, '/', 2) <> 'documents'
    or not exists (select 1 from storage.objects where bucket_id = 'finance-files' and name = new.storage_path) then
    raise exception 'Upload the file before adding it as a version.';
  end if;
  update public.finance_documents set updated_at = now() where id = new.document_id;
  return new;
end $$;
create trigger finance_document_version_guard before insert on public.finance_document_versions
  for each row execute function public.finance_document_version_guard();

alter table public.finance_documents enable row level security;
alter table public.finance_document_versions enable row level security;
grant select, insert, update on public.finance_documents to authenticated;
grant select, insert on public.finance_document_versions to authenticated;
create policy finance_documents_read on public.finance_documents for select to authenticated using (public.finance_can('view'));
create policy finance_documents_add on public.finance_documents for insert to authenticated
  with check (public.finance_can('edit') and created_by = auth.uid()::text);
create policy finance_documents_edit on public.finance_documents for update to authenticated
  using (public.finance_can('edit')) with check (public.finance_can('edit'));
create policy finance_document_versions_read on public.finance_document_versions for select to authenticated using (public.finance_can('view'));
create policy finance_document_versions_add on public.finance_document_versions for insert to authenticated
  with check (public.finance_can('edit') and uploaded_by = auth.uid()::text);

-- Check deposits -------------------------------------------------------------------------------
create table public.finance_checks (
  id uuid primary key default gen_random_uuid(),
  payer text not null check (length(trim(payer)) between 1 and 200),
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 100000000000),
  check_number text not null default '' check (length(check_number) <= 40),
  check_date date,
  received_on date not null default current_date,
  purpose text not null default 'donation' check (purpose in ('donation', 'invoice', 'grant', 'refund', 'other')),
  memo text not null default '' check (length(memo) <= 500),
  front_path text,
  back_path text,
  status text not null default 'received' check (status in ('received', 'deposited', 'cleared', 'returned')),
  deposited_on date,
  cleared_on date,
  created_by text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index finance_checks_received on public.finance_checks (received_on desc);
create trigger finance_checks_touch before update on public.finance_checks for each row execute function public.finance_touch();

create or replace function public.finance_check_image_ok(p_path text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select split_part(p_path, '/', 1) = auth.uid()::text and split_part(p_path, '/', 2) = 'checks'
    and exists (select 1 from storage.objects where bucket_id = 'finance-files' and name = p_path);
$$;

create or replace function public.finance_check_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.front_path is not null and (tg_op = 'INSERT' or new.front_path is distinct from old.front_path)
    and not public.finance_check_image_ok(new.front_path) then raise exception 'Upload the check image before saving it.'; end if;
  if new.back_path is not null and (tg_op = 'INSERT' or new.back_path is distinct from old.back_path)
    and not public.finance_check_image_ok(new.back_path) then raise exception 'Upload the check image before saving it.'; end if;
  if new.status = 'deposited' and new.deposited_on is null then new.deposited_on := current_date; end if;
  if new.status = 'cleared' and new.cleared_on is null then new.cleared_on := current_date; end if;
  return new;
end $$;
create trigger finance_check_guard before insert or update on public.finance_checks for each row execute function public.finance_check_guard();

alter table public.finance_checks enable row level security;
grant select, insert, update on public.finance_checks to authenticated;
create policy finance_checks_read on public.finance_checks for select to authenticated using (public.finance_can('view'));
create policy finance_checks_add on public.finance_checks for insert to authenticated
  with check (public.finance_can('edit') and created_by = auth.uid()::text);
create policy finance_checks_edit on public.finance_checks for update to authenticated
  using (public.finance_can('edit')) with check (public.finance_can('edit'));

-- Reimbursements -------------------------------------------------------------------------------
create table public.finance_reimbursements (
  id uuid primary key default gen_random_uuid(),
  requester_id text not null default auth.uid()::text references public.profiles(id) on delete restrict,
  title text not null check (length(trim(title)) between 1 and 160),
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 1000000000),
  expense_date date not null,
  category text not null default 'other' check (category in ('stations', 'aircraft', 'tooling', 'spares', 'travel', 'software', 'space', 'events', 'other')),
  description text not null default '' check (length(description) <= 2000),
  receipt_path text not null,
  status text not null default 'submitted' check (status in ('submitted', 'approved', 'rejected', 'paid', 'cancelled')),
  reviewed_by text references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  review_note text not null default '' check (length(review_note) <= 1000),
  paid_by text references public.profiles(id) on delete set null,
  paid_at timestamptz,
  payment_method text check (payment_method in ('stripe', 'outside')),
  stripe_payment_id text,
  payout_last4 text check (payout_last4 ~ '^\d{4}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index finance_reimbursements_requester on public.finance_reimbursements (requester_id, created_at desc);
create index finance_reimbursements_status on public.finance_reimbursements (status, created_at desc);
create trigger finance_reimbursements_touch before update on public.finance_reimbursements for each row execute function public.finance_touch();

create or replace function public.finance_reimbursement_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'submitted' or new.reviewed_by is not null or new.paid_by is not null or new.stripe_payment_id is not null then
      raise exception 'Reimbursements start as submitted.';
    end if;
    if split_part(new.receipt_path, '/', 1) is distinct from auth.uid()::text or split_part(new.receipt_path, '/', 2) <> 'receipts'
      or not exists (select 1 from storage.objects where bucket_id = 'finance-files' and name = new.receipt_path) then
      raise exception 'Attach a receipt you uploaded.';
    end if;
    return new;
  end if;
  -- Only the review and payment functions below may change a request after it is filed.
  if current_setting('finance.reimbursement_change', true) is distinct from 'on' then
    raise exception 'Use the reimbursement actions to change a request.';
  end if;
  return new;
end $$;
create trigger finance_reimbursement_guard before insert or update on public.finance_reimbursements
  for each row execute function public.finance_reimbursement_guard();

alter table public.finance_reimbursements enable row level security;
grant select, insert on public.finance_reimbursements to authenticated;
create policy finance_reimbursements_read on public.finance_reimbursements for select to authenticated
  using (requester_id = auth.uid()::text or public.finance_can('view'));
create policy finance_reimbursements_add on public.finance_reimbursements for insert to authenticated
  with check (public.finance_is_staff() and requester_id = auth.uid()::text);

-- Receipts and check images are readable by the people who can read their record.
create policy finance_files_read on storage.objects for select to authenticated
  using (bucket_id = 'finance-files' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or (public.finance_can('view') and (storage.foldername(name))[2] in ('receipts', 'documents', 'checks'))
  ));

create or replace function public.finance_cancel_reimbursement(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform set_config('finance.reimbursement_change', 'on', true);
  update public.finance_reimbursements set status = 'cancelled'
    where id = p_id and requester_id = auth.uid()::text and status = 'submitted';
  if not found then raise exception 'Only your own submitted requests can be cancelled.'; end if;
end $$;

create or replace function public.finance_review_reimbursement(p_id uuid, p_approve boolean, p_note text default '')
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.finance_can('manage') then raise exception 'Finance manager access is required to review reimbursements.'; end if;
  if length(coalesce(p_note, '')) > 1000 then raise exception 'Keep the note under 1,000 characters.'; end if;
  if not p_approve and length(trim(coalesce(p_note, ''))) = 0 then raise exception 'Add a note explaining the rejection.'; end if;
  perform set_config('finance.reimbursement_change', 'on', true);
  update public.finance_reimbursements
    set status = case when p_approve then 'approved' else 'rejected' end,
        reviewed_by = auth.uid()::text, reviewed_at = now(), review_note = coalesce(p_note, '')
    where id = p_id and status = 'submitted' and requester_id <> auth.uid()::text;
  if not found then raise exception 'This request can’t be reviewed. It may already be reviewed, or it is your own.'; end if;
end $$;

-- Every paid reimbursement becomes a paid expense in Budget, so spending is counted once, where it is planned.
create or replace function public.finance_reimbursement_expense(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.finance_reimbursements; who text;
begin
  select * into r from public.finance_reimbursements where id = p_id;
  select coalesce(nullif(name, ''), email, 'Team member') into who from public.profiles where id = r.requester_id;
  insert into public.flown_records (module_key, record_type, title, status, fields)
  values ('budget-expenses', 'expense', r.title, 'paid', jsonb_build_object(
    'vendor', 'Reimbursement to ' || who,
    'amount', round(r.amount_cents / 100.0, 2),
    'expense_date', r.expense_date::text,
    'budget_line', r.category,
    'paid_by', who,
    'reimbursement_id', r.id::text
  ));
end $$;
revoke all on function public.finance_reimbursement_expense(uuid) from public, anon, authenticated;

-- For payments made outside Stripe (for example a check or cash).
create or replace function public.finance_mark_reimbursement_paid(p_id uuid, p_note text default '')
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.finance_can('manage') then raise exception 'Finance manager access is required to record a payment.'; end if;
  perform set_config('finance.reimbursement_change', 'on', true);
  update public.finance_reimbursements
    set status = 'paid', paid_by = auth.uid()::text, paid_at = now(), payment_method = 'outside',
        review_note = case when coalesce(p_note, '') = '' then review_note else left(p_note, 1000) end
    where id = p_id and status = 'approved' and requester_id <> auth.uid()::text;
  if not found then raise exception 'Only approved requests from someone else can be marked paid.'; end if;
  perform public.finance_reimbursement_expense(p_id);
end $$;

-- Called by the finance-stripe function, as the signed-in manager, once Stripe accepts the payout.
create or replace function public.finance_record_stripe_payout(p_id uuid, p_payment_id text, p_last4 text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.finance_can('manage') then raise exception 'Finance manager access is required to record a payment.'; end if;
  if p_payment_id !~ '^obp_[A-Za-z0-9]{6,64}$' or p_last4 !~ '^\d{4}$' then raise exception 'The Stripe payment details are invalid.'; end if;
  perform set_config('finance.reimbursement_change', 'on', true);
  update public.finance_reimbursements
    set status = 'paid', paid_by = auth.uid()::text, paid_at = now(), payment_method = 'stripe', stripe_payment_id = p_payment_id, payout_last4 = p_last4
    where id = p_id and status = 'approved' and requester_id <> auth.uid()::text;
  if not found then raise exception 'Only approved requests from someone else can be marked paid.'; end if;
  perform public.finance_reimbursement_expense(p_id);
end $$;
revoke all on function public.finance_record_stripe_payout(uuid, text, text) from public, anon;
grant execute on function public.finance_record_stripe_payout(uuid, text, text) to authenticated;

revoke all on function public.finance_cancel_reimbursement(uuid) from public, anon;
revoke all on function public.finance_review_reimbursement(uuid, boolean, text) from public, anon;
revoke all on function public.finance_mark_reimbursement_paid(uuid, text) from public, anon;
grant execute on function public.finance_cancel_reimbursement(uuid) to authenticated;
grant execute on function public.finance_review_reimbursement(uuid, boolean, text) to authenticated;
grant execute on function public.finance_mark_reimbursement_paid(uuid, text) to authenticated;

-- Stripe actions taken from Flown --------------------------------------------------------------
create table public.finance_stripe_actions (
  id uuid primary key default gen_random_uuid(),
  actor_id text not null references public.profiles(id) on delete restrict,
  action text not null check (action in ('invoice_create', 'invoice_send', 'invoice_void', 'card_freeze', 'card_unfreeze', 'reimbursement_pay')),
  target text not null default '',
  amount_cents bigint,
  stripe_id text,
  status text not null check (status in ('succeeded', 'failed')),
  error text not null default '',
  created_at timestamptz not null default now()
);
create index finance_stripe_actions_recent on public.finance_stripe_actions (created_at desc);
alter table public.finance_stripe_actions enable row level security;
grant select on public.finance_stripe_actions to authenticated;
create policy finance_stripe_actions_read on public.finance_stripe_actions for select to authenticated using (public.finance_can('view'));

commit;
