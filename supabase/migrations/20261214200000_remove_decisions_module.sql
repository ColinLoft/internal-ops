-- The Decisions, meetings and notes module is removed entirely: its records, visibility settings and module key.
begin;

-- Events and links cascade with the records.
delete from public.flown_records where module_key = 'decisions';
delete from public.profile_module_visibility where module_key = 'decisions';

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

create or replace function public.flown_module_keys()
returns text[]
language sql
immutable
as $$
  select array[
    'home-inbox', 'requests', 'projects-tasks', 'calendar',
    'contacts', 'sponsor-outreach', 'customers-sites', 'support',
    'grants', 'fiscal-sponsor', 'budget-expenses', 'donations', 'space-legal',
    'station-designs', 'parts-inventory', 'build-jobs', 'machines', 'station-deployments',
    'monitoring', 'field-tests', 'aircraft', 'compliance', 'engineering',
    'files', 'templates-knowledge', 'search-history', 'people-roles', 'platform'
  ];
$$;

commit;
