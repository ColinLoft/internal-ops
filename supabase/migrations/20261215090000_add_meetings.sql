-- Scheduled meetings. Only the host and invited people can see a meeting; the host manages it.
begin;

create table if not exists public.meetings (
  id uuid primary key default gen_random_uuid(),
  topic text not null check (length(trim(topic)) between 1 and 200),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  duration_minutes integer not null check (duration_minutes between 5 and 1440),
  time_zone text not null,
  recurrence text not null default 'none' check (recurrence in ('none', 'daily', 'weekdays', 'weekly')),
  occurrences integer not null default 1 check (occurrences between 1 and 60),
  host_id text not null default auth.uid()::text references public.profiles(id) on delete cascade,
  invitee_ids text[] not null default '{}',
  invitee_emails text[] not null default '{}',
  passcode text check (passcode is null or passcode ~ '^[A-Za-z0-9]{4,10}$'),
  ai_notes boolean not null default true,
  ai_summary_to text not null default 'host' check (ai_summary_to in ('host', 'everyone')),
  ai_action_items boolean not null default true,
  chat_enabled boolean not null default true,
  host_video boolean not null default true,
  participant_video boolean not null default true,
  calendar_event_ids text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  -- Host plus invitees: at most 25 people.
  check (cardinality(invitee_ids) + cardinality(invitee_emails) <= 24)
);

create index if not exists meetings_host_idx on public.meetings (host_id, starts_at);
create index if not exists meetings_invitees_idx on public.meetings using gin (invitee_ids);

alter table public.meetings enable row level security;

drop policy if exists "Hosts and invitees read meetings" on public.meetings;
create policy "Hosts and invitees read meetings" on public.meetings
  for select to authenticated
  using (host_id = auth.uid()::text or auth.uid()::text = any(invitee_ids));

drop policy if exists "Staff schedule their own meetings" on public.meetings;
create policy "Staff schedule their own meetings" on public.meetings
  for insert to authenticated
  with check (host_id = auth.uid()::text);

drop policy if exists "Hosts update their meetings" on public.meetings;
create policy "Hosts update their meetings" on public.meetings
  for update to authenticated
  using (host_id = auth.uid()::text)
  with check (host_id = auth.uid()::text);

drop policy if exists "Hosts delete their meetings" on public.meetings;
create policy "Hosts delete their meetings" on public.meetings
  for delete to authenticated
  using (host_id = auth.uid()::text);

grant select, insert, update, delete on public.meetings to authenticated;

-- Meeting calendar events are seen only by the people invited to them.
alter table public.calendar_events drop constraint if exists calendar_events_scope_check;
alter table public.calendar_events add constraint calendar_events_scope_check
  check (scope = any (array['team', 'personal', 'invited']));

drop policy if exists "Staff can read authorized calendar events" on public.calendar_events;
create policy "Staff can read authorized calendar events" on public.calendar_events
  for select to authenticated
  using (
    created_by = auth.uid()::text
    or public.is_workspace_manager(auth.uid()::text)
    or (scope = 'invited' and auth.uid()::text = any(attendees))
    or (
      scope = 'team'
      and (
        coalesce(cardinality(team_ids), 0) = 0
        or exists (
          select 1 from public.profiles profile
          where profile.id = auth.uid()::text and profile.department = any(calendar_events.team_ids)
        )
      )
    )
  );

notify pgrst, 'reload schema';

commit;
