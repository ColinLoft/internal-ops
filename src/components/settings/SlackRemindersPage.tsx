import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { supabase } from '../../lib/supabase';

type Status = { configured: boolean; last_sent_at: string | null; last_trigger: string | null; last_items: number | null; last_status: number | null; last_error: string | null };

const card = 'rounded-xl border border-slate-200 bg-white p-5';
const input = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-brand-500';

const describe = (status: Status | null) => {
  if (!status) return 'Checking…';
  if (!status.configured) return 'Not connected. Reminders only reach people who open the app.';
  if (!status.last_sent_at) return 'Connected. Nothing has been sent yet.';
  const when = new Date(status.last_sent_at).toLocaleString();
  if (status.last_error) return `Last attempt ${when}: ${status.last_error}`;
  if (status.last_status === null) return `Sent ${when}; waiting for Slack to answer.`;
  return status.last_status >= 200 && status.last_status < 300
    ? `Delivered ${when} (${status.last_items ?? 0} item${status.last_items === 1 ? '' : 's'}).`
    : `Slack refused the message sent ${when} (HTTP ${status.last_status}).`;
};

export const SlackRemindersPage: React.FC = () => {
  const { users } = useWorkspace();
  const [status, setStatus] = useState<Status | null>(null);
  const [webhook, setWebhook] = useState('');
  const [members, setMembers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const [statusResult, memberResult] = await Promise.all([
      supabase.rpc('flown_slack_status'),
      supabase.from('flown_slack_members').select('user_id,slack_member_id'),
    ]);
    if (statusResult.error) setMessage({ ok: false, text: statusResult.error.message });
    else setStatus(statusResult.data as Status);
    setMembers(Object.fromEntries(((memberResult.data || []) as { user_id: string; slack_member_id: string }[]).map((row) => [row.user_id, row.slack_member_id])));
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (label: string, action: () => PromiseLike<{ error: { message: string } | null }>, done: string) => {
    setBusy(label); setMessage(null);
    const { error } = await action();
    setBusy('');
    setMessage(error ? { ok: false, text: error.message } : { ok: true, text: done });
    await load();
  };

  const saveMembers = () => run('members', async () => {
    const rows = Object.entries(members).map(([user_id, value]) => ({ user_id, slack_member_id: value.trim().toUpperCase() }));
    const keep = rows.filter((row) => row.slack_member_id);
    const drop = rows.filter((row) => !row.slack_member_id).map((row) => row.user_id);
    if (drop.length) { const { error } = await supabase.from('flown_slack_members').delete().in('user_id', drop); if (error) return { error }; }
    return keep.length ? supabase.from('flown_slack_members').upsert(keep) : { error: null };
  }, 'Slack member IDs saved.');

  return (
    <div className="space-y-5">
      <section className={card} aria-labelledby="slack-title">
        <h2 id="slack-title" className="text-base font-semibold text-slate-900">Slack reminders</h2>
        <p className="mt-1 text-sm text-slate-600">Every morning at 7:00 Pacific, overdue grant follow-ups and tasks due today or earlier are posted to one Slack channel, naming the person handling each.</p>
        <p role="status" className="mt-3 text-sm font-medium text-slate-800">{describe(status)}</p>
        <label className="mt-4 block text-sm font-semibold text-slate-800" htmlFor="slack-webhook">Incoming webhook URL</label>
        <p id="slack-webhook-help" className="mt-0.5 text-xs text-slate-500">Starts with https://hooks.slack.com/services/. It is stored encrypted and never shown again.</p>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <input id="slack-webhook" aria-describedby="slack-webhook-help" type="url" value={webhook} onChange={(event) => setWebhook(event.target.value)} placeholder={status?.configured ? 'Connected - paste a new URL to replace it' : 'https://hooks.slack.com/services/…'} className={input} />
          <button type="button" disabled={!webhook.trim() || !!busy} onClick={() => void run('hook', () => supabase.rpc('flown_set_slack_webhook', { p_url: webhook.trim() }).then((result) => { if (!result.error) setWebhook(''); return result; }), 'Webhook saved.')} className="shrink-0 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Save</button>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" disabled={!status?.configured || !!busy} onClick={() => void run('send', () => supabase.rpc('flown_send_slack_reminders', { p_trigger: 'manual' }), 'Sent. Check the channel, then refresh this page to see Slack’s answer.')} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50">
            {busy === 'send' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}Send today’s reminders now
          </button>
          <button type="button" onClick={() => void load()} className="rounded-xl px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">Refresh status</button>
          {status?.configured && <button type="button" disabled={!!busy} onClick={() => void run('remove', () => supabase.rpc('flown_set_slack_webhook', { p_url: null }), 'Slack disconnected.')} className="rounded-xl px-3 py-2 text-sm font-semibold text-rose-600 hover:bg-rose-50">Disconnect</button>}
        </div>
        {message && <p role={message.ok ? 'status' : 'alert'} className={`mt-3 text-sm ${message.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{message.text}</p>}
      </section>

      <section className={card} aria-labelledby="slack-members-title">
        <h2 id="slack-members-title" className="text-base font-semibold text-slate-900">Who gets mentioned</h2>
        <p className="mt-1 text-sm text-slate-600">Add each person’s Slack member ID (in Slack: profile, More, Copy member ID) so reminders @-mention them. Without one, their name is shown instead.</p>
        <ul className="mt-3 divide-y divide-slate-100">
          {users.map((user) => (
            <li key={user.id} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between">
              <label htmlFor={`slack-${user.id}`} className="text-sm font-medium text-slate-800">{user.name}</label>
              <input id={`slack-${user.id}`} value={members[user.id] || ''} onChange={(event) => setMembers((current) => ({ ...current, [user.id]: event.target.value }))} placeholder="U012ABCDEF" className={`${input} sm:w-48`} />
            </li>
          ))}
        </ul>
        <button type="button" disabled={!!busy} onClick={() => void saveMembers()} className="mt-3 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Save member IDs</button>
      </section>
    </div>
  );
};
