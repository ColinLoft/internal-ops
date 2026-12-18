import { lazy, Suspense, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { followWorkspaceLink, navigate } from '../../lib/navigate';
import { supabase } from '../../lib/supabase';
import { userFacingError } from '../../lib/userFacingError';
import type { User } from '../../types';
import { ArrowLeft, Boxes, ClipboardCheck, Cog, Factory, FileText, FlaskConical, FolderKanban, Gauge, Package, PenTool, Pencil, Plus, Search, ShieldAlert, Truck, Wrench, type LucideIcon } from 'lucide-react';
import { LOOKUPS, VIEWS, csv, makeHref, pretty, reference, rowTitle, text, toneOf, type Area, type Row, type Schema } from './makeModel';
import { relativeTime } from './makeActivity';
import { Empty, Pill, PersonChip, Priority, StageTrack, dateLabel, formatCount, isOverdue, useCounts } from './makeUi';
import { PrintExport } from './PrintExport';

export type Access = Partial<Record<Area, boolean>>;
export type Person = Pick<User, 'id' | 'name'> & { avatar?: string };
const pageSize = 25;
const StlPreview = lazy(() => import('./StlPreview'));

export function Link({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} onClick={event => followWorkspaceLink(event, href)}>{children}</a>;
}

export function download(name: string, value: Blob) {
  const url = URL.createObjectURL(value);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function rowQuery(schema: Schema) {
  let query = supabase.from(schema.table).select('*', { count: 'exact' });
  for (const [key, value] of Object.entries(schema.where ?? {})) query = query.eq(key, value);
  for (const [key, values] of Object.entries(schema.whereIn ?? {})) query = query.in(key, values);
  if (schema.table === 'drive_items') query = query.is('deleted_at', null);
  return query;
}

export function lookupTitle(row: Row, schema: Schema) {
  const identity = rowTitle(row, schema);
  return [reference(row, schema), identity, text(row.part_number), text(row.state)].filter(Boolean).join(' · ');
}

export function ChoiceField({ relation, label, value, disabled, required, onChange }: { relation: string; label: string; value: string; disabled?: boolean; required?: boolean; onChange: (value: string) => void }) {
  const [results, setResults] = useState<Row[]>([]);
  const [chosen, setChosen] = useState<Row>();
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const schema = LOOKUPS[relation];
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      const identity = schema.identity ?? 'name';
      let request = rowQuery(schema).order(identity).limit(30);
      if (query.trim()) request = request.ilike(identity, `%${query.trim()}%`);
      const { data, error: failure } = await request;
      if (!active) return;
      setResults((data ?? []) as Row[]);
      setError(failure ? userFacingError(failure) : '');
      setLoading(false);
    }, 170);
    return () => { active = false; clearTimeout(timer); };
  }, [schema, query]);
  useEffect(() => {
    if (!value) return;
    let active = true;
    void rowQuery(schema).eq('id', value).maybeSingle().then(({ data, error: failure }) => {
      if (!active) return;
      if (failure) setError(userFacingError(failure));
      setChosen((data ?? undefined) as Row | undefined);
    });
    return () => { active = false; };
  }, [schema, value]);
  return <fieldset className="mk-lookup">
    <legend>{label}</legend>
    {!disabled && <input aria-label={`Find ${label.toLowerCase()}`} type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Filter choices" />}
    <select aria-label={label} disabled={disabled || loading} required={required} value={value} onChange={event => onChange(event.target.value)}>
      <option value="">{loading ? 'Loading choices…' : 'Choose a record'}</option>
      {value && !results.some(row => String(row.id) === value) && <option value={value}>{chosen ? lookupTitle(chosen, schema) : 'Current selection'}</option>}
      {results.map(row => <option key={row.id} value={row.id}>{lookupTitle(row, schema)}</option>)}
    </select>
    {error && <small role="alert">{error}</small>}
  </fieldset>;
}

