begin;

alter table public.grants drop constraint if exists grants_stage_check;
alter table public.grants add constraint grants_stage_check check (stage in (
  'spotted', 'screening', 'writing', 'internal_review', 'submitted', 'under_review',
  'awarded', 'declined', 'closed_out',
  'not_started', 'researching', 'contacted', 'in_motion', 'applied', 'active', 'reporting', 'prospect', 'closed'
));

create table public.flown_test_sources (
  table_name text primary key,
  label_column text
);
alter table public.flown_test_sources enable row level security;
grant select on public.flown_test_sources to authenticated;
create policy "Admins can inspect test sources" on public.flown_test_sources
  for select to authenticated using (public.is_workspace_admin());

insert into public.flown_test_sources (table_name, label_column)
select c.relname, (
  select a.attname from pg_attribute a
  where a.attrelid = c.oid and a.attname in ('title', 'name', 'subject', 'label')
  order by array_position(array['title', 'name', 'subject', 'label'], a.attname::text)
  limit 1
)
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and c.relname = any(array[
  'program_projects', 'program_tasks', 'operation_workstreams', 'operation_tasks', 'operation_approvals',
  'engineering_records', 'eng_projects', 'eng_reviews', 'grants', 'grant_prospects', 'grant_resources',
  'crm_organizations', 'crm_contacts', 'crm_deals', 'support_tickets',
  'wildfire_properties', 'wildfire_opportunities', 'wildfire_site_plans', 'wildfire_products',
  'inventory_parts', 'inventory_locations', 'inventory_suppliers', 'flown_records'
]);

with recursive descendants as (
  select ('public.' || table_name)::regclass::oid as relation_id from public.flown_test_sources
  union
  select fk.conrelid from pg_constraint fk join descendants d on d.relation_id = fk.confrelid
  join pg_class child on child.oid = fk.conrelid
  join pg_namespace ns on ns.oid = child.relnamespace
  where fk.contype = 'f' and ns.nspname = 'public'
)
insert into public.flown_test_sources (table_name)
select c.relname from descendants d join pg_class c on c.oid = d.relation_id
on conflict do nothing;
insert into public.flown_test_sources (table_name)
select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname in ('entity_activity', 'entity_comments', 'entity_links', 'entity_attachments', 'wildfire_activity')
on conflict do nothing;

do $$
declare source record;
begin
  for source in select * from public.flown_test_sources loop
    execute format('alter table public.%I add column if not exists is_test boolean not null default false', source.table_name);
    execute format('create policy "Exclude test records from live reads" on public.%I as restrictive for select using (not is_test)', source.table_name);
    execute format('create policy "Only admins may create test records" on public.%I as restrictive for insert with check (not is_test or public.is_workspace_admin())', source.table_name);
    execute format('create policy "Only admins may mark test records" on public.%I as restrictive for update with check (not is_test or public.is_workspace_admin())', source.table_name);
    if source.label_column is not null then
      execute format('update public.%I set is_test = true where ltrim(%I) ilike ''[TEST]%%''', source.table_name, source.label_column);
    end if;
  end loop;
end;
$$;

create function public.flown_is_test_entity(p_type text, p_id text)
returns boolean language plpgsql stable security definer set search_path = public
as $$
declare source text; result boolean;
begin
  source := case p_type
    when 'task' then 'program_tasks' when 'project' then 'eng_projects' when 'grant' then 'grants'
    when 'ticket' then 'support_tickets' when 'issue' then 'support_tickets'
    when 'opportunity' then 'wildfire_opportunities' when 'property' then 'wildfire_properties'
    when 'quote' then 'wildfire_quotes' when 'deployment' then 'wildfire_deployments'
    when 'product' then 'wildfire_products' when 'site_plan' then 'wildfire_site_plans'
    when 'part' then 'inventory_parts' when 'record' then 'flown_records'
    else (select s.table_name from public.flown_test_sources s
      join pg_class c on c.oid = ('public.' || s.table_name)::regclass
      join pg_attribute a on a.attrelid = c.oid and a.attname = 'id'
      where s.table_name = p_type) end;
  if source is null then return false; end if;
  execute format('select is_test from public.%I where id::text = $1', source) into result using p_id;
  return coalesce(result, false);
end;
$$;
revoke all on function public.flown_is_test_entity(text, text) from public;
grant execute on function public.flown_is_test_entity(text, text) to authenticated;

create function public.flown_inherit_test_flag()
returns trigger language plpgsql security definer set search_path = public
as $$
declare fk record; is_parent_test boolean; row_data jsonb := to_jsonb(new);
begin
  for fk in
    select parent.relname as parent_table, child_col.attname as child_column, parent_col.attname as parent_column
    from pg_constraint c
    join pg_class parent on parent.oid = c.confrelid
    join public.flown_test_sources source on source.table_name = parent.relname
    join pg_attribute child_col on child_col.attrelid = c.conrelid and child_col.attnum = c.conkey[1]
    join pg_attribute parent_col on parent_col.attrelid = c.confrelid and parent_col.attnum = c.confkey[1]
    where c.contype = 'f' and c.conrelid = tg_relid and array_length(c.conkey, 1) = 1
  loop
    execute format('select is_test from public.%I where %I::text = $1', fk.parent_table, fk.parent_column)
      into is_parent_test using row_data ->> fk.child_column;
    if is_parent_test then new.is_test := true; end if;
  end loop;
  if tg_table_name in ('entity_activity', 'entity_comments', 'entity_links', 'entity_attachments') then
    new.is_test := new.is_test or public.flown_is_test_entity(row_data ->> 'entity_type', row_data ->> 'entity_id');
    if tg_table_name = 'entity_links' then
      new.is_test := new.is_test or public.flown_is_test_entity(row_data ->> 'link_type', row_data ->> 'target_id');
    end if;
  elsif tg_table_name = 'wildfire_activity' then
    new.is_test := new.is_test or public.flown_is_test_entity(row_data ->> 'record_type', row_data ->> 'record_id');
  end if;
  return new;
