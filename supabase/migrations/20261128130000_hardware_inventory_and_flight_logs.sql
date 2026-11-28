create table if not exists public.hardware_inventory_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 160),
  category text not null check (category in ('part','filament','tooling','battery','airframe','station','component')),
  quantity numeric(12,3) not null default 0 check (quantity >= 0),
  unit text not null default 'each' check (char_length(trim(unit)) between 1 and 24),
  location text not null default '' check (char_length(location) <= 200),
  allocation_type text check (allocation_type in ('build','station')),
  allocation_label text check (allocation_label is null or char_length(trim(allocation_label)) between 1 and 160),
  notes text not null default '' check (char_length(notes) <= 5000),
  created_by text not null default auth.uid()::text references public.profiles(id),
  updated_by text references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((allocation_type is null) = (allocation_label is null))
);

create table if not exists public.hardware_flight_logs (
  id uuid primary key default gen_random_uuid(),
  airframe_id uuid not null references public.hardware_inventory_items(id) on delete restrict,
  flight_date date not null default current_date,
  pilot text not null check (char_length(trim(pilot)) between 1 and 160),
  location text not null check (char_length(trim(location)) between 1 and 200),
  duration_minutes integer not null check (duration_minutes between 1 and 1440),
  purpose text not null check (char_length(trim(purpose)) between 1 and 1000),
  outcome text not null check (char_length(trim(outcome)) between 1 and 2000),
  incident_flag boolean not null default false,
  created_by text not null default auth.uid()::text references public.profiles(id),
  updated_by text references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists hardware_inventory_name_idx on public.hardware_inventory_items (name);
create index if not exists hardware_inventory_category_idx on public.hardware_inventory_items (category, name);
create index if not exists hardware_flight_logs_date_idx on public.hardware_flight_logs (flight_date desc, created_at desc);
create index if not exists hardware_flight_logs_airframe_idx on public.hardware_flight_logs (airframe_id, flight_date desc, created_at desc);

create or replace function public.hardware_ops_touch()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid()::text;
  new.created_by := old.created_by;
  return new;
end;
$$;
revoke all on function public.hardware_ops_touch() from public, anon, authenticated;

create or replace function public.validate_hardware_flight_airframe()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform 1 from public.hardware_inventory_items
  where id = new.airframe_id and category = 'airframe'
  for share;
  if not found then
    raise exception 'Flight logs must reference an inventory item categorized as an airframe.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.validate_hardware_flight_airframe() from public, anon, authenticated;

create or replace function public.prevent_airframe_category_change_with_flights()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.category = 'airframe' and new.category <> 'airframe'
    and exists (select 1 from public.hardware_flight_logs where airframe_id = old.id) then
    raise exception 'This airframe has flight history and cannot be changed to another category.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.prevent_airframe_category_change_with_flights() from public, anon, authenticated;

drop trigger if exists hardware_inventory_touch on public.hardware_inventory_items;
create trigger hardware_inventory_touch before update on public.hardware_inventory_items
for each row execute function public.hardware_ops_touch();
drop trigger if exists hardware_flight_logs_touch on public.hardware_flight_logs;
create trigger hardware_flight_logs_touch before update on public.hardware_flight_logs
for each row execute function public.hardware_ops_touch();
drop trigger if exists hardware_flight_airframe_guard on public.hardware_flight_logs;
create trigger hardware_flight_airframe_guard before insert or update of airframe_id on public.hardware_flight_logs
for each row execute function public.validate_hardware_flight_airframe();
drop trigger if exists hardware_inventory_airframe_category_guard on public.hardware_inventory_items;
create trigger hardware_inventory_airframe_category_guard before update of category on public.hardware_inventory_items
for each row execute function public.prevent_airframe_category_change_with_flights();

alter table public.hardware_inventory_items enable row level security;
alter table public.hardware_flight_logs enable row level security;
grant select, insert, update on public.hardware_inventory_items, public.hardware_flight_logs to authenticated;

drop policy if exists "Staff read hardware inventory" on public.hardware_inventory_items;
create policy "Staff read hardware inventory" on public.hardware_inventory_items
for select to authenticated using (true);
drop policy if exists "Staff add hardware inventory" on public.hardware_inventory_items;
create policy "Staff add hardware inventory" on public.hardware_inventory_items
for insert to authenticated with check (created_by = auth.uid()::text);
drop policy if exists "Owners update hardware inventory" on public.hardware_inventory_items;
create policy "Owners update hardware inventory" on public.hardware_inventory_items
for update to authenticated using (created_by = auth.uid()::text or public.is_eng_admin())
with check (created_by = auth.uid()::text or public.is_eng_admin());

drop policy if exists "Staff read hardware flight logs" on public.hardware_flight_logs;
create policy "Staff read hardware flight logs" on public.hardware_flight_logs
for select to authenticated using (true);
drop policy if exists "Staff add hardware flight logs" on public.hardware_flight_logs;
create policy "Staff add hardware flight logs" on public.hardware_flight_logs
for insert to authenticated with check (created_by = auth.uid()::text);
drop policy if exists "Authors update hardware flight logs" on public.hardware_flight_logs;
create policy "Authors update hardware flight logs" on public.hardware_flight_logs
for update to authenticated using (created_by = auth.uid()::text or public.is_eng_admin())
with check (created_by = auth.uid()::text or public.is_eng_admin());

do $$
declare table_name text;
begin
  foreach table_name in array array['hardware_inventory_items','hardware_flight_logs'] loop
    execute format('drop policy if exists "Engineering access read boundary" on public.%I', table_name);
    execute format('create policy "Engineering access read boundary" on public.%I as restrictive for select to authenticated using (public.has_app_access(''engineering'', ''view''))', table_name);
    execute format('drop policy if exists "Engineering access insert boundary" on public.%I', table_name);
    execute format('create policy "Engineering access insert boundary" on public.%I as restrictive for insert to authenticated with check (public.has_app_access(''engineering'', ''edit''))', table_name);
    execute format('drop policy if exists "Engineering access update boundary" on public.%I', table_name);
    execute format('create policy "Engineering access update boundary" on public.%I as restrictive for update to authenticated using (public.has_app_access(''engineering'', ''edit'')) with check (public.has_app_access(''engineering'', ''edit''))', table_name);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
