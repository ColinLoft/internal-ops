-- Live meeting rooms: a join link for every meeting, a waiting room, attendance, shared notes and recordings.
-- Additive only. Guests never touch these tables directly; the meeting-room Edge Function does it for them.
begin;

create or replace function public.meeting_join_code()
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
  letters constant text := 'abcdefghjkmnpqrstuvwxyz';
  code text;
  i integer;
begin
  loop
    code := '';
    for i in 1..10 loop
      code := code || substr(letters, 1 + floor(random() * length(letters))::integer, 1);
      if i = 3 or i = 7 then code := code || '-'; end if;
    end loop;
    exit when not exists (select 1 from public.meetings where join_code = code);
  end loop;
  return code;
end;
$$;

alter table public.meetings add column if not exists join_code text;
update public.meetings set join_code = public.meeting_join_code() where join_code is null;
alter table public.meetings alter column join_code set default public.meeting_join_code();
alter table public.meetings alter column join_code set not null;
create unique index if not exists meetings_join_code_key on public.meetings (join_code);

alter table public.meetings add column if not exists waiting_room boolean not null default true;
alter table public.meetings add column if not exists locked boolean not null default false;
alter table public.meetings add column if not exists instant boolean not null default false;
alter table public.meetings add column if not exists live_started_at timestamptz;
alter table public.meetings add column if not exists live_ended_at timestamptz;

-- Everyone who asked to join or joined. One row per visit, so it doubles as attendance.
create table if not exists public.meeting_participants (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  user_id text references public.profiles(id) on delete set null,
  display_name text not null check (length(trim(display_name)) between 1 and 80),
  email text,
  role text not null default 'member' check (role in ('host', 'member', 'guest')),
  status text not null default 'waiting' check (status in ('waiting', 'admitted', 'denied', 'removed', 'left')),
  identity text not null,
  requested_at timestamptz not null default now(),
  joined_at timestamptz,
  left_at timestamptz,
  decided_by text references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists meeting_participants_meeting_idx on public.meeting_participants (meeting_id, requested_at);
create index if not exists meeting_participants_user_idx on public.meeting_participants (user_id, meeting_id);
create index if not exists meeting_participants_identity_idx on public.meeting_participants (meeting_id, identity);

alter table public.meeting_participants enable row level security;

create or replace function public.can_see_meeting(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.meetings meeting
    where meeting.id = target
      and (meeting.host_id = auth.uid()::text or auth.uid()::text = any(meeting.invitee_ids))
  );
$$;

revoke all on function public.can_see_meeting(uuid) from public;
grant execute on function public.can_see_meeting(uuid) to authenticated;

drop policy if exists "Hosts and invitees read attendance" on public.meeting_participants;
create policy "Hosts and invitees read attendance" on public.meeting_participants
  for select to authenticated
  using (public.can_see_meeting(meeting_id) or user_id = auth.uid()::text);

-- Writes go through the Edge Function (service role), which checks the host and the waiting room.
grant select on public.meeting_participants to authenticated;

-- A guest's browser holds a random secret for its request; only its hash is kept, and only the server reads it.
create table if not exists public.meeting_guest_secrets (
  participant_id uuid primary key references public.meeting_participants(id) on delete cascade,
  secret_hash text not null
);
alter table public.meeting_guest_secrets enable row level security;
revoke all on public.meeting_guest_secrets from anon, authenticated;

-- Shared notes taken during the meeting. Staff in the meeting can read and write them; guests cannot.
create table if not exists public.meeting_notes (
  meeting_id uuid primary key references public.meetings(id) on delete cascade,
  body text not null default '' check (length(body) <= 50000),
  updated_by text references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.meeting_notes enable row level security;

drop policy if exists "Meeting staff read notes" on public.meeting_notes;
create policy "Meeting staff read notes" on public.meeting_notes
  for select to authenticated using (public.can_see_meeting(meeting_id));

drop policy if exists "Meeting staff write notes" on public.meeting_notes;
create policy "Meeting staff write notes" on public.meeting_notes
  for insert to authenticated
  with check (public.can_see_meeting(meeting_id) and updated_by = auth.uid()::text);

drop policy if exists "Meeting staff update notes" on public.meeting_notes;
create policy "Meeting staff update notes" on public.meeting_notes
  for update to authenticated
  using (public.can_see_meeting(meeting_id))
  with check (public.can_see_meeting(meeting_id) and updated_by = auth.uid()::text);

grant select, insert, update on public.meeting_notes to authenticated;

-- Recordings made with LiveKit Egress. Files land in the private meeting-recordings bucket.
create table if not exists public.meeting_recordings (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  egress_id text not null unique,
  status text not null default 'recording' check (status in ('recording', 'processing', 'ready', 'failed')),
  file_path text,
  duration_seconds integer,
  started_by text references public.profiles(id) on delete set null,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);

create index if not exists meeting_recordings_meeting_idx on public.meeting_recordings (meeting_id, started_at);

alter table public.meeting_recordings enable row level security;

drop policy if exists "Hosts and invitees read recordings" on public.meeting_recordings;
create policy "Hosts and invitees read recordings" on public.meeting_recordings
  for select to authenticated using (public.can_see_meeting(meeting_id));

grant select on public.meeting_recordings to authenticated;

insert into storage.buckets (id, name, public)
values ('meeting-recordings', 'meeting-recordings', false)
on conflict (id) do nothing;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'meeting_participants') then
    alter publication supabase_realtime add table public.meeting_participants;
  end if;
end;
$$;

commit;