export function RecordEditor({ schema, row, preset, people, onClose, onSaved }: { schema: Schema; row?: Row; preset?: Record<string, string>; people: Person[]; onClose: () => void; onSaved: (row: Row) => void }) {
  const [relations, setRelations] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values: Record<string, string | boolean | number | null> = { ...schema.where, ...preset };
    for (const field of schema.fields) {
      if (preset?.[field.key] || (row && field.key === 'bom_revision_id' && schema.table === 'make_jobs')) continue;
      if (field.relation) values[field.key] = relations[field.key] ?? (text(row?.[field.key]) || null);
      else if (field.type === 'checkbox') values[field.key] = form.has(field.key);
      else {
        const value = String(form.get(field.key) ?? '').trim();
        if (field.required && !value) { setError(`${field.label} is required.`); return; }
        values[field.key] = value ? field.type === 'number' ? Number(value) : value : null;
      }
      if (field.required && !values[field.key] && values[field.key] !== 0) { setError(`${field.label} is required.`); return; }
    }
    if (schema.table === 'make_jobs' && !row) {
      for (const key of ['completed','scrap','rework']) values[key] ??= 0;
    }
    if (schema.table === 'make_jobs' && row) {
      for (const key of ['completed','scrap','rework']) values[key] ??= 0;
    }
    setBusy(true); setError('');
    try {
      const table = supabase.from(schema.table);
      const mutation = row ? table.update(values).eq('id', row.id) : table.insert(values);
      const { data, error: failure } = await mutation.select().single();
      if (failure) setError(userFacingError(failure, 'The record could not be saved.'));
      else onSaved(data as Row);
    } finally { setBusy(false); }
  }
  return <section className="mk-card mk-editor" aria-label={`${row ? 'Edit' : 'New'} ${schema.label}`}>
    <h2>{row ? 'Edit' : 'New'} {schema.label.toLowerCase()}</h2>
    <form onSubmit={save}>
      <div className="mk-form-grid">{schema.fields.map(field => {
        if (preset?.[field.key] || (row && field.key === 'bom_revision_id' && schema.table === 'make_jobs')) return null;
        const value = text(row?.[field.key]);
        if (field.relation) return <ChoiceField key={field.key} label={field.label} relation={field.relation} required={field.required}
          value={relations[field.key] ?? value} onChange={next => setRelations(current => ({ ...current, [field.key]: next }))} />;
        return <label key={field.key} className={field.type === 'textarea' ? 'mk-wide' : undefined}>
          <span>{field.label}</span>
          {field.type === 'textarea' ? <textarea name={field.key} defaultValue={value} required={field.required} rows={3} />
            : field.options ? <select required={field.required} name={field.key} defaultValue={value || field.options[0]}>
                {value && !field.options.includes(value) && <option value={value}>{pretty(value)}</option>}
                {field.options.map(option => <option key={option} value={option}>{pretty(option)}</option>)}</select>
              : field.type === 'people' ? <select name={field.key} defaultValue={value}><option value="">Unassigned</option>
                  {value && !people.some(person => person.id === value) && <option value={value}>Former member</option>}
                  {people.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select>
                : <input name={field.key} type={field.type} required={field.required} defaultValue={value || undefined}
                    defaultChecked={field.type === 'checkbox' ? row?.[field.key] === true : undefined}
                    min={field.type === 'number' ? 0 : undefined} step={field.step} />}
        </label>;
      })}</div>
      {error && <p role="alert" className="mk-error">{error}</p>}
      <div className="mk-actions"><button className="mk-primary" disabled={busy}>{busy ? 'Saving…' : 'Save record'}</button>
        <button type="button" disabled={busy} onClick={onClose}>Cancel</button></div>
    </form>
  </section>;
}

const REVISION_STATES = ['draft','submitted','approved','rejected'];
const PILL_KEYS = new Set(['status','state','outcome','lifecycle','stage','make_stage']);
const EMPTY: Record<string, [LucideIcon, string, string]> = {
  projects: [FolderKanban, 'Your engineering workspace starts here.', 'Create a project to organize designs, engineering tasks, prototypes, and production.'],
  production: [Factory, 'No active production jobs.', 'Production jobs will appear here when work orders are scheduled.'],
  'work-orders': [ClipboardCheck, 'No work orders yet.', 'Work orders assign machining, printing, assembly and inspection work to a person.'],
  'field-work-orders': [Wrench, 'No field work orders.', 'Maintenance and repair work orders for deployed equipment appear here.'],
  cad: [PenTool, 'No CAD files registered.', 'Register a CAD file to track its revisions, previews and design reviews.'],
  drawings: [PenTool, 'No engineering drawings yet.', 'Register drawings to keep released revisions next to the design.'],
  documentation: [FileText, 'No technical documents yet.', 'Specifications, procedures and manuals live here with their revisions.'],
  files: [FileText, 'No documents yet.', 'Register a document to track its versions and link it to projects, jobs and tests.'],
  prototypes: [FlaskConical, 'No prototypes in development.', 'Products move here when their stage is set to prototype or validation.'],
  inspections: [Gauge, 'No inspections recorded.', 'Record incoming, in-process and final inspections against jobs, work orders and parts.'],
  testing: [FlaskConical, 'No test plans yet.', 'Create a test plan for a project, then record each result against it.'],
  'test-results': [FlaskConical, 'No test results recorded.', 'Results are recorded against a test plan and cannot be edited afterwards.'],
  ncrs: [ShieldAlert, 'No nonconformance reports.', 'Open an NCR when a part, build or process does not meet its requirements.'],
  machines: [Cog, 'No equipment registered.', 'Add machines and printers to schedule work orders and track maintenance.'],
  maintenance: [Wrench, 'No maintenance records.', 'Planned and completed maintenance for each machine is listed here.'],
  suppliers: [Truck, 'No suppliers yet.', 'Add suppliers to link quotes and purchase requests to them.'],
  bom: [Boxes, 'No bills of materials yet.', 'Create a BOM for a product, then release revisions for production.'],
  parts: [Package, 'No parts yet.', 'Create parts to use them in bills of materials, work orders and inventory.'],
};

