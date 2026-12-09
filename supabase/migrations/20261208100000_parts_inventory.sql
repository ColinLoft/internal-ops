begin;

create table if not exists public.inventory_parts (
  id uuid primary key default gen_random_uuid(),
  part_number text not null unique,
  name text not null,
  category text not null default 'other',
  specifications text,
  datasheet_url text,
  reorder_level numeric(14, 3),
  active boolean not null default true,
  created_by text not null default auth.uid()::text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (datasheet_url is null or datasheet_url ~* '^https?://'),
  check (length(trim(part_number)) > 0),
  check (length(trim(name)) > 0),
  check (reorder_level is null or reorder_level >= 0)
);

create table if not exists public.inventory_locations (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  location_type text not null default 'shop_shelf'
    check (location_type in ('shop_shelf', 'vehicle', 'field_cache', 'other')),
  active boolean not null default true,
  created_by text not null default auth.uid()::text,
  created_at timestamptz not null default now(),
  check (length(trim(name)) > 0)
);

create table if not exists public.inventory_suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  website_url text,
  contact_email text,
  notes text,
  active boolean not null default true,
  created_by text not null default auth.uid()::text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (website_url is null or website_url ~* '^https?://'),
  check (length(trim(name)) > 0)
);

create table if not exists public.inventory_supplier_quotes (
  id uuid primary key default gen_random_uuid(),
  part_id uuid not null references public.inventory_parts(id) on delete cascade,
  supplier_id uuid not null references public.inventory_suppliers(id) on delete restrict,
  unit_price numeric(14, 2),
  currency text,
  lead_time_days integer,
  quote_url text,
  quoted_at date,
  expires_at date,
  notes text,
  created_by text not null default auth.uid()::text,
  created_at timestamptz not null default now(),
  check (unit_price is null or unit_price >= 0),
  check (lead_time_days is null or lead_time_days >= 0),
  check (quote_url is null or quote_url ~* '^https?://'),
  check (currency is null or length(currency) = 3)
);

create table if not exists public.inventory_stock_movements (
  id uuid primary key default gen_random_uuid(),
  part_id uuid not null references public.inventory_parts(id) on delete restrict,
  location_id uuid not null references public.inventory_locations(id) on delete restrict,
  movement_type text not null
    check (movement_type in ('count', 'received', 'donated', 'sampled', 'used', 'transferred', 'adjustment')),
  quantity_change numeric(14, 3) not null
    check (quantity_change <> 0 or movement_type = 'count'),
  lot_or_serial text,
  note text,
  source_type text,
  source_id uuid,
  created_by text not null default auth.uid()::text,
  created_at timestamptz not null default now(),
  check (movement_type <> 'adjustment' or length(trim(coalesce(note, ''))) > 0)
);

create table if not exists public.inventory_purchase_requests (
  id uuid primary key default gen_random_uuid(),
  part_id uuid not null references public.inventory_parts(id) on delete restrict,
  supplier_id uuid references public.inventory_suppliers(id) on delete set null,
  quantity numeric(14, 3) not null check (quantity > 0),
  expected_unit_price numeric(14, 2),
  currency text,
  status text not null default 'requested'
    check (status in ('requested', 'approved', 'declined', 'ordered', 'shipped', 'received', 'cancelled')),
  requested_by text not null default auth.uid()::text,
  approved_by text,
  approved_at timestamptz,
  received_at timestamptz,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expected_unit_price is null or expected_unit_price >= 0),
  check (currency is null or length(currency) = 3),
  check ((status <> 'approved' and status not in ('ordered', 'shipped', 'received')) or (approved_by is not null and approved_at is not null))
);

create or replace function public.guard_inventory_stock_movement()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  quantity_on_hand numeric(14, 3);
begin
  perform pg_advisory_xact_lock(hashtext(new.part_id::text || ':' || new.location_id::text));
  select coalesce(sum(quantity_change), 0) into quantity_on_hand
  from public.inventory_stock_movements
  where part_id = new.part_id and location_id = new.location_id;

  if quantity_on_hand + new.quantity_change < 0 then
    raise exception 'This stock movement would make the location quantity negative.';
  end if;
  return new;
end;
$$;

drop trigger if exists inventory_stock_movement_guard on public.inventory_stock_movements;
create trigger inventory_stock_movement_guard
before insert on public.inventory_stock_movements
for each row execute function public.guard_inventory_stock_movement();

create index if not exists inventory_parts_name_idx on public.inventory_parts (name);
create index if not exists inventory_stock_part_location_idx on public.inventory_stock_movements (part_id, location_id, created_at desc);
create index if not exists inventory_stock_created_at_idx on public.inventory_stock_movements (created_at desc);
create index if not exists inventory_purchase_status_idx on public.inventory_purchase_requests (status, created_at desc);
create index if not exists inventory_quotes_part_idx on public.inventory_supplier_quotes (part_id, quoted_at desc);

