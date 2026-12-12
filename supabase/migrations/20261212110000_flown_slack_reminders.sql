-- Daily Slack reminders: due grant follow-ups and assigned tasks, posted to one incoming webhook.
-- The webhook URL lives in Vault; people are @-mentioned when an admin has saved their Slack member ID.
begin;

create table public.flown_slack_members (
  user_id text primary key,
  slack_member_id text not null check (slack_member_id ~ '^[UW][A-Z0-9]{6,}$'),
  updated_at timestamptz not null default now()
);
alter table public.flown_slack_members enable row level security;
create policy "Admins manage Slack members" on public.flown_slack_members
  for all to authenticated using (public.is_workspace_admin()) with check (public.is_workspace_admin());

create table public.flown_slack_deliveries (
  id bigserial primary key,
  sent_at timestamptz not null default now(),
  trigger text not null,
  item_count integer not null default 0,
  request_id bigint,
  note text
);
alter table public.flown_slack_deliveries enable row level security;
create policy "Admins read Slack deliveries" on public.flown_slack_deliveries
  for select to authenticated using (public.is_workspace_admin());

create or replace function public.flown_set_slack_webhook(p_url text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_workspace_admin() then raise exception 'Only admins can set the Slack webhook.'; end if;
  if p_url is not null and p_url !~ '^https://hooks\.slack\.com/services/' then
    raise exception 'Use a Slack incoming webhook URL (https://hooks.slack.com/services/...).';
  end if;
  delete from vault.secrets where name = 'flown_slack_webhook';
  if p_url is not null then perform vault.create_secret(p_url, 'flown_slack_webhook', 'Slack reminders webhook'); end if;
end;
$$;

create or replace function public.flown_slack_reminder_text(p_today date)
returns table (body text, item_count integer) language sql stable security definer set search_path = public
as $$
  with people as (
    select p.id::text as id, coalesce('<@' || m.slack_member_id || '>', p.name, p.email) as handle
    from public.profiles p left join public.flown_slack_members m on m.user_id = p.id::text
  ), items as (
    select 1 as kind, g.next_follow_up_at as due, coalesce(pe.handle, 'Nobody yet') as who,
      'follow up on *' || g.name || '* (due ' || to_char(g.next_follow_up_at, 'Mon FMDD') || ')'
        || coalesce(' - next: ' || nullif(trim(g.next_action), ''), '')
        || ' <https://ops.flown.org/company/grants/' || g.id || '|Open>' as line
    from public.grants g left join people pe on pe.id = g.owner_id
    where not g.is_test and g.next_follow_up_at <= p_today
      and coalesce(g.stage, '') not in ('declined', 'closed_out', 'closed')
    union all
    select 2, t.due_date, coalesce(pe.handle, 'Nobody yet'),
      'task *' || t.title || '* is ' || case when t.due_date < p_today then 'overdue (was due ' || to_char(t.due_date, 'Mon FMDD') || ')' else 'due today' end
        || ' <https://ops.flown.org/programs/task/' || t.id || '|Open>'
    from public.program_tasks t
    left join lateral unnest(case when coalesce(cardinality(t.assigned_ids), 0) > 0 then t.assigned_ids else array[t.assignee_id] end) a(id) on true
    left join people pe on pe.id = a.id
    where not t.is_test and t.due_date <= p_today and t.status not in ('completed', 'done', 'cancelled')
  )
  select case when count(*) = 0 then null else
    '*Flown reminders for ' || to_char(p_today, 'Dy Mon FMDD') || '*' || E'\n'
      || string_agg('• ' || who || ': ' || line, E'\n' order by kind, due, who) end,
    count(*)::integer
  from items;
$$;

create or replace function public.flown_send_slack_reminders(p_trigger text default 'manual')
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  hook text;
  msg record;
  today date := (now() at time zone 'America/Los_Angeles')::date;
  req bigint;
begin
  if auth.uid() is not null and not public.is_workspace_admin() then
    raise exception 'Only admins can send Slack reminders.';
  end if;
  select decrypted_secret into hook from vault.decrypted_secrets where name = 'flown_slack_webhook';
  if hook is null then
    insert into public.flown_slack_deliveries (trigger, note) values (p_trigger, 'No Slack webhook is set.');
    return jsonb_build_object('sent', false, 'reason', 'No Slack webhook is set.');
  end if;
  select * into msg from public.flown_slack_reminder_text(today);
  if msg.body is null then
    if p_trigger = 'daily' then return jsonb_build_object('sent', false, 'reason', 'Nothing due.'); end if;
    msg.body := 'Flown reminders are connected. Nothing is due today.';
  end if;
  select net.http_post(url := hook, body := jsonb_build_object('text', msg.body),
    headers := '{"Content-Type": "application/json"}'::jsonb) into req;
  insert into public.flown_slack_deliveries (trigger, item_count, request_id) values (p_trigger, msg.item_count, req);
  return jsonb_build_object('sent', true, 'items', msg.item_count, 'request_id', req);
end;
$$;

create or replace function public.flown_slack_status()
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare last record; code integer; err text;
begin
  if not public.is_workspace_admin() then raise exception 'Only admins can view Slack status.'; end if;
  select * into last from public.flown_slack_deliveries order by id desc limit 1;
  if last.request_id is not null then
    select r.status_code, r.error_msg into code, err from net._http_response r where r.id = last.request_id;
  end if;
  return jsonb_build_object(
    'configured', exists (select 1 from vault.secrets where name = 'flown_slack_webhook'),
    'last_sent_at', last.sent_at, 'last_trigger', last.trigger, 'last_items', last.item_count,
    'last_status', code, 'last_error', coalesce(err, last.note));
end;
$$;

revoke all on function public.flown_set_slack_webhook(text), public.flown_slack_reminder_text(date),
  public.flown_send_slack_reminders(text), public.flown_slack_status() from public, anon;
grant execute on function public.flown_set_slack_webhook(text), public.flown_send_slack_reminders(text),
  public.flown_slack_status() to authenticated;

select cron.schedule('flown-slack-reminders', '0 15 * * *', $$select public.flown_send_slack_reminders('daily')$$);

commit;
