-- Agent: private AI conversations, their messages and the files they generate.
-- Every row belongs to one person; nobody else (including admins in the app) can read it.

create table if not exists public.agent_conversations (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default auth.uid()::text references public.profiles(id) on delete cascade,
  title text not null default 'New chat' check (char_length(title) between 1 and 200),
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists agent_conversations_owner_updated_idx
  on public.agent_conversations (owner_id, updated_at desc);

create table if not exists public.agent_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.agent_conversations(id) on delete cascade,
  owner_id text not null default auth.uid()::text references public.profiles(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null default '' check (char_length(content) <= 60000),
  blocks jsonb not null default '[]'::jsonb,
  followups jsonb not null default '[]'::jsonb,
  attachments jsonb not null default '[]'::jsonb,
  status text check (status is null or char_length(status) <= 200),
  source text not null default 'text' check (source in ('text', 'voice')),
  created_at timestamptz not null default now()
);

create index if not exists agent_messages_conversation_idx
  on public.agent_messages (conversation_id, created_at);

alter table public.agent_conversations enable row level security;
alter table public.agent_messages enable row level security;

drop policy if exists "Owners manage their agent conversations" on public.agent_conversations;
create policy "Owners manage their agent conversations" on public.agent_conversations
  for all to authenticated
  using (owner_id = auth.uid()::text)
  with check (owner_id = auth.uid()::text);

drop policy if exists "Owners manage their agent messages" on public.agent_messages;
create policy "Owners manage their agent messages" on public.agent_messages
  for all to authenticated
  using (owner_id = auth.uid()::text)
  with check (
    owner_id = auth.uid()::text
    and exists (
      select 1 from public.agent_conversations conversation
      where conversation.id = conversation_id and conversation.owner_id = auth.uid()::text
    )
  );

grant select, insert, update, delete on public.agent_conversations to authenticated;
grant select, insert, update, delete on public.agent_messages to authenticated;

-- A new message moves its conversation to the top of the history.
create or replace function public.touch_agent_conversation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.agent_conversations set updated_at = now() where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists agent_messages_touch_conversation on public.agent_messages;
create trigger agent_messages_touch_conversation
  after insert on public.agent_messages
  for each row execute function public.touch_agent_conversation();

revoke all on function public.touch_agent_conversation() from public, anon, authenticated;

-- Generated images and files: private bucket, one folder per person (<user id>/...).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('agent-files', 'agent-files', false, 26214400,
  array['image/png', 'image/jpeg', 'image/webp', 'model/stl', 'application/octet-stream'])
on conflict (id) do nothing;

drop policy if exists "Owners read their agent files" on storage.objects;
create policy "Owners read their agent files" on storage.objects
  for select to authenticated
  using (bucket_id = 'agent-files' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Owners delete their agent files" on storage.objects;
create policy "Owners delete their agent files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'agent-files' and (storage.foldername(name))[1] = auth.uid()::text);
