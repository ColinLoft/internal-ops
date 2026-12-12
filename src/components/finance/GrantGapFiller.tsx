import React, { useState } from 'react';
import { ArrowLeft, Check, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { userFacingError } from '../../lib/userFacingError';
import { CustomSelect } from '../common/CustomSelect';
import { field } from '../work/EntityPanels';
import { FunderMark } from './FunderMark';
import { GRANT_STAGES, GRANT_TYPES, grantView, stageLabel, type Grant } from './grantShared';
import { GAP_LABELS, grantsWithGaps } from './grantGaps';

type Form = { stage: string; grant_type: string; cash: string; in_kind: string; next_action: string; next_follow_up_at: string };
const formFor = (grant: Grant): Form => {
  const awarded = grantView(grant.stage) === 'awarded';
  return {
    stage: grant.stage, grant_type: grant.grant_type,
    cash: String((awarded ? grant.amount_awarded : grant.amount_requested) ?? ''),
    in_kind: (awarded ? grant.in_kind_awarded : grant.in_kind_requested) ?? '',
    next_action: grant.next_action ?? '', next_follow_up_at: grant.next_follow_up_at?.slice(0, 10) ?? '',
  };
};

/** One grant at a time: confirm the stage and fill what Home and the pipeline need. */
export const GrantGapFiller: React.FC<{ grants: Grant[]; onSaved: (grant: Grant) => void; onClose: () => void }> = ({ grants, onSaved, onClose }) => {
  // The queue is fixed when the flow opens so saving a grant does not reshuffle it.
  const [queue] = useState(() => grantsWithGaps(grants));
  const [index, setIndex] = useState(0);
  const [form, setForm] = useState<Form | null>(() => (queue[0] ? formFor(queue[0].grant) : null));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedCount, setSavedCount] = useState(0);
  const current = queue[index];

  const go = (next: number) => { setError(''); setIndex(next); setForm(queue[next] ? formFor(queue[next].grant) : null); };

  const save = async () => {
    if (!current || !form) return;
    const cash = form.cash.trim() === '' ? null : Number(form.cash);
    if (cash != null && (!Number.isFinite(cash) || cash < 0)) { setError('Enter the cash amount as a number, or leave it blank if unknown.'); return; }
    const awarded = grantView(form.stage) === 'awarded';
    const values: Partial<Grant> = {
      stage: form.stage, grant_type: form.grant_type,
      next_action: form.next_action.trim() || null, next_follow_up_at: form.next_follow_up_at || null,
      ...(form.grant_type !== 'product' ? { [awarded ? 'amount_awarded' : 'amount_requested']: cash } : {}),
      ...(form.grant_type !== 'money' ? { [awarded ? 'in_kind_awarded' : 'in_kind_requested']: form.in_kind.trim() || null } : {}),
    };
    setSaving(true); setError('');
    const { data, error: saveError } = await supabase.from('grants').update(values).eq('id', current.grant.id).select('*').single<Grant>();
    if (saveError || !data) { setSaving(false); setError(saveError?.message || 'The grant was not saved. Try again.'); return; }
    if (form.stage !== current.grant.stage) await supabase.from('grant_events').insert({ grant_id: data.id, event_type: 'stage_change', title: `Stage changed to ${stageLabel(form.stage)}` });
    setSaving(false); setSavedCount((n) => n + 1); onSaved(data); go(index + 1);
  };

  const done = !current || !form;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label="Fill the gaps">
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900">Fill the gaps</h2>
          <button type="button" aria-label="Close" onClick={onClose}><X className="h-4 w-4" /></button>
        </div>
        {queue.length > 0 && <div className="mb-4">
          <p className="text-xs text-slate-500">{done ? `All ${queue.length} reviewed` : `Grant ${index + 1} of ${queue.length}`} · {savedCount} saved</p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={queue.length} aria-valuenow={index}><div className="h-full rounded-full bg-brand-600 transition-[width] duration-200" style={{ width: `${(index / queue.length) * 100}%` }} /></div>
        </div>}
        {done ? (
          <div className="space-y-3 py-6 text-center">
            <Check className="mx-auto h-8 w-8 text-emerald-600" />
            <p className="text-sm font-semibold text-slate-800">{queue.length ? 'That is every grant with a gap.' : 'No gaps. Every open grant has its amounts, next action and next date.'}</p>
            <p className="text-sm text-slate-600">{savedCount ? `${savedCount} ${savedCount === 1 ? 'grant' : 'grants'} updated. Home and the pipeline now use them.` : 'Skipped grants stay on this list for next time.'}</p>
            <button type="button" onClick={onClose} className="rounded-lg bg-brand-600 px-4 py-2 text-xs font-bold text-white">Done</button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <FunderMark name={current.grant.funder_name || current.grant.name} logoUrl={current.grant.logo_url} domain={current.grant.funder_domain} size={36} />
              <div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-900">{current.grant.name}</p><p className="text-xs text-slate-500">Missing: {current.gaps.map((gap) => GAP_LABELS[gap]).join(', ')}</p></div>
            </div>
            {error && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{userFacingError(error)}</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm text-slate-700">Stage<CustomSelect value={form.stage} onChange={(event) => setForm({ ...form, stage: event.target.value })} aria-label="Stage" className={field}>{GRANT_STAGES.map(([value, name]) => <option key={value} value={value}>{name}</option>)}{!GRANT_STAGES.some(([value]) => value === form.stage) && <option value={form.stage}>{stageLabel(form.stage)}</option>}</CustomSelect></label>
              <label className="block text-sm text-slate-700">What it gives<CustomSelect value={form.grant_type} onChange={(event) => setForm({ ...form, grant_type: event.target.value })} aria-label="Grant type" className={field}>{GRANT_TYPES.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</CustomSelect></label>
            </div>
            {form.grant_type !== 'product' && <label className="block text-sm text-slate-700">{grantView(form.stage) === 'awarded' ? 'Cash awarded ($)' : 'Cash requested ($)'}<input type="number" min="0" step="1" inputMode="decimal" value={form.cash} onChange={(event) => setForm({ ...form, cash: event.target.value })} placeholder="Leave blank if not known" className={field} /></label>}
            {form.grant_type !== 'money' && <label className="block text-sm text-slate-700">{grantView(form.stage) === 'awarded' ? 'In-kind received' : 'In-kind requested'}<input value={form.in_kind} onChange={(event) => setForm({ ...form, in_kind: event.target.value })} placeholder="e.g. Core One+ printer, 10 kg filament, team plan" className={field} /></label>}
            <label className="block text-sm text-slate-700">Next action<input maxLength={500} value={form.next_action} onChange={(event) => setForm({ ...form, next_action: event.target.value })} placeholder="e.g. Send thank-you and build photos" className={field} /></label>
            <label className="block text-sm text-slate-700">Next date<input type="date" value={form.next_follow_up_at} onChange={(event) => setForm({ ...form, next_follow_up_at: event.target.value })} className={field} /></label>
            <div className="flex items-center justify-between gap-2 pt-1">
              <button type="button" disabled={index === 0 || saving} onClick={() => go(index - 1)} className="inline-flex items-center gap-1 px-2 py-2 text-xs font-semibold text-slate-500 disabled:opacity-40"><ArrowLeft className="h-3.5 w-3.5" />Back</button>
              <div className="flex gap-2">
                <button type="button" disabled={saving} onClick={() => go(index + 1)} className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-600">Skip</button>
                <button type="button" disabled={saving} onClick={() => void save()} className="rounded-lg bg-brand-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-60">{saving ? 'Saving…' : 'Save and next'}</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
