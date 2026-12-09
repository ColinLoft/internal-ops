import React, { useCallback, useEffect, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import { strToU8, zipSync } from 'fflate';
import { supabase } from '../../lib/supabase';
import { userFacingError } from '../../lib/userFacingError';
import { flownModuleByKey } from './registry';

type TrashedRecord = { id: string; module_key: string; record_type: string; title: string; deleted_at: string };
type BackupCheck = { id: string; checked_at: string; kind: string; ok: boolean; note: string | null; counts: Record<string, number> };
type Tab = 'trash' | 'export' | 'backup';

const PAGE = 1000;
const FILE_LIMIT_BYTES = 10 * 1024 * 1024;
const TOTAL_FILE_LIMIT_BYTES = 200 * 1024 * 1024;
const RESTORE_DAYS = 30;

const panel = 'rounded-xl border border-slate-200 bg-white p-4 sm:p-5';
const button = 'inline-flex min-h-9 items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50';
const dateTime = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const restoreUntil = (deletedAt: string) => new Date(new Date(deletedAt).getTime() + RESTORE_DAYS * 86_400_000).toLocaleDateString(undefined, { dateStyle: 'medium' });

export const toCsv = (rows: Record<string, unknown>[]) => {
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const cell = (value: unknown) => {
    if (value === null || value === undefined) return '';
    const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [columns.join(','), ...rows.map((row) => columns.map((column) => cell(row[column])).join(','))].join('\n');
};

async function fetchAll(table: string, columns = '*') {
  const rows: Record<string, unknown>[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase.from(table).select(columns).order('id').range(offset, offset + PAGE - 1);
    if (error) throw error;
    rows.push(...((data || []) as unknown as Record<string, unknown>[]));
    if (!data || data.length < PAGE) return rows;
  }
}

async function listBucket(bucket: string, prefix = ''): Promise<{ path: string; size: number }[]> {
  const out: { path: string; size: number }[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase.storage.from(bucket).list(prefix, { limit: PAGE, offset });
    if (error) throw error;
    for (const item of data || []) {
      const path = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.id === null) out.push(...await listBucket(bucket, path));
      else out.push({ path, size: Number((item.metadata as { size?: number } | null)?.size ?? 0) });
    }
    if (!data || data.length < PAGE) return out;
  }
}

export const LibraryTools: React.FC<{ onOpen: (record: TrashedRecord) => void }> = ({ onOpen }) => {
  const [tab, setTab] = useState<Tab>('trash');
  return <section className="space-y-4">
    <div role="tablist" aria-label="Library tools" className="flex flex-wrap gap-2">
      {([['trash', 'Trash'], ['export', 'Export everything'], ['backup', 'Backup status']] as [Tab, string][]).map(([key, label]) =>
        <button key={key} role="tab" type="button" aria-selected={tab === key} onClick={() => setTab(key)}
          className={`min-h-9 rounded-full px-4 text-sm ${tab === key ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'}`}>{label}</button>)}
    </div>
    {tab === 'trash' && <TrashPanel onOpen={onOpen} />}
    {tab === 'export' && <ExportPanel />}
    {tab === 'backup' && <BackupPanel />}
  </section>;
};

function TrashPanel({ onOpen }: { onOpen: (record: TrashedRecord) => void }) {
  const [rows, setRows] = useState<TrashedRecord[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(async () => {
    const { data, error: loadError } = await supabase.from('flown_records').select('id,module_key,record_type,title,deleted_at')
      .not('deleted_at', 'is', null).order('deleted_at', { ascending: false }).limit(500);
    if (loadError) { setError(userFacingError(loadError)); return; }
    setRows((data || []) as TrashedRecord[]);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const restore = async (record: TrashedRecord) => {
    setBusy(record.id); setError('');
    const { error: restoreError } = await supabase.from('flown_records').update({ deleted_at: null }).eq('id', record.id);
    setBusy('');
    if (restoreError) { setError(userFacingError(restoreError)); return; }
    await load();
    onOpen(record);
  };
  return <div className={panel}>
    <h2 className="text-base font-medium">Trash</h2>
    <p className="mt-1 text-sm text-slate-600">Nothing is deleted straight away. Records moved to trash can be restored for {RESTORE_DAYS} days, then they are purged.</p>
    {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {!rows && !error && <p role="status" className="mt-4 text-sm text-slate-500">Loading trash…</p>}
    {rows?.length === 0 && <p className="mt-4 rounded-lg bg-slate-100 px-4 py-5 text-sm text-slate-600">Trash is empty. Use “Move to trash” on a record page to hide something you no longer need.</p>}
    {!!rows?.length && <ul className="mt-4 divide-y divide-slate-100">{rows.map((record) => <li key={record.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0"><p className="truncate text-sm font-medium">{record.title}</p>
        <p className="text-xs text-slate-500">{flownModuleByKey(record.module_key)?.title ?? record.module_key} · trashed {dateTime(record.deleted_at)} · restorable until {restoreUntil(record.deleted_at)}</p></div>
      <button type="button" className={button} disabled={busy === record.id} onClick={() => void restore(record)}><RotateCcw size={14} />Restore</button>
    </li>)}</ul>}
  </div>;
}

function ExportPanel() {
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);
  const run = async () => {
    setRunning(true); setError('');
    try {
      const files: Record<string, Uint8Array> = {};
      for (const [table, columns] of [['flown_records', '*'], ['flown_record_events', '*'], ['flown_record_links', '*'], ['profiles', 'id,name,email,system_role,account_status']] as const) {
        setStatus(`Exporting ${table.replace(/_/g, ' ')}…`);
        files[`data/${table}.csv`] = strToU8(toCsv(await fetchAll(table, columns)));
      }
      setStatus('Listing stored files…');
      const { data: buckets, error: bucketError } = await supabase.storage.listBuckets();
      if (bucketError) throw bucketError;
      const manifest: Record<string, unknown>[] = [];
      let total = 0;
      for (const bucket of buckets || []) {
        for (const object of await listBucket(bucket.name)) {
          const fits = object.size <= FILE_LIMIT_BYTES && total + object.size <= TOTAL_FILE_LIMIT_BYTES;
          let included = false;
          if (fits) {
            setStatus(`Downloading ${bucket.name}/${object.path}…`);
            const { data, error: downloadError } = await supabase.storage.from(bucket.name).download(object.path);
            if (!downloadError && data) {
              files[`files/${bucket.name}/${object.path}`] = new Uint8Array(await data.arrayBuffer());
              total += object.size; included = true;
            }
          }
          manifest.push({ bucket: bucket.name, path: object.path, size_bytes: object.size, included_in_zip: included ? 'yes' : 'no (too large, over the export cap or not readable)' });
        }
      }
      files['files/manifest.csv'] = strToU8(toCsv(manifest));
      const { error: checkError } = await supabase.rpc('flown_record_backup_check', { p_kind: 'export' });
      if (checkError) throw checkError;
      const zip = zipSync(files, { level: 6 });
      const url = URL.createObjectURL(new Blob([zip], { type: 'application/zip' }));
      const link = document.createElement('a');
      link.href = url; link.download = `flown-export-${new Date().toISOString().slice(0, 10)}.zip`; link.click();
      URL.revokeObjectURL(url);
      setStatus(`Export ready: ${Object.keys(files).length} files, ${manifest.length} stored files listed.`);
    } catch (exportError) {
      setError(userFacingError(exportError)); setStatus('');
    } finally { setRunning(false); }
  };
  return <div className={panel}>
    <h2 className="text-base font-medium">Export everything</h2>
    <p className="mt-1 text-sm text-slate-600">One zip with every Flown record, its history and links, and the team list as CSV, plus stored files (each up to 10 MB, 200 MB in total) and a manifest of every file. Admins only.</p>
    <button type="button" className={`${button} mt-4`} disabled={running} onClick={() => void run()}><Download size={14} />{running ? 'Exporting…' : 'Download export'}</button>
    {status && <p role="status" className="mt-3 text-sm text-slate-600">{status}</p>}
    {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
  </div>;
}

function BackupPanel() {
  const [rows, setRows] = useState<BackupCheck[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    void supabase.from('flown_backup_checks').select('id,checked_at,kind,ok,note,counts').order('checked_at', { ascending: false }).limit(30)
      .then(({ data, error: loadError }) => { if (loadError) setError(userFacingError(loadError)); else setRows((data || []) as BackupCheck[]); });
  }, []);
  return <div className={panel}>
    <h2 className="text-base font-medium">Backup status</h2>
    <p className="mt-1 text-sm text-slate-600">Each night the app counts every record, event and link and checks that every record has a history. Together with “Export everything” this is how Flown keeps a copy. It is not an offsite backup: download an export regularly and store it somewhere safe. Admins only.</p>
    {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {!rows && !error && <p role="status" className="mt-4 text-sm text-slate-500">Loading checks…</p>}
    {rows?.length === 0 && <p className="mt-4 rounded-lg bg-slate-100 px-4 py-5 text-sm text-slate-600">No checks have run yet. The first nightly check runs at 09:30 UTC.</p>}
    {!!rows?.length && <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm">
      <thead><tr className="text-xs text-slate-500"><th className="pb-2 pr-4 font-normal">When</th><th className="pb-2 pr-4 font-normal">Kind</th><th className="pb-2 pr-4 font-normal">Result</th><th className="pb-2 text-right font-normal">Records</th></tr></thead>
      <tbody className="divide-y divide-slate-100">{rows.map((row) => <tr key={row.id}>
        <td className="py-2 pr-4 tabular-nums">{dateTime(row.checked_at)}</td><td className="py-2 pr-4">{row.kind}</td>
        <td className={`py-2 pr-4 ${row.ok ? 'text-slate-700' : 'text-rose-700'}`}>{row.ok ? 'Passed' : 'Needs attention'}{row.note ? ` · ${row.note}` : ''}</td>
        <td className="py-2 text-right tabular-nums">{row.counts?.records ?? 'Unknown'}</td>
      </tr>)}</tbody>
    </table></div>}
  </div>;
}
