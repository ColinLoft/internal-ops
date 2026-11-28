alter table public.entity_links
  drop constraint if exists entity_links_entity_type_check;

alter table public.entity_links
  add constraint entity_links_entity_type_check
  check (entity_type in ('project', 'task', 'grant', 'company', 'build', 'station'));

create or replace function public.can_view_entity(p_type text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when p_type = 'grant' then public.has_app_access('finance', 'view')
    when p_type = 'company' then public.has_app_access('customers', 'view')
    when p_type in ('build', 'station') then public.has_app_access('engineering', 'view')
    else true
  end;
$$;

create or replace function public.can_manage_entity_link(p_type text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when p_type = 'company' then public.has_app_access('customers', 'edit')
    when p_type in ('build', 'station') then public.has_app_access('engineering', 'edit')
    else public.can_view_entity(p_type)
  end;
$$;

drop policy if exists "Entity links access boundary" on public.entity_links;
create policy "Entity links access boundary" on public.entity_links
  as restrictive for select to authenticated
  using (public.can_view_entity(entity_type));

drop policy if exists "Entity links insert boundary" on public.entity_links;
create policy "Entity links insert boundary" on public.entity_links
  as restrictive for insert to authenticated
  with check (public.can_manage_entity_link(entity_type));

drop policy if exists "Entity links update boundary" on public.entity_links;
create policy "Entity links update boundary" on public.entity_links
  as restrictive for update to authenticated
  using (public.can_manage_entity_link(entity_type))
  with check (public.can_manage_entity_link(entity_type));

drop policy if exists "Entity links delete boundary" on public.entity_links;
create policy "Entity links delete boundary" on public.entity_links
  as restrictive for delete to authenticated
  using (public.can_manage_entity_link(entity_type));

drop policy if exists "Manage company links" on public.entity_links;
create policy "Manage company links" on public.entity_links
  for all to authenticated
  using (entity_type = 'company' and public.has_app_access('customers', 'edit'))
  with check (entity_type = 'company' and public.has_app_access('customers', 'edit'));

drop policy if exists "Manage hardware record links" on public.entity_links;
create policy "Manage hardware record links" on public.entity_links
  for all to authenticated
  using (entity_type in ('build', 'station') and public.has_app_access('engineering', 'edit'))
  with check (entity_type in ('build', 'station') and public.has_app_access('engineering', 'edit'));