end;
$$;

create function public.flown_propagate_test_flag()
returns trigger language plpgsql security definer set search_path = public
as $$
declare fk record; source record; row_data jsonb := to_jsonb(new);
begin
  if not new.is_test or old.is_test then return new; end if;
  for fk in
    select child.relname as child_table, child_col.attname as child_column, parent_col.attname as parent_column
    from pg_constraint c
    join pg_class child on child.oid = c.conrelid
    join public.flown_test_sources sources on sources.table_name = child.relname
    join pg_attribute child_col on child_col.attrelid = c.conrelid and child_col.attnum = c.conkey[1]
    join pg_attribute parent_col on parent_col.attrelid = c.confrelid and parent_col.attnum = c.confkey[1]
    where c.contype = 'f' and c.confrelid = tg_relid and array_length(c.conkey, 1) = 1
  loop
    execute format('update public.%I set is_test = true where %I::text = $1 and not is_test', fk.child_table, fk.child_column)
      using row_data ->> fk.parent_column;
  end loop;
  for source in select table_name from public.flown_test_sources
    where table_name in ('entity_activity', 'entity_comments', 'entity_links', 'entity_attachments')
  loop
    execute format('update public.%I set is_test = true where entity_id::text = $1 and not is_test and public.flown_is_test_entity(entity_type, $1)', source.table_name)
      using row_data ->> 'id';
  end loop;
  update public.entity_links set is_test = true
    where target_id = row_data ->> 'id' and not is_test
      and public.flown_is_test_entity(link_type, target_id);
  update public.wildfire_activity set is_test = true
    where record_id::text = row_data ->> 'id' and not is_test
      and public.flown_is_test_entity(record_type, record_id::text);
  return new;
end;
$$;

do $$
declare source record; fk record; changed integer; total_changed integer;
begin
  for source in select * from public.flown_test_sources loop
    execute format('create trigger flown_inherit_test before insert or update on public.%I for each row execute function public.flown_inherit_test_flag()', source.table_name);
    execute format('create trigger flown_propagate_test after update of is_test on public.%I for each row execute function public.flown_propagate_test_flag()', source.table_name);
  end loop;
  loop
    total_changed := 0;
    for fk in
      select child.relname as child_table, parent.relname as parent_table,
        child_col.attname as child_column, parent_col.attname as parent_column
      from pg_constraint c
      join pg_class child on child.oid = c.conrelid
      join pg_class parent on parent.oid = c.confrelid
      join public.flown_test_sources cs on cs.table_name = child.relname
      join public.flown_test_sources ps on ps.table_name = parent.relname
      join pg_attribute child_col on child_col.attrelid = c.conrelid and child_col.attnum = c.conkey[1]
      join pg_attribute parent_col on parent_col.attrelid = c.confrelid and parent_col.attnum = c.confkey[1]
      where c.contype = 'f' and array_length(c.conkey, 1) = 1
    loop
      execute format('update public.%I child set is_test = true from public.%I parent where child.%I = parent.%I and parent.is_test and not child.is_test',
        fk.child_table, fk.parent_table, fk.child_column, fk.parent_column);
      get diagnostics changed = row_count;
      total_changed := total_changed + changed;
    end loop;
    exit when total_changed = 0;
  end loop;
  for source in select table_name from public.flown_test_sources
    where table_name in ('entity_activity', 'entity_comments', 'entity_links', 'entity_attachments')
  loop
    execute format('update public.%I set is_test = true where not is_test and public.flown_is_test_entity(entity_type, entity_id::text)', source.table_name);
  end loop;
  update public.wildfire_activity set is_test = true where not is_test and public.flown_is_test_entity(record_type, record_id::text);
  update public.entity_links set is_test = true where not is_test and public.flown_is_test_entity(link_type, target_id);
end;
$$;

create function public.flown_test_data(p_table text, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare label_col text; result jsonb;
begin
  if not public.is_workspace_admin() then raise exception 'Admin access required.' using errcode = '42501'; end if;
  if p_offset < 0 then raise exception 'Offset cannot be negative.'; end if;
  select label_column into label_col from public.flown_test_sources where table_name = p_table;
  if not found then raise exception 'Unknown test-data source.'; end if;
  execute format('select coalesce(jsonb_agg(row_data), ''[]''::jsonb) from (
    select jsonb_build_object(''id'', to_jsonb(r)->>''id'', ''title'', %s, ''created_at'', to_jsonb(r)->>''created_at'') row_data
    from public.%I r where is_test order by to_jsonb(r)->>''id'' limit 50 offset $1) rows',
    case when label_col is null then quote_literal('Linked test record') else format('r.%I', label_col) end, p_table)
    into result using p_offset;
  return result;
end;
$$;
revoke all on function public.flown_test_data(text, integer) from public;
grant execute on function public.flown_test_data(text, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
