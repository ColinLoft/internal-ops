import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Archive, ArchiveRestore, ArrowLeft, ArrowRight, Download, ExternalLink, Eye, FileText, FolderOpen, LayoutGrid, List, Lock, Pencil, SlidersHorizontal, Trash2, Upload, UserPlus, X,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { navigate } from '../../lib/navigate';
import { userFacingError } from '../../lib/userFacingError';
import { useLegal } from './legalStore';
import { MAX_FILE_BYTES } from './legalStore';
import { FILE_KIND_LABEL, OPTIONS, formatDate, formatDateTime, humanize, recordHref, todayIso, daysUntil, type Row } from './legalModel';
import { documentFile } from './LegalOverview';
import {
  A, ActivityFeed, Badge, Button, DueText, Empty, FilterSelect, Modal, PageHeader, Panel, RecordLinks, SearchBox, optionLabel, str, useLinkLabel,
} from './LegalUI';

const PREVIEWABLE = /^(application\/pdf|image\/(png|jpe?g|gif|webp)|text\/plain)$/;
const size = (bytes: unknown) => { const n = Number(bytes); if (!n) return ''; return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`; };

export function DocumentsPage({ id }: { id?: string }) {
  if (id) return <DocumentDetail id={id} />;
  return <Library />;
}

type View = 'library' | 'policies' | 'archive';
const VIEW_COPY: Record<View, { title: string; description: string }> = {
  library: { title: 'Legal Documents', description: 'Every legal document in one place, with versions, expiry dates, access control and links to the records they support.' },
  policies: { title: 'Policies', description: 'Organizational policies such as the code of conduct, safety and privacy policies, with their versions and review dates.' },
  archive: { title: 'Document Archive', description: 'Archived and superseded documents. They keep their versions and history, and can be restored.' },
};
const ARCHIVED = new Set(['archived', 'superseded']);
const LAYOUT_KEY = 'flown.legal.documents.layout';

/** Opens the stored file behind a document for viewing: its latest version, or the Files item it links to. */
async function openFile(current: Row | undefined, drive: { storage_path: string | null; mime_type: string | null } | undefined, openVersion: (version: Row, purpose: 'view' | 'download') => Promise<string | null>) {
  if (current) {
    const url = await openVersion(current, 'view');
    return url ? { url, mime: str(current.mime_type) } : 'The file could not be opened.';
  }
  if (drive?.storage_path) {
    const { data: signed, error } = await supabase.storage.from('drive-files').createSignedUrl(drive.storage_path, 300);
    return error || !signed ? userFacingError(error, 'The file could not be opened from Files.') : { url: signed.signedUrl, mime: drive.mime_type ?? '' };
  }
  return 'There is no file to open yet.';
}

function Library() {
  const { data, lookups, userName } = useLegal();
  const params = new URLSearchParams(window.location.search);
  const view: View = params.get('view') === 'policies' ? 'policies' : params.get('view') === 'archive' ? 'archive' : 'library';
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState(() => { const value = params.get('category') ?? ''; return OPTIONS.documentCategory.some((option) => option.value === value) ? value : ''; });
  const [fileType, setFileType] = useState('');
  const [status, setStatus] = useState(() => params.get('status') ?? '');
  const [access, setAccess] = useState('');
  const [tag, setTag] = useState('');
  const [expiry, setExpiry] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [moreFilters, setMoreFilters] = useState(false);
  const [layout, setLayout] = useState<'list' | 'grid'>(() => (window.localStorage?.getItem(LAYOUT_KEY) === 'grid' ? 'grid' : 'list'));
  const [selected, setSelected] = useState<string | null>(() => params.get('preview'));
  const [contentHits, setContentHits] = useState<Set<string> | null>(null);
  const [uploading, setUploading] = useState(() => params.get('new') === 'upload');
  const [linkingFile, setLinkingFile] = useState(() => params.get('new') === 'link');
  const term = query.trim();

  useEffect(() => {
    if (term.length < 3) { setContentHits(null); return; }
    let live = true;
    const timer = window.setTimeout(async () => {
      const pattern = `%${term.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
      const { data: hits } = await supabase.from('legal_documents').select('id').ilike('content_text', pattern).limit(200);
      if (live) setContentHits(new Set((hits ?? []).map((row) => String(row.id))));
    }, 250);
    return () => { live = false; window.clearTimeout(timer); };
  }, [term]);

  const select = (id: string | null) => {
    setSelected(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('preview', id); else url.searchParams.delete('preview');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}`);
  };
  const changeLayout = (next: 'list' | 'grid') => { setLayout(next); window.localStorage?.setItem(LAYOUT_KEY, next); };
  const clearNew = () => { const url = new URL(window.location.href); if (url.searchParams.has('new')) { url.searchParams.delete('new'); window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}`); } };

  const files = useMemo(() => new Map(data.documents.map((row) => [row.id, documentFile(row, data, lookups.driveItems)])), [data, lookups.driveItems]);
  const tags = useMemo(() => [...new Set(data.documents.flatMap((row) => (Array.isArray(row.tags) ? row.tags : []) as string[]))].sort(), [data.documents]);
  const today = todayIso();
  const lower = term.toLowerCase();
  const inView = (row: Row) => view === 'archive' ? ARCHIVED.has(str(row.status)) : view === 'policies' ? row.category === 'policies' && (!ARCHIVED.has(str(row.status)) || status === row.status)
    : !ARCHIVED.has(str(row.status)) || status === row.status;
  const base = data.documents.filter(inView);
  const rows = base.filter((row) => {
    if (category && view !== 'policies' && row.category !== category) return false;
    if (fileType && files.get(row.id)?.kind !== fileType) return false;
    if (status && row.status !== status) return false;
    if (access && row.access_policy !== access) return false;
    if (tag && !((row.tags as string[]) ?? []).includes(tag)) return false;
    const added = str(row.created_at).slice(0, 10);
    if (from && added < from) return false;
    if (to && added > to) return false;
    if (expiry) {
      const expires = str(row.expires_on);
      if (expiry === 'none' && expires) return false;
      if (expiry === 'expired' && !(expires && expires < today)) return false;
      if (expiry === '90' && !(expires && expires >= today && daysUntil(expires, today) <= 90)) return false;
    }
    if (!lower) return true;
    const inMeta = `${str(row.title)} ${str(row.description)} ${((row.tags as string[]) ?? []).join(' ')}`.toLowerCase().includes(lower);
    return inMeta || !!contentHits?.has(row.id);
  }).sort((a, b) => str(b.updated_at ?? b.created_at).localeCompare(str(a.updated_at ?? a.created_at)));
  const advanced = [access, tag, expiry, from, to].filter(Boolean).length;
  const filtered = !!(category || fileType || status || advanced || term);
  const archivedCount = data.documents.filter((row) => ARCHIVED.has(str(row.status)) && (view !== 'policies' || row.category === 'policies')).length;
  const selectedDoc = selected ? data.documents.find((row) => row.id === selected) : undefined;
  const statusOptions = view === 'archive' ? OPTIONS.documentStatus.filter((option) => ARCHIVED.has(option.value)) : OPTIONS.documentStatus;
  const copy = VIEW_COPY[view];
  const subtitle = (row: Row) => contentHits?.has(row.id) && !`${str(row.title)} ${str(row.description)}`.toLowerCase().includes(lower) ? 'Matched in document text'
    : optionLabel(OPTIONS.documentCategory, row.category);
  const version = (row: Row) => row.drive_item_id && !Number(row.current_version) ? 'In Files' : Number(row.current_version) ? `v${str(row.current_version)}` : '—';

  return <>
    <PageHeader title={copy.title} description={copy.description}
      actions={view !== 'archive' && <><Button icon={<FolderOpen />} onClick={() => setLinkingFile(true)}>Link from Files</Button><Button kind="primary" icon={<Upload />} onClick={() => setUploading(true)}>{view === 'policies' ? 'Upload policy' : 'Upload'}</Button></>} />
    <div className="lgd-toolbar">
      <SearchBox value={query} onChange={setQuery} placeholder="Search titles, tags and text inside documents" />
      {view !== 'policies' && <FilterSelect label="Category" value={category} onChange={setCategory} options={OPTIONS.documentCategory} all="All categories" />}
      <FilterSelect label="Document type" value={fileType} onChange={setFileType} options={Object.entries(FILE_KIND_LABEL).map(([value, label]) => ({ value, label }))} all="All types" />
      <FilterSelect label="Status" value={status} onChange={setStatus} options={statusOptions} all="All statuses" />
      <button type="button" className="lg-button" aria-expanded={moreFilters} aria-controls="lgd-more" onClick={() => setMoreFilters((value) => !value)}>
        <SlidersHorizontal aria-hidden />Filters{advanced > 0 && <span className="lgd-badge">{advanced}</span>}</button>
      <div className="lgd-layout" role="group" aria-label="Layout">
        <button type="button" aria-pressed={layout === 'list'} onClick={() => changeLayout('list')} title="List"><List aria-hidden /><span className="lg-sr">List</span></button>
        <button type="button" aria-pressed={layout === 'grid'} onClick={() => changeLayout('grid')} title="Grid"><LayoutGrid aria-hidden /><span className="lg-sr">Grid</span></button>
      </div>
    </div>
    {moreFilters && <div className="lgd-more" id="lgd-more">
      <FilterSelect label="Access" value={access} onChange={setAccess} options={[{ value: 'workspace', label: 'Everyone with Legal access' }, { value: 'restricted', label: 'Restricted' }]} all="Any access" />
      {tags.length > 0 && <FilterSelect label="Tag" value={tag} onChange={setTag} options={tags.map((value) => ({ value, label: value }))} all="All tags" />}
      <FilterSelect label="Expiry" value={expiry} onChange={setExpiry} options={[{ value: '90', label: 'Expires within 90 days' }, { value: 'expired', label: 'Expired' }, { value: 'none', label: 'No expiry date' }]} all="Any expiry" />
      <label className="lg-filter lg-date"><span>Added from</span><input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label className="lg-filter lg-date"><span>to</span><input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
    </div>}
    <div className="lgd-summary">
      <span>{rows.length} {rows.length === 1 ? 'document' : 'documents'}{filtered ? ' match' : ''}</span>
      {filtered && <button type="button" className="lg-link" onClick={() => { setQuery(''); setCategory(''); setFileType(''); setStatus(''); setAccess(''); setTag(''); setExpiry(''); setFrom(''); setTo(''); }}>Clear filters</button>}
      {term.length >= 3 && <span className="lg-muted">Text search covers PDFs and text files uploaded to Legal.</span>}
      {view !== 'archive' && archivedCount > 0 && <A href="/legal/documents?view=archive" className="lg-link lgd-archive-link">{archivedCount} in the archive</A>}
    </div>
    <div className="lgd-body" data-preview={selectedDoc ? true : undefined}>
      <div className="lgd-results">
        {!rows.length ? <div className="lgd-empty"><Empty title={base.length ? 'No documents match' : view === 'archive' ? 'The archive is empty' : view === 'policies' ? 'No policies yet' : 'The library is empty'}
          action={!base.length && view !== 'archive' ? <Button kind="primary" icon={<Upload />} onClick={() => setUploading(true)}>{view === 'policies' ? 'Upload a policy' : 'Upload a document'}</Button> : undefined}>
          {base.length ? 'Clear a filter or try other words.' : view === 'archive' ? 'Documents you archive, and versions marked superseded, are kept here.'
            : view === 'policies' ? 'Upload the code of conduct, safety, privacy and other organizational policies.'
              : 'Upload formation documents, agreements, certificates and policies. Files already in Flown Files can be linked instead of uploaded again.'}</Empty></div>
        : layout === 'list' ? <div className="lgd-table-wrap"><table className="lgd-table" aria-label={copy.title}>
          <thead><tr><th scope="col">Document</th><th scope="col">Type</th><th scope="col">Version</th><th scope="col">Modified</th><th scope="col">Owner</th><th scope="col">Status</th></tr></thead>
          <tbody>{rows.map((row) => { const file = files.get(row.id)!; return <tr key={row.id} aria-selected={row.id === selected} onClick={(event) => { if (!(event.target as HTMLElement).closest('button,a')) select(row.id); }}>
            <td><button type="button" className="lgd-title" onClick={() => select(row.id)}>
              <span className="lgo-file" data-kind={file.kind}><file.Icon aria-hidden /></span>
              <span className="lgo-doc-main"><strong>{row.access_policy === 'restricted' && <Lock aria-label="Restricted" className="lgd-lock" />}{str(row.title)}</strong><small>{subtitle(row)}</small></span>
            </button></td>
            <td className="lgd-muted">{FILE_KIND_LABEL[file.kind]}</td>
            <td className="lgd-muted lgd-num">{version(row)}</td>
            <td className="lgd-muted lgd-nowrap">{formatDate(row.updated_at ?? row.created_at)}</td>
            <td className="lgd-nowrap">{userName(row.owner_id)}</td>
            <td><Badge value={str(row.status)} /></td>
          </tr>; })}</tbody>
        </table></div>
        : <ul className="lgd-grid" aria-label={copy.title}>{rows.map((row) => { const file = files.get(row.id)!; return <li key={row.id}>
          <button type="button" className="lgd-card" aria-pressed={row.id === selected} onClick={() => select(row.id)}>
            <span className="lgd-card-file" data-kind={file.kind}><file.Icon aria-hidden /><small>{FILE_KIND_LABEL[file.kind]}</small></span>
            <span className="lgd-card-body">
              <strong>{row.access_policy === 'restricted' && <Lock aria-label="Restricted" className="lgd-lock" />}{str(row.title)}</strong>
              <small>{subtitle(row)}</small>
              <span className="lgd-card-meta"><span>{version(row)} · {formatDate(row.updated_at ?? row.created_at)}</span><Badge value={str(row.status)} /></span>
            </span>
          </button>
        </li>; })}</ul>}
      </div>
      {selectedDoc && <DocumentPanel key={selectedDoc.id} doc={selectedDoc} onClose={() => select(null)} />}
    </div>
    {uploading && <UploadDialog category={view === 'policies' ? 'policies' : category || undefined} onClose={() => { setUploading(false); clearNew(); }} />}
    {linkingFile && <LinkFileDialog category={view === 'policies' ? 'policies' : category || undefined} onClose={() => { setLinkingFile(false); clearNew(); }} />}
  </>;
}

