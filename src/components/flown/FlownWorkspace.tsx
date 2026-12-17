import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Plus, Search, Trash2, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { userFacingError } from '../../lib/userFacingError';
import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import { FIELD_DEFAULTS, FLOWN_AREAS, FLOWN_MODULES, allStatuses, flownModuleByKey, statusesFor, type FlownModule } from './registry';
import { useModuleVisibility } from '../../lib/useModuleVisibility';
import { consumeNewParam } from '../../lib/navigate';
import { LibraryTools } from './LibraryTools';

type RecordRow = {
  id: string;
  module_key: string;
  record_type: string;
  title: string;
  status: string;
  owner_id: string | null;
  due_at: string | null;
  fields: Record<string, unknown>;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
};
type TimelineEvent = {
  id: string;
  record_id: string;
  kind: string;
  summary: string;
  details: Record<string, unknown>;
  actor_id: string;
  created_at: string;
};
type RecordLink = { id: string; source_id: string; target_id: string; relationship: string; created_at: string };
type DialogState = { module: FlownModule; record?: RecordRow; initialType?: string } | null;
type LinkedRecord = Pick<RecordRow, 'id' | 'module_key' | 'title'>;
type ProfileOption = { id: string; name: string | null; email: string | null };

const fieldClass = 'min-h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-base md:text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500';
const buttonClass = 'inline-flex min-h-9 items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50';
const primaryClass = 'inline-flex min-h-9 items-center justify-center gap-2 rounded-full bg-brand-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
const labelClass = 'mb-1.5 block text-sm text-slate-600';
const dateLabel = (value: string | null) => value ? new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'No due date';
const eventTime = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

