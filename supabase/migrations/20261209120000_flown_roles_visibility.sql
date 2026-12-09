-- Three roles (admin, member, guest) plus per-person module visibility.
-- Replaces the coordinator role and the unused workspace_role* tables.
begin;

update public.profiles set system_role = 'admin' where system_role = 'coordinator';
alter table public.profiles drop constraint if exists profiles_system_role_check;
alter table public.profiles add constraint profiles_system_role_check
  check (system_role in ('admin', 'member', 'guest'));

create or replace function public.app_access_level(p_app text)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select case
      when system_role = 'admin' then 3
      when system_role = 'guest' then 0
      when p_app = 'organization' then 1
      else 2
    end
    from public.profiles
    where id = auth.uid()::text and coalesce(account_status, 'active') = 'active'
  ), 0);
$$;

create or replace function public.is_eng_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()::text and system_role = 'admin'
      and coalesce(account_status, 'active') = 'active'
  );
$$;

create or replace function public.is_workspace_manager(p_user_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = p_user_id and system_role = 'admin');
$$;

create or replace function public.admin_update_profile(p_user_id text, p_profile jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_role text;
  target_role text;
begin
  select system_role into caller_role from public.profiles where id = auth.uid()::text;
  if caller_role is distinct from 'admin' then
    raise exception 'Only workspace administrators can edit staff profiles.';
  end if;
  select system_role into target_role from public.profiles where id = p_user_id;
  if not found then
    raise exception 'The staff profile was not found.';
  end if;
  if p_profile ? 'name' and btrim(coalesce(p_profile->>'name', '')) = '' then
    raise exception 'Staff name cannot be blank.';
  end if;
  if p_profile ? 'system_role' then
    if p_profile->>'system_role' not in ('admin', 'member', 'guest') then
      raise exception 'Invalid workspace role.';
    end if;
    if p_user_id = auth.uid()::text and p_profile->>'system_role' is distinct from target_role then
      raise exception 'You cannot change your own administrator role.';
    end if;
    if target_role = 'admin' and p_profile->>'system_role' <> 'admin'
       and (select count(*) from public.profiles where system_role = 'admin') <= 1 then
      raise exception 'At least one administrator is required.';
    end if;
  end if;
  update public.profiles set
    name = case when p_profile ? 'name' then p_profile->>'name' else name end,
    role = case when p_profile ? 'role' then p_profile->>'role' else role end,
    department = case when p_profile ? 'department' then p_profile->>'department' else department end,
    phone = case when p_profile ? 'phone' then p_profile->>'phone' else phone end,
    location = case when p_profile ? 'location' then p_profile->>'location' else location end,
    bio = case when p_profile ? 'bio' then p_profile->>'bio' else bio end,
    status_message = case when p_profile ? 'status_message' then p_profile->>'status_message' else status_message end,
    banner = case when p_profile ? 'banner' then p_profile->>'banner' else banner end,
    system_role = case when p_profile ? 'system_role' then p_profile->>'system_role' else system_role end
  where id = p_user_id;
end;
$$;

create table if not exists public.profile_module_visibility (
  profile_id text not null references public.profiles(id) on delete cascade,
  module_key text not null check (public.flown_access_app(module_key) is not null),
  visible boolean not null,
  updated_by text default auth.uid()::text,
  updated_at timestamptz not null default now(),
  primary key (profile_id, module_key)
);
alter table public.profile_module_visibility enable row level security;
drop policy if exists "People read their own module visibility" on public.profile_module_visibility;
create policy "People read their own module visibility" on public.profile_module_visibility
  for select to authenticated using (profile_id = auth.uid()::text or public.is_eng_admin());
grant select on public.profile_module_visibility to authenticated;

-- Admins see every module. Members see a module unless it is switched off.
-- Guests see only modules explicitly switched on for them.
create or replace function public.flown_module_visible(p_profile_id text, p_module_key text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select case
      when p.system_role = 'admin' then true
      else coalesce(v.visible, p.system_role <> 'guest')
    end
    from public.profiles p
    left join public.profile_module_visibility v on v.profile_id = p.id and v.module_key = p_module_key
    where p.id = p_profile_id and coalesce(p.account_status, 'active') = 'active'
  ), false);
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
    and public.flown_module_visible(auth.uid()::text, p_module_key)
    and case
      when p_module_key in ('people-roles', 'platform') and p_level <> 'view' then public.is_eng_admin()
      when (select system_role from public.profiles where id = auth.uid()::text) = 'guest' then p_level = 'view'
      else public.has_app_access(public.flown_access_app(p_module_key), p_level)
    end;
$$;

create or replace function public.flown_module_keys()
returns text[]
language sql
immutable
as $$
  select array[
    'home-inbox', 'requests', 'projects-tasks', 'calendar', 'decisions',
    'contacts', 'sponsor-outreach', 'customers-sites', 'support',
    'grants', 'fiscal-sponsor', 'budget-expenses', 'donations', 'space-legal',
    'station-designs', 'parts-inventory', 'build-jobs', 'machines', 'station-deployments',
    'monitoring', 'field-tests', 'aircraft', 'compliance', 'engineering',
    'files', 'templates-knowledge', 'search-history', 'people-roles', 'platform'
  ];
$$;

create or replace function public.my_module_visibility()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_object_agg(k, public.flown_module_visible(auth.uid()::text, k)), '{}'::jsonb)
  from unnest(public.flown_module_keys()) as k;
$$;

create or replace function public.admin_module_visibility(p_profile_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_eng_admin() then raise exception 'Admin access required.'; end if;
  return (
    select coalesce(jsonb_object_agg(k, public.flown_module_visible(p_profile_id, k)), '{}'::jsonb)
    from unnest(public.flown_module_keys()) as k
  );
end;
$$;

create or replace function public.admin_set_module_visibility(p_profile_id text, p_module_key text, p_visible boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_eng_admin() then raise exception 'Admin access required.'; end if;
  if not (p_module_key = any(public.flown_module_keys())) then raise exception 'Unknown module.'; end if;
  insert into public.profile_module_visibility (profile_id, module_key, visible, updated_by, updated_at)
  values (p_profile_id, p_module_key, p_visible, auth.uid()::text, now())
  on conflict (profile_id, module_key)
  do update set visible = excluded.visible, updated_by = excluded.updated_by, updated_at = now();
end;
$$;

revoke all on function public.admin_module_visibility(text) from public, anon;
revoke all on function public.admin_set_module_visibility(text, text, boolean) from public, anon;
grant execute on function public.my_module_visibility() to authenticated;
grant execute on function public.admin_module_visibility(text) to authenticated;
grant execute on function public.admin_set_module_visibility(text, text, boolean) to authenticated;

-- The old custom-role tables are retired: nothing reads them for access any more.
do $$
declare t text;
begin
  foreach t in array array['workspace_role_permissions', 'workspace_role_assignments', 'workspace_roles'] loop
    if to_regclass('public.' || t) is not null then
      execute format('revoke all on public.%I from anon, authenticated', t);
      execute format('comment on table public.%I is %L', t, 'Retired: replaced by profiles.system_role and profile_module_visibility.');
    end if;
  end loop;
end $$;

commit;
