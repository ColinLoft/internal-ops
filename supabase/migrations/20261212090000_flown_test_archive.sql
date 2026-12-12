-- Archive reviewed test records. Archiving never deletes or edits the record:
-- the row stays flagged is_test (so restrictive policies keep it out of live views),
-- its linked activity, comments, links and attachments are flagged too (so Recent
-- Activity never shows them), and the review is logged here.
create table if not exists public.flown_test_archive (
  table_name text not null,
  record_id text not null,
  title text,
  archived_at timestamptz not null default now(),
  archived_by text,
  note text,
  primary key (table_name, record_id)
);

alter table public.flown_test_archive enable row level security;
drop policy if exists "Admins read the test archive" on public.flown_test_archive;
create policy "Admins read the test archive" on public.flown_test_archive for select to authenticated using (public.is_workspace_admin());
revoke insert, update, delete on public.flown_test_archive from anon, authenticated;

create or replace function public.flown_hide_test_children(p_record_id text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  update public.entity_activity set is_test = true where entity_id::text = p_record_id and not is_test;
  update public.entity_comments set is_test = true where entity_id::text = p_record_id and not is_test;
  update public.entity_attachments set is_test = true where entity_id::text = p_record_id and not is_test;
  update public.entity_links set is_test = true where (entity_id::text = p_record_id or target_id::text = p_record_id) and not is_test;
  update public.wildfire_activity set is_test = true where record_id::text = p_record_id and not is_test;
end;
$$;
revoke all on function public.flown_hide_test_children(text) from public, anon, authenticated;

create or replace function public.flown_archive_test_records(p_table text, p_ids text[], p_note text default null)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  label_col text;
  rec record;
  archived integer := 0;
begin
  if not public.is_workspace_admin() then raise exception 'Admin access required.' using errcode = '42501'; end if;
  select label_column into label_col from public.flown_test_sources where table_name = p_table;
  if not found then raise exception 'Unknown test-data source.'; end if;
  for rec in execute format(
    'select to_jsonb(r)->>''id'' id, %s title, r.is_test from public.%I r where to_jsonb(r)->>''id'' = any($1)',
    case when label_col is null then 'null::text' else format('r.%I::text', label_col) end, p_table
  ) using p_ids loop
    if not rec.is_test then raise exception 'Only records flagged as test data can be archived (%).', rec.id; end if;
    insert into public.flown_test_archive (table_name, record_id, title, archived_by, note)
    values (p_table, rec.id, rec.title, auth.uid()::text, p_note)
    on conflict (table_name, record_id) do nothing;
    perform public.flown_hide_test_children(rec.id);
    archived := archived + 1;
  end loop;
  return archived;
end;
$$;
revoke all on function public.flown_archive_test_records(text, text[], text) from public, anon;
grant execute on function public.flown_archive_test_records(text, text[], text) to authenticated;

create or replace function public.flown_test_data(p_table text, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare label_col text; result jsonb;
begin
  if not public.is_workspace_admin() then raise exception 'Admin access required.' using errcode = '42501'; end if;
  if p_offset < 0 then raise exception 'Offset cannot be negative.'; end if;
  select label_column into label_col from public.flown_test_sources where table_name = p_table;
  if not found then raise exception 'Unknown test-data source.'; end if;
  execute format(
    'select coalesce(jsonb_agg(row_data), ''[]''::jsonb) from (
       select jsonb_build_object(''id'', to_jsonb(r)->>''id'', ''title'', %s, ''created_at'', to_jsonb(r)->>''created_at'', ''archived_at'', a.archived_at) row_data
       from public.%I r left join public.flown_test_archive a on a.table_name = %L and a.record_id = to_jsonb(r)->>''id''
       where r.is_test order by (a.archived_at is not null), to_jsonb(r)->>''id'' limit 50 offset $1) rows',
    case when label_col is null then quote_literal('Linked test record') else format('r.%I', label_col) end, p_table, p_table
  ) into result using p_offset;
  return result;
end;
$$;