// Record rules in the database raise P0001 with a plain sentence meant for people; show those as written.
export const recordErrorMessage = (error: unknown, fallback: string) => {
  if (error && typeof error === 'object' && 'code' in error && (error as { code?: string }).code === 'P0001' && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return userFacingError(error) || fallback;
};

function navigate(path: string) {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export const FlownWorkspace: React.FC<{ moduleKey?: string | null }> = ({ moduleKey = null }) => {
  const [records, setRecords] = useState<RecordRow[]>([]);
  const [profiles, setProfiles] = useState<ProfileOption[]>([]);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [links, setLinks] = useState<RecordLink[]>([]);
  const [linkedRecords, setLinkedRecords] = useState<LinkedRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(() => new URLSearchParams(window.location.search).get('record'));
  const [dialog, setDialog] = useState<DialogState>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [linkSearch, setLinkSearch] = useState('');
  const [linkMatches, setLinkMatches] = useState<LinkedRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [comment, setComment] = useState('');
  const module = flownModuleByKey(moduleKey);
  const { isVisible } = useModuleVisibility();
  const hasSharedIssues = !!module?.records.some((record) => record.key === 'issue');
  const selected = records.find((record) => record.id === selectedId) ?? null;

  const load = useCallback(async () => {
    try {
      const { data: people, error: peopleError } = await supabase.from('profiles').select('id,name,email').order('name').limit(1000);
      if (peopleError) throw peopleError;
      setProfiles((people || []) as ProfileOption[]);
      if (!module) {
        setRecords([]);
        setTimeline([]);
        setLinks([]);
        setLinkedRecords([]);
        setError('');
        return;
      }
      const rows: RecordRow[] = [];
      for (let offset = 0; ; offset += 500) {
        let query = supabase.from('flown_records').select('*').is('deleted_at', null).eq('is_test', false);
        // Issues are one shared record type: support and engineering both see every issue.
        query = hasSharedIssues ? query.or(`module_key.eq.${module.key},record_type.eq.issue`) : query.eq('module_key', module.key);
        const { data, error: queryError } = await query.order('id').range(offset, offset + 499);
        if (queryError) throw queryError;
        rows.push(...(data || []) as RecordRow[]);
        if (!data || data.length < 500) break;
      }
      setRecords(rows);
      setError('');
    } catch (loadError) {
      setError(recordErrorMessage(loadError, 'Records could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [module, hasSharedIssues]);

  useLiveRefresh(load, ['flown_records', 'flown_record_events', 'flown_record_links']);

  const loadRecordHistory = useCallback(async (id: string) => {
    const [events, recordLinks] = await Promise.all([
      supabase.from('flown_record_events').select('*').eq('record_id', id).order('created_at', { ascending: false }).limit(100),
      supabase.from('flown_record_links').select('*').or(`source_id.eq.${id},target_id.eq.${id}`).order('created_at', { ascending: false }),
    ]);
    if (events.error) throw events.error;
    if (recordLinks.error) throw recordLinks.error;
    const rows = (recordLinks.data || []) as RecordLink[];
    const linkedIds = [...new Set(rows.map((link) => link.source_id === id ? link.target_id : link.source_id))];
    const related = linkedIds.length ? await supabase.from('flown_records').select('id,module_key,title').in('id', linkedIds) : { data: [], error: null };
    if (related.error) throw related.error;
    setTimeline((events.data || []) as TimelineEvent[]);
    setLinks(rows);
    setLinkedRecords((related.data || []) as LinkedRecord[]);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setSelectedId(new URLSearchParams(window.location.search).get('record'));
      setDialog(null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!module) return;
    const page = new RegExp(`^/engineering/flown/${module.key}/?$`);
    const openRequested = () => {
      const requested = consumeNewParam(page);
      if (requested) setDialog({ module, initialType: module.records.find(({ key }) => key === requested)?.key });
    };
    openRequested();
    window.addEventListener('popstate', openRequested);
    return () => window.removeEventListener('popstate', openRequested);
  }, [module]);

  useEffect(() => {
    if (!selectedId) {
      setTimeline([]);
      setLinks([]);
      setLinkedRecords([]);
      return;
    }
    let active = true;
    void loadRecordHistory(selectedId).catch((loadError: unknown) => {
      if (active) setError(recordErrorMessage(loadError, 'Record history could not be loaded.'));
    });
    return () => { active = false; };
  }, [loadRecordHistory, selectedId]);

  useEffect(() => {
    const term = linkSearch.trim();
    if (term.length < 2) { setLinkMatches([]); return; }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const { data, error: searchError } = await supabase.from('flown_records')
        .select('id,module_key,title').is('deleted_at', null).ilike('title', `%${term.replace(/[\\%_]/g, (char) => `\\${char}`)}%`)
        .neq('id', selectedId || '').limit(8);
      if (cancelled) return;
      if (searchError) { setError(recordErrorMessage(searchError, 'Records could not be searched.')); return; }
      setLinkMatches((data || []) as LinkedRecord[]);
    }, 200);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [linkSearch, selectedId]);

  const visibleRecords = useMemo(() => records.filter((record) =>
    (!statusFilter || record.status === statusFilter)
    && `${record.title} ${record.record_type} ${record.status} ${record.due_at || ''} ${JSON.stringify(record.fields)}`.toLowerCase().includes(search.toLowerCase())
  ), [records, search, statusFilter]);
  const recordType = (key: string) => module?.records.find((item) => item.key === key) ?? module?.records[0] ?? null;
  const profileName = (id: string | null) => {
    const profile = profiles.find((item) => item.id === id);
    return profile?.name || profile?.email || (id ? 'Former or unavailable member' : 'Unassigned');
  };

  const openRecord = (recordId: string | null) => {
    const url = new URL(window.location.href);
    if (recordId) url.searchParams.set('record', recordId);
    else url.searchParams.delete('record');
    navigate(`${url.pathname}${url.search}`);
  };

  async function saveRecord(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog) return;
    const form = new FormData(event.currentTarget);
    const type = String(form.get('record_type'));
    const typeConfig = recordType(type);
    if (!typeConfig) return;
    const fields = Object.fromEntries(typeConfig.fields.map((field) => [field.key, String(form.get(field.key) ?? '').trim()]).filter(([, value]) => value !== ''));
    const payload = {
      module_key: dialog.module.key,
      record_type: type,
      title: String(form.get('title')).trim(),
      status: String(form.get('status')),
      owner_id: String(form.get('owner_id') || '') || null,
      due_at: String(form.get('due_at') || '') || null,
      fields,
    };
    setSaving(true); setError(''); setNotice('');
    try {
      if (dialog.record) {
        const { module_key: _moduleKey, record_type: _recordType, ...changes } = payload;
        const { error: saveError } = await supabase.from('flown_records').update(changes).eq('id', dialog.record.id);
        if (saveError) throw saveError;
        await load();
        setDialog(null);
        setNotice('Record updated.');
      } else {
        const { data, error: saveError } = await supabase.from('flown_records').insert(payload).select('id').single();
        if (saveError) throw saveError;
        if (!data) throw new Error('The record was not returned after saving.');
        await load();
        setDialog(null);
        if (moduleKey === dialog.module.key) openRecord(data.id);
        else navigate(`/engineering/flown/${dialog.module.key}?record=${encodeURIComponent(data.id)}`);
        setNotice('Record created.');
      }
    } catch (saveError) {
      setError(recordErrorMessage(saveError, 'The record could not be saved.'));
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(status: string) {
    if (!selected) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const { error: updateError } = await supabase.from('flown_records').update({ status }).eq('id', selected.id);
      if (updateError) throw updateError;
      await load();
      await loadRecordHistory(selected.id);
      if (selected.module_key === 'requests' && status === 'approved') {
        const { data: converted } = await supabase.from('flown_record_links').select('target_id').eq('source_id', selected.id).eq('relationship', 'created from request').limit(1);
        const targetId = converted?.[0]?.target_id;
        setNotice(targetId ? 'Approved. The linked record it created is in Linked records.' : 'Status updated.');
      } else setNotice('Status updated.');
    } catch (updateError) {
      setError(recordErrorMessage(updateError, 'Status could not be updated.'));
    } finally { setSaving(false); }
  }

  async function moveToTrash() {
    if (!selected || !window.confirm(`Move “${selected.title}” to trash? It can be restored for 30 days from Library › Search, history, trash and export.`)) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const { error: trashError } = await supabase.from('flown_records').update({ deleted_at: new Date().toISOString() }).eq('id', selected.id);
      if (trashError) throw trashError;
      openRecord(null);
      await load();
      setNotice('Moved to trash. Restore it within 30 days from the trash.');
    } catch (trashError) {
      setError(recordErrorMessage(trashError, 'The record could not be moved to trash.'));
    } finally { setSaving(false); }
  }

  async function addComment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !comment.trim()) return;
    setSaving(true); setError('');
    try {
      const { error: insertError } = await supabase.from('flown_record_events').insert({
        record_id: selected.id, kind: 'comment', summary: comment.trim(), details: {},
      });
      if (insertError) throw insertError;
      setComment('');
      await loadRecordHistory(selected.id);
    } catch (insertError) {
      setError(recordErrorMessage(insertError, 'Comment could not be added.'));
    } finally { setSaving(false); }
  }

  async function addLink(target: LinkedRecord) {
    if (!selected) return;
    setSaving(true); setError('');
    try {
      const { error: insertError } = await supabase.from('flown_record_links').insert({
        source_id: selected.id, target_id: target.id, relationship: 'related',
      });
      if (insertError) throw insertError;
      setLinkSearch(''); setLinkMatches([]);
      await loadRecordHistory(selected.id);
    } catch (insertError) {
      setError(recordErrorMessage(insertError, 'Record could not be linked.'));
    } finally { setSaving(false); }
  }

  async function removeLink(link: RecordLink) {
    setSaving(true); setError('');
    try {
      const { error: removeError } = await supabase.from('flown_record_links').delete().eq('id', link.id);
      if (removeError) throw removeError;
      if (selected) await loadRecordHistory(selected.id);
    } catch (removeError) {
      setError(recordErrorMessage(removeError, 'The link could not be removed.'));
    } finally { setSaving(false); }
  }

  return (
    <main className="h-full min-w-0 flex-1 overflow-y-auto bg-slate-50 text-slate-900">
      <div className="mx-auto w-full max-w-[1240px] space-y-5 px-4 py-5 sm:px-6 lg:px-8">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            {module && <button type="button" onClick={() => navigate('/engineering/flown')} className="mb-2 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900"><ArrowLeft size={15} /> All modules</button>}
            <h1 className="text-xl font-semibold">{selected?.title ?? module?.title ?? 'Flown operations'}</h1>
            <p className="mt-1 text-sm text-slate-600">{selected ? `${module?.title} · ${typeLabel(selected.record_type)}` : module?.description ?? 'One workspace for Flown’s people, money, work and hardware.'}</p>
          </div>
          {module && <button type="button" className={primaryClass} onClick={() => setDialog({ module, record: selected ?? undefined })}><Plus size={15} />{selected ? 'Edit record' : 'Quick add'}</button>}
        </header>

        {error && <div role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error} <button type="button" className="ml-2 underline" onClick={() => void load()}>Retry</button></div>}
        {notice && <p role="status" className="text-sm text-slate-600">{notice}</p>}

        {!module && <ModuleIndex onOpen={(key) => navigate(key === 'parts-inventory' ? '/engineering/inventory' : `/engineering/flown/${key}`)} onQuickAdd={(selectedModule) => {
          if (selectedModule.key === 'parts-inventory') navigate('/engineering/inventory');
          else setDialog({ module: selectedModule });
        }} />}

        {module && !isVisible(module.key) && <EmptyState>{module.title} is switched off for your account. An admin can turn it on in Admin › People.</EmptyState>}

        {module?.key === 'search-history' && !selected && isVisible(module.key) && <LibraryTools onOpen={(record) => navigate(`/engineering/flown/${record.module_key}?record=${record.id}`)} />}

        {module && isVisible(module.key) && !selected && (
          <>
            <section className="grid gap-3 sm:grid-cols-3">
              <Metric label="Records" value={records.length} />
              <Metric label="Open" value={records.filter((record) => !CLOSED_STATUSES.includes(record.status)).length} />
              <Metric label="Upcoming due dates" value={records.filter((record) => record.due_at && new Date(`${record.due_at}T00:00:00`) >= new Date()).length} />
            </section>
            <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-1 flex-wrap gap-2">
                  <label className="relative min-w-[220px] flex-1 sm:max-w-sm"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" /><input className={`${fieldClass} pl-9`} aria-label={`Search ${module.title}`} placeholder={`Search ${module.title.toLowerCase()}…`} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
                  <select className={`${fieldClass} w-auto min-w-36`} aria-label="Filter by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">All statuses</option>{allStatuses(module).map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}</select>
                </div>
                <button type="button" className={buttonClass} onClick={() => setDialog({ module })}><Plus size={15} />Add {module.records[0]?.label.toLowerCase() || 'record'}</button>
              </div>
              {loading ? <p role="status" className="py-6 text-sm text-slate-600">Loading records…</p>
                : visibleRecords.length === 0 ? <EmptyState>{records.length ? 'No records match this view.' : `No ${module.title.toLowerCase()} yet. Add the first record.`}</EmptyState>
                  : <div className="overflow-x-auto"><table className="w-full min-w-[640px] border-collapse text-left">
                    <thead><tr className="text-xs text-slate-500"><th className="pb-2 pr-4 font-normal">Record</th><th className="pb-2 pr-4 font-normal">Type</th><th className="pb-2 pr-4 font-normal">Status</th><th className="pb-2 pr-4 text-right font-normal">Due</th><th className="pb-2 text-right font-normal">Updated</th></tr></thead>
                    <tbody className="divide-y divide-slate-100">{visibleRecords.map((record) => <tr key={record.id} className="hover:bg-slate-50">
                      <td className="py-3 pr-4"><button type="button" onClick={() => openRecord(record.id)} className="text-left focus-visible:underline"><span className="block text-sm font-medium">{record.title}</span><span className="mt-1 block text-xs text-slate-500">{fieldSummary(record.fields)}</span></button></td>
                      <td className="py-3 pr-4 text-sm text-slate-600">{typeLabel(record.record_type)}</td><td className="py-3 pr-4 text-sm">{titleCase(record.status)}</td><td className="py-3 pr-4 text-right text-sm tabular-nums">{dateLabel(record.due_at)}</td><td className="py-3 text-right text-sm tabular-nums text-slate-600">{dateLabel(record.updated_at)}</td>
                    </tr>)}</tbody>
                  </table></div>}
            </section>
            <section className="grid gap-5 lg:grid-cols-2">
              <InfoList title="Workflow" items={module.records.map((record) => `${record.label}: ${statusesFor(module, record.key).map(titleCase).join(' → ')}`)} />
              <InfoList title="Planned automation and AI" items={module.automations} />
              <InfoList title="Screens in the Flown specification" items={module.screens} />
              <InfoList title="Connections" items={module.connections.map((item) => `${item} · connect when configured`)} />
            </section>
          </>
        )}

        {module && isVisible(module.key) && selected && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.65fr)]">
            <div className="space-y-5">
              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-base font-medium">Record details</h2><p className="mt-1 text-sm text-slate-500">{typeLabel(selected.record_type)} · Created {dateLabel(selected.created_at)}</p></div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select aria-label="Record status" className={`${fieldClass} w-auto min-w-36`} value={selected.status} disabled={saving} onChange={(event) => void updateStatus(event.target.value)}>{withCurrent(statusesFor(module, selected.record_type), selected.status).map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}</select>
                    <button type="button" className={buttonClass} disabled={saving} onClick={() => void moveToTrash()}><Trash2 size={14} />Move to trash</button>
                  </div>
                </div>
                <dl className="mt-5 grid gap-x-6 gap-y-4 sm:grid-cols-2">
                  <Field label="Owner" value={profileName(selected.owner_id)} />
                  <Field label="Due date" value={dateLabel(selected.due_at)} />
                  {Object.entries(selected.fields).map(([key, value]) => <Field key={key} label={fieldTitle(module, selected.record_type, key)} value={displayValue(value)} href={fieldKind(module, selected.record_type, key) === 'url' ? String(value) : undefined} />)}
                </dl>
              </section>
              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                <h2 className="mb-3 text-base font-medium">Timeline</h2>
                <form className="mb-4 flex gap-2" onSubmit={(event) => void addComment(event)}><input className={fieldClass} aria-label="Add a note" placeholder="Add a note…" maxLength={8000} value={comment} onChange={(event) => setComment(event.target.value)} /><button type="submit" className={buttonClass} disabled={saving || !comment.trim()}>Add note</button></form>
                {timeline.length === 0 ? <EmptyState>No activity has been recorded.</EmptyState> : <ol className="divide-y divide-slate-100">{[...timeline].reverse().map((event) => <li key={event.id} className="py-3 first:pt-0"><p className="text-sm">{event.summary}</p><p className="mt-1 text-xs text-slate-500">{profileName(event.actor_id)} · {eventTime(event.created_at)}</p></li>)}</ol>}
              </section>
            </div>
            <aside className="space-y-5">
              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                <h2 className="mb-3 text-base font-medium">Linked records</h2>
                <label className="relative block"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" /><input className={`${fieldClass} pl-9`} value={linkSearch} onChange={(event) => setLinkSearch(event.target.value)} placeholder="Find a record to link…" aria-label="Find a record to link" /></label>
                {linkMatches.length > 0 && <ul className="mt-2 divide-y divide-slate-100 rounded-lg bg-slate-100">{linkMatches.map((record) => <li key={record.id}><button type="button" disabled={saving} onClick={() => void addLink(record)} className="w-full px-3 py-2 text-left text-sm hover:bg-slate-100"><span>{record.title}</span><span className="ml-2 text-xs text-slate-500">{flownModuleByKey(record.module_key)?.title ?? record.module_key}</span></button></li>)}</ul>}
                <ul className="mt-3 divide-y divide-slate-100">{links.map((link) => {
                  const targetId = link.source_id === selected.id ? link.target_id : link.source_id;
                  const linked = linkedRecords.find((record) => record.id === targetId);
                  return <li key={link.id} className="flex items-center justify-between gap-2 py-2"><button type="button" onClick={() => linked && navigate(`/engineering/flown/${linked.module_key}?record=${linked.id}`)} className="min-w-0 text-left"><span className="block truncate text-sm">{linked?.title ?? 'Linked record unavailable'}</span><span className="text-xs text-slate-500">{flownModuleByKey(linked?.module_key)?.title ?? 'Shared record'}</span></button><button type="button" className="p-2 text-slate-500 hover:text-slate-900" aria-label="Remove record link" disabled={saving} onClick={() => void removeLink(link)}><X size={15} /></button></li>;
                })}</ul>
                {links.length === 0 && <p className="mt-3 text-sm text-slate-500">No linked records.</p>}
              </section>
              <InfoList title="Workflow" items={statusesFor(module, selected.record_type).map(titleCase)} />
            </aside>
          </div>
        )}
      </div>
      {dialog && <RecordDialog state={dialog} profiles={profiles} saving={saving} onClose={() => setDialog(null)} onSubmit={(event) => void saveRecord(event)} />}
    </main>
  );
};