/** The library's side panel: preview, download, edit, new version and archive without leaving the list. */
function DocumentPanel({ doc, onClose }: { doc: Row; onClose: () => void }) {
  const { data, lookups, userName, patch, openVersion, addVersion, notify } = useLegal();
  const { latest, versions, drive, kind, Icon } = documentFile(doc, data, lookups.driveItems);
  const driveItem = drive ? lookups.driveItems.find((item) => item.id === drive.id) : undefined;
  const [preview, setPreview] = useState<{ url: string; mime: string } | null>(null);
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState(false);
  const [versionFile, setVersionFile] = useState<File | null>(null);
  const [versionNote, setVersionNote] = useState('');
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => { panel.current?.focus(); }, []);
  const hasFile = !!(latest || driveItem?.storage_path);
  const canPreview = PREVIEWABLE.test(str(latest?.mime_type ?? driveItem?.mime_type ?? ''));
  const showPreview = async () => {
    setMessage('');
    const result = await openFile(latest, driveItem, openVersion);
    if (typeof result === 'string') setMessage(result); else setPreview(result);
  };
  const download = async (version: Row) => { const url = await openVersion(version, 'download'); if (url) window.open(url, '_blank', 'noopener'); else notify('The file could not be opened.'); };
  const archived = doc.status === 'archived';
  const setArchived = async (next: boolean) => {
    const failure = await patch('legal_documents', str(doc.id), { status: next ? 'archived' : 'final' }, next ? `${str(doc.title)} archived.` : `${str(doc.title)} restored as final.`);
    if (failure) notify(failure);
  };

  return <aside className="lgd-panel" aria-label={`Document: ${str(doc.title)}`} ref={panel} tabIndex={-1} onKeyDown={(event) => { if (event.key === 'Escape' && !editing && !versionFile) onClose(); }}>
    <header className="lgd-panel-head">
      <span className="lgo-file" data-kind={kind}><Icon aria-hidden /></span>
      <div><h2>{str(doc.title)}</h2><p>{optionLabel(OPTIONS.documentCategory, doc.category)} · {doc.access_policy === 'restricted' ? 'Restricted' : 'Everyone with Legal access'}</p></div>
      <button type="button" className="lg-icon-button" aria-label="Close document panel" onClick={onClose}><X /></button>
    </header>
    <div className="lgd-panel-actions">
      {hasFile && <Button kind="primary" icon={<Eye />} onClick={() => void showPreview()}>{canPreview ? 'Preview' : 'Open'}</Button>}
      {latest && <Button icon={<Download />} onClick={() => void download(latest)}>Download</Button>}
      <Button icon={<Pencil />} onClick={() => setEditing(true)}>Edit details</Button>
      <Button icon={<Upload />} onClick={() => fileInput.current?.click()}>New version</Button>
      {doc.status !== 'superseded' && <Button icon={archived ? <ArchiveRestore /> : <Archive />} onClick={() => void setArchived(!archived)}>{archived ? 'Restore' : 'Archive'}</Button>}
      <input ref={fileInput} type="file" hidden aria-label="Choose a new version" onChange={(event) => { setVersionFile(event.currentTarget.files?.[0] ?? null); event.currentTarget.value = ''; }} />
    </div>
    {message && <p className="lg-error" role="alert">{message}</p>}
    {preview ? <div className="lgd-preview">
      {PREVIEWABLE.test(preview.mime) ? (preview.mime.startsWith('image/') ? <img src={preview.url} alt={str(doc.title)} /> : <iframe src={preview.url} title={`Preview of ${str(doc.title)}`} />)
        : <p className="lg-muted">This file type can’t be shown here.</p>}
      <div className="lgd-preview-bar"><a href={preview.url} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden />Open in a new tab</a><button type="button" className="lg-link" onClick={() => setPreview(null)}>Close preview</button></div>
    </div> : <div className="lgd-preview-empty" data-kind={kind}><Icon aria-hidden /><span>{hasFile ? `${FILE_KIND_LABEL[kind]}${latest ? ` · ${size(latest.file_size)}` : ' in Flown Files'}` : 'No file uploaded yet'}</span></div>}
    <dl className="lgd-facts">
      <div><dt>Status</dt><dd><Badge value={str(doc.status)} /></dd></div>
      <div><dt>Version</dt><dd>{latest ? `v${str(latest.version_number)}` : drive ? 'Linked from Files' : '—'}</dd></div>
      <div><dt>Modified</dt><dd>{formatDateTime(doc.updated_at ?? doc.created_at)}</dd></div>
      <div><dt>Owner</dt><dd>{userName(doc.owner_id)}</dd></div>
      <div><dt>Effective</dt><dd>{formatDate(doc.effective_date) || '—'}</dd></div>
      <div><dt>Expires</dt><dd>{doc.expires_on ? <DueText date={doc.expires_on} done={ARCHIVED.has(str(doc.status))} /> : '—'}</dd></div>
      {((doc.tags as string[]) ?? []).length > 0 && <div className="lg-wide"><dt>Tags</dt><dd><span className="lg-tags">{(doc.tags as string[]).map((tag) => <span key={tag}>{tag}</span>)}</span></dd></div>}
      {doc.description ? <div className="lg-wide"><dt>Description</dt><dd className="lg-pre">{str(doc.description)}</dd></div> : null}
    </dl>
    {versions.length > 0 && <section className="lgd-versions" aria-label="Versions">
      <h3>Versions</h3>
      <ol>{versions.slice(0, 4).map((row) => <li key={row.id}><strong>v{str(row.version_number)}</strong><span><span>{str(row.note) || str(row.file_name)}</span><small>{userName(row.uploaded_by)} · {formatDate(row.created_at)}</small></span>
        <button type="button" className="lg-icon-button" aria-label={`Download version ${str(row.version_number)}`} onClick={() => void download(row)}><Download /></button></li>)}</ol>
    </section>}
    <A href={`/legal/documents/${doc.id}`} className="lgd-open-full">Open full page: access, links and activity<ArrowRight aria-hidden /></A>
    {editing && <EditDocument doc={doc} onClose={() => setEditing(false)} />}
    {versionFile && <Modal title="Upload a new version" onClose={() => setVersionFile(null)} busy={busy} onSubmit={async (event: FormEvent) => {
      event.preventDefault(); setBusy(true); const failure = await addVersion(str(doc.id), versionFile, versionNote || 'New version'); setBusy(false);
      if (failure) notify(failure); else { setVersionFile(null); setVersionNote(''); }
    }} footer={<><Button kind="quiet" onClick={() => setVersionFile(null)} disabled={busy}>Cancel</Button><Button kind="primary" type="submit" disabled={busy}>{busy ? 'Uploading…' : 'Upload version'}</Button></>}>
      <p><strong>{versionFile.name}</strong> <span className="lg-muted">{size(versionFile.size)}</span></p>
      <label className="lg-field lg-wide"><span>What changed</span><input value={versionNote} onChange={(event) => setVersionNote(event.target.value)} maxLength={500} placeholder="Countersigned copy, corrected dates…" /></label>
    </Modal>}
  </aside>;
}

