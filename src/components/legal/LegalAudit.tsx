import { useCallback, useEffect, useState } from 'react';
import { Download, ShieldCheck } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { userFacingError } from '../../lib/userFacingError';
import { useLegal } from './legalStore';
import { formatDateTime, humanize, recordHref } from './legalModel';
import { A, Button, Empty, FilterSelect, PageHeader, Panel, SearchBox, actionLabel, describeChanges, type AuditEvent } from './LegalUI';

const PAGE = 50;
const ACTIONS = ['create', 'update', 'status_change', 'approval', 'upload', 'signature', 'permission_change', 'compliance_review', 'delete', 'access'];
const RECORD_TYPES = ['entity', 'governance', 'board_member', 'contract', 'contract_file', 'signature', 'contract_party', 'contract_review', 'contract_amendment', 'template',
  'compliance', 'compliance_review', 'policy', 'risk', 'claim', 'matter', 'hold', 'hold_item', 'ip', 'ip_contributor', 'person', 'person_requirement',
  'document', 'document_version', 'document_grant', 'link', 'deadline', 'task'];

type Filters = { action: string; type: string; actor: string; from: string; to: string; text: string };

export function AuditPage() {
  const { users, data } = useLegal();
  const [filters, setFilters] = useState<Filters>({ action: '', type: '', actor: '', from: '', to: '', text: '' });
  const [page, setPage] = useState(0);
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [verify, setVerify] = useState<{ state: 'idle' | 'running' | 'ok' | 'broken' | 'error'; detail?: string }>({ state: 'idle' });
  const [exporting, setExporting] = useState(false);
  const set = (key: keyof Filters) => (value: string) => { setFilters((current) => ({ ...current, [key]: value })); setPage(0); };

  const build = useCallback((columns = '*', count = false) => {
    let query = supabase.from('legal_audit_events').select(columns, count ? { count: 'exact' } : undefined).order('id', { ascending: false });
    if (filters.action) query = query.eq('action', filters.action);
    if (filters.type) query = query.eq('record_type', filters.type);
    if (filters.actor) query = query.eq('actor_id', filters.actor);
    if (filters.from) query = query.gte('occurred_at', new Date(`${filters.from}T00:00:00`).toISOString());
    if (filters.to) query = query.lt('occurred_at', new Date(new Date(`${filters.to}T00:00:00`).getTime() + 86_400_000).toISOString());
    if (filters.text.trim()) query = query.ilike('record_label', `%${filters.text.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
    return query;
  }, [filters]);

  useEffect(() => {
    let live = true;
    setEvents(null); setError('');
    const timer = window.setTimeout(async () => {
      const { data: rows, error: failure, count } = await build('*', true).range(page * PAGE, page * PAGE + PAGE - 1);
      if (!live) return;
      if (failure) { setError(userFacingError(failure, 'The audit log could not be loaded.')); setEvents([]); return; }
      setEvents((rows ?? []) as unknown as AuditEvent[]); setTotal(count ?? null);
    }, filters.text ? 250 : 0);
    return () => { live = false; window.clearTimeout(timer); };
  }, [build, page, filters.text]);

  const runVerify = async () => {
    setVerify({ state: 'running' });
    const { data: result, error: failure } = await supabase.rpc('legal_verify_audit_chain');
    if (failure) { setVerify({ state: 'error', detail: userFacingError(failure, 'The check could not run.') }); return; }
    const row = (Array.isArray(result) ? result[0] : result) as { checked: number; first_broken_id: number | null } | undefined;
    if (!row) { setVerify({ state: 'error', detail: 'The check returned no result.' }); return; }
    setVerify(row.first_broken_id == null
      ? { state: 'ok', detail: `${Number(row.checked).toLocaleString()} events checked. Every entry matches the one before it, so none has been altered or removed.` }
      : { state: 'broken', detail: `The chain breaks at event ${row.first_broken_id} after ${Number(row.checked).toLocaleString()} checked. Tell an administrator; the log may have been altered outside the app.` });
  };

  const exportCsv = async () => {
    setExporting(true);
    const all: AuditEvent[] = [];
    for (let offset = 0; offset < 20_000; offset += 1000) {
      const { data: rows, error: failure } = await build('id,occurred_at,actor_name,action,record_type,record_id,record_label,changes,hash').range(offset, offset + 999);
      if (failure) { setError(userFacingError(failure, 'The export failed.')); setExporting(false); return; }
      all.push(...((rows ?? []) as unknown as AuditEvent[]));
      if (!rows || rows.length < 1000) break;
    }
    const cell = (value: unknown) => { const text = value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value); return /[",\n\r]/.test(text) || /^[=+\-@]/.test(text) ? `"${(/^[=+\-@]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"` : text; };
    const lines = [['id', 'occurred_at', 'actor', 'action', 'record_type', 'record_id', 'record', 'changes', 'hash'].join(','),
      ...all.map((event) => [event.id, event.occurred_at, event.actor_name, event.action, event.record_type, event.record_id, event.record_label, event.changes, (event as AuditEvent & { hash?: string }).hash].map(cell).join(','))];
    const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url; link.download = `flown-legal-audit-${new Date().toISOString().slice(0, 10)}.csv`; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExporting(false);
  };

  const pages = total == null ? null : Math.max(1, Math.ceil(total / PAGE));
  return <>
    <PageHeader title="Activity & Audit Log" description="Every change, approval, signature, permission change and access to restricted records. Entries cannot be edited or deleted."
      actions={<><Button icon={<ShieldCheck />} disabled={verify.state === 'running'} onClick={() => void runVerify()}>{verify.state === 'running' ? 'Checking…' : 'Verify integrity'}</Button>
        <Button icon={<Download />} disabled={exporting} onClick={() => void exportCsv()}>{exporting ? 'Exporting…' : 'Export CSV'}</Button></>} />
    {verify.state !== 'idle' && verify.state !== 'running' && <p className="lg-verify" data-state={verify.state} role="status">{verify.detail}</p>}
    <div className="lg-toolbar lg-wrap">
      <SearchBox value={filters.text} onChange={set('text')} placeholder="Search by record name" />
      <FilterSelect label="Action" value={filters.action} onChange={set('action')} options={ACTIONS.map((value) => ({ value, label: actionLabel(value) }))} all="All actions" />
      <FilterSelect label="Record type" value={filters.type} onChange={set('type')} options={RECORD_TYPES.map((value) => ({ value, label: humanize(value) }))} all="All records" />
      <FilterSelect label="Person" value={filters.actor} onChange={set('actor')} options={users.map((user) => ({ value: user.id, label: user.name }))} all="Everyone" />
      <label className="lg-filter lg-date"><span>From</span><input type="date" value={filters.from} onChange={(event) => set('from')(event.target.value)} /></label>
      <label className="lg-filter lg-date"><span>to</span><input type="date" value={filters.to} onChange={(event) => set('to')(event.target.value)} /></label>
    </div>
    {error && <p className="lg-error" role="alert">{error}</p>}
    <Panel>
      <div className="lg-table-wrap"><table className="lg-table lg-audit-table"><caption className="lg-sr">Audit events</caption>
        <thead><tr><th>When</th><th>Person</th><th>Action</th><th>Record</th><th>Details</th></tr></thead>
        <tbody>{events == null ? <tr><td colSpan={5}><div className="lg-loading" role="status">Loading the audit log…</div></td></tr>
          : events.length ? events.map((event) => { const href = event.action === 'delete' ? null : recordHref(event.record_type, event.record_id, data); return <tr key={event.id}>
            <td className="lg-nowrap">{formatDateTime(event.occurred_at)}</td>
            <td>{event.actor_name || 'System'}</td>
            <td><span className="lg-audit-action" data-action={event.action}>{actionLabel(event.action)}</span></td>
            <td><div className="lg-cell-main">{href ? <A href={href}>{event.record_label || humanize(event.record_type)}</A> : <span>{event.record_label || humanize(event.record_type)}</span>}<span className="lg-muted">{humanize(event.record_type)}</span></div></td>
            <td className="lg-audit-detail">{describeChanges(event) || <span className="lg-muted">—</span>}</td>
          </tr>; })
            : <tr><td colSpan={5}><Empty title="No audit events">{Object.values(filters).some(Boolean) ? 'Nothing matches these filters.' : 'Events appear here as soon as anyone creates or changes a legal record.'}</Empty></td></tr>}</tbody>
      </table></div>
      <div className="lg-pager">
        <span className="lg-muted">{total == null ? '' : total === 0 ? '0 events' : `${(page * PAGE + 1).toLocaleString()}–${Math.min(total, page * PAGE + PAGE).toLocaleString()} of ${total.toLocaleString()}`}</span>
        <Button kind="quiet" disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</Button>
        <Button kind="quiet" disabled={pages == null || page + 1 >= pages} onClick={() => setPage(page + 1)}>Older</Button>
      </div>
    </Panel>
  </>;
}