function ModuleIndex({ onOpen, onQuickAdd }: { onOpen: (key: string) => void; onQuickAdd: (module: FlownModule) => void }) {
  const [query, setQuery] = useState('');
  const matching = FLOWN_MODULES.filter((module) => `${module.title} ${module.description} ${module.area} ${module.records.map((record) => record.label).join(' ')}`.toLowerCase().includes(query.toLowerCase()));
  return <div className="space-y-5">
    <label className="relative block max-w-xl"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" /><input className={`${fieldClass} pl-9`} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search all Flown modules…" aria-label="Search all Flown modules" /></label>
    {FLOWN_AREAS.map((area) => {
      const modules = matching.filter((module) => module.area === area);
      if (modules.length === 0) return null;
      return <section key={area} className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <h2 className="mb-3 text-base font-medium">{area}</h2>
        <ul className="divide-y divide-slate-100">{modules.map((module) => <li key={module.key} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
          <button type="button" onClick={() => onOpen(module.key)} className="min-w-0 flex-1 text-left"><span className="block text-sm font-medium">{module.title}</span><span className="mt-1 block text-sm text-slate-500">{module.description}</span><span className="mt-1 block text-xs text-slate-600">{module.records.length} record types · {module.screens.length} screens</span></button>
          <div className="flex items-center gap-2">{module.key === 'parts-inventory'
            ? <button type="button" className={buttonClass} onClick={() => onOpen(module.key)}><ArrowUpRight size={14} />Open inventory</button>
            : <button type="button" className={buttonClass} onClick={() => onQuickAdd(module)}><Plus size={14} />Quick add</button>}
            <button type="button" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900" aria-label={`Open ${module.title}`} onClick={() => onOpen(module.key)}><ArrowUpRight size={16} /></button></div>
        </li>)}</ul>
      </section>;
    })}
  </div>;
}

