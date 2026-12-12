-- Bring Forms under the same test-data rules as other modules so [TEST] forms can be archived.
begin;

insert into public.flown_test_sources (table_name, label_column) values
  ('company_forms', 'name'),
  ('company_form_collaborators', null),
  ('company_form_publications', null),
  ('company_form_responses', null)
on conflict (table_name) do update set label_column = coalesce(excluded.label_column, public.flown_test_sources.label_column);

do $$
declare t text;
begin
  foreach t in array array['company_forms', 'company_form_collaborators', 'company_form_publications', 'company_form_responses'] loop
    execute format('alter table public.%I add column if not exists is_test boolean not null default false', t);
    execute format('drop policy if exists "Exclude test records from live reads" on public.%I', t);
    execute format('drop policy if exists "Only admins may create test records" on public.%I', t);
    execute format('drop policy if exists "Only admins may mark test records" on public.%I', t);
    execute format('create policy "Exclude test records from live reads" on public.%I as restrictive for select using (not is_test)', t);
    execute format('create policy "Only admins may create test records" on public.%I as restrictive for insert with check (not is_test or public.is_workspace_admin())', t);
    execute format('create policy "Only admins may mark test records" on public.%I as restrictive for update with check (not is_test or public.is_workspace_admin())', t);
  end loop;
end;
$$;

update public.company_forms set is_test = true where ltrim(name) ilike '[TEST]%';
update public.company_form_collaborators c set is_test = true from public.company_forms f where f.id = c.form_id and f.is_test;
update public.company_form_publications p set is_test = true from public.company_forms f where f.id = p.form_id and f.is_test;
update public.company_form_responses r set is_test = true from public.company_forms f where f.id = r.form_id and f.is_test;

commit;
