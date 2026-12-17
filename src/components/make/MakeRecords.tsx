import { lazy, Suspense, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { followWorkspaceLink, navigate } from '../../lib/navigate';
import { supabase } from '../../lib/supabase';
import { userFacingError } from '../../lib/userFacingError';
import type { User } from '../../types';
import { LOOKUPS, VIEWS, csv, makeHref, pretty, reference, rowTitle, text, type Area, type Row, type Schema } from './makeModel';
import { PrintExport } from './PrintExport';

export type Access = Partial<Record<Area, boolean>>;
export type Person = Pick<User, 'id' | 'name'>;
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
  return <section className="mk-panel mk-editor" aria-label={`${row ? 'Edit' : 'New'} ${schema.label}`}>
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

export function Collection({ section, recordId, access, people, me, parent, startNew = false }: {
  section: string; recordId?: string; access: Access; people: Person[]; me: string; parent?: Record<string, string>; startNew?: boolean;
}) {
  const schema = VIEWS[section];
  const [query, setQuery] = useState('');
  const [value, setValue] = useState('');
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
  const listColumns = schema.list ?? schema.fields.filter(f => f.key !== identity && f.type !== 'textarea').slice(0, 3).map(f => f.key);
  const filter = schema.fields.find(f => f.key === 'status' || f.key === 'category');
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      let request = rowQuery(schema);
      for (const [key, match] of Object.entries(JSON.parse(scope) as Record<string, string>)) request = request.eq(key, match);
      if (recordId) request = request.eq('id', recordId);
      else {
        if (query.trim() && identity !== 'quantity') request = request.ilike(identity, `%${query.trim()}%`);
        if (filter && value) request = request.eq(filter.key, value);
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
  }, [schema, scope, section, recordId, identity, query, filter, value, me, mine, projectTasks, page, refresh]);
  const reload = () => setRefresh(previous => previous + 1);
  const row = recordId ? search.results.find(item => item.id === recordId) : undefined;
  const saved = (savedRow: Row) => {
    setEditing(false); setNotice(`${schema.label} saved.`); reload();
    if (!parent && !recordId) navigate(makeHref(section, String(savedRow.id)));
  };
  const columns = listColumns.map(key => ({ key, label: schema.fields.find(f => f.key === key)?.label ?? pretty(key) }));
  const renderValue = (item: Row, key: string) => {
    const field = schema.fields.find(f => f.key === key);
    if (typeof item[key] === 'boolean') return item[key] ? 'Yes' : 'No';
    const raw = text(item[key]);
    if (!raw) return '—';
    if (field?.type === 'people') return people.find(person => person.id === raw)?.name ?? 'Former member';
    if (field?.relation && LOOKUPS[field.relation] && VIEWS[field.relation]) return <RelatedLink section={field.relation} id={raw} />;
    if (field?.type === 'url' && /^https?:\/\//i.test(raw)) return <a href={raw} target="_blank" rel="noopener noreferrer">{raw}</a>;
    if (key === 'make_progress') return `${raw}%`;
    return field?.options || key === 'state' ? pretty(raw) : raw;
  };
  return <div className="mk-stack">
    {notice && <p role="status">{notice}</p>}
    {search.error && <p role="alert" className="mk-error">{search.error} <button type="button" onClick={reload}>Retry</button></p>}
    {search.loading ? <p role="status">Loading {schema.label.toLowerCase()} records…</p> : recordId ? (row ? <>
      <div className="mk-heading"><div><Link href={makeHref(section)}>Back to {schema.label.toLowerCase()} records</Link>
        <h2>{rowTitle(row,schema)}</h2>{reference(row,schema) && <p>{reference(row,schema)}</p>}</div>
        {canEdit && !schema.immutable && (!schema.revisionGate || row.state === 'draft') && <button type="button" onClick={() => setEditing(true)}>Edit record</button>}</div>
      {editing && <RecordEditor row={row} schema={schema} people={people} onClose={() => setEditing(false)} onSaved={saved} />}
      <dl className="mk-panel mk-fields">{schema.fields.map(field => <div key={field.key}><dt>{field.label}</dt><dd>{renderValue(row,field.key)}</dd></div>)}</dl>
      {schema.revisionGate && <RevisionDecision row={row} schema={schema} me={me} access={access} reload={reload} people={people} />}
      {schema.table === 'make_work_orders' && row.signed_at && <p>Signed off by {people.find(person => person.id === row.signed_by)?.name ?? 'Former member'} on {new Date(text(row.signed_at)).toLocaleString()}.</p>}
      {section === 'my-work' && <Link href={`/programs/task/${row.id}`}>Open in Flown Tasks</Link>}
      {schema.table === 'make_bom_revisions' && <BomRollup row={row} />}
      {section === 'projects' && <Link href={`${makeHref('projects',recordId)}/history`}>Open project files, log and review requests</Link>}
      {schema.table === 'make_document_versions' && <FileActions row={row} />}
      {schema.table === 'make_documents' && access.files && <FileUpload documentId={String(row.id)} me={me} />}
      <RelatedCollections section={section} row={row} access={access} people={people} me={me} />
    </> : !search.error && <p>This record does not exist or is not visible to you.</p>) : <>
      <div className="mk-toolbar">
        {identity !== 'quantity' && <input type="search" aria-label={`Search ${schema.label.toLowerCase()} records`} placeholder={`Search ${schema.label.toLowerCase()} records`} value={query}
          onChange={event => { setPage(0); setQuery(event.target.value); }} />}
        {filter?.options && <select aria-label={filter.label} value={value} onChange={event => { setPage(0); setValue(event.target.value); }}>
          <option value="">All {filter.label.toLowerCase()}</option>{filter.options.map(option => <option key={option} value={option}>{pretty(option)}</option>)}</select>}
        {section === 'my-work' && !projectTasks && <label><input type="checkbox" checked={mine} onChange={event => { setPage(0); setMine(event.target.checked); }} /> Assigned to me</label>}
        {canEdit && <button type="button" className="mk-primary" onClick={() => setEditing(true)}>New {schema.label.toLowerCase()}</button>}
      </div>
      {editing && canEdit && <RecordEditor schema={schema} preset={parent} people={people} onClose={() => setEditing(false)} onSaved={saved} />}
      {search.results.length ? <>
        <div className="mk-table-scroll"><table><thead><tr><th>Record</th>{columns.map(column => <th key={column.key}>{column.label}</th>)}</tr></thead>
          <tbody>{search.results.map(item => <tr key={item.id}><th scope="row"><Link href={makeHref(section,String(item.id))}>
            {reference(item,schema) && <small>{reference(item,schema)} · </small>}{rowTitle(item,schema)}</Link></th>
            {columns.map(column => <td key={column.key} data-label={column.label}>{renderValue(item,column.key)}</td>)}</tr>)}</tbody></table></div>
        <div className="mk-toolbar"><span>{page * pageSize + 1}–{Math.min((page + 1) * pageSize, search.count)} of {search.count}</span>
          <button type="button" onClick={() => setPage(current => current - 1)} disabled={page === 0}>Previous</button>
          <button type="button" onClick={() => setPage(current => current + 1)} disabled={(page + 1) * pageSize >= search.count}>Next</button></div>
      </> : !search.error && <p className="mk-empty">{query || value ? 'No records match these filters.' : `No ${schema.label.toLowerCase()} records yet.`}</p>}
    </>}
  </div>;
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
  projects: [['my-work','eng_project_id'],['products','project_id'],['cad','project_id'],['electrical','project_id'],['software','project_id'],['testing','project_id'],['documentation','project_id'],['work-orders','project_id']],
  products: [['design-revisions','product_id'],['assemblies','product_id'],['bom','product_id'],['files','product_id']],
  parts: [['design-revisions','part_id'],['work-orders','part_id'],['inspections','part_id']],
  bom: [['bom-revisions','bom_id']], 'bom-revisions': [['bom-lines','bom_revision_id'],['production','bom_revision_id']],
  production: [['work-orders','job_id'],['inspections','job_id'],['files','job_id']],
  machines: [['maintenance','machine_id'],['work-orders','machine_id'],['files','machine_id']],
  testing: [['test-results','test_id'],['files','test_id']], inspections: [['ncrs','inspection_id']],
  software: [['releases','software_id']], assemblies: [['assemblies','parent_id'],['bom','assembly_id']],
  'design-revisions': [['files','revision_id'],['testing','design_revision_id']],
};
function RelatedCollections({ section,row,access,people,me }: { section: string; row: Row; access: Access; people: Person[]; me: string }) {
  const relations = childrenBySection[section] ?? (VIEWS[section].table === 'make_documents' ? [['versions','document_id']] : []);
  return <>{relations.map(([child,key]) => <details className="mk-panel" key={child}>
    <summary>{pretty(child.replace(/-/g,'_'))}</summary>
    <DeferredCollection section={child} access={access} people={people} me={me} parent={{ [key]: String(row.id), ...(child === 'assemblies' && key === 'parent_id' ? { product_id: text(row.product_id) } : {}), ...(child === 'bom' && key === 'assembly_id' ? { product_id: text(row.product_id) } : {}) }} />
  </details>)}</>;
}

function DeferredCollection(props: Parameters<typeof Collection>[0]) {
  const [opened, setOpened] = useState(false);
  return opened ? <Collection {...props} /> : <p><button type="button" onClick={() => setOpened(true)}>Load {props.section.replace(/-/g,' ')}</button></p>;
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
  return <section className="mk-panel mk-stack"><h3>Release decision</h3><p>Status: {pretty(text(row.state))}</p>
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
  return <section className="mk-panel mk-stack"><div className="mk-heading"><h3>Exploded materials</h3>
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
  return <section className="mk-panel mk-stack"><h3>{text(row.file_name) || 'Flown Files attachment'}</h3>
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
  return <section className="mk-panel mk-stack"><h3>Upload a file version</h3>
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
