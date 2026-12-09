begin;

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
    when 'decisions' then 'programs'
    when 'contacts' then 'customers'
    when 'sponsor-outreach' then 'finance'
    when 'customers-sites' then 'customers'
    when 'support' then 'customers'
    when 'grants' then 'finance'
    when 'fiscal-sponsor' then 'finance'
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

create or replace function public.flown_can_access_module(p_module_key text, p_level text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and public.flown_access_app(p_module_key) is not null
    and public.has_app_access(public.flown_access_app(p_module_key), p_level);
$$;

create table if not exists public.flown_records (
  id uuid primary key default gen_random_uuid(),
  module_key text not null,
  record_type text not null,
  title text not null,
  status text not null,
  owner_id text references public.profiles(id) on delete set null,
  due_at date,
  fields jsonb not null default '{}'::jsonb,
  created_by text not null default auth.uid()::text,
  updated_by text not null default auth.uid()::text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  check (length(trim(title)) > 0),
  check (jsonb_typeof(fields) = 'object')
);

create table if not exists public.flown_record_events (
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null references public.flown_records(id) on delete cascade,
  kind text not null check (kind in ('created', 'updated', 'status', 'comment', 'linked', 'unlinked')),
  summary text not null,
  details jsonb not null default '{}'::jsonb,
  actor_id text not null default auth.uid()::text,
  created_at timestamptz not null default now(),
  check (char_length(summary) between 1 and 8000),
  check (jsonb_typeof(details) = 'object')
);

create table if not exists public.flown_record_links (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.flown_records(id) on delete cascade,
  target_id uuid not null references public.flown_records(id) on delete cascade,
  relationship text not null default 'related',
  created_by text not null default auth.uid()::text,
  created_at timestamptz not null default now(),
  check (source_id <> target_id),
  check (length(trim(relationship)) > 0),
  unique (source_id, target_id, relationship)
);

create index if not exists flown_records_module_updated_idx on public.flown_records (module_key, updated_at desc);
create index if not exists flown_records_owner_due_idx on public.flown_records (owner_id, due_at);
create index if not exists flown_records_search_idx on public.flown_records using gin (to_tsvector('simple', title));
create index if not exists flown_record_events_timeline_idx on public.flown_record_events (record_id, created_at desc);
create index if not exists flown_record_links_source_idx on public.flown_record_links (source_id);
create index if not exists flown_record_links_target_idx on public.flown_record_links (target_id);
create unique index if not exists flown_record_links_pair_idx
  on public.flown_record_links (least(source_id, target_id), greatest(source_id, target_id), relationship);

create or replace function public.touch_flown_record()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid()::text;
  if new.module_key is distinct from old.module_key or new.record_type is distinct from old.record_type then
    raise exception 'A record cannot be moved to another module or type.';
  end if;
  return new;
end;
$$;

create or replace function public.capture_flown_record_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  changed text[];
begin
  if tg_op = 'INSERT' then
    insert into public.flown_record_events (record_id, kind, summary, details, actor_id)
    values (new.id, 'created', 'Record created', jsonb_build_object('module_key', new.module_key, 'record_type', new.record_type), auth.uid()::text);
    return new;
  end if;

  select array_agg(key order by key) into changed
  from (
    select key
    from (
      select key from jsonb_each(old.fields)
      union
      select key from jsonb_each(new.fields)
    ) keys
    where old.fields -> key is distinct from new.fields -> key
    union
    select 'title' where new.title is distinct from old.title
    union
    select 'due_at' where new.due_at is distinct from old.due_at
    union
    select 'owner_id' where new.owner_id is distinct from old.owner_id
  ) changes;

  if new.status is distinct from old.status then
    insert into public.flown_record_events (record_id, kind, summary, details, actor_id)
    values (new.id, 'status', format('Status changed from %s to %s', old.status, new.status),
      jsonb_build_object('from', old.status, 'to', new.status), auth.uid()::text);
  end if;

  if changed is not null then
    insert into public.flown_record_events (record_id, kind, summary, details, actor_id)
    values (new.id, 'updated', 'Record details updated',
      jsonb_build_object('changed_fields', to_jsonb(changed)), auth.uid()::text);
  end if;
  return new;
end;
$$;

drop trigger if exists flown_record_event_capture on public.flown_records;
drop trigger if exists flown_record_touch on public.flown_records;
create trigger flown_record_touch
before update on public.flown_records
for each row execute function public.touch_flown_record();
create trigger flown_record_event_capture
after insert or update on public.flown_records
for each row execute function public.capture_flown_record_event();

create or replace function public.capture_flown_link_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  link_row public.flown_record_links%rowtype;
  event_kind text;
  summary text;
begin
  if tg_op = 'DELETE' then
    link_row := old;
    event_kind := 'unlinked';
    summary := 'Record link removed';
  else
    link_row := new;
    event_kind := 'linked';
    summary := 'Record linked';
  end if;
  insert into public.flown_record_events (record_id, kind, summary, details, actor_id)
  values
    (link_row.source_id, event_kind, summary, jsonb_build_object('linked_record_id', link_row.target_id, 'relationship', link_row.relationship), auth.uid()::text),
    (link_row.target_id, event_kind, summary, jsonb_build_object('linked_record_id', link_row.source_id, 'relationship', link_row.relationship), auth.uid()::text);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists flown_record_link_event_capture on public.flown_record_links;
create trigger flown_record_link_event_capture
after insert or delete on public.flown_record_links
for each row execute function public.capture_flown_link_event();

alter table public.flown_records enable row level security;
alter table public.flown_record_events enable row level security;
alter table public.flown_record_links enable row level security;

grant select, insert, update on public.flown_records to authenticated;
grant select, insert on public.flown_record_events to authenticated;
grant select, insert, delete on public.flown_record_links to authenticated;

create policy "Staff can read records in permitted Flown modules" on public.flown_records
  for select to authenticated using (public.flown_can_access_module(module_key, 'view'));
create policy "Staff can create records in permitted Flown modules" on public.flown_records
  for insert to authenticated with check (
    public.flown_can_access_module(module_key, 'edit') and created_by = auth.uid()::text
  );
create policy "Staff can update records in permitted Flown modules" on public.flown_records
  for update to authenticated using (public.flown_can_access_module(module_key, 'edit'))
  with check (public.flown_can_access_module(module_key, 'edit'));

create policy "Staff can read permitted record timelines" on public.flown_record_events
  for select to authenticated using (exists (
    select 1 from public.flown_records r
    where r.id = record_id and public.flown_can_access_module(r.module_key, 'view')
  ));
create policy "Staff can add comments to permitted record timelines" on public.flown_record_events
  for insert to authenticated with check (
    kind = 'comment'
    and actor_id = auth.uid()::text
    and exists (
      select 1 from public.flown_records r
      where r.id = record_id and public.flown_can_access_module(r.module_key, 'view')
    )
  );

create policy "Staff can read permitted record links" on public.flown_record_links
  for select to authenticated using (exists (
    select 1 from public.flown_records r
    where r.id = source_id and public.flown_can_access_module(r.module_key, 'view')
  ) and exists (
    select 1 from public.flown_records r
    where r.id = target_id and public.flown_can_access_module(r.module_key, 'view')
  ));
create policy "Staff can link permitted records" on public.flown_record_links
  for insert to authenticated with check (
    created_by = auth.uid()::text
    and exists (
      select 1 from public.flown_records r
      where r.id = source_id and public.flown_can_access_module(r.module_key, 'edit')
    )
    and exists (
      select 1 from public.flown_records r
      where r.id = target_id and public.flown_can_access_module(r.module_key, 'edit')
    )
  );
create policy "Staff can unlink permitted records" on public.flown_record_links
  for delete to authenticated using (exists (
    select 1 from public.flown_records r
    where r.id = source_id and public.flown_can_access_module(r.module_key, 'edit')
  ));

notify pgrst, 'reload schema';
commit;
