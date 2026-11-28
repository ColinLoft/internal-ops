-- Extend grant stages and persist idempotent overdue follow-up notifications.
-- Existing grant records are mapped in place; no records or related data are deleted.

do $$
begin
  if to_regclass('public.grants') is null
    or to_regclass('public.crm_interactions') is null
    or to_regclass('public.crm_organizations') is null
    or to_regclass('public.user_notifications') is null then
    raise exception 'Missing prerequisite grants, CRM, or notifications tables.';
  end if;
end;
$$;

alter table public.grants drop constraint if exists grants_stage_check;

do $$
begin
  if exists (
    select 1 from pg_trigger
    where tgrelid = 'public.grants'::regclass
      and tgname = 'grants_stage_automation'
      and not tgisinternal
  ) then
    alter table public.grants disable trigger grants_stage_automation;
  end if;
end;
$$;

update public.grants
set stage = case stage
  when 'prospect' then 'researching'
  when 'researching' then 'researching'
  when 'preparing' then 'in_motion'
  when 'under_review' then 'applied'
  when 'closed' then 'declined'
  else stage
end
where stage in ('prospect', 'preparing', 'under_review', 'closed');

do $$
begin
  if exists (
    select 1 from pg_trigger
    where tgrelid = 'public.grants'::regclass
      and tgname = 'grants_stage_automation'
      and not tgisinternal
  ) then
    alter table public.grants enable trigger grants_stage_automation;
  end if;
end;
$$;

alter table public.grants
  add constraint grants_stage_check
  check (stage in ('not_started', 'researching', 'contacted', 'in_motion', 'applied', 'awarded', 'active', 'reporting', 'declined'));
alter table public.grants alter column stage set default 'not_started';

alter table public.user_notifications add column if not exists dedupe_key text;
create unique index if not exists user_notifications_user_dedupe_idx
  on public.user_notifications (user_id, dedupe_key)
  where dedupe_key is not null;

create or replace function public.notify_overdue_pipeline_followups()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id text := auth.uid()::text;
  v_created integer := 0;
  v_inserted integer := 0;
begin
  if v_user_id is null
    or not (public.has_app_access('finance', 'view') or public.has_app_access('customers', 'view')) then
    return 0;
  end if;

  if public.has_app_access('finance', 'view') then
    insert into public.user_notifications
      (user_id, type, title, body, link_tab, link_path, target_id, dedupe_key)
    select
      v_user_id,
      'system',
      'Overdue grant follow-up: ' || coalesce(g.funder_name, g.name),
      coalesce(g.next_action, 'Follow up on this pipeline record'),
      'company',
      '/company/grants/' || g.id::text,
      g.id::text,
      'grant-follow-up:' || g.id::text || ':' || g.next_follow_up_at::text
    from public.grants g
    join public.profiles p on p.id = v_user_id and coalesce(p.account_status, 'active') = 'active'
    where coalesce(g.owner_id, g.secured_by_id, g.created_by) = v_user_id
      and g.next_follow_up_at < current_date
      and g.stage not in ('declined', 'closed')
    on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
    get diagnostics v_inserted = row_count;
    v_created := v_created + v_inserted;
  end if;

  if public.has_app_access('customers', 'view') then
    insert into public.user_notifications
      (user_id, type, title, body, link_tab, link_path, target_id, dedupe_key)
    select
      v_user_id,
      'system',
      'Overdue company follow-up: ' || o.name,
      i.subject,
      'customers',
      '/customers/organizations?company=' || o.id::text,
      i.id::text,
      'company-follow-up:' || i.id::text || ':' || i.follow_up_at::date::text
    from public.crm_interactions i
    join public.crm_organizations o on o.id = i.organization_id
    join public.profiles p on p.id = v_user_id and coalesce(p.account_status, 'active') = 'active'
    where coalesce(i.owner_id, i.created_by) = v_user_id
      and i.follow_up_at::date < current_date
      and not i.follow_up_done
    on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
    get diagnostics v_inserted = row_count;
    v_created := v_created + v_inserted;
  end if;

  return v_created;
end;
$$;

revoke all on function public.notify_overdue_pipeline_followups() from public, anon;
grant execute on function public.notify_overdue_pipeline_followups() to authenticated;