export function Collection({ section, recordId, access, people, me, parent, startNew = false }: {
  section: string; recordId?: string; access: Access; people: Person[]; me: string; parent?: Record<string, string>; startNew?: boolean;
}) {
  const schema = VIEWS[section];
  const recordSection = schema.recordSection ?? section;
  const [query, setQuery] = useState('');
  const [value, setValue] = useState('');
  const [state, setState] = useState('');
  const [page, setPage] = useState(0);
  const [mine, setMine] = useState(true);
  const [editing, setEditing] = useState(startNew);
  const [search, setSearch] = useState({ results: [] as Row[], count: 0, error: '', loading: true });
  const [refresh, setRefresh] = useState(0);
  const [notice, setNotice] = useState('');
  const scope = JSON.stringify(parent ?? {});
  const projectTasks = !!parent?.eng_project_id;
  const canEdit = Boolean(access[schema.area]);
  const identity = schema.identity ?? 'name';
  const listColumns = (schema.list ?? schema.fields.filter(f => f.key !== identity && f.type !== 'textarea').slice(0, 3).map(f => f.key))
    .filter(key => !parent?.[key]);
  const statusField = schema.fields.find(f => f.key === 'status' && f.options)
    ?? (schema.revisionGate ? { key: 'state', label: 'State', options: REVISION_STATES } : schema.fields.find(f => f.key === 'outcome'));
  const filter = schema.fields.find(f => f.key === 'category' && f.options);
  const statusCounts = useCounts(recordId || !statusField?.options ? {} : Object.fromEntries(statusField.options.map(option => [option, () => {
    let request = supabase.from(schema.table).select('id', { count: 'exact', head: true }).eq(statusField.key, option);
    for (const [key, match] of Object.entries({ ...schema.where, ...(JSON.parse(scope) as Record<string, string>) })) request = request.eq(key, match);
    for (const [key, values] of Object.entries(schema.whereIn ?? {})) request = request.in(key, values);
    if (section === 'my-work') request = request.not('eng_project_id','is',null);
    return request;
  }])), [section, scope, recordId, refresh]);
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      let request = rowQuery(schema);
      for (const [key, match] of Object.entries(JSON.parse(scope) as Record<string, string>)) request = request.eq(key, match);
      if (recordId) request = request.eq('id', recordId);
      else {
        if (query.trim() && identity !== 'quantity') request = request.ilike(identity, `%${query.trim()}%`);
        if (filter && value) request = request.eq(filter.key, value);
        if (statusField && state) request = request.eq(statusField.key, state);
        if (section === 'my-work') {
          request = request.not('eng_project_id','is',null);
          if (mine && !projectTasks) request = request.contains('assigned_ids',[me]);
        }
      }
      const from = page * pageSize;
      const { data, error, count } = await request.order('created_at',{ ascending: false }).order('id').range(from, from + pageSize - 1);
      if (active) setSearch({ results: (data ?? []) as Row[], count: count ?? 0, error: error ? userFacingError(error) : '', loading: false });
    }, 140);
    return () => { active = false; clearTimeout(timer); };
  }, [schema, scope, section, recordId, identity, query, filter, value, statusField, state, me, mine, projectTasks, page, refresh]);
  const reload = () => setRefresh(previous => previous + 1);
  const row = recordId ? search.results.find(item => item.id === recordId) : undefined;
  const saved = (savedRow: Row) => {
    setEditing(false); setNotice(`${schema.label} saved.`); reload();
    if (!parent && !recordId) navigate(makeHref(recordSection, String(savedRow.id)));
  };
  const person = (id: string) => people.find(item => item.id === id);
  const columns = listColumns.map(key => ({ key, label: schema.fields.find(f => f.key === key)?.label ?? pretty(key) }));
  const renderValue = (item: Row, key: string): ReactNode => {
    const field = schema.fields.find(f => f.key === key);
    if (typeof item[key] === 'boolean') return item[key] ? 'Yes' : 'No';
    const raw = text(item[key]);
    if (key === 'completed' && schema.table === 'make_jobs') return <JobProgress row={item} />;
    if (!raw) return <span className="mk-muted">—</span>;
    if (field?.type === 'people') return <PersonChip person={person(raw) ?? { id: raw, name: 'Former member' }} />;
    if (field?.relation && LOOKUPS[field.relation] && VIEWS[field.relation]) return <RelatedLink section={field.relation} id={raw} />;
    if (field?.type === 'url' && /^https?:\/\//i.test(raw)) return <a href={raw} target="_blank" rel="noopener noreferrer">{raw}</a>;
    if (key === 'make_progress') return `${raw}%`;
    if (key === 'priority' || key === 'make_priority') return <Priority value={raw} />;
    if (PILL_KEYS.has(key)) return <Pill value={raw} section={section} />;
    if (field?.type === 'date') return <span className={key === 'due_date' && isOverdue(raw, item.status) ? 'mk-late' : undefined}>{dateLabel(raw)}</span>;
    return field?.options ? pretty(raw) : raw;
  };
  const empty = EMPTY[section] ?? [FileText, `No ${schema.label.toLowerCase()} records yet.`, `${schema.label} records you create will appear here.`];
  const filtered = !!(query || value || state);
  const total = statusField?.options ? statusField.options.reduce<number | null>((sum, option) => sum == null || statusCounts.counts[option] == null ? null : sum + (statusCounts.counts[option] as number), 0) : null;
  return <div className="mk-stack">
    {notice && <p role="status" className="mk-notice-bar">{notice}</p>}
    {search.error && <p role="alert" className="mk-error">{search.error} <button type="button" onClick={reload}>Retry</button></p>}
    {search.loading ? <p role="status" className="mk-loading">Loading {schema.label.toLowerCase()} records…</p> : recordId ? (row ? <>
      <header className="mk-record-head"><div>
        <Link href={makeHref(section)}><span className="mk-back"><ArrowLeft size={14} aria-hidden /> {pretty(section.replace(/-/g, '_'))}</span></Link>
        {reference(row,schema) && <p className="mk-ref">{reference(row,schema)}</p>}
        {parent ? <h2>{rowTitle(row,schema)}</h2> : <h1>{rowTitle(row,schema)}</h1>}</div>
        <div className="mk-head-actions">{statusField && row[statusField.key] != null && <Pill value={row[statusField.key]} section={section} />}
          {canEdit && !schema.immutable && (!schema.revisionGate || row.state === 'draft') && <button type="button" className="mk-button" onClick={() => setEditing(true)}><Pencil size={14} aria-hidden /> Edit</button>}</div></header>
      {editing && <RecordEditor row={row} schema={schema} people={people} onClose={() => setEditing(false)} onSaved={saved} />}
      {(() => {
        const shown = schema.fields.filter(field => !(statusField && field.key === statusField.key) && field.key !== identity);
        const isSet = (key: string) => typeof row[key] === 'boolean' || (row[key] != null && row[key] !== '');
        const unset = shown.filter(field => !isSet(field.key));
        return <section className="mk-card mk-stack" aria-label="Details">
          <dl className="mk-fields">{shown.filter(field => isSet(field.key)).sort((a, b) => Number(a.type === 'textarea') - Number(b.type === 'textarea')).map(field =>
            <div key={field.key} className={field.type === 'textarea' ? 'mk-wide' : undefined}><dt>{field.label}</dt><dd>{renderValue(row,field.key)}</dd></div>)}
            {schema.table === 'make_jobs' && <div className="mk-wide"><dt>Completed against plan</dt><dd><JobProgress row={row} /></dd></div>}</dl>
          {unset.length > 0 && <p className="mk-unset"><span>Not set</span> {unset.map(field => field.label).join(' · ')}</p>}
        </section>;
      })()}
      {schema.revisionGate && <RevisionDecision row={row} schema={schema} me={me} access={access} reload={reload} people={people} />}
      {schema.table === 'make_work_orders' && row.signed_at && <p>Signed off by {people.find(person => person.id === row.signed_by)?.name ?? 'Former member'} on {new Date(text(row.signed_at)).toLocaleString()}.</p>}
      {section === 'my-work' && <Link href={`/programs/task/${row.id}`}>Open in Flown Tasks</Link>}
      {schema.table === 'make_bom_revisions' && <BomRollup row={row} />}
      {schema.table === 'make_document_versions' && <FileActions row={row} />}
      {schema.table === 'make_documents' && access.files && <FileUpload documentId={String(row.id)} me={me} />}
      <RelatedCollections section={section} row={row} access={access} people={people} me={me} />
    </> : !search.error && <Empty icon={FileText} title="This record isn’t available." body="It may have been removed, or you may not have access to it." action={<Link href={makeHref(section)}>Back to the list</Link>} />) : <>
      {statusField?.options && <div className="mk-status-strip" role="group" aria-label={`Filter by ${statusField.label.toLowerCase()}`}>
        <button type="button" aria-pressed={!state} onClick={() => { setPage(0); setState(''); }}>All<span className="mk-count">{statusCounts.loading ? '…' : formatCount(total)}</span></button>
        {statusField.options.map(option => <button type="button" key={option} aria-pressed={state === option} data-tone={toneOf(option, section)}
          onClick={() => { setPage(0); setState(state === option ? '' : option); }}><i aria-hidden />{pretty(option)}
          <span className="mk-count">{statusCounts.loading ? '…' : formatCount(statusCounts.counts[option])}</span></button>)}
      </div>}
      <div className="mk-toolbar mk-toolbar-split">
        <div className="mk-toolbar">
          {identity !== 'quantity' && <span className="mk-field-search"><Search size={14} aria-hidden /><input type="search" aria-label={`Search ${schema.label.toLowerCase()} records`} placeholder={`Search ${schema.label.toLowerCase()}s`} value={query}
            onChange={event => { setPage(0); setQuery(event.target.value); }} /></span>}
          {filter?.options && <select aria-label={filter.label} value={value} onChange={event => { setPage(0); setValue(event.target.value); }}>
            <option value="">All {filter.label.toLowerCase()}</option>{filter.options.map(option => <option key={option} value={option}>{pretty(option)}</option>)}</select>}
          {section === 'my-work' && !projectTasks && <label className="mk-check"><input type="checkbox" checked={mine} onChange={event => { setPage(0); setMine(event.target.checked); }} /> Assigned to me</label>}
        </div>
        {canEdit && <button type="button" className="mk-primary" onClick={() => setEditing(true)}><Plus size={15} aria-hidden /> New {schema.label.toLowerCase()}</button>}
      </div>
      {editing && canEdit && <RecordEditor schema={schema} preset={parent} people={people} onClose={() => setEditing(false)} onSaved={saved} />}
      {search.results.length ? <>
        {schema.layout === 'cards' ? <ul className="mk-record-grid">{search.results.map(item => <li key={item.id}>
          <RecordCard item={item} schema={schema} section={section} href={makeHref(recordSection,String(item.id))} columns={columns} renderValue={renderValue} />
        </li>)}</ul>
          : <div className="mk-table-scroll"><table className="mk-table"><thead><tr><th>{schema.label}</th>{columns.map(column => <th key={column.key}>{column.label}</th>)}</tr></thead>
          <tbody>{search.results.map(item => <tr key={item.id}><th scope="row"><Link href={makeHref(recordSection,String(item.id))}>
            {reference(item,schema) && <span className="mk-ref">{reference(item,schema)}</span>}<span className="mk-row-title">{rowTitle(item,schema)}</span></Link></th>
            {columns.map(column => <td key={column.key} data-label={column.label}>{renderValue(item,column.key)}</td>)}</tr>)}</tbody></table></div>}
        {search.count > pageSize && <div className="mk-pager"><span>{page * pageSize + 1}–{Math.min((page + 1) * pageSize, search.count)} of {search.count}</span>
          <button type="button" onClick={() => setPage(current => current - 1)} disabled={page === 0}>Previous</button>
          <button type="button" onClick={() => setPage(current => current + 1)} disabled={(page + 1) * pageSize >= search.count}>Next</button></div>}
      </> : !search.error && (filtered
        ? <Empty icon={Search} title="Nothing matches these filters." body="Clear the search or choose another status to see more records."
          action={<button type="button" className="mk-text-button" onClick={() => { setQuery(''); setValue(''); setState(''); }}>Clear filters</button>} />
        : <Empty icon={empty[0]} title={empty[1]} body={empty[2]} action={canEdit && !editing ? <button type="button" className="mk-text-button" onClick={() => setEditing(true)}><Plus size={14} aria-hidden /> New {schema.label.toLowerCase()}</button> : undefined} />)}
    </>}
  </div>;
}

