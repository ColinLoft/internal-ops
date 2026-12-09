-- Trash with 30-day restore, request conversion, and the safety rules the app must enforce:
-- blocked tasks need a reason and a person, a person starts and confirms every machine job,
-- flights cannot be cleared with an open gate or a grounded aircraft, incidents ground aircraft,
-- smoke events need a human reviewer, released station revisions are frozen, gates expire.
begin;

alter table public.flown_records add column if not exists deleted_at timestamptz;
alter table public.flown_records add column if not exists deleted_by text;
create index if not exists flown_records_trash_idx on public.flown_records (deleted_at) where deleted_at is not null;
create index if not exists flown_records_type_idx on public.flown_records (record_type, status);

do $$
declare c record;
begin
  for c in select conname from pg_constraint
    where conrelid = 'public.flown_record_events'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%comment%'
  loop
    execute format('alter table public.flown_record_events drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.flown_record_events add constraint flown_record_events_kind_check
  check (kind in ('created', 'updated', 'status', 'comment', 'linked', 'unlinked', 'trashed', 'restored', 'converted', 'rule'));

create or replace function public.flown_blank(p jsonb, k text)
returns boolean
language sql
immutable
as $$ select nullif(btrim(coalesce(p ->> k, '')), '') is null; $$;

create or replace function public.flown_linked(p_id uuid, p_type text)
returns setof public.flown_records
language sql
stable
security definer
set search_path = public
as $$
  select r.* from public.flown_record_links l
  join public.flown_records r on r.id = case when l.source_id = p_id then l.target_id else l.source_id end
  where (l.source_id = p_id or l.target_id = p_id) and r.record_type = p_type and r.deleted_at is null;
$$;

create or replace function public.flown_enforce_record_rules()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  old_status text := case when tg_op = 'UPDATE' then old.status else null end;
  moving boolean := tg_op = 'INSERT' or new.status is distinct from old.status;
begin
  if tg_op = 'UPDATE' and new.deleted_at is distinct from old.deleted_at then
    new.deleted_by := case when new.deleted_at is null then null else auth.uid()::text end;
  end if;

  if new.record_type = 'task' and new.status = 'blocked'
     and (public.flown_blank(new.fields, 'block_reason') or public.flown_blank(new.fields, 'blocked_by')) then
    raise exception 'A blocked task needs a reason and the person it is waiting on.';
  end if;

  if new.record_type = 'machine-job' and moving then
    if new.status = 'running' and (old_status is distinct from 'ready at machine' or public.flown_blank(new.fields, 'started_by')) then
      raise exception 'A person at the machine starts every job: move it to ready at machine, then record who started it.';
    end if;
    if new.status = 'done' and (old_status is distinct from 'running' or public.flown_blank(new.fields, 'confirmed_by')) then
      raise exception 'The operator confirms a job done after checking the part.';
    end if;
    if new.status = 'failed' and public.flown_blank(new.fields, 'failure_reason') then
      raise exception 'A failed job records why it failed.';
    end if;
  end if;

  if new.record_type = 'flight' and moving and new.status = 'cleared by checklist' then
    if tg_op = 'INSERT' then
      raise exception 'Link the aircraft and the gates this flight depends on before clearing it.';
    end if;
    if coalesce(new.fields ->> 'checklist_complete', '') <> 'yes' then
      raise exception 'The pre-flight checklist must be complete before the flight is cleared.';
    end if;
    if not exists (select 1 from public.flown_linked(new.id, 'gate')) then
      raise exception 'A flight lists the compliance gates it depends on before it can be cleared.';
    end if;
    if exists (select 1 from public.flown_linked(new.id, 'gate') g where g.status not in ('cleared', 'not applicable')) then
      raise exception 'A flight cannot be cleared while a compliance gate it depends on is open.';
    end if;
    if exists (select 1 from public.flown_linked(new.id, 'aircraft') a where a.status in ('grounded', 'retired')) then
      raise exception 'The aircraft is grounded or retired.';
    end if;
  end if;

  if new.record_type = 'aircraft' and tg_op = 'UPDATE' and old.status = 'grounded' and new.status <> 'grounded'
     and exists (select 1 from public.flown_linked(new.id, 'incident') i where i.status <> 'closed') then
    raise exception 'The aircraft stays grounded until every linked incident review is closed.';
  end if;

  if new.record_type = 'detection-event' and moving and new.status in ('confirmed', 'escalated')
     and public.flown_blank(new.fields, 'reviewer') then
    raise exception 'A person confirms a smoke event before any alert goes out.';
  end if;

  if new.record_type = 'gate' and moving and new.status = 'not applicable' and public.flown_blank(new.fields, 'not_applicable_reason') then
    raise exception 'Not applicable needs a reason.';
  end if;

  if new.record_type = 'station-model' and tg_op = 'UPDATE' and old.status = 'released'
     and (new.fields is distinct from old.fields or new.title is distinct from old.title) then
    raise exception 'A released revision is frozen. Create a new revision instead.';
  end if;

  return new;
end;
$$;

drop trigger if exists flown_record_rules on public.flown_records;
create trigger flown_record_rules
before insert or update on public.flown_records
for each row execute function public.flown_enforce_record_rules();

-- Trash and restore show up on the record timeline.
create or replace function public.flown_capture_trash_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is distinct from old.deleted_at then
    insert into public.flown_record_events (record_id, kind, summary, details, actor_id)
    values (new.id,
      case when new.deleted_at is null then 'restored' else 'trashed' end,
      case when new.deleted_at is null then 'Restored from trash' else 'Moved to trash (restorable for 30 days)' end,
      '{}'::jsonb, coalesce(auth.uid()::text, 'system'));
  end if;
  return new;
end;
$$;
drop trigger if exists flown_record_trash_event on public.flown_records;
create trigger flown_record_trash_event
after update of deleted_at on public.flown_records
for each row execute function public.flown_capture_trash_event();

-- An incident linked to an aircraft grounds it until the incident is closed.
create or replace function public.flown_ground_on_incident()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  incident public.flown_records;
  aircraft public.flown_records;
begin
  select * into incident from public.flown_records where id in (new.source_id, new.target_id) and record_type = 'incident' limit 1;
  select * into aircraft from public.flown_records where id in (new.source_id, new.target_id) and record_type = 'aircraft' limit 1;
  if incident.id is not null and aircraft.id is not null and incident.status <> 'closed' and aircraft.status <> 'grounded' then
    update public.flown_records set status = 'grounded' where id = aircraft.id;
    insert into public.flown_record_events (record_id, kind, summary, details, actor_id)
    values (aircraft.id, 'rule', 'Grounded: incident opened for review', jsonb_build_object('incident_id', incident.id), coalesce(auth.uid()::text, 'system'));
  end if;
  return new;
end;
$$;
drop trigger if exists flown_link_grounds_aircraft on public.flown_record_links;
create trigger flown_link_grounds_aircraft
after insert on public.flown_record_links
for each row execute function public.flown_ground_on_incident();

-- Approving a make, buy or fix request creates the build job, purchase or issue and links it back.
create or replace function public.flown_convert_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target_module text;
  target_type text;
  target_status text;
  target_fields jsonb;
  created_id uuid;
begin
  if new.record_type <> 'request' or new.status <> 'approved' or old.status = 'approved' or new.deleted_at is not null then
    return new;
  end if;
  case new.fields ->> 'type'
    when 'make' then target_module := 'build-jobs'; target_type := 'build-job'; target_status := 'requested';
      target_fields := jsonb_build_object('due_date', new.fields ->> 'due_date');
    when 'buy' then target_module := 'budget-expenses'; target_type := 'purchase-request'; target_status := 'requested';
      target_fields := jsonb_build_object('reason', new.fields ->> 'why');
    when 'fix' then target_module := 'support'; target_type := 'issue'; target_status := 'new';
      target_fields := jsonb_build_object('type', 'hardware', 'reporter', new.fields ->> 'requester');
    else return new;
  end case;
  if exists (select 1 from public.flown_record_links where source_id = new.id and relationship = 'created from request') then
    return new;
  end if;
  insert into public.flown_records (module_key, record_type, title, status, owner_id, due_at, fields, is_test, created_by, updated_by)
  values (target_module, target_type, new.title, target_status, new.owner_id, new.due_at,
    jsonb_strip_nulls(target_fields), new.is_test, coalesce(auth.uid()::text, new.created_by), coalesce(auth.uid()::text, new.created_by))
  returning id into created_id;
  insert into public.flown_record_links (source_id, target_id, relationship, created_by)
  values (new.id, created_id, 'created from request', coalesce(auth.uid()::text, new.created_by));
  insert into public.flown_record_events (record_id, kind, summary, details, actor_id)
  values (new.id, 'converted', format('Approved and converted to a %s', replace(target_type, '-', ' ')),
    jsonb_build_object('record_id', created_id, 'module_key', target_module), coalesce(auth.uid()::text, new.created_by));
  return new;
end;
$$;
drop trigger if exists flown_request_conversion on public.flown_records;
create trigger flown_request_conversion
after update of status on public.flown_records
for each row execute function public.flown_convert_request();

-- Daily housekeeping: purge trash older than 30 days, expire gates past their expiry date.
create or replace function public.flown_daily_housekeeping()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  purged integer;
  expired integer;
begin
  delete from public.flown_records where deleted_at < now() - interval '30 days';
  get diagnostics purged = row_count;
  update public.flown_records set status = 'expired'
  where record_type = 'gate' and deleted_at is null and status in ('cleared', 'in progress')
    and coalesce(fields ->> 'expires_at', '') ~ '^\d{4}-\d{2}-\d{2}$'
    and (fields ->> 'expires_at')::date < current_date;
  get diagnostics expired = row_count;
  return jsonb_build_object('purged', purged, 'gates_expired', expired);
end;
$$;
revoke all on function public.flown_daily_housekeeping() from public, anon, authenticated;

-- Export and backup status: what the last integrity check counted.
create table if not exists public.flown_backup_checks (
  id uuid primary key default gen_random_uuid(),
  checked_at timestamptz not null default now(),
  kind text not null check (kind in ('nightly check', 'export')),
  counts jsonb not null default '{}'::jsonb,
  ok boolean not null,
  note text,
  actor_id text
);
alter table public.flown_backup_checks enable row level security;
drop policy if exists "Admins read backup checks" on public.flown_backup_checks;
create policy "Admins read backup checks" on public.flown_backup_checks for select to authenticated using (public.is_eng_admin());
grant select on public.flown_backup_checks to authenticated;

create or replace function public.flown_record_backup_check(p_kind text default 'nightly check')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  counts jsonb;
  orphans integer;
begin
  if p_kind = 'export' and not public.is_eng_admin() then raise exception 'Admin access required.'; end if;
  select jsonb_build_object(
    'records', (select count(*) from public.flown_records),
    'trashed', (select count(*) from public.flown_records where deleted_at is not null),
    'events', (select count(*) from public.flown_record_events),
    'links', (select count(*) from public.flown_record_links)) into counts;
  select count(*) into orphans from public.flown_records r
  where not exists (select 1 from public.flown_record_events e where e.record_id = r.id);
  insert into public.flown_backup_checks (kind, counts, ok, note, actor_id)
  values (p_kind, counts || jsonb_build_object('records_without_history', orphans), orphans = 0,
    case when orphans = 0 then 'Every record has a history' else format('%s records have no history', orphans) end,
    auth.uid()::text);
  return counts;
end;
$$;
revoke all on function public.flown_record_backup_check(text) from public, anon;
grant execute on function public.flown_record_backup_check(text) to authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('flown-daily-housekeeping', 'flown-nightly-check');
    perform cron.schedule('flown-daily-housekeeping', '15 9 * * *', 'select public.flown_daily_housekeeping()');
    perform cron.schedule('flown-nightly-check', '30 9 * * *', $c$select public.flown_record_backup_check('nightly check')$c$);
  end if;
end $$;

commit;
