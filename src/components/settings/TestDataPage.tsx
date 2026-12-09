import React, { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { userFacingError } from '../../lib/userFacingError';

type TestRow = { id: string | null; title: string; created_at: string | null };

export function TestDataPage() {
  const [sources, setSources] = useState<string[]>([]);
  const [source, setSource] = useState('program_tasks');
  const [rows, setRows] = useState<TestRow[]>([]);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sourceError, setSourceError] = useState('');
  const [sourceAttempt, setSourceAttempt] = useState(0);
  const version = useRef(0);
  useEffect(() => {
    let active = true;
    const loadSources = async () => {
      try {
        const { data, error: loadError } = await supabase.from('flown_test_sources').select('table_name').order('table_name');
        if (!active) return;
        if (loadError) setSourceError(`Test-data sources could not be loaded. ${userFacingError(loadError)}`);
        else setSources((data || []).map((item) => String(item.table_name)));
      } catch (failure) {
        if (active) setSourceError(`Test-data sources could not be loaded. ${userFacingError(failure)}`);
      }
    };
    void loadSources();
    return () => { active = false; };
  }, [sourceAttempt]);
  const load = useCallback(async () => {
    const request = ++version.current;
    setLoading(true); setError(''); setRows([]);
    try {
      const { data, error: loadError } = await supabase.rpc('flown_test_data', { p_table: source, p_offset: offset });
      if (request !== version.current) return;
      if (loadError) setError(userFacingError(loadError));
      else if (!Array.isArray(data) || !data.every((item) => item && typeof item.title === 'string' && (item.id === null || typeof item.id === 'string'))) setError('The test-data service returned an invalid response.');
      else setRows(data);
    } catch (failure) {
      if (request === version.current) setError(userFacingError(failure));
    } finally {
      if (request === version.current) setLoading(false);
    }
  }, [source, offset]);
  useEffect(() => { void load(); return () => { version.current++; }; }, [load]);
  return <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
    <h2 className="text-lg font-semibold text-slate-900">Test data</h2>
    <p className="text-sm text-slate-600">Test records and their linked activity are hidden from normal database lists. Inspect them here without deleting or changing records.</p>
    <label className="block text-sm text-slate-700">Record source<select value={source} disabled={!sources.length} onChange={(event) => { setSource(event.target.value); setOffset(0); }} className="mt-1 min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3">{sources.length ? sources.map((name) => <option key={name} value={name}>{name.replace(/_/g, ' ')}</option>) : <option value="program_tasks">Program tasks</option>}</select></label>
    {(error || sourceError) && <p role="alert" className="text-sm text-rose-700">{error || sourceError}</p>}
    {loading ? <p role="status" className="text-sm text-slate-600">Loading test records…</p> : !error && (rows.length ? <ul className="divide-y divide-slate-100">{rows.map((row, index) => <li key={row.id ?? index} className="py-3"><p className="text-sm font-medium text-slate-900">{row.title}</p><p className="break-all text-xs text-slate-600">{row.id ?? 'Linked record'}{row.created_at ? ` · ${new Date(row.created_at).toLocaleDateString()}` : ''}</p></li>)}</ul> : <p className="text-sm text-slate-600">No test records in this source.</p>)}
    <div className="flex gap-3"><button type="button" disabled={loading || offset === 0} onClick={() => setOffset((value) => Math.max(0, value - 50))} className="min-h-11 text-sm text-slate-700 disabled:opacity-40">Previous</button><button type="button" disabled={loading || rows.length < 50} onClick={() => setOffset((value) => value + 50)} className="min-h-11 text-sm text-slate-700 disabled:opacity-40">Next</button>{(error || sourceError) && <button type="button" onClick={() => { if (sourceError) { setSourceError(''); setSourceAttempt((value) => value + 1); } void load(); }} className="min-h-11 text-sm text-brand-700">Retry</button>}</div>
  </section>;
}
