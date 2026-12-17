import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, Download, ExternalLink, Eye, FileText, FolderOpen, Lock, Pencil, Trash2, Upload, UserPlus, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { navigate } from '../../lib/navigate';
import { userFacingError } from '../../lib/userFacingError';
import { useLegal } from './legalStore';
import { MAX_FILE_BYTES } from './legalStore';
import { OPTIONS, formatDate, formatDateTime, humanize, recordHref, todayIso, daysUntil, type Row } from './legalModel';
import {
  A, ActivityFeed, Badge, Button, DataTable, DueText, Empty, FilterSelect, Modal, PageHeader, Panel, RecordLinks, SearchBox, optionLabel, str, useLinkLabel,
} from './LegalUI';

const PREVIEWABLE = /^(application\/pdf|image\/(png|jpe?g|gif|webp)|text\/plain)$/;
const size = (bytes: unknown) => { const n = Number(bytes); if (!n) return ''; return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`; };

export function DocumentsPage({ id }: { id?: string }) {
  if (id) return <DocumentDetail id={id} />;
  return <Library />;
}

function Library() {
  const { data, userName } = useLegal();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [access, setAccess] = useState('');
  const [tag, setTag] = useState('');
  const [expiry, setExpiry] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [contentHits, setContentHits] = useState<Set<string> | null>(null);
  const [uploading, setUploading] = useState(() => new URLSearchParams(window.location.search).get('new') === 'upload');
  const [linkingFile, setLinkingFile] = useState(false);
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

  const tags = useMemo(() => [...new Set(data.documents.flatMap((row) => (Array.isArray(row.tags) ? row.tags : []) as string[]))].sort(), [data.documents]);
  const today = todayIso();
  const lower = term.toLowerCase();
  const rows = data.documents.filter((row) => {
    if (category && row.category !== category) return false;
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
  });
  const filtered = !!(category || status || access || tag || expiry || from || to || term);

  return <>
    <PageHeader title="Document Library" description="Every legal document in one place, with versions, expiry dates, access control and links to the records they support."
      actions={<><Button icon={<FolderOpen />} onClick={() => setLinkingFile(true)}>Link from Files</Button><Button kind="primary" icon={<Upload />} onClick={() => setUploading(true)}>Upload</Button></>} />
    <div className="lg-toolbar lg-wrap">
      <SearchBox value={query} onChange={setQuery} placeholder="Search titles, tags and text inside documents" />
      <FilterSelect label="Category" value={category} onChange={setCategory} options={OPTIONS.documentCategory} all="All categories" />
      <FilterSelect label="Status" value={status} onChange={setStatus} options={OPTIONS.documentStatus} all="All statuses" />
      <FilterSelect label="Access" value={access} onChange={setAccess} options={[{ value: 'workspace', label: 'Everyone with Legal access' }, { value: 'restricted', label: 'Restricted' }]} all="Any access" />
      {tags.length > 0 && <FilterSelect label="Tag" value={tag} onChange={setTag} options={tags.map((value) => ({ value, label: value }))} all="All tags" />}
      <FilterSelect label="Expiry" value={expiry} onChange={setExpiry} options={[{ value: '90', label: 'Expires within 90 days' }, { value: 'expired', label: 'Expired' }, { value: 'none', label: 'No expiry date' }]} all="Any expiry" />
      <label className="lg-filter lg-date"><span>Added from</span><input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label className="lg-filter lg-date"><span>to</span><input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
      {filtered && <Button kind="quiet" onClick={() => { setQuery(''); setCategory(''); setStatus(''); setAccess(''); setTag(''); setExpiry(''); setFrom(''); setTo(''); }}>Clear</Button>}
    </div>
    {term.length >= 3 && <p className="lg-muted lg-tight">Text search covers PDFs and plain text files uploaded to Legal. Scanned images are matched by title and tags only.</p>}
    <Panel>
      <DataTable label="Documents" rows={rows} onOpen={(row) => navigate(`/legal/documents/${row.id}`)} columns={[
        { key: 'title', label: 'Document', render: (row) => <div className="lg-cell-main"><span className="lg-title-inline">{row.access_policy === 'restricted' && <Lock aria-label="Restricted" className="lg-hold-icon" />}<A href={`/legal/documents/${row.id}`}>{str(row.title)}</A></span>
          <span className="lg-muted">{contentHits?.has(row.id) && !`${str(row.title)} ${str(row.description)}`.toLowerCase().includes(lower) ? 'Matched in document text' : ((row.tags as string[]) ?? []).join(', ') || str(row.description).slice(0, 90)}</span></div> },
        { key: 'category', label: 'Category', render: (row) => optionLabel(OPTIONS.documentCategory, row.category) },
        { key: 'status', label: 'Status', render: (row) => <Badge value={str(row.status)} /> },
        { key: 'version', label: 'Version', render: (row) => row.drive_item_id && !Number(row.current_version) ? <span className="lg-muted">In Files</span> : `v${str(row.current_version) || '0'}` },
        { key: 'expires', label: 'Expires', render: (row) => row.expires_on ? <DueText date={row.expires_on} done={row.status === 'superseded' || row.status === 'archived'} /> : <span className="lg-muted">—</span> },
        { key: 'owner', label: 'Owner', render: (row) => userName(row.owner_id) },
        { key: 'added', label: 'Added', render: (row) => formatDate(row.created_at) },
      ]} empty={<Empty title={data.documents.length ? 'No documents match' : 'The library is empty'} action={!data.documents.length ? <Button kind="primary" icon={<Upload />} onClick={() => setUploading(true)}>Upload a document</Button> : undefined}>
        {data.documents.length ? 'Clear a filter or try other words.' : 'Upload formation documents, agreements, certificates and policies. Files already in Flown Files can be linked instead of uploaded again.'}</Empty>} />
    </Panel>
    {uploading && <UploadDialog onClose={() => { setUploading(false); const url = new URL(window.location.href); if (url.searchParams.has('new')) { url.searchParams.delete('new'); window.history.replaceState(window.history.state, '', url); } }} />}
    {linkingFile && <LinkFileDialog onClose={() => setLinkingFile(false)} />}
  </>;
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

function UploadDialog({ onClose }: { onClose: () => void }) {
  const { upload, notify } = useLegal();
  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState(blankMeta);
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

function LinkFileDialog({ onClose }: { onClose: () => void }) {
  const { lookups, data, insert } = useLegal();
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<{ id: string; name: string } | null>(null);
  const [meta, setMeta] = useState(blankMeta);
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
    if (current) {
      const url = await openVersion(current, 'view');
      if (!url) { setPreviewError('The file could not be opened.'); return; }
      setPreview({ url, mime: str(current.mime_type) });
    } else if (drive?.storage_path) {
      const { data: signed, error } = await supabase.storage.from('drive-files').createSignedUrl(drive.storage_path, 300);
      if (error || !signed) { setPreviewError(userFacingError(error, 'The file could not be opened from Files.')); return; }
      setPreview({ url: signed.signedUrl, mime: drive.mime_type ?? '' });
    }
  };
  const download = async (version: Row) => { const url = await openVersion(version, 'download'); if (url) window.open(url, '_blank', 'noopener'); else notify('The file could not be opened.'); };
  const canPreview = PREVIEWABLE.test(str(current?.mime_type ?? drive?.mime_type ?? ''));

  return <>
    <A href="/legal/documents" className="lg-back"><ArrowLeft aria-hidden />Document Library</A>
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