function JobProgress({ row }: { row: Row }) {
  const planned = Number(row.quantity);
  if (!Number.isFinite(planned) || planned <= 0) return <span className="mk-muted">Quantity not set</span>;
  const done = row.completed == null || row.completed === '' ? null : Number(row.completed);
  if (done == null) return <span className="mk-muted">0 recorded of {planned}</span>;
  const share = Math.max(0, Math.min(1, done / planned));
  return <span className="mk-job-progress"><span className="mk-progress" role="progressbar" aria-valuenow={done} aria-valuemin={0} aria-valuemax={planned} aria-label="Completed quantity">
    <span style={{ transform: `scaleX(${share})` }} /></span><span>{done} / {planned}</span>
    {Number(row.scrap) > 0 && <span className="mk-late">{text(row.scrap)} scrap</span>}</span>;
}

function RecordCard({ item, schema, section, href, columns, renderValue }: { item: Row; schema: Schema; section: string; href: string; columns: { key: string; label: string }[]; renderValue: (row: Row, key: string) => ReactNode }) {
  const isFile = schema.table === 'make_documents';
  const status = text(item.status ?? item.state);
  const meta = columns.filter(column => !['status','stage','kind'].includes(column.key) && item[column.key] != null && item[column.key] !== '')
    .map(column => ({ ...column, label: column.label.replace(/^Engineering project$/, 'Project').replace(/^(File|Product) owner$/, 'Owner') }));
  return <article className="mk-record-card" data-kind={isFile ? text(item.kind) || 'other' : section}>
    <div className="mk-record-card-top">
      <span className="mk-file-glyph" aria-hidden>{isFile ? <FileText size={18} strokeWidth={1.6} /> : <FlaskConical size={18} strokeWidth={1.6} />}</span>
      <div className="mk-record-card-title"><h3><Link href={href}>{rowTitle(item,schema)}</Link></h3>
        <span className="mk-ref">{isFile ? [pretty(text(item.kind)), text(item.folder)].filter(Boolean).join(' · ') : reference(item,schema) || pretty(text(item.stage))}</span></div>
      {status && <Pill value={status} section={section} />}
    </div>
    {!isFile && item.stage != null && <><p className="mk-stage-label">{pretty(text(item.stage))}</p><StageTrack stage={item.stage} compact /></>}
    <dl>{meta.slice(0, 3).map(column => <div key={column.key}><dt>{column.label}</dt><dd>{renderValue(item,column.key)}</dd></div>)}</dl>
    <footer className="mk-muted">{item.updated_at ? `Updated ${relativeTime(text(item.updated_at))}` : item.created_at ? `Added ${dateLabel(item.created_at)}` : ''}</footer>
  </article>;
}

