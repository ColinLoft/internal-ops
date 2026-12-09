begin;

create or replace function public.grant_stage_automation()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  cfg public.grant_settings;
  assignee text;
begin
  if new.is_test or new.stage is not distinct from old.stage then return new; end if;
  select * into cfg from public.grant_settings where id = 1;
  assignee := coalesce(new.owner_id, new.secured_by_id, new.created_by);

  if new.stage in ('applied', 'submitted') then
    new.application_submitted_at := coalesce(new.application_submitted_at, current_date);
    if cfg.remind_follow_ups and new.next_follow_up_at is null then
      new.next_follow_up_at := current_date + cfg.follow_up_days_after_apply;
    end if;
    if cfg.task_on_apply then
      insert into public.program_tasks (title, description, assignee_id, priority, due_date, status, progress, project_id, grant_id, source, source_ref, created_by)
      values ('Confirm ' || coalesce(new.funder_name, new.name) || ' received the application', 'Check that the funder received the full application and ask when to expect a decision.', assignee, 'medium', current_date + cfg.follow_up_days_after_apply, 'not_started', 0, new.project_id, new.id, 'grant_automation', 'applied:' || new.id, coalesce(new.created_by, assignee))
      on conflict do nothing;
    end if;
  elsif new.stage = 'declined' then
    new.decision_at := coalesce(new.decision_at, current_date);
    if cfg.task_on_decline then
      insert into public.program_tasks (title, description, assignee_id, priority, due_date, status, progress, project_id, grant_id, source, source_ref, created_by)
      values ('Thank ' || coalesce(new.funder_name, new.name) || ' and ask for feedback', 'Send a gracious note, ask for feedback on the application, and keep the relationship warm for next time.', assignee, 'medium', current_date + 7, 'not_started', 0, new.project_id, new.id, 'grant_automation', 'declined:' || new.id, coalesce(new.created_by, assignee))
      on conflict do nothing;
    end if;
  elsif new.stage = 'awarded' then
    new.decision_at := coalesce(new.decision_at, current_date);
    new.award_date := coalesce(new.award_date, current_date);
  end if;
  return new;
end;
$$;

create or replace function public.grant_run_automations()
returns integer language plpgsql security definer set search_path = public
as $$
declare
  cfg public.grant_settings;
  created integer := 0;
  r record;
  n integer;
begin
  if not public.has_app_access('finance', 'edit') then
    raise exception 'Finance editor access required' using errcode = '42501';
  end if;
  select * into cfg from public.grant_settings where id = 1;
  update public.grant_reports set status = 'overdue'
    where not is_test and status = 'upcoming' and due_date < current_date;

  if cfg.remind_reports then
    for r in
      select rep.id, rep.title, rep.due_date, g.id as grant_id, g.name, g.project_id, coalesce(g.owner_id, g.secured_by_id, g.created_by) as assignee, g.created_by
      from public.grant_reports rep join public.grants g on g.id = rep.grant_id
      where not rep.is_test and not g.is_test
        and rep.status in ('upcoming', 'overdue') and rep.due_date <= current_date + cfg.report_reminder_days
    loop
      insert into public.program_tasks (title, description, assignee_id, priority, due_date, status, progress, project_id, grant_id, source, source_ref, created_by)
      values ('Submit report: ' || r.title || ' (' || r.name || ')', 'Grant report due ' || r.due_date, r.assignee, 'high', r.due_date, 'not_started', 0, r.project_id, r.grant_id, 'grant_automation', 'report:' || r.id, coalesce(r.created_by, r.assignee))
      on conflict do nothing;
      get diagnostics n = row_count; created := created + n;
    end loop;
  end if;

  if cfg.remind_follow_ups then
    for r in
      select g.id, g.name, g.funder_name, g.project_id, g.next_follow_up_at, coalesce(g.owner_id, g.secured_by_id, g.created_by) as assignee, g.created_by
      from public.grants g
      where not g.is_test and g.next_follow_up_at is not null
        and g.next_follow_up_at <= current_date + 2 and g.stage not in ('declined', 'closed', 'closed_out')
    loop
      insert into public.program_tasks (title, description, assignee_id, priority, due_date, status, progress, project_id, grant_id, source, source_ref, created_by)
      values ('Follow up with ' || coalesce(r.funder_name, r.name), 'Scheduled follow-up for ' || r.name, r.assignee, 'medium', r.next_follow_up_at, 'not_started', 0, r.project_id, r.id, 'grant_automation', 'followup:' || r.id || ':' || r.next_follow_up_at, coalesce(r.created_by, r.assignee))
      on conflict do nothing;
      get diagnostics n = row_count; created := created + n;
    end loop;
  end if;

  if cfg.remind_deadlines then
    for r in
      select p.id, p.name, p.deadline, coalesce(p.owner_id, p.created_by) as assignee, p.created_by
      from public.grant_prospects p
      where not p.is_test and p.status in ('reviewing', 'pursuing')
        and p.deadline is not null and p.deadline between current_date and current_date + cfg.deadline_reminder_days
    loop
      insert into public.program_tasks (title, description, assignee_id, priority, due_date, status, progress, source, source_ref, created_by)
      values ('Grant deadline approaching: ' || r.name, 'Decide whether to apply and prepare the application before ' || r.deadline, r.assignee, 'high', r.deadline, 'not_started', 0, 'grant_automation', 'prospect:' || r.id, coalesce(r.created_by, r.assignee))
      on conflict do nothing;
      get diagnostics n = row_count; created := created + n;
    end loop;
  end if;
  return created;
end;
$$;

commit;
