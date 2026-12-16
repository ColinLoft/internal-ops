begin;

-- Keep aggregate reads under the caller's existing messages SELECT policy.
create or replace function public.chat_unread_counts()
returns table (conversation_id text, unread_count bigint)
language sql stable security invoker
set search_path = ''
as $$
  select m.conversation_id, count(*)
  from public.messages m
  where public.is_active_storage_member()
    and m.deleted_at is null
    and m.sender_id <> auth.uid()::text
    and not (auth.uid()::text = any(coalesce(m.seen_by, array[]::text[])))
  group by m.conversation_id;
$$;

create or replace function public.chat_thread_counts(p_conversation_id text, p_parent_ids text[])
returns table (parent_id text, reply_count bigint)
language sql stable security invoker
set search_path = ''
as $$
  select m.parent_id, count(*)
  from public.messages m
  where public.is_active_storage_member()
    and m.conversation_id = p_conversation_id
    and m.parent_id = any(p_parent_ids)
    and m.deleted_at is null
  group by m.parent_id;
$$;

revoke all on function public.chat_unread_counts(), public.chat_thread_counts(text, text[]) from public, anon;
grant execute on function public.chat_unread_counts(), public.chat_thread_counts(text, text[]) to authenticated;

create or replace function public.chat_mark_read(p_conversation_id text, p_parent_id text, p_message_ids text[])
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  viewer text := auth.uid()::text;
begin
  if not public.is_active_storage_member()
    or not public.can_access_conversation(p_conversation_id, viewer) then
    raise exception 'You cannot mark this conversation as read.' using errcode = '42501';
  end if;

  update public.messages m
  set seen_by = array_append(coalesce(m.seen_by, array[]::text[]), viewer)
  where m.conversation_id = p_conversation_id
    and m.deleted_at is null
    and m.sender_id <> viewer
    and not (viewer = any(coalesce(m.seen_by, array[]::text[])))
    and (p_message_ids is null or (m.parent_id is not distinct from p_parent_id and m.id = any(p_message_ids)));
end;
$$;

revoke all on function public.chat_mark_read(text, text, text[]) from public, anon;
grant execute on function public.chat_mark_read(text, text, text[]) to authenticated;

-- Typing events carry no draft text and must stay inside the conversation.
create policy "Chat participants receive typing events"
  on realtime.messages for select to authenticated
  using (
    extension = 'broadcast'
    and starts_with(realtime.topic(), 'flown-chat-typing:')
    and public.is_active_storage_member()
    and public.can_access_conversation(split_part(realtime.topic(), ':', 2), auth.uid()::text)
  );

create or replace function public.chat_report_typing(p_conversation_id text, p_active boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if p_conversation_id is null or strpos(p_conversation_id, ':') > 0
    or p_active is null
    or not public.is_active_storage_member()
    or not public.can_access_conversation(p_conversation_id, auth.uid()::text) then
    raise exception 'You cannot send typing events to this conversation.' using errcode = '42501';
  end if;

  perform realtime.send(
    jsonb_build_object('userId', auth.uid()::text, 'active', p_active),
    'typing', 'flown-chat-typing:' || p_conversation_id, true
  );
end;
$$;

revoke all on function public.chat_report_typing(text, boolean) from public, anon;
grant execute on function public.chat_report_typing(text, boolean) to authenticated;

commit;