function RelatedLink({ section, id }: { section: string; id: string }) {
  const [record, setRecord] = useState<{ label: string; found: boolean }>({ label: 'Loading…', found: false });
  useEffect(() => {
    let active = true;
    const schema = LOOKUPS[section];
    void rowQuery(schema).eq('id',id).maybeSingle().then(({ data, error }) => {
      if (!active) return;
      setRecord(data ? { label: lookupTitle(data as Row,schema), found: true } : {
        label: error ? userFacingError(error, 'Could not load related record.') : 'Record unavailable', found: false,
      });
    });
    return () => { active = false; };
  }, [section,id]);
  return record.found ? <Link href={makeHref(section,id)}>{record.label}</Link> : <span>{record.label}</span>;
}

const childrenBySection: Record<string, [string,string][]> = {
  projects: [['my-work','eng_project_id'],['products','project_id'],['cad','project_id'],['testing','project_id'],['documentation','project_id'],['work-orders','project_id']],
  products: [['design-revisions','product_id'],['assemblies','product_id'],['bom','product_id'],['files','product_id']],
  parts: [['design-revisions','part_id'],['work-orders','part_id'],['inspections','part_id']],
  bom: [['bom-revisions','bom_id']], 'bom-revisions': [['bom-lines','bom_revision_id'],['production','bom_revision_id']],
  production: [['work-orders','job_id'],['inspections','job_id'],['files','job_id']],
  machines: [['maintenance','machine_id'],['work-orders','machine_id'],['files','machine_id']],
  testing: [['test-results','test_id'],['files','test_id']], inspections: [['ncrs','inspection_id']],
  assemblies: [['assemblies','parent_id'],['bom','assembly_id']],
  'design-revisions': [['files','revision_id'],['testing','design_revision_id']],
};
function RelatedCollections({ section,row,access,people,me }: { section: string; row: Row; access: Access; people: Person[]; me: string }) {
  const relations = childrenBySection[section] ?? (VIEWS[section].table === 'make_documents' ? [['versions','document_id']] : []);
  return <>{relations.map(([child,key]) => <details className="mk-card mk-related" key={child}>
    <summary>{pretty(child === 'my-work' ? 'engineering_tasks' : child.replace(/-/g,'_'))}</summary>
    <DeferredCollection section={child} access={access} people={people} me={me} parent={{ [key]: String(row.id), ...(child === 'assemblies' && key === 'parent_id' ? { product_id: text(row.product_id) } : {}), ...(child === 'bom' && key === 'assembly_id' ? { product_id: text(row.product_id) } : {}) }} />
  </details>)}</>;
}