function RecordDialog({ state, profiles, saving, onClose, onSubmit }: {
  state: NonNullable<DialogState>; profiles: ProfileOption[]; saving: boolean; onClose: () => void; onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
}) {
  const [type, setType] = useState(state.record?.record_type ?? state.initialType ?? state.module.records[0]?.key ?? '');
  const config = state.module.records.find((record) => record.key === type) ?? state.module.records[0];
  if (!config) return null;
  return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-3" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-label={state.record ? 'Edit record' : 'Quick add record'} className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-xl bg-white p-5 shadow-lg">
      <header className="mb-4 flex items-center justify-between gap-3"><div><h2 className="text-base font-medium">{state.record ? 'Edit record' : 'Quick add'}</h2><p className="mt-1 text-sm text-slate-500">{state.module.title}</p></div><button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"><X size={17} /></button></header>
      <form className="space-y-3" onSubmit={onSubmit}>
        <label className="block"><span className={labelClass}>Record type</span><select name="record_type" className={fieldClass} value={type} onChange={(event) => setType(event.target.value)} disabled={!!state.record}>{state.module.records.map((record) => <option key={record.key} value={record.key}>{record.label}</option>)}</select></label>
        <FormField name="title" label="Title" required defaultValue={state.record?.title ?? ''} />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className={labelClass}>Status</span><select key={config.key} className={fieldClass} name="status" defaultValue={state.record?.status ?? statusesFor(state.module, config.key)[0]}>{withCurrent(statusesFor(state.module, config.key), state.record?.status).map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}</select></label>
          <FormField name="due_at" label="Due date" type="date" defaultValue={state.record?.due_at ?? ''} />
        </div>
        <label className="block"><span className={labelClass}>Owner</span><select name="owner_id" className={fieldClass} defaultValue={state.record?.owner_id ?? ''}><option value="">Unassigned</option>{profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name || profile.email || 'Unnamed member'}</option>)}</select></label>
        {config.fields.map((field) => <FormField key={field.key} name={field.key} label={field.label} kind={field.kind} options={field.options} defaultValue={state.record ? rawValue(state.record.fields[field.key]) : FIELD_DEFAULTS[field.key] ?? ''} />)}
        <div className="flex justify-end gap-2 pt-2"><button type="button" className={buttonClass} onClick={onClose}>Cancel</button><button type="submit" className={primaryClass} disabled={saving}>{saving ? 'Saving…' : state.record ? 'Save changes' : 'Create record'}</button></div>
      </form>
    </section>
  </div>;
}

