import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import { supabase } from '../../lib/supabase';
import { useAppAccess } from '../../lib/useAppAccess';
import { userFacingError } from '../../lib/userFacingError';
import { TableSkeleton } from '../common/Feedback';

type Decision = {
  id: string;
  decision_date: string;
  decision: string;
  rationale: string;
  decided_by: string;
};
type Draft = Omit<Decision, 'id'>;

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const field = 'mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-500';
const primary = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-500 disabled:opacity-50';
const secondary = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-50';

export function DecisionLog() {
  const { currentUser } = useWorkspace();
  const access = useAppAccess('programs');
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const generation = useRef(0);

  const load = useCallback(async () => {
    const request = ++generation.current;
    if (!access.loaded || !access.canView) {
      setDecisions([]);
      return;
    }
    try {
      const rows: Decision[] = [];
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await supabase.from('team_decisions')
          .select('id,decision_date,decision,rationale,decided_by')
          .order('decision_date', { ascending: false }).order('created_at', { ascending: false }).order('id')
          .range(offset, offset + 499);
        if (error) throw error;
        rows.push(...(data ?? []) as Decision[]);
        if (!data || data.length < 500) break;
      }
      if (request === generation.current) { setDecisions(rows); setLoadError(''); }
    } catch (cause) {
      if (request === generation.current) setLoadError(`Decisions could not be loaded. ${userFacingError(cause)}`);
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [access.loaded, access.canView]);
  useLiveRefresh(load, ['team_decisions']);
  useEffect(() => () => { generation.current++; }, []);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return decisions.filter((item) => `${item.decision} ${item.rationale} ${item.decided_by}`.toLowerCase().includes(needle));
  }, [decisions, query]);

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft || saving) return;
    if (!draft.decision.trim() || !draft.rationale.trim() || !draft.decided_by.trim() || !draft.decision_date) {
      setSaveError('Enter the date, decision, rationale, and who decided.');
      return;
    }
    if (draft.decision_date < '2020-01-01' || draft.decision_date > '2100-12-31') {
      setSaveError('Enter a date from 2020 to 2100.');
      return;
    }
    setSaving(true);
    setSaveError('');
    try {
      const { error } = await supabase.from('team_decisions').insert({
        ...draft,
        decision: draft.decision.trim(),
        rationale: draft.rationale.trim(),
        decided_by: draft.decided_by.trim(),
        created_by: currentUser.id,
      });
      if (error) throw error;
      setDraft(null);
      await load();
    } catch (cause) {
      setSaveError(`Decision could not be saved. ${userFacingError(cause)}`);
    } finally { setSaving(false); }
  };

  if (access.error) return <main className="flex-1 p-6"><p role="alert">{access.error}</p><button type="button" className={secondary} onClick={access.retry}>Retry access check</button></main>;
  if (!access.loaded) return <main className="flex-1 p-6"><TableSkeleton /></main>;
  if (!access.canView) return <main className="flex-1 p-6"><h1 className="text-xl font-semibold">Decision log</h1><p>Programs access is required.</p></main>;

  return <main className="min-w-0 flex-1 overflow-y-auto bg-black">
    <header className="workspace-page-header sticky top-0 z-20 flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 bg-black">
      <div><h1 className="text-xl font-semibold text-white">Decision log</h1><p className="mt-1 text-sm text-slate-400">What the team decided and why.</p></div>
      {access.canEdit && !draft && <button type="button" className={primary} onClick={() => { setSaveError(''); setDraft({ decision_date: today(), decision: '', rationale: '', decided_by: currentUser.name }); }}><Plus className="h-4 w-4" />Log a decision</button>}
    </header>
    <div className="space-y-4 p-4 sm:p-6">
      {loadError && <p role="alert" className="rounded-lg bg-rose-950/40 p-3 text-sm text-rose-200">{loadError} <button type="button" className="underline" onClick={() => void load()}>Retry loading</button></p>}
      {saveError && <p role="alert" className="rounded-lg bg-rose-950/40 p-3 text-sm text-rose-200">{saveError}</p>}
      {draft && <form aria-label="Log a decision" onSubmit={(event) => void save(event)} className="grid gap-4 rounded-lg bg-white p-4 sm:p-5 md:grid-cols-2">
        <label className="text-sm font-medium text-slate-800">Date decided<input className={field} name="decision_date" required type="date" min="2020-01-01" max="2100-12-31" value={draft.decision_date} onChange={(event) => setDraft({ ...draft, decision_date: event.target.value })} /></label>
        <label className="text-sm font-medium text-slate-800">Who decided<input className={field} name="decided_by" required maxLength={500} value={draft.decided_by} onChange={(event) => setDraft({ ...draft, decided_by: event.target.value })} /></label>
        <label className="text-sm font-medium text-slate-800 md:col-span-2">Decision<input className={field} name="decision" required maxLength={500} value={draft.decision} onChange={(event) => setDraft({ ...draft, decision: event.target.value })} /></label>
        <label className="text-sm font-medium text-slate-800 md:col-span-2">Rationale<textarea className={field} name="rationale" required maxLength={4000} rows={3} value={draft.rationale} onChange={(event) => setDraft({ ...draft, rationale: event.target.value })} /></label>
        <div className="flex gap-2 md:col-span-2"><button type="submit" className={primary} disabled={saving}>{saving ? 'Saving…' : 'Save decision'}</button><button type="button" className={secondary} disabled={saving} onClick={() => { setDraft(null); setSaveError(''); }}>Cancel</button></div>
      </form>}
      <input aria-label="Search decisions" className={`${field} mt-0 sm:max-w-md`} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search decisions, rationale, or people" />
      {loading ? <TableSkeleton /> : loadError && !decisions.length ? null : shown.length ? <>
        <p className="text-xs text-slate-400">{shown.length} {shown.length === 1 ? 'decision' : 'decisions'}</p>
        <ol className="space-y-3">{shown.map((item) => <li key={item.id} className="rounded-lg bg-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 className="min-w-0 break-words text-sm font-semibold text-slate-900">{item.decision}</h2>
            <time className="text-xs text-slate-500" dateTime={item.decision_date}>{new Date(`${item.decision_date}T12:00:00`).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}</time>
          </div>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-700">{item.rationale}</p>
          <p className="mt-3 text-xs text-slate-500">Decided by {item.decided_by}</p>
        </li>)}</ol>
      </> : <section className="rounded-lg bg-white p-4"><h2 className="text-sm font-semibold text-slate-900">{decisions.length ? 'No matching decisions' : 'No decisions logged'}</h2><p className="mt-1 text-sm text-slate-600">{decisions.length ? 'Try another search.' : 'Log a decision to preserve the team’s rationale.'}</p></section>}
    </div>
  </main>;
}