function DeferredCollection(props: Parameters<typeof Collection>[0]) {
  const [opened, setOpened] = useState(false);
  return opened ? <Collection {...props} /> : <p><button type="button" className="mk-text-button" onClick={() => setOpened(true)}>Show {props.section === 'my-work' ? 'engineering tasks' : props.section.replace(/-/g,' ')}</button></p>;
}

function RevisionDecision({ row, schema, me, access, reload, people }: { row: Row; schema: Schema; me: string; access: Access; reload: () => void; people: Person[] }) {
  const [note,setNote] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  async function change(state: string) {
    setBusy(true); setError('');
    const { error: failure } = await supabase.from(schema.table).update({ state, ...(state !== 'submitted' ? { decision_note: note } : {}) }).eq('id',row.id).eq('state',row.state).select('id').single();
    setBusy(false);
    if (failure) setError(userFacingError(failure,'The revision status did not change.')); else reload();
  }
  return <section className="mk-card mk-stack"><h3>Release decision</h3><p>Status: {pretty(text(row.state))}</p>
    {row.decided_at && <p>{people.find(person => person.id === row.decided_by)?.name ?? 'Former member'} · {new Date(text(row.decided_at)).toLocaleString()} · {text(row.decision_note)}</p>}
    {row.state === 'draft' && row.requested_by === me && access.design && <div><button type="button" disabled={busy} onClick={() => void change('submitted')}>Submit for approval</button></div>}
    {row.state === 'submitted' && row.requested_by !== me && access.release && <label>Decision reason<input value={note} onChange={event => setNote(event.target.value)} required /></label>}
    {row.state === 'submitted' && row.requested_by !== me && access.release && <div className="mk-actions">
      <button type="button" className="mk-primary" disabled={busy || !note.trim()} onClick={() => void change('approved')}>Approve revision</button>
      <button type="button" disabled={busy || !note.trim()} onClick={() => void change('rejected')}>Reject revision</button></div>}
    {error && <p role="alert" className="mk-error">{error}</p>}
  </section>;
}