type Meta = ReturnType<typeof blankMeta>;
function MetaFields({ meta, setMeta }: { meta: Meta; setMeta: (next: Meta) => void }) {
  const set = (key: keyof Meta) => (event: { target: { value: string } }) => setMeta({ ...meta, [key]: event.target.value });
  return <div className="lg-form-grid">
    <label className="lg-field lg-wide"><span>Title *</span><input value={meta.title} onChange={set('title')} maxLength={250} /></label>
    <label className="lg-field"><span>Category *</span><select value={meta.category} onChange={set('category')}>{OPTIONS.documentCategory.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
    <label className="lg-field"><span>Status</span><select value={meta.status} onChange={set('status')}>{OPTIONS.documentStatus.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
    <label className="lg-field"><span>Effective date</span><input type="date" value={meta.effective_date} onChange={set('effective_date')} /></label>
    <label className="lg-field"><span>Expires</span><input type="date" value={meta.expires_on} onChange={set('expires_on')} /></label>
    <label className="lg-field lg-wide"><span>Tags</span><input value={meta.tags} onChange={set('tags')} placeholder="faa, station-12, board" /></label>
    <label className="lg-field lg-wide"><span>Who can see it</span><select value={meta.access_policy} onChange={set('access_policy')}>{OPTIONS.accessPolicy.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
    <label className="lg-field lg-wide"><span>Description</span><textarea rows={2} value={meta.description} onChange={set('description')} /></label>
  </div>;
}

const blankMeta = () => ({ title: '', category: 'other', status: 'final', effective_date: '', expires_on: '', tags: '', access_policy: 'workspace', description: '' });
const parseTags = (value: string) => [...new Set(value.split(',').map((tag) => tag.trim().toLowerCase()).filter(Boolean))].slice(0, 20);

function UploadDialog({ onClose, category }: { onClose: () => void; category?: string }) {
  const { upload, notify } = useLegal();
  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState(() => ({ ...blankMeta(), category: category ?? 'other' }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!file) { setError('Choose a file.'); return; }
    if (!meta.title.trim()) { setError('Give the document a title.'); return; }
    if (meta.effective_date && meta.expires_on && meta.expires_on < meta.effective_date) { setError('The expiry date must be after the effective date.'); return; }
    setBusy(true);
    const result = await upload(file, { ...meta, tags: parseTags(meta.tags), effective_date: meta.effective_date || null, expires_on: meta.expires_on || null });
    setBusy(false);
    if (result.error) { setError(result.error); return; }
    if (result.duplicateOf) { notify(`This file is already in the library as “${str(result.duplicateOf.title)}”.`); onClose(); navigate(`/legal/documents/${result.duplicateOf.id}`); return; }
    onClose();
    if (result.id) navigate(`/legal/documents/${result.id}`);
  };
  return <Modal title="Upload a document" wide onClose={onClose} onSubmit={submit} busy={busy}
    footer={<><Button kind="quiet" onClick={onClose} disabled={busy}>Cancel</Button><Button kind="primary" type="submit" disabled={busy}>{busy ? 'Uploading…' : 'Upload'}</Button></>}>
    <label className="lg-field lg-file"><span>File *</span><input type="file" aria-describedby="lg-upload-limit" onChange={(event) => { const next = event.currentTarget.files?.[0] ?? null; setFile(next); if (next && !meta.title) setMeta({ ...meta, title: next.name.replace(/\.[^.]+$/, '') }); }} />
      <small id="lg-upload-limit" className="lg-muted">Up to {MAX_FILE_BYTES / 1024 / 1024} MB. A file already in the library is not stored twice.</small></label>
    <MetaFields meta={meta} setMeta={setMeta} />
    {error && <p className="lg-error" role="alert">{error}</p>}
  </Modal>;
}

function LinkFileDialog({ onClose, category }: { onClose: () => void; category?: string }) {
  const { lookups, data, insert } = useLegal();
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<{ id: string; name: string } | null>(null);
  const [meta, setMeta] = useState(() => ({ ...blankMeta(), category: category ?? 'other' }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const linked = new Set(data.documents.map((row) => str(row.drive_item_id)).filter(Boolean));
  const rows = lookups.driveItems.filter((item) => item.name.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 40);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!chosen) { setError('Choose a file.'); return; }
    if (!meta.title.trim()) { setError('Give the document a title.'); return; }
    setBusy(true);
    const result = await insert('legal_documents', { title: meta.title.trim(), category: meta.category, status: meta.status, description: meta.description.trim(), tags: parseTags(meta.tags),
      effective_date: meta.effective_date || null, expires_on: meta.expires_on || null, access_policy: meta.access_policy, drive_item_id: chosen.id }, 'Linked from Files.');
    setBusy(false);
    if (result.error) setError(result.error); else { onClose(); if (result.row) navigate(`/legal/documents/${result.row.id}`); }
  };
  return <Modal title="Link a file from Flown Files" wide onClose={onClose} onSubmit={submit} busy={busy}
    footer={<><Button kind="quiet" onClick={onClose} disabled={busy}>Cancel</Button><Button kind="primary" type="submit" disabled={busy || !chosen}>{busy ? 'Linking…' : 'Add to library'}</Button></>}>
    {!chosen ? <>
      <p className="lg-muted">The file stays in Files and is not copied. Its access is controlled by Files; the Legal access setting applies to this library entry.</p>
      <SearchBox value={query} onChange={setQuery} placeholder="Search Files" />
      {rows.length ? <ul className="lg-pick">{rows.map((item) => <li key={item.id}><button type="button" disabled={linked.has(item.id)} onClick={() => { setChosen(item); setMeta({ ...meta, title: item.name.replace(/\.[^.]+$/, '') }); }}>
        <FileText aria-hidden /><span><strong>{item.name}</strong><small>{linked.has(item.id) ? 'Already in the library' : item.mime_type ?? 'File'}</small></span></button></li>)}</ul>
        : <p className="lg-muted">{lookups.driveItems.length ? 'No files match.' : 'No files found in Flown Files.'}</p>}
    </> : <>
      <p className="lg-section-note">Linking <strong>{chosen.name}</strong> <button type="button" className="lg-link" onClick={() => setChosen(null)}>Choose another</button></p>
      <MetaFields meta={meta} setMeta={setMeta} />
    </>}
    {error && <p className="lg-error" role="alert">{error}</p>}
  </Modal>;
}

function DocumentDetail({ id }: { id: string }) {
  const { data, lookups, me, users, userName, patch, remove, openVersion, addVersion, insert, notify, reload } = useLegal();
  const doc = data.documents.find((row) => row.id === id);
  const versions = data.versions.filter((row) => row.document_id === id).sort((a, b) => Number(b.version_number) - Number(a.version_number));
  const current = versions[0];
  const [preview, setPreview] = useState<{ url: string; mime: string } | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [editing, setEditing] = useState(false);
  const [versionFile, setVersionFile] = useState<File | null>(null);
  const [versionNote, setVersionNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [granting, setGranting] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const label = useLinkLabel();
  const drive = doc?.drive_item_id ? lookups.driveItems.find((item) => item.id === doc.drive_item_id) : undefined;

  useEffect(() => { setPreview(null); setPreviewError(''); }, [id, current?.id]);
  if (!doc) return <div className="lg-missing"><h1>Document not found</h1><p>It may have been deleted, or it is restricted and you have not been given access.</p><p><A href="/legal/documents">Back to the library</A></p></div>;

  const isOwner = doc.owner_id === me.id || me.systemRole === 'admin';
  const grants = data.grants.filter((row) => row.document_id === id);
  const usedBy = data.links.filter((row) => row.target_type === 'document' && row.target_id === id);
  const showPreview = async () => {
    setPreviewError('');
    const result = await openFile(current, drive, openVersion);
    if (typeof result === 'string') setPreviewError(result); else setPreview(result);
  };
  const download = async (version: Row) => { const url = await openVersion(version, 'download'); if (url) window.open(url, '_blank', 'noopener'); else notify('The file could not be opened.'); };
  const canPreview = PREVIEWABLE.test(str(current?.mime_type ?? drive?.mime_type ?? ''));

  return <>
    <A href="/legal/documents" className="lg-back"><ArrowLeft aria-hidden />Legal Documents</A>
    <header className="lg-record-head">
      <div>
        <p className="lg-ref">{optionLabel(OPTIONS.documentCategory, doc.category)} · {doc.access_policy === 'restricted' ? 'Restricted' : 'Everyone with Legal access'}</p>
        <h1>{str(doc.title)}</h1>
        <div className="lg-head-meta"><Badge value={str(doc.status)} />{current ? <span>Version {str(current.version_number)} · {size(current.file_size)}</span> : drive ? <span>Linked from Files</span> : <span className="lg-muted">No file yet</span>}
          {doc.expires_on ? <DueText date={doc.expires_on} /> : null}</div>
      </div>
      <div className="lg-actions">
        {(current || drive) && <Button icon={<Eye />} onClick={() => void showPreview()}>{canPreview ? 'Preview' : 'Open'}</Button>}
        {current && <Button icon={<Download />} onClick={() => void download(current)}>Download</Button>}
        <Button icon={<Pencil />} onClick={() => setEditing(true)}>Edit details</Button>
        <Button kind="danger" icon={<Trash2 />} title="Delete document" onClick={async () => { if (await remove('document', doc)) navigate('/legal/documents'); }} />
      </div>
    </header>
    <div className="lg-two">
      <div className="lg-column">
        {preview && <Panel title="Preview" actions={<><a className="lg-button lg-quiet" href={preview.url} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden />New tab</a><Button kind="quiet" icon={<X />} title="Close preview" onClick={() => setPreview(null)} /></>}>
          {PREVIEWABLE.test(preview.mime) ? (preview.mime.startsWith('image/') ? <img className="lg-preview-image" src={preview.url} alt={str(doc.title)} /> : <iframe className="lg-preview" src={preview.url} title={`Preview of ${str(doc.title)}`} />)
            : <p className="lg-muted">This file type cannot be shown here. <a href={preview.url} target="_blank" rel="noopener noreferrer">Open it in a new tab</a>.</p>}
        </Panel>}
        {previewError && <p className="lg-error" role="alert">{previewError}</p>}
        <Panel title="About" id="doc-about">
          <dl className="lg-fields">
            <div><dt>Owner</dt><dd>{userName(doc.owner_id)}</dd></div>
            <div><dt>Added</dt><dd>{formatDateTime(doc.created_at)}</dd></div>
            <div><dt>Effective</dt><dd>{formatDate(doc.effective_date) || <span className="lg-muted">—</span>}</dd></div>
            <div><dt>Expires</dt><dd>{formatDate(doc.expires_on) || <span className="lg-muted">—</span>}</dd></div>
            <div className="lg-wide"><dt>Tags</dt><dd>{((doc.tags as string[]) ?? []).length ? <span className="lg-tags">{(doc.tags as string[]).map((tag) => <span key={tag}>{tag}</span>)}</span> : <span className="lg-muted">None</span>}</dd></div>
            {doc.description ? <div className="lg-wide"><dt>Description</dt><dd className="lg-pre">{str(doc.description)}</dd></div> : null}
            {drive && <div className="lg-wide"><dt>Flown Files</dt><dd>{drive.name}</dd></div>}
          </dl>
        </Panel>
        <Panel title="Versions" id="doc-versions" actions={<Button icon={<Upload />} onClick={() => fileInput.current?.click()}>Upload new version</Button>}>
          <input ref={fileInput} type="file" hidden aria-label="Choose a new version" onChange={(event) => { setVersionFile(event.currentTarget.files?.[0] ?? null); event.currentTarget.value = ''; }} />
          {versions.length ? <ol className="lg-versions">{versions.map((version) => <li key={version.id}>
            <strong>v{str(version.version_number)}</strong>
            <div className="lg-cell-main"><span>{str(version.file_name)}</span><span className="lg-muted">{userName(version.uploaded_by)} · {formatDateTime(version.created_at)} · {size(version.file_size)}{version.note ? ` · ${str(version.note)}` : ''}</span></div>
            <Button kind="quiet" icon={<Download />} title={`Download version ${str(version.version_number)}`} onClick={() => void download(version)} />
          </li>)}</ol> : <p className="lg-muted">{drive ? 'This entry points to a file in Flown Files. Upload a version here only if Legal needs its own controlled copy.' : 'No file uploaded yet.'}</p>}
        </Panel>
      </div>
      <div className="lg-column">
        <Panel title="Access" id="doc-access">
          <p>{doc.access_policy === 'restricted' ? 'Only the owner, admins and the people below can see this document. Each view and download is logged.' : 'Everyone with Legal access can see this document.'}</p>
          {isOwner ? <>
            <label className="lg-field"><span>Who can see it</span><select value={str(doc.access_policy)} onChange={async (event) => { const message = await patch('legal_documents', id, { access_policy: event.target.value }, 'Access updated.'); if (message) notify(message); }}>
              {OPTIONS.accessPolicy.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
            {doc.access_policy === 'restricted' && <>
              <ul className="lg-rows">{grants.map((grant) => <li key={grant.id}><span>{userName(grant.profile_id)}</span><span className="lg-muted">{grant.level === 'edit' ? 'Can edit' : 'Can view'}</span>
                <button type="button" className="lg-icon-button" aria-label={`Remove access for ${userName(grant.profile_id)}`} onClick={async () => { const { error } = await supabase.from('legal_document_grants').delete().eq('id', grant.id); if (error) notify(userFacingError(error, 'Access was not removed.')); else { await reload(); notify('Access removed.'); } }}><X /></button></li>)}</ul>
              <div className="lg-inline-form">
                <label className="lg-filter"><span className="lg-sr">Person</span><select value={granting} onChange={(event) => setGranting(event.target.value)}><option value="">Give someone access…</option>
                  {users.filter((user) => user.id !== doc.owner_id && !grants.some((grant) => grant.profile_id === user.id)).map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}</select></label>
                <Button icon={<UserPlus />} disabled={!granting} onClick={async () => { const result = await insert('legal_document_grants', { document_id: id, profile_id: granting, level: 'view' }, 'Access granted.'); if (!result.error) setGranting(''); else notify(result.error); }}>Can view</Button>
                <Button disabled={!granting} onClick={async () => { const result = await insert('legal_document_grants', { document_id: id, profile_id: granting, level: 'edit' }, 'Access granted.'); if (!result.error) setGranting(''); else notify(result.error); }}>Can edit</Button>
              </div>
            </>}
            <label className="lg-field"><span>Owner</span><select value={str(doc.owner_id)} onChange={async (event) => { const message = await patch('legal_documents', id, { owner_id: event.target.value }, 'Owner changed.'); if (message) notify(message); }}>
              {users.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}</select></label>
          </> : <p className="lg-muted">Only {userName(doc.owner_id)} or an admin can change who sees this document.</p>}
        </Panel>
        <Panel title="Used by" id="doc-used">
          {usedBy.length ? <ul className="lg-rows">{usedBy.map((row) => { const href = recordHref(str(row.source_type), str(row.source_id), data); return <li key={row.id}><span className="lg-muted">{humanize(str(row.source_type))}</span>
            {href ? <A href={href}>{label(str(row.source_type), str(row.source_id)).label}</A> : <span>{label(str(row.source_type), str(row.source_id)).label}</span>}</li>; })}</ul>
            : <p className="lg-muted">Not attached to any record. Attach it from a contract, requirement, policy or matter, or link it below.</p>}
        </Panel>
        <Panel><RecordLinks type="document" id={id} incoming={false} /></Panel>
        <Panel><ActivityFeed ids={[id, ...versions.map((version) => version.id), ...grants.map((grant) => grant.id)]} /></Panel>
      </div>
    </div>
    {editing && <EditDocument doc={doc} onClose={() => setEditing(false)} />}
    {versionFile && <Modal title="Upload a new version" onClose={() => setVersionFile(null)} busy={busy} onSubmit={async (event: FormEvent) => {
      event.preventDefault(); setBusy(true); const message = await addVersion(id, versionFile, versionNote || 'New version'); setBusy(false);
      if (message) notify(message); else { setVersionFile(null); setVersionNote(''); }
    }} footer={<><Button kind="quiet" onClick={() => setVersionFile(null)} disabled={busy}>Cancel</Button><Button kind="primary" type="submit" disabled={busy}>{busy ? 'Uploading…' : 'Upload version'}</Button></>}>
      <p><strong>{versionFile.name}</strong> <span className="lg-muted">{size(versionFile.size)}</span></p>
      <label className="lg-field lg-wide"><span>What changed</span><input value={versionNote} onChange={(event) => setVersionNote(event.target.value)} maxLength={500} placeholder="Countersigned copy, corrected dates…" /></label>
    </Modal>}
  </>;
}

function EditDocument({ doc, onClose }: { doc: Row; onClose: () => void }) {
  const { patch } = useLegal();
  const [meta, setMeta] = useState(() => ({ title: str(doc.title), category: str(doc.category), status: str(doc.status), effective_date: str(doc.effective_date), expires_on: str(doc.expires_on),
    tags: ((doc.tags as string[]) ?? []).join(', '), access_policy: str(doc.access_policy), description: str(doc.description) }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!meta.title.trim()) { setError('Give the document a title.'); return; }
    if (meta.effective_date && meta.expires_on && meta.expires_on < meta.effective_date) { setError('The expiry date must be after the effective date.'); return; }
    setBusy(true);
    const values: Record<string, unknown> = { title: meta.title.trim(), category: meta.category, status: meta.status, effective_date: meta.effective_date || null, expires_on: meta.expires_on || null,
      tags: parseTags(meta.tags), description: meta.description.trim() };
    if (meta.access_policy !== doc.access_policy) values.access_policy = meta.access_policy;
    const message = await patch('legal_documents', str(doc.id), values, 'Document saved.');
    setBusy(false);
    if (message) setError(message); else onClose();
  };
  return <Modal title="Edit document" wide onClose={onClose} onSubmit={submit} busy={busy}
    footer={<><Button kind="quiet" onClick={onClose} disabled={busy}>Cancel</Button><Button kind="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button></>}>
    <MetaFields meta={meta} setMeta={setMeta} />
    {error && <p className="lg-error" role="alert">{error}</p>}
  </Modal>;
}
