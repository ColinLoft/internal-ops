import { userFacingError } from '../../lib/userFacingError';
import { CustomSelect } from "../common/CustomSelect";
import React, { useMemo, useState } from 'react';
import { Upload, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { field } from '../work/EntityPanels';
import { Grant, GRANT_STAGES } from './grantShared';
import { GRANT_IMPORT_FIELDS, parseTable, prepareGrantImport, suggestGrantImportMapping, type GrantImportMapping, type GrantImportUser } from './grantImportModel';

export const GrantImport: React.FC<{ userId: string; users: GrantImportUser[]; existing: Grant[]; onClose: () => void; onDone: () => void }> = ({ userId, users, existing, onClose, onDone }) => {
  const [table, setTable] = useState<string[][]>([]);
  const [map, setMap] = useState<GrantImportMapping>({});
  const [fallback, setFallback] = useState('not_started');
  const [type, setType] = useState('money');
  const [paste, setPaste] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [assignUnmatchedOwners, setAssignUnmatchedOwners] = useState(false);

  const load = (text: string) => {
    const rows = parseTable(text);
    if (rows.length < 2) { setError('Could not find a header row and at least one grant.'); return; }
    setError(''); setAssignUnmatchedOwners(false); setTable(rows);
    setMap(suggestGrantImportMapping(rows[0]));
  };
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (/\.xlsx?$/i.test(file.name)) { setError('In Google Sheets choose File → Download → Comma-separated values (.csv), then upload that file.'); return; }
    load(await file.text());
  };

  const items = useMemo(() => prepareGrantImport({ table, map, fallback, type, existing, users, userId }), [table, map, fallback, type, existing, users, userId]);
  const fresh = items.filter((item) => !item.dupe);
  const unmatchedOwners = [...new Set(items.map((item) => item.unmatchedOwner).filter((owner): owner is string => Boolean(owner)))];

  const submit = async () => {
    if (unmatchedOwners.length && !assignUnmatchedOwners) {
      setError('Resolve the unmatched owner names or confirm assigning them to you.');
      return;
    }
    setBusy(true); setError('');
    const { error: insertError } = await supabase.from('grants').insert(fresh.map((item) => item.row));
    setBusy(false);
    if (insertError) setError(insertError.message); else { onDone(); onClose(); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label="Import grants">
      <div className="max-h-[92vh] w-full max-w-2xl space-y-3 overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between"><h2 className="text-base font-bold text-slate-900">Import existing grants</h2><button type="button" aria-label="Close" onClick={onClose}><X className="h-4 w-4" /></button></div>
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{userFacingError(error)}</p>}
        {!table.length ? (
          <>
            <p className="text-xs text-slate-500">In Google Sheets use File → Download → CSV and upload it, or copy the cells and paste them below. The first row must be column headers; columns are matched automatically.</p>
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 p-6 text-xs font-bold text-brand-700"><Upload className="h-4 w-4" />Choose CSV file<input type="file" accept=".csv,.tsv,.txt" className="sr-only" onChange={(event) => void onFile(event.target.files?.[0])} /></label>
            <textarea rows={5} value={paste} onChange={(event) => setPaste(event.target.value)} placeholder="…or paste rows copied from your sheet" className={field} />
            <button type="button" disabled={!paste.trim()} onClick={() => load(paste)} className="rounded-lg bg-brand-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Continue</button>
          </>
        ) : (
          <>
            <p className="text-xs text-slate-500">Check the matched columns. Anything not matched is saved in each grant's notes so no data is lost.</p>
            <div className="grid gap-2 sm:grid-cols-2">{GRANT_IMPORT_FIELDS.map(([key, name]) => (
              <label key={key} className="text-xs font-semibold text-slate-500">{name}
                <CustomSelect value={map[key] ?? ''} onChange={(event) => { setAssignUnmatchedOwners(false); setMap({ ...map, [key]: event.target.value === '' ? undefined : Number(event.target.value) }); }} className={field}><option value="">— none —</option>{table[0].map((header, i) => <option key={i} value={i}>{header || `Column ${i + 1}`}</option>)}</CustomSelect>
              </label>
            ))}</div>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="text-xs font-semibold text-slate-500">Status when the sheet has none<CustomSelect value={fallback} onChange={(event) => setFallback(event.target.value)} className={field}>{GRANT_STAGES.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</CustomSelect></label>
              <label className="text-xs font-semibold text-slate-500">Grant type<CustomSelect value={type} onChange={(event) => setType(event.target.value)} className={field}><option value="money">Money</option><option value="product">Product / in-kind</option><option value="both">Money + product</option></CustomSelect></label>
            </div>
            {unmatchedOwners.length > 0 && <label className="flex items-start gap-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900"><input type="checkbox" checked={assignUnmatchedOwners} onChange={(event) => setAssignUnmatchedOwners(event.target.checked)} className="mt-0.5" /><span>Owner names not found: {unmatchedOwners.slice(0, 5).join(', ')}{unmatchedOwners.length > 5 ? ` and ${unmatchedOwners.length - 5} more` : ''}. Assign these records to you.</span></label>}
            <p className="rounded-lg bg-slate-50 p-2 text-xs text-slate-600">{fresh.length} grant{fresh.length === 1 ? '' : 's'} will be added{items.length - fresh.length ? `; ${items.length - fresh.length} already exist and will be skipped` : ''}. {fresh[0] ? `First: ${fresh[0].row.name}${fresh[0].row.funder_name ? ` (${fresh[0].row.funder_name})` : ''}` : 'Map a company or ask column to continue.'}</p>
            <div className="flex justify-end gap-2"><button type="button" onClick={() => { setTable([]); setAssignUnmatchedOwners(false); }} className="px-3 py-2 text-xs font-semibold text-slate-500">Back</button><button type="button" disabled={busy || !fresh.length || Boolean(unmatchedOwners.length && !assignUnmatchedOwners)} onClick={() => void submit()} className="rounded-lg bg-brand-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{busy ? 'Importing…' : `Import ${fresh.length}`}</button></div>
          </>
        )}
      </div>
    </div>
  );
};