function BomRollup({ row }: { row: Row }) {
  const [result,setResult] = useState<Row[]>([]);
  const [error,setError] = useState('');
  const [loading,setLoading] = useState(false);
  const [loaded,setLoaded] = useState(false);
  const headings = ['Part','Name','Required','Unit','Stock','Shortage','Cost (USD)'];
  const exportRows = result.map(item => ['part_number','part_name','required','unit','on_hand','shortage','cost'].map(key => text(item[key])));
  async function load() {
    setLoading(true); setError(''); setLoaded(false);
    const { data, error: failure } = await supabase.rpc('make_bom_rollup',{ p_revision: row.id });
    setLoading(false);
    if (failure) setError(userFacingError(failure)); else { setResult((data ?? []) as Row[]); setLoaded(true); }
  }
  return <section className="mk-card mk-stack"><div className="mk-heading"><h3>Exploded materials</h3>
    <button type="button" onClick={() => void load()} disabled={loading}>{loading ? 'Calculating…' : loaded ? 'Recalculate' : 'Calculate materials'}</button></div>
    {error && <p role="alert" className="mk-error">{error}</p>}
    {loaded && (!result.length ? <p>No component lines in this revision.</p> : <>
      <div className="mk-table-scroll"><table><thead><tr><th>Part</th><th>Required</th><th>Stock</th><th>Shortage</th><th>Estimated cost (USD)</th></tr></thead>
        <tbody>{result.map(item => <tr key={text(item.part_number)}><th scope="row">{text(item.part_number)} · {text(item.part_name)}</th>
          {['required','on_hand','shortage','cost'].map(key => <td key={key} data-label={pretty(key)}>{text(item[key]) || '—'}{key === 'required' && ` ${text(item.unit)}`}</td>)}</tr>)}</tbody>
      </table></div>
      <p>Estimated material total: {result.some(item => item.cost == null) ? 'Incomplete (missing unit costs)' : `$${result.reduce((sum,item) => sum + Number(item.cost),0).toFixed(2)}`}</p>
      <div className="mk-actions"><button type="button" onClick={() => download('bom.csv',new Blob([csv([headings,...exportRows])], { type:'text/csv' }))}>Export CSV</button>
        <PrintExport title={`Make BOM revision ${text(row.revision)}`} headings={headings} rows={exportRows} /></div>
    </>)}
  </section>;
}

