-- Configure a Slack incoming webhook for #alerts in Supabase Vault as
-- flown_slack_overdue_webhook_url. The job checks every 15 minutes after
-- 9:00 AM America/Los_Angeles, sends one digest per day, and retries failures.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create table if not exists public.slack_overdue_digest_state (
  id boolean primary key default true check (id),
  sent_date date,
  request_id bigint,
  requested_date date,
  requested_at timestamptz
);
insert into public.slack_overdue_digest_state (id) values (true) on conflict (id) do nothing;
alter table public.slack_overdue_digest_state enable row level security;
revoke all on public.slack_overdue_digest_state from public, anon, authenticated;

create or replace function public.send_daily_slack_overdue_digest()
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, extensions, vault, net
as $$
declare
  v_state public.slack_overdue_digest_state%rowtype;
  v_today date := (clock_timestamp() at time zone 'America/Los_Angeles')::date;
  v_local_time time := (clock_timestamp() at time zone 'America/Los_Angeles')::time;
  v_webhook_url text;
  v_webhook_host text;
  v_status_code integer;
  v_timed_out boolean;
  v_error_msg text;
  v_found_response boolean;
  v_items text;
  v_total integer;
  v_message text;
  v_request_id bigint;
begin
  if v_local_time < time '09:00' then
    return;
  end if;

  select * into v_state
  from public.slack_overdue_digest_state
  where id = true
  for update;

  if v_state.sent_date = v_today then
    return;
  end if;

  if v_state.request_id is not null then
    select response.status_code, response.timed_out, response.error_msg
      into v_status_code, v_timed_out, v_error_msg
    from net._http_response as response
    where response.id = v_state.request_id;
    v_found_response := found;

    if not v_found_response and v_state.requested_at > clock_timestamp() - interval '20 minutes' then
      return;
    end if;
    if v_found_response and v_status_code between 200 and 299 then
      update public.slack_overdue_digest_state
      set sent_date = v_state.requested_date, request_id = null, requested_date = null, requested_at = null
      where id = true;
      if v_state.requested_date = v_today then
        return;
      end if;
    else
      raise warning 'Daily Slack overdue digest delivery failed (HTTP %, timeout %, error %). It will retry.',
        v_status_code, v_timed_out, coalesce(v_error_msg, 'no response before retry interval');
      update public.slack_overdue_digest_state
      set request_id = null, requested_date = null, requested_at = null
      where id = true;
    end if;
  end if;

  select decrypted_secret into v_webhook_url
  from vault.decrypted_secrets
  where name = 'flown_slack_overdue_webhook_url'
  limit 1;
  if v_webhook_url is null then
    raise warning 'Daily Slack overdue digest is not configured. Add the #alerts incoming webhook to Supabase Vault as flown_slack_overdue_webhook_url.';
    return;
  end if;

  v_webhook_host := lower(split_part(split_part(v_webhook_url, '://', 2), '/', 1));
  if char_length(v_webhook_url) > 2048
    or left(v_webhook_url, 8) <> 'https://'
    or v_webhook_host <> 'hooks.slack.com'
    or position('?' in v_webhook_url) > 0
    or position('#' in v_webhook_url) > 0 then
    raise exception 'Slack webhook must use HTTPS on hooks.slack.com.';
  end if;

  with overdue as (
    select g.next_follow_up_at as due_date, 'Grant follow-up'::text as kind,
      coalesce(nullif(g.funder_name, ''), g.name) as title,
      coalesce(nullif(g.next_action, ''), 'Follow up on this pipeline record') as detail,
      '/company/grants/' || g.id::text as path
    from public.grants g
    where g.next_follow_up_at < v_today and g.stage not in ('declined', 'closed')
    union all
    select i.follow_up_at::date, 'Company follow-up',
      coalesce(nullif(o.name, ''), 'Company'),
      i.subject,
      '/customers/organizations?company=' || o.id::text
    from public.crm_interactions i
    join public.crm_organizations o on o.id = i.organization_id
    where not i.follow_up_done and i.follow_up_at::date < v_today
    union all
    select r.due_date, 'Grant report', r.title, 'Grant report is past its due date',
      '/company/grants/' || r.grant_id::text
    from public.grant_reports r
    where r.due_date < v_today and r.status in ('upcoming', 'overdue')
    union all
    select d.due_date, 'Compliance deadline', d.title,
      coalesce(nullif(d.notes, ''), 'Deadline is past due'),
      '/calendar?deadline=' || d.id::text
    from public.compliance_deadlines d
    where d.status = 'open' and d.due_date < v_today
    union all
    select t.due_date, 'Program task', t.title, 'Task is past its due date',
      '/programs/task/' || t.id::text
    from public.program_tasks t
    where t.due_date < v_today and t.status <> 'completed'
    union all
    select t.due_date, 'Operations task', t.title, 'Task is past its due date',
      '/programs/tasks'
    from public.operation_tasks t
    where t.due_date < v_today and t.status not in ('completed', 'cancelled')
  ),
  selected as (
    select * from overdue order by due_date, kind, title limit 30
  )
  select
    (select count(*)::integer from overdue),
    (select string_agg(
      '- <https://ops.flown.org' || item.path || '|' ||
        left(replace(replace(replace(replace(item.title, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '|', '¦'), 180) ||
        '> — ' ||
        left(replace(replace(replace(replace(replace(item.detail, chr(10), ' '), chr(13), ' '), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), 220) ||
        ' (due ' || item.due_date::text || ')',
      E'\n' order by item.due_date, item.kind, item.title
    ) from selected item)
  into v_total, v_items;

  if v_total = 0 then
    update public.slack_overdue_digest_state set sent_date = v_today where id = true;
    return;
  end if;

  v_message := '*Overdue items — ' || v_today::text || '* (' || v_total::text || ')' || E'\n' || v_items;
  if v_total > 30 then
    v_message := v_message || E'\n…and ' || (v_total - 30)::text || ' more overdue items.';
  end if;

  select net.http_post(
    url := v_webhook_url,
    body := jsonb_build_object('text', v_message),
    headers := jsonb_build_object('Content-Type', 'application/json'),
    timeout_milliseconds := 10000
  ) into v_request_id;

  update public.slack_overdue_digest_state
  set request_id = v_request_id, requested_date = v_today, requested_at = clock_timestamp()
  where id = true;
end;
$$;
revoke all on function public.send_daily_slack_overdue_digest() from public, anon, authenticated;

do $$
declare
  v_job_id bigint;
begin
  for v_job_id in
    select jobid from cron.job where jobname = 'flown-daily-slack-overdue-digest'
  loop
    perform cron.unschedule(v_job_id);
  end loop;
  perform cron.schedule(
    'flown-daily-slack-overdue-digest',
    '*/15 * * * *',
    'select public.send_daily_slack_overdue_digest();'
  );
end;
$$;