create or replace function public.guard_inventory_purchase_request()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.status <> 'requested' and (
    new.part_id is distinct from old.part_id
    or new.supplier_id is distinct from old.supplier_id
    or new.quantity is distinct from old.quantity
    or new.expected_unit_price is distinct from old.expected_unit_price
    or new.currency is distinct from old.currency
    or new.requested_by is distinct from old.requested_by
  ) then
    raise exception 'Purchase details cannot be changed after review begins.';
  end if;

  if old.approved_by is not null and (
    new.approved_by is distinct from old.approved_by
    or new.approved_at is distinct from old.approved_at
  ) then
    raise exception 'Purchase approval records cannot be changed.';
  end if;

  if new.status is distinct from old.status then
    if not (
      (old.status = 'requested' and new.status in ('approved', 'declined', 'cancelled'))
      or (old.status = 'approved' and new.status in ('ordered', 'cancelled'))
      or (old.status = 'ordered' and new.status in ('shipped', 'cancelled'))
      or (old.status = 'shipped' and new.status in ('received', 'cancelled'))
    ) then
      raise exception 'Invalid purchase request status transition: % to %', old.status, new.status;
    end if;
  end if;

  if new.status = 'approved' and old.status <> 'approved' then
    new.approved_by := auth.uid()::text;
    new.approved_at := now();
  end if;

  if new.status = 'received' and old.status <> 'received' then
    new.received_at := now();
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists inventory_purchase_request_guard on public.inventory_purchase_requests;
create trigger inventory_purchase_request_guard
before update on public.inventory_purchase_requests
for each row execute function public.guard_inventory_purchase_request();

create or replace function public.receive_inventory_purchase_request(p_request_id uuid, p_location_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  purchase public.inventory_purchase_requests%rowtype;
begin
  if auth.uid() is null or not public.has_app_access('engineering', 'edit') then
    raise exception 'You do not have permission to receive inventory.';
  end if;

  select * into purchase
  from public.inventory_purchase_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Purchase request not found.';
  end if;
  if purchase.status <> 'shipped' then
    raise exception 'Only shipped purchase requests can be received.';
  end if;
  if not exists (select 1 from public.inventory_locations where id = p_location_id and active) then
    raise exception 'Choose an active stock location.';
  end if;

  update public.inventory_purchase_requests
  set status = 'received'
  where id = p_request_id;

  insert into public.inventory_stock_movements (
    part_id, location_id, quantity_change, movement_type, note, source_type, source_id
  ) values (
    purchase.part_id, p_location_id, purchase.quantity, 'received',
    'Received from purchase request', 'purchase_request', purchase.id
  );
end;
$$;

revoke all on function public.receive_inventory_purchase_request(uuid, uuid) from public;
grant execute on function public.receive_inventory_purchase_request(uuid, uuid) to authenticated;

alter table public.inventory_parts enable row level security;
alter table public.inventory_locations enable row level security;
alter table public.inventory_suppliers enable row level security;
alter table public.inventory_supplier_quotes enable row level security;
alter table public.inventory_stock_movements enable row level security;
alter table public.inventory_purchase_requests enable row level security;

grant select, insert, update on public.inventory_parts, public.inventory_locations,
  public.inventory_suppliers, public.inventory_supplier_quotes, public.inventory_purchase_requests to authenticated;
grant select, insert on public.inventory_stock_movements to authenticated;

create policy "Engineering staff read inventory parts" on public.inventory_parts
  for select to authenticated using (public.has_app_access('engineering', 'view'));
create policy "Engineering staff create inventory parts" on public.inventory_parts
  for insert to authenticated with check (public.has_app_access('engineering', 'edit') and created_by = auth.uid()::text);
create policy "Engineering staff update inventory parts" on public.inventory_parts
  for update to authenticated using (public.has_app_access('engineering', 'edit'))
  with check (public.has_app_access('engineering', 'edit'));

create policy "Engineering staff read inventory locations" on public.inventory_locations
  for select to authenticated using (public.has_app_access('engineering', 'view'));
create policy "Engineering staff create inventory locations" on public.inventory_locations
  for insert to authenticated with check (public.has_app_access('engineering', 'edit') and created_by = auth.uid()::text);
create policy "Engineering staff update inventory locations" on public.inventory_locations
  for update to authenticated using (public.has_app_access('engineering', 'edit'))
  with check (public.has_app_access('engineering', 'edit'));

create policy "Engineering staff read inventory suppliers" on public.inventory_suppliers
  for select to authenticated using (public.has_app_access('engineering', 'view'));
create policy "Engineering staff create inventory suppliers" on public.inventory_suppliers
  for insert to authenticated with check (public.has_app_access('engineering', 'edit') and created_by = auth.uid()::text);
create policy "Engineering staff update inventory suppliers" on public.inventory_suppliers
  for update to authenticated using (public.has_app_access('engineering', 'edit'))
  with check (public.has_app_access('engineering', 'edit'));

create policy "Engineering staff read inventory quotes" on public.inventory_supplier_quotes
  for select to authenticated using (public.has_app_access('engineering', 'view'));
create policy "Engineering staff create inventory quotes" on public.inventory_supplier_quotes
  for insert to authenticated with check (public.has_app_access('engineering', 'edit') and created_by = auth.uid()::text);
create policy "Engineering staff update inventory quotes" on public.inventory_supplier_quotes
  for update to authenticated using (public.has_app_access('engineering', 'edit'))
  with check (public.has_app_access('engineering', 'edit'));

create policy "Engineering staff read stock movements" on public.inventory_stock_movements
  for select to authenticated using (public.has_app_access('engineering', 'view'));
create policy "Engineering staff record stock movements" on public.inventory_stock_movements
  for insert to authenticated with check (public.has_app_access('engineering', 'edit') and created_by = auth.uid()::text);

create policy "Engineering staff read purchase requests" on public.inventory_purchase_requests
  for select to authenticated using (public.has_app_access('engineering', 'view'));
create policy "Engineering staff create purchase requests" on public.inventory_purchase_requests
  for insert to authenticated with check (public.has_app_access('engineering', 'edit') and requested_by = auth.uid()::text);
create policy "Engineering staff update purchase requests" on public.inventory_purchase_requests
  for update to authenticated using (public.has_app_access('engineering', 'edit'))
  with check (public.has_app_access('engineering', 'edit'));

notify pgrst, 'reload schema';
commit;