function FileActions({ row }: { row: Row }) {
  const [url,setUrl] = useState('');
  const [name,setName] = useState('');
  const [error,setError] = useState('');
  const [mime,setMime] = useState('');
  const [busy,setBusy] = useState(false);
  async function open(preview: boolean) {
    setBusy(true); setError('');
    try {
      const uploaded = !!row.storage_path;
      const data = uploaded ? { name:text(row.file_name), mime_type:text(row.mime_type), storage_path:text(row.storage_path) }
        : (await supabase.from('drive_items').select('name,mime_type,storage_path').eq('id',row.drive_item_id).is('deleted_at',null).single()).data;
      if (!data?.storage_path) { setError('This file is unavailable. Check its Flown Files permissions.'); return; }
      const stl = /\.stl$/i.test(data.name);
      if (preview && !stl && data.mime_type !== 'application/pdf' && !['image/png','image/jpeg','image/webp','image/gif'].includes(data.mime_type ?? '')) {
        setError('This format does not have a browser preview. Download and open it in a compatible tool.'); return;
      }
      const signed = await supabase.storage.from(uploaded ? 'make-files' : 'drive-files').createSignedUrl(data.storage_path,300,preview ? undefined : { download:data.name });
      if (signed.error || !signed.data?.signedUrl) { setError(userFacingError(signed.error,'The file could not be opened.')); return; }
      setName(data.name); setMime(stl ? 'model/stl' : data.mime_type ?? '');
      if (preview) setUrl(signed.data.signedUrl);
      else { const link = document.createElement('a'); link.href = signed.data.signedUrl; link.rel = 'noopener'; link.click(); }
    } finally { setBusy(false); }
  }
  return <section className="mk-card mk-stack"><h3>{text(row.file_name) || 'Flown Files attachment'}</h3>
    <div className="mk-actions"><button disabled={busy} type="button" onClick={() => void open(true)}>Preview</button>
      <button disabled={busy} type="button" onClick={() => void open(false)}>Download</button></div>
    {error && <p role="alert" className="mk-error">{error}</p>}
    {url && (mime === 'model/stl' ? <Suspense fallback={<p role="status">Opening 3D viewer…</p>}><StlPreview key={url} url={url} /></Suspense>
      : mime === 'application/pdf' ? <iframe className="mk-preview" title={name} src={url} /> : <img className="mk-preview" src={url} alt={name} />)}
  </section>;
}

function FileUpload({ documentId,me }: { documentId: string; me: string }) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = form.get('file');
    const revision = String(form.get('revision') ?? '').trim();
    if (!(file instanceof File) || !file.size || file.size > 50*1024*1024 || !revision) {
      setError('Choose a non-empty file under 50 MB and enter a revision.'); return;
    }
    setBusy(true); setError('');
    const path = `${me}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]+/g,'_').slice(-150)}`;
    const bucket = supabase.storage.from('make-files');
    try {
      const existing = await supabase.from('make_document_versions').select('id').eq('document_id',documentId).eq('revision',revision).maybeSingle();
      if (existing.error || existing.data) { setError(existing.error ? userFacingError(existing.error) : 'That revision already exists. Enter a new revision.'); return; }
      const { error: uploadError } = await bucket.upload(path,file,{ contentType:file.type || 'application/octet-stream' });
      if (uploadError) { setError(userFacingError(uploadError,'Upload failed.')); return; }
      const { data,error: registerError } = await supabase.from('make_document_versions').insert({
        document_id:documentId,revision,file_name:file.name,storage_path:path,mime_type:file.type || null,
      }).select('id').single();
      if (registerError) { setError(`${userFacingError(registerError,'Registration failed.')} Check existing versions before uploading again.`); return; }
      navigate(makeHref('versions',String(data.id)));
    } finally { setBusy(false); }
  }
  return <section className="mk-card mk-stack"><h3>Upload a file version</h3>
    <p>Uploaded versions can be read by active Flown staff. Link an existing Flown Files item to keep its original permissions.</p>
    <form className="mk-toolbar" onSubmit={upload}>
      <label>Revision <input name="revision" required maxLength={70} /></label>
      <label>File (up to 50 MB) <input name="file" type="file" required /></label>
      <button className="mk-primary" disabled={busy}>{busy ? 'Uploading…' : 'Upload version'}</button>
    </form>
    {error && <p role="alert" className="mk-error">{error}</p>}
  </section>;
}

export const auditSchema: Schema = { table:'make_audit', label:'Audit event', area:'read', identity:'label', fields: [] };