function FormField({ name, label, type = 'text', kind, options, required = false, defaultValue = '' }: {
  name: string; label: string; type?: string; kind?: string; options?: string[]; required?: boolean; defaultValue?: string;
}) {
  return <label className="block"><span className={labelClass}>{label}</span>{kind === 'textarea'
    ? <textarea name={name} defaultValue={defaultValue} required={required} className={`${fieldClass} min-h-20 resize-y`} />
    : kind === 'select'
      ? <select name={name} defaultValue={defaultValue} required={required} className={fieldClass}><option value="">Select…</option>{options?.map((option) => <option key={option} value={option}>{titleCase(option)}</option>)}</select>
      : <input name={name} type={kind === 'date' ? 'date' : kind === 'number' ? 'number' : kind === 'url' ? 'url' : kind === 'email' ? 'email' : type} defaultValue={defaultValue} required={required} className={fieldClass} />}</label>;
}

function Metric({ label, value }: { label: string; value: number }) {
  return <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-sm text-slate-500">{label}</p><p className="mt-2 text-2xl font-medium tabular-nums">{value.toLocaleString()}</p></div>;
}
function Field({ label, value, href }: { label: string; value: string; href?: string }) {
  return <div><dt className="text-xs text-slate-500">{label}</dt><dd className="mt-1 break-words text-sm">{href && /^https?:\/\//i.test(href) ? <a href={href} target="_blank" rel="noreferrer" className="underline">{value}</a> : value}</dd></div>;
}
function InfoList({ title, items }: { title: string; items: string[] }) {
  return <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5"><h2 className="mb-3 text-base font-medium">{title}</h2><ul className="space-y-2">{items.map((item, index) => <li key={`${title}-${index}`} className="text-sm text-slate-600">{item}</li>)}</ul></section>;
}
function EmptyState({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg bg-slate-100 px-4 py-5 text-sm text-slate-600">{children}</p>;
}
const CLOSED_STATUSES = ['done', 'closed', 'archived', 'declined', 'cancelled', 'canceled', 'retired', 'ended', 'logged', 'verified', 'dismissed', 'closed out', 'superseded', 'rejected', 'paid', 'reconciled'];
const withCurrent = (statuses: string[], current?: string | null) => current && !statuses.includes(current) ? [...statuses, current] : statuses;
const rawValue = (value: unknown) => value === null || value === undefined ? '' : Array.isArray(value) ? value.join(', ') : String(value);
function fieldSummary(fields: Record<string, unknown>) {
  const values = Object.values(fields).filter((value) => typeof value === 'string' && value.trim()).slice(0, 2);
  return values.length ? values.join(' · ') : 'No additional details';
}
function fieldTitle(module: FlownModule, type: string, key: string) {
  return module.records.find((record) => record.key === type)?.fields.find((field) => field.key === key)?.label ?? titleCase(key.replace(/_/g, ' '));
}
function fieldKind(module: FlownModule, type: string, key: string) {
  return module.records.find((record) => record.key === type)?.fields.find((field) => field.key === key)?.kind;
}
function typeLabel(key: string) {
  return key.split('-').map(titleCase).join(' ');
}
function titleCase(value: string) {
  return value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}
function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'Unknown';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}
