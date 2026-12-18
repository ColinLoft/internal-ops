import { supabase } from '../../lib/supabase';
import type { AgentAttachment, AgentBlock, AgentConversation, AgentMessage, Capabilities } from './agentTypes';

const CONVERSATION_COLUMNS = 'id,title,pinned,created_at,updated_at,archived_at';
const MESSAGE_COLUMNS = 'id,role,content,blocks,followups,attachments,status,source,created_at';

const asArray = <T,>(value: unknown): T[] => Array.isArray(value) ? value as T[] : [];

export const toMessage = (row: Record<string, unknown>): AgentMessage => ({
  id: String(row.id),
  role: row.role === 'user' ? 'user' : 'assistant',
  content: typeof row.content === 'string' ? row.content : '',
  blocks: asArray<AgentBlock>(row.blocks),
  followups: asArray<string>(row.followups).filter((item) => typeof item === 'string'),
  attachments: asArray<AgentAttachment>(row.attachments),
  status: typeof row.status === 'string' ? row.status : null,
  source: row.source === 'voice' ? 'voice' : 'text',
  created_at: String(row.created_at),
});

/** "missing" when the Agent migration has not been applied yet. */
export const isMissingTable = (error: { code?: string; message?: string } | null) =>
  Boolean(error && (error.code === '42P01' || error.code === 'PGRST205' || /agent_(conversations|messages)/.test(error.message || '') && /does not exist|schema cache/.test(error.message || '')));

export async function listConversations() {
  const { data, error } = await supabase.from('agent_conversations').select(CONVERSATION_COLUMNS)
    .order('updated_at', { ascending: false }).limit(200);
  return { data: (data || []) as AgentConversation[], error };
}

export async function createConversation(title: string) {
  const { data, error } = await supabase.from('agent_conversations').insert({ title: title.slice(0, 200) || 'New chat' })
    .select(CONVERSATION_COLUMNS).single();
  return { data: data as AgentConversation | null, error };
}

export async function updateConversation(id: string, changes: Partial<Pick<AgentConversation, 'title' | 'pinned' | 'archived_at'>>) {
  const { error } = await supabase.from('agent_conversations').update(changes).eq('id', id);
  return error;
}

export async function deleteConversation(id: string) {
  const userId = (await supabase.auth.getUser()).data.user?.id;
  const folder = `${userId}/${id}`;
  const { data: files } = userId ? await supabase.storage.from('agent-files').list(folder) : { data: null };
  const { error } = await supabase.from('agent_conversations').delete().eq('id', id);
  if (!error && files?.length) await supabase.storage.from('agent-files').remove(files.map((file) => `${folder}/${file.name}`));
  return error;
}

export async function loadMessages(conversationId: string) {
  const { data, error } = await supabase.from('agent_messages').select(MESSAGE_COLUMNS)
    .eq('conversation_id', conversationId).order('created_at', { ascending: true }).limit(500);
  return { data: (data || []).map((row) => toMessage(row as Record<string, unknown>)), error };
}

/** Attachments keep their name and size; image bytes are not stored, only sent with the message. */
const storedAttachments = (attachments: AgentAttachment[]) => attachments.map(({ name, kind, size }) => ({ name, kind, size }));

export async function saveMessage(conversationId: string, message: Omit<AgentMessage, 'id' | 'created_at'>) {
  const { data, error } = await supabase.from('agent_messages').insert({
    conversation_id: conversationId,
    role: message.role,
    content: message.content.slice(0, 60000),
    blocks: message.blocks,
    followups: message.followups,
    attachments: storedAttachments(message.attachments),
    status: message.status || null,
    source: message.source,
  }).select(MESSAGE_COLUMNS).single();
  return { data: data ? toMessage(data as Record<string, unknown>) : null, error };
}

export async function updateMessageBlocks(id: string, blocks: AgentBlock[]) {
  const { error } = await supabase.from('agent_messages').update({ blocks }).eq('id', id);
  return error;
}

export async function deleteMessage(id: string) {
  const { error } = await supabase.from('agent_messages').delete().eq('id', id);
  return error;
}

export async function signedFileUrl(path: string) {
  const { data, error } = await supabase.storage.from('agent-files').createSignedUrl(path, 3600);
  return error ? null : data?.signedUrl ?? null;
}

type InvokeResult<T> = { data: T | null; error: string | null };

/** Calls the agent function and turns its error bodies into readable messages. */
export async function callAgent<T>(body: Record<string, unknown>): Promise<InvokeResult<T>> {
  const { data, error } = await supabase.functions.invoke('agent', { body });
  if (error) {
    let message = error.message || 'Agent could not respond.';
    const context = (error as { context?: Response }).context;
    if (context && typeof context.json === 'function') {
      const parsed = await context.json().catch(() => null) as { error?: string } | null;
      if (parsed?.error) message = parsed.error;
    }
    if (/Failed to send a request|not found|404/i.test(message)) message = 'Agent is not deployed yet. An administrator must deploy the agent function.';
    return { data: null, error: message };
  }
  if (data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string') {
    return { data: null, error: (data as { error: string }).error };
  }
  return { data: data as T, error: null };
}

export async function loadCapabilities(): Promise<Capabilities | null> {
  const { data } = await callAgent<{ capabilities: Capabilities }>({ action: 'capabilities' });
  return data?.capabilities ?? null;
}

/** Creates a task from an Agent draft once the person confirms it. Row level security decides whether they may. */
export async function createTaskFromDraft(input: { title: string; description: string; dueDate: string | null; userId: string }) {
  const { data, error } = await supabase.from('program_tasks').insert({
    title: input.title.trim().slice(0, 200),
    description: input.description.trim().slice(0, 8000) || null,
    assigned_ids: [input.userId],
    priority: 'medium',
    due_date: input.dueDate || null,
    status: 'not_started',
    progress: 0,
    created_by: input.userId,
    source: 'agent',
  }).select('id').single();
  return { id: data ? String((data as { id: unknown }).id) : null, error };
}
