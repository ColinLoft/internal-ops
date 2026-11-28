create table if not exists public.hardware_stations (
  id uuid primary key default gen_random_uuid(),
  station_code text not null unique check (char_length(trim(station_code)) between 1 and 80),
  location text not null check (char_length(trim(location)) between 1 and 200),
  latitude numeric(9,6),
  longitude numeric(9,6),
  status text not null default 'built' check (status in ('built','deployed','offline','maintenance')),
  installed_on date,
  notes text not null default '' check (char_length(notes) <= 5000),
  created_by text not null default auth.uid()::text references public.profiles(id),
  updated_by text references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((latitude is null) = (longitude is null)),
  check (latitude is null or latitude between -90 and 90),
  check (longitude is null or longitude between -180 and 180)
);

create table if not exists public.hardware_build_logs (
  id uuid primary key default gen_random_uuid(),
  airframe_id uuid references public.hardware_inventory_items(id) on delete restrict,
  station_id uuid references public.hardware_stations(id) on delete restrict,
  entry_date date not null default current_date,
  notes text not null check (char_length(trim(notes)) between 1 and 2000),
  photo_path text not null check (char_length(trim(photo_path)) between 1 and 500),
  created_by text not null default auth.uid()::text references public.profiles(id),
  created_at timestamptz not null default now(),
  check ((airframe_id is null) <> (station_id is null))
);

create index if not exists hardware_stations_status_idx on public.hardware_stations (status, station_code);
create index if not exists hardware_build_logs_date_idx on public.hardware_build_logs (entry_date desc, created_at desc);
create index if not exists hardware_build_logs_airframe_idx on public.hardware_build_logs (airframe_id, entry_date desc, created_at desc);
create index if not exists hardware_build_logs_station_idx on public.hardware_build_logs (station_id, entry_date desc, created_at desc);

create or replace function public.validate_hardware_build_log_airframe()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.airframe_id is not null then
    perform 1 from public.hardware_inventory_items
    where id = new.airframe_id and category = 'airframe'
    for share;
    if not found then
      raise exception 'Build logs must reference an inventory item categorized as an airframe.'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.validate_hardware_build_log_airframe() from public, anon, authenticated;

drop trigger if exists hardware_stations_touch on public.hardware_stations;
create trigger hardware_stations_touch before update on public.hardware_stations
for each row execute function public.hardware_ops_touch();
drop trigger if exists hardware_build_log_airframe_guard on public.hardware_build_logs;
create trigger hardware_build_log_airframe_guard before insert or update of airframe_id on public.hardware_build_logs
for each row execute function public.validate_hardware_build_log_airframe();

alter table public.hardware_stations enable row level security;
alter table public.hardware_build_logs enable row level security;
grant select, insert, update on public.hardware_stations to authenticated;
grant select, insert on public.hardware_build_logs to authenticated;

drop policy if exists "Staff read hardware stations" on public.hardware_stations;
create policy "Staff read hardware stations" on public.hardware_stations
for select to authenticated using (true);
drop policy if exists "Staff add hardware stations" on public.hardware_stations;
create policy "Staff add hardware stations" on public.hardware_stations
for insert to authenticated with check (created_by = auth.uid()::text);
drop policy if exists "Engineering editors update hardware stations" on public.hardware_stations;
create policy "Engineering editors update hardware stations" on public.hardware_stations
for update to authenticated using (true) with check (true);

drop policy if exists "Staff read hardware build logs" on public.hardware_build_logs;
create policy "Staff read hardware build logs" on public.hardware_build_logs
for select to authenticated using (true);
drop policy if exists "Staff add hardware build logs" on public.hardware_build_logs;
create policy "Staff add hardware build logs" on public.hardware_build_logs
for insert to authenticated with check (created_by = auth.uid()::text);

do $$
declare table_name text;
begin
  foreach table_name in array array['hardware_stations','hardware_build_logs'] loop
    execute format('drop policy if exists "Engineering access read boundary" on public.%I', table_name);
    execute format('create policy "Engineering access read boundary" on public.%I as restrictive for select to authenticated using (public.has_app_access(''engineering'', ''view''))', table_name);
    execute format('drop policy if exists "Engineering access insert boundary" on public.%I', table_name);
    execute format('create policy "Engineering access insert boundary" on public.%I as restrictive for insert to authenticated with check (public.has_app_access(''engineering'', ''edit''))', table_name);
  end loop;
end;
$$;

drop policy if exists "Engineering access update boundary" on public.hardware_stations;
create policy "Engineering access update boundary" on public.hardware_stations as restrictive
for update to authenticated using (public.has_app_access('engineering', 'edit'))
with check (public.has_app_access('engineering', 'edit'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hardware-build-photos', 'hardware-build-photos', false, 10485760, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Engineering read hardware build photos" on storage.objects;
create policy "Engineering read hardware build photos" on storage.objects
for select to authenticated using (
  bucket_id = 'hardware-build-photos'
  and public.is_active_storage_member()
  and public.has_app_access('engineering', 'view')
);
drop policy if exists "Engineering upload hardware build photos" on storage.objects;
create policy "Engineering upload hardware build photos" on storage.objects
for insert to authenticated with check (
  bucket_id = 'hardware-build-photos'
  and public.is_active_storage_member()
  and public.has_app_access('engineering', 'edit')
  and (storage.foldername(name))[1] = auth.uid()::text
);
drop policy if exists "Engineering delete own hardware build photos" on storage.objects;
create policy "Engineering delete own hardware build photos" on storage.objects
for delete to authenticated using (
  bucket_id = 'hardware-build-photos'
  and public.is_active_storage_member()
  and public.has_app_access('engineering', 'edit')
  and (storage.foldername(name))[1] = auth.uid()::text
);

notify pgrst, 'reload schema';
