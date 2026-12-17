import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Check, ChevronRight, Download, ExternalLink, FileText, Link2, Pencil, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { followWorkspaceLink, navigate } from '../../lib/navigate';
import { userFacingError } from '../../lib/userFacingError';
import { useLegal, MAX_FILE_BYTES } from './legalStore';
import {
  KINDS, OPTIONS, formatDate, formatDateTime, humanize, money, recordHref, relativeDue, daysUntil, toValues,
  type Field, type Kind, type KindDef, type Row,
} from './legalModel';

export const str = (value: unknown) => (value == null ? '' : String(value));

// Primitives ---------------------------------------------------------------------------------
export function A({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return <a href={href} className={className ?? 'lg-link'} onClick={(event) => followWorkspaceLink(event, href)}>{children}</a>;
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return <header className="lg-page-head">
    <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
    {actions && <div className="lg-actions">{actions}</div>}
  </header>;
}

export function Panel({ title, actions, children, className, id }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return <section className={`lg-panel ${className ?? ''}`} aria-labelledby={title && id ? id : undefined}>
    {(title || actions) && <header className="lg-panel-head">{title && <h2 id={id}>{title}</h2>}{actions && <div className="lg-actions">{actions}</div>}</header>}
    {children}
  </section>;
}

export function Button({ children, onClick, kind = 'default', disabled, type = 'button', title, icon }: {
  children?: ReactNode; onClick?: () => void; kind?: 'default' | 'primary' | 'danger' | 'quiet'; disabled?: boolean; type?: 'button' | 'submit'; title?: string; icon?: ReactNode;
}) {
  return <button type={type} className={`lg-button lg-${kind}`} onClick={onClick} disabled={disabled} title={title} aria-label={!children ? title : undefined}>{icon}{children}</button>;
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="lg-empty"><strong>{title}</strong>{children && <p>{children}</p>}{action}</div>;
}

const GOOD = new Set(['active', 'compliant', 'signed', 'received', 'filed', 'adopted', 'registered', 'granted', 'paid', 'renewed', 'done', 'approved', 'recognized', 'final', 'licensed', 'exemption_recognized', 'incorporated', 'resolved', 'decided', 'applies_now_ok']);
const WARN = new Set(['pending_signature', 'renewal_due', 'in_progress', 'awaiting_verification', 'requested', 'pending', 'submitted', 'under_review', 'investigating', 'awaiting_response', 'mitigating', 'preparing', 'open', 'onboarding', 'nominated', 'changes_requested', 'medium', 'formation_in_progress', 'exemption_pending', 'quote', 'soon', 'future_operations']);
const BAD = new Set(['expired', 'non_compliant', 'missing', 'critical', 'high', 'overdue', 'denied', 'declined', 'cancelled', 'revoked', 'abandoned']);
const INFO = new Set(['internal_review', 'legal_review', 'applicable', 'applies_now', 'review', 'sponsored', 'fiscally_sponsored_project']);
export function Badge({ value, label }: { value: string; label?: string }) {
  const tone = BAD.has(value) ? 'bad' : WARN.has(value) ? 'warn' : GOOD.has(value) ? 'good' : INFO.has(value) ? 'info' : 'neutral';
  return <span className="lg-badge" data-tone={tone}>{label ?? humanize(value)}</span>;
}

export function DueText({ date, done }: { date: unknown; done?: boolean }) {
  if (!date) return <span className="lg-muted">No date</span>;
  const days = daysUntil(str(date));
  return <span className="lg-due" data-tone={done ? undefined : days < 0 ? 'bad' : days <= 14 ? 'warn' : undefined}>
    {formatDate(date)}{!done && <small>{relativeDue(str(date))}</small>}
  </span>;
}

export function Tabs({ tabs, value, onChange, label }: { tabs: { id: string; label: string; count?: number }[]; value: string; onChange: (id: string) => void; label: string }) {
  return <div className="lg-tabs" role="tablist" aria-label={label}>
    {tabs.map((tab) => <button key={tab.id} type="button" role="tab" aria-selected={tab.id === value} onClick={() => onChange(tab.id)}>
      {tab.label}{tab.count != null && <span>{tab.count}</span>}
    </button>)}
  </div>;
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return <label className="lg-search"><Search aria-hidden /><input type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} aria-label={placeholder} /></label>;
}

export function FilterSelect({ label, value, onChange, options, all = 'All' }: { label: string; value: string; onChange: (value: string) => void; options: readonly { value: string; label: string }[]; all?: string }) {
  return <label className="lg-filter"><span className="lg-sr">{label}</span>
    <select value={value} onChange={(event) => onChange(event.target.value)} aria-label={label}>
      <option value="">{all}</option>
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  </label>;
}

// Tables -------------------------------------------------------------------------------------
export type Column = { key: string; label: string; render: (row: Row) => ReactNode; className?: string };
export function DataTable({ columns, rows, onOpen, empty, label, selectedId }: { columns: Column[]; rows: Row[]; onOpen?: (row: Row) => void; empty: ReactNode; label: string; selectedId?: string | null }) {
  if (!rows.length) return <>{empty}</>;
  return <div className="lg-table-wrap">
    <table className="lg-table" aria-label={label}>
      <thead><tr>{columns.map((column) => <th key={column.key} scope="col" className={column.className}>{column.label}</th>)}{onOpen && <th scope="col"><span className="lg-sr">Open</span></th>}</tr></thead>
      <tbody>{rows.map((row) => <tr key={row.id} data-selected={row.id === selectedId || undefined} onClick={onOpen ? (event) => { if (!(event.target as HTMLElement).closest('a,button,input,select')) onOpen(row); } : undefined}>
        {columns.map((column) => <td key={column.key} className={column.className} data-label={column.label}>{column.render(row)}</td>)}
        {onOpen && <td className="lg-open-cell"><button type="button" className="lg-icon-button" aria-label={`Open ${str(row.title ?? row.name ?? row.full_name ?? row.provider ?? 'record')}`} onClick={() => onOpen(row)}><ChevronRight /></button></td>}
      </tr>)}</tbody>
    </table>
  </div>;
}

// Lookups and display -------------------------------------------------------------------------
export function useChoices() {
  const { data, lookups, users } = useLegal();
  return useMemo(() => ({
    user: users.filter((user) => user.accountStatus !== 'removed').map((user) => ({ value: user.id, label: user.name })),
    org: lookups.orgs.map((row) => ({ value: row.id, label: row.name })),
    contact: lookups.contacts.map((row) => ({ value: row.id, label: row.email ? `${row.name} · ${row.email}` : row.name })),
    grant: lookups.grants.map((row) => ({ value: row.id, label: row.name })),
    project: lookups.projects.map((row) => ({ value: row.id, label: row.name })),
    meeting: lookups.meetings.map((row) => ({ value: row.id, label: `${row.topic}${row.starts_at ? ` · ${formatDate(row.starts_at)}` : ''}` })),
    flown_record: lookups.flownRecords.map((row) => ({ value: row.id, label: `${row.title} · ${humanize(row.record_type)}` })),
    document: data.documents.map((row) => ({ value: row.id, label: `${str(row.title)} · ${humanize(str(row.category))}` })),
    contract: data.contracts.map((row) => ({ value: row.id, label: `${str(row.reference_number)} · ${str(row.name)}` })),
    policy: data.policies.map((row) => ({ value: row.id, label: `${str(row.provider)}${row.policy_number ? ` · ${row.policy_number}` : ''}` })),
    matter: data.matters.map((row) => ({ value: row.id, label: `${str(row.reference_number)} · ${str(row.title)}` })),
    entity: data.entities.map((row) => ({ value: row.id, label: str(row.name) })),
  }), [data, lookups, users]);
}
type Choices = ReturnType<typeof useChoices>;

export function useDisplay() {
  const choices = useChoices();
  return (field: Field, value: unknown): ReactNode => {
    if (value == null || value === '' || (Array.isArray(value) && !value.length)) return <span className="lg-muted">Not recorded</span>;
    switch (field.type) {
      case 'date': return formatDate(value);
      case 'bool': return value ? 'Yes' : 'No';
      case 'number': return field.key.includes('amount') || ['value', 'premium'].includes(field.key) ? money(value) : str(value);
      case 'tags': return <span className="lg-tags">{(value as string[]).map((tag) => <span key={tag}>{tag}</span>)}</span>;
      case 'reminders': return `${(value as number[]).join(', ')} days before`;
      case 'select': return field.options?.find((option) => option.value === str(value))?.label ?? humanize(str(value));
      case 'text': case 'textarea': case 'email': return <span className="lg-pre">{str(value)}</span>;
      default: {
        const list = (choices as Record<string, { value: string; label: string }[]>)[field.type] ?? [];
        const label = list.find((option) => option.value === str(value))?.label;
        if (field.type === 'document' && label) return <A href={`/legal/documents/${str(value)}`}>{label}</A>;
        if (field.type === 'contract' && label) return <A href={`/legal/contracts/${str(value)}`}>{label}</A>;
        if (field.type === 'matter' && label) return <A href={`/legal/matters/${str(value)}`}>{label}</A>;
        return label ?? <span className="lg-muted">Not available to you</span>;
      }
    }
  };
}

export function FieldGrid({ def, row, skip = [] }: { def: KindDef; row: Row; skip?: string[] }) {
  const display = useDisplay();
  const values = toValues(def, row);
  return <dl className="lg-fields">{def.fields.filter((field) => !skip.includes(field.key) && (!field.when || field.when(values))).map((field) =>
    <div key={field.key} className={field.wide ? 'lg-wide' : undefined}><dt>{field.label}</dt><dd>{display(field, row[field.key])}</dd></div>)}</dl>;
}

// Dialogs -------------------------------------------------------------------------------------
export function Modal({ title, onClose, children, wide, footer, onSubmit, busy }: {
  title: string; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode; onSubmit?: (event: FormEvent) => void; busy?: boolean;
}) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('input:not([type=hidden]),select,textarea,button:not(.lg-modal-close)')?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); previous?.focus?.(); };
  }, [onClose, busy]);
  const body = <>
    <header><h2 id={id}>{title}</h2><button type="button" className="lg-icon-button lg-modal-close" aria-label="Close" onClick={onClose} disabled={busy}><X /></button></header>
    <div className="lg-modal-body">{children}</div>
    {footer && <footer>{footer}</footer>}
  </>;
  return <div className="lg-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <div ref={ref} className="lg-modal" data-wide={wide || undefined} role="dialog" aria-modal="true" aria-labelledby={id}>
      {onSubmit ? <form onSubmit={onSubmit} noValidate>{body}</form> : body}
    </div>
  </div>;
}

export function FieldInput({ field, value, onChange, choices, id }: { field: Field; value: string; onChange: (value: string) => void; choices: Choices; id: string }) {
  const help = field.help ? `${id}-help` : undefined;
  if (field.type === 'bool') return <label className="lg-check lg-wide"><input id={id} type="checkbox" checked={value === 'true'} onChange={(event) => onChange(event.target.checked ? 'true' : 'false')} aria-describedby={help} /><span>{field.label}</span>{field.help && <small id={help}>{field.help}</small>}</label>;
  let control: ReactNode;
  if (field.type === 'textarea') control = <textarea id={id} rows={field.key === 'body' ? 12 : 3} value={value} onChange={(event) => onChange(event.target.value)} placeholder={field.placeholder} aria-describedby={help} />;
  else if (field.type === 'select') control = <select id={id} value={value} onChange={(event) => onChange(event.target.value)} aria-describedby={help}>
    {!field.required && <option value="">Not set</option>}
    {field.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
  </select>;
  else if (['text', 'email', 'date', 'number', 'tags', 'reminders'].includes(field.type)) control = <input id={id}
    type={field.type === 'email' ? 'email' : field.type === 'date' ? 'date' : field.type === 'number' ? 'number' : 'text'}
    min={field.type === 'number' ? 0 : undefined} step={field.type === 'number' ? 'any' : undefined}
    value={value} onChange={(event) => onChange(event.target.value)} placeholder={field.placeholder} maxLength={field.max} aria-describedby={help} />;
  else {
    const list = (choices as Record<string, { value: string; label: string }[]>)[field.type] ?? [];
    control = <select id={id} value={value} onChange={(event) => onChange(event.target.value)} aria-describedby={help}>
      <option value="">{list.length ? 'None' : 'Nothing to choose yet'}</option>
      {list.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      {value && !list.some((option) => option.value === value) && <option value={value}>Current selection</option>}
    </select>;
  }
  return <label className={`lg-field ${field.wide ? 'lg-wide' : ''}`} htmlFor={id}>
    <span>{field.label}{field.required && <em aria-hidden> *</em>}</span>{control}{field.help && <small id={help}>{field.help}</small>}
  </label>;
}

export function RecordForm({ kind, record, fixed, preset, title, onClose, onSaved }: { kind: Kind; record?: Row | null; fixed?: Record<string, unknown>; preset?: Record<string, string>; title?: string; onClose: () => void; onSaved?: (row: Row) => void }) {
  const { save } = useLegal();
  const def = KINDS[kind];
  const choices = useChoices();
  const [values, setValues] = useState(() => toValues(def, record ?? null, record ? {} : preset));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const base = useId();
  const { lookups } = useLegal();
  const contactChoices = useMemo(() => {
    if (!values.organization_id) return choices;
    const allowed = new Set(lookups.contacts.filter((contact) => contact.organization_id === values.organization_id).map((contact) => contact.id));
    return { ...choices, contact: choices.contact.filter((option) => allowed.has(option.value) || option.value === values.contact_id) };
  }, [choices, lookups.contacts, values.organization_id, values.contact_id]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const result = await save(kind, values, record, fixed);
    setBusy(false);
    if (result.error) { setError(result.error); return; }
    onClose();
    if (result.row) onSaved?.(result.row);
  };
  return <Modal title={title ?? `${record ? 'Edit' : 'New'} ${def.noun}`} onClose={onClose} onSubmit={submit} busy={busy} wide={def.fields.length > 8}
    footer={<><Button kind="quiet" onClick={onClose} disabled={busy}>Cancel</Button><Button kind="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : record ? 'Save changes' : `Add ${def.noun}`}</Button></>}>
    <div className="lg-form-grid">
      {def.fields.filter((field) => !field.when || field.when(values)).map((field) =>
        <FieldInput key={field.key} id={`${base}-${field.key}`} field={field} value={values[field.key] ?? ''} choices={contactChoices}
          onChange={(value) => { setValues((current) => ({ ...current, [field.key]: value })); setError(''); }} />)}
    </div>
    {error && <p className="lg-error" role="alert">{error}</p>}
  </Modal>;
}

// Side panel ---------------------------------------------------------------------------------
export function Drawer({ title, subtitle, onClose, children, actions }: { title: ReactNode; subtitle?: ReactNode; onClose: () => void; children: ReactNode; actions?: ReactNode }) {
  const id = useId();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !document.querySelector('.lg-overlay')) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return <aside className="lg-drawer" aria-labelledby={id}>
    <header><div><h2 id={id}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><button type="button" className="lg-icon-button" aria-label="Close panel" onClick={onClose}><X /></button></header>
    {actions && <div className="lg-drawer-actions">{actions}</div>}
    <div className="lg-drawer-body">{children}</div>
  </aside>;
}

/** Standard record panel: fields, documents, links, tasks and activity. */
export function RecordDetail({ kind, row, children, skip, canDelete = true, onDeleted, extraActions }: {
  kind: Kind; row: Row; children?: ReactNode; skip?: string[]; canDelete?: boolean; onDeleted?: () => void; extraActions?: ReactNode;
}) {
  const { openForm, remove } = useLegal();
  const def = KINDS[kind];
  return <>
    <div className="lg-detail-actions">
      <Button icon={<Pencil />} onClick={() => openForm({ kind, record: row })}>Edit</Button>
      {extraActions}
      {canDelete && <Button kind="danger" icon={<Trash2 />} onClick={async () => { if (await remove(kind, row)) onDeleted?.(); }}>Delete</Button>}
    </div>
    {children}
    <FieldGrid def={def} row={row} skip={skip} />
    {def.link && <RecordDocuments type={def.link} id={row.id} />}
    {def.link && <RecordLinks type={def.link} id={row.id} />}
    {def.link && <RecordTasks type={def.link} id={row.id} />}
    <ActivityFeed ids={[row.id]} />
  </>;
}

// Documents attached to a record ----------------------------------------------------------------
const CATEGORY_FOR: Record<string, string> = {
  contract: 'contracts', governance: 'governance', board_member: 'governance', entity: 'governance', compliance: 'compliance', policy: 'insurance',
  risk: 'insurance', claim: 'insurance', matter: 'incidents', hold: 'incidents', ip: 'ip', person: 'personnel',
};
/** Personnel and incident files hold personal details, so they start restricted to the uploader. */
const RESTRICTED_BY_DEFAULT = new Set(['person', 'matter', 'hold']);

export function RecordDocuments({ type, id, title = 'Documents' }: { type: string; id: string; title?: string }) {
  const { data, upload, link, unlink, notify } = useLegal();
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const links = data.links.filter((row) => row.source_type === type && row.source_id === id && row.target_type === 'document');
  const docs = links.map((row) => ({ link: row, doc: data.documents.find((doc) => doc.id === row.target_id) }));
  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    for (const file of [...files]) {
      const result = await upload(file, { title: file.name.replace(/\.[^.]+$/, ''), category: CATEGORY_FOR[type] ?? 'other', access_policy: RESTRICTED_BY_DEFAULT.has(type) ? 'restricted' : 'workspace' }, { type, id });
      if (result.error) notify(result.error);
      else if (result.duplicateOf) {
        const message = await link(type, id, 'document', result.duplicateOf.id);
        notify(message ?? `${file.name} is already in the library as “${str(result.duplicateOf.title)}”, so it was linked instead of stored again.`);
      }
    }
    setBusy(false);
  };
  return <section className="lg-subsection">
    <header><h3>{title}</h3><div className="lg-actions">
      <Button icon={<Link2 />} onClick={() => setPicking(true)}>Link existing</Button>
      <Button icon={<Upload />} disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Uploading…' : 'Upload'}</Button>
      <input ref={input} type="file" multiple hidden onChange={(event) => { void onFiles(event.currentTarget.files); event.currentTarget.value = ''; }} aria-label="Upload documents" />
    </div></header>
    {docs.length ? <ul className="lg-rows">{docs.map(({ link: row, doc }) => <li key={row.id}>
      <FileText aria-hidden />
      {doc ? <A href={`/legal/documents/${doc.id}`}>{str(doc.title)}</A> : <span className="lg-muted">Restricted document</span>}
      {doc && <span className="lg-muted">{humanize(str(doc.status))} · v{str(doc.current_version) || '—'}</span>}
      <button type="button" className="lg-icon-button" aria-label="Remove link" onClick={() => void unlink(row)}><X /></button>
    </li>)}</ul> : <p className="lg-muted">No documents attached. Files up to {MAX_FILE_BYTES / 1024 / 1024} MB.</p>}
    {picking && <PickDocument exclude={links.map((row) => str(row.target_id))} onClose={() => setPicking(false)} onPick={async (docId) => { const message = await link(type, id, 'document', docId); if (message) notify(message); setPicking(false); }} />}
  </section>;
}

export function PickDocument({ exclude, onClose, onPick }: { exclude: string[]; onClose: () => void; onPick: (id: string) => void }) {
  const { data } = useLegal();
  const [query, setQuery] = useState('');
  const rows = data.documents.filter((row) => !exclude.includes(row.id) && str(row.title).toLowerCase().includes(query.trim().toLowerCase())).slice(0, 50);
  return <Modal title="Link a document" onClose={onClose}>
    <SearchBox value={query} onChange={setQuery} placeholder="Search the document library" />
    {rows.length ? <ul className="lg-pick">{rows.map((row) => <li key={row.id}><button type="button" onClick={() => onPick(row.id)}>
      <FileText aria-hidden /><span><strong>{str(row.title)}</strong><small>{humanize(str(row.category))} · {humanize(str(row.status))}</small></span></button></li>)}</ul>
      : <p className="lg-muted">No matching documents. Upload one from this record instead.</p>}
  </Modal>;
}

// Links to the rest of Flown ------------------------------------------------------------------
const LINK_TARGETS: { value: string; label: string; choice: keyof Choices | null }[] = [
  { value: 'crm_organization', label: 'Company', choice: 'org' }, { value: 'crm_contact', label: 'Contact', choice: 'contact' },
  { value: 'grant', label: 'Grant', choice: 'grant' }, { value: 'project', label: 'Project', choice: 'project' },
  { value: 'meeting', label: 'Meeting', choice: 'meeting' }, { value: 'flown_record', label: 'Operations record', choice: 'flown_record' },
  { value: 'profile', label: 'Person in Flown', choice: 'user' }, { value: 'contract', label: 'Contract', choice: 'contract' },
  { value: 'policy', label: 'Insurance policy', choice: 'policy' }, { value: 'matter', label: 'Incident or matter', choice: 'matter' },
];
export function useLinkLabel() {
  const choices = useChoices();
  const { data } = useLegal();
  return (type: string, id: string): { label: string; href: string | null; kind: string } => {
    const target = LINK_TARGETS.find((item) => item.value === type);
    const list = target?.choice ? (choices[target.choice] as { value: string; label: string }[]) : [];
    const label = list.find((option) => option.value === id)?.label;
    const external: Record<string, string> = {
      crm_organization: `/crm/companies?company=${id}`, crm_contact: `/crm/contacts?contact=${id}`, grant: `/company/grants/${id}`, meeting: '/meetings',
    };
    const ownRecord = ['contract', 'policy', 'matter', 'compliance', 'governance', 'ip', 'person', 'document', 'risk', 'claim'].includes(type);
    const ownLabel = ownRecord ? str(({
      compliance: data.compliance, governance: data.governance, ip: data.ip, person: data.people, document: data.documents, risk: data.risks, claim: data.claims,
    } as Record<string, Row[]>)[type]?.find((row) => row.id === id)?.[type === 'person' ? 'full_name' : type === 'compliance' ? 'name' : 'title']) : '';
    return { label: label ?? (ownLabel || 'Not available to you'), href: ownRecord ? recordHref(type, id, data) : external[type] ?? null, kind: target?.label ?? humanize(type) };
  };
}

export function RecordLinks({ type, id, incoming: showIncoming = true }: { type: string; id: string; incoming?: boolean }) {
  const { data, link, unlink, notify } = useLegal();
  const choices = useChoices();
  const labelFor = useLinkLabel();
  const [adding, setAdding] = useState(false);
  const [target, setTarget] = useState('crm_organization');
  const [targetId, setTargetId] = useState('');
  const outgoing = data.links.filter((row) => row.source_type === type && row.source_id === id && row.target_type !== 'document');
  const incoming = showIncoming ? data.links.filter((row) => row.target_type === type && row.target_id === id) : [];
  const options = (LINK_TARGETS.find((item) => item.value === target)?.choice ? choices[LINK_TARGETS.find((item) => item.value === target)!.choice!] : []) as { value: string; label: string }[];
  return <section className="lg-subsection">
    <header><h3>Related records</h3><Button icon={<Plus />} onClick={() => setAdding(true)}>Link record</Button></header>
    {outgoing.length + incoming.length ? <ul className="lg-rows">
      {outgoing.map((row) => { const info = labelFor(str(row.target_type), str(row.target_id)); return <li key={row.id}>
        <Link2 aria-hidden /><span className="lg-muted">{info.kind}</span>{info.href ? <A href={info.href}>{info.label}</A> : <span>{info.label}</span>}
        <button type="button" className="lg-icon-button" aria-label="Remove link" onClick={() => void unlink(row)}><X /></button></li>; })}
      {incoming.map((row) => { const info = labelFor(str(row.source_type), str(row.source_id)); return <li key={row.id}>
        <Link2 aria-hidden /><span className="lg-muted">{info.kind}</span>{info.href ? <A href={info.href}>{info.label}</A> : <span>{info.label}</span>}</li>; })}
    </ul> : <p className="lg-muted">Not linked to companies, grants, projects, meetings or operations yet.</p>}
    {adding && <Modal title="Link a related record" onClose={() => setAdding(false)} onSubmit={async (event) => {
      event.preventDefault();
      if (!targetId) { notify('Choose a record to link.'); return; }
      const message = await link(type, id, target, targetId);
      if (message) notify(message); else { setAdding(false); setTargetId(''); }
    }} footer={<><Button kind="quiet" onClick={() => setAdding(false)}>Cancel</Button><Button kind="primary" type="submit">Link</Button></>}>
      <div className="lg-form-grid">
        <label className="lg-field"><span>Record type</span><select value={target} onChange={(event) => { setTarget(event.target.value); setTargetId(''); }}>
          {LINK_TARGETS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
        <label className="lg-field"><span>Record</span><select value={targetId} onChange={(event) => setTargetId(event.target.value)}>
          <option value="">{options.length ? 'Choose…' : 'Nothing available'}</option>
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
      </div>
    </Modal>}
  </section>;
}

// Tasks ----------------------------------------------------------------------------------------
export function RecordTasks({ type, id }: { type: string; id: string }) {
  const { data, openForm, patch, userName } = useLegal();
  const tasks = data.tasks.filter((row) => row.source_type === type && row.source_id === id);
  return <section className="lg-subsection">
    <header><h3>Tasks</h3><Button icon={<Plus />} onClick={() => openForm({ kind: 'task', fixed: { source_type: type, source_id: id } })}>Add task</Button></header>
    {tasks.length ? <ul className="lg-rows">{tasks.map((row) => <li key={row.id} data-done={row.status === 'done' || undefined}>
      <button type="button" className="lg-tick" aria-pressed={row.status === 'done'} aria-label={row.status === 'done' ? `Reopen ${str(row.title)}` : `Complete ${str(row.title)}`}
        onClick={() => void patch('legal_tasks', row.id, { status: row.status === 'done' ? 'open' : 'done' }, row.status === 'done' ? 'Task reopened.' : 'Task completed.')}><Check /></button>
      <button type="button" className="lg-row-title" onClick={() => openForm({ kind: 'task', record: row })}>{str(row.title)}</button>
      <span className="lg-muted">{row.owner_id ? userName(row.owner_id) : 'Unassigned'}{row.due_on ? ` · ${formatDate(row.due_on)}` : ''}</span>
      {row.priority === 'high' && <Badge value="high" label="High" />}
    </li>)}</ul> : <p className="lg-muted">No tasks.</p>}
  </section>;
}

// Activity -------------------------------------------------------------------------------------
export type AuditEvent = { id: number; occurred_at: string; actor_id: string | null; actor_name: string; action: string; record_type: string; record_id: string | null; record_label: string; changes: Record<string, unknown> };
const ACTION_LABEL: Record<string, string> = {
  create: 'Created', update: 'Updated', delete: 'Deleted', status_change: 'Status changed', upload: 'Uploaded a file', signature: 'Signature recorded',
  approval: 'Review decision', permission_change: 'Access changed', compliance_review: 'Compliance reviewed', access: 'Viewed restricted record',
};
export const actionLabel = (action: string) => ACTION_LABEL[action] ?? humanize(action);
const HIDDEN_CHANGE = new Set(['id', 'created_at', 'updated_at', 'created_by', 'content_text', 'search']);
export function describeChanges(event: AuditEvent): string {
  const changes = event.changes ?? {};
  if (event.action === 'access') return `Purpose: ${humanize(str((changes as Record<string, unknown>).purpose))}`;
  if (event.action === 'update' || event.action === 'status_change' || event.action === 'approval') {
    return Object.entries(changes).filter(([key]) => !HIDDEN_CHANGE.has(key)).slice(0, 4).map(([key, value]) => {
      const change = value as { from?: unknown; to?: unknown };
      const show = (item: unknown) => item == null || item === '' ? 'blank' : Array.isArray(item) ? item.join(', ') : typeof item === 'string' ? humanize(item).slice(0, 60) : String(item);
      return `${humanize(key)}: ${show(change.from)} → ${show(change.to)}`;
    }).join(' · ');
  }
  return '';
}

export function ActivityFeed({ ids, title = 'Activity', limit = 50 }: { ids: string[]; title?: string; limit?: number }) {
  const { data } = useLegal();
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [error, setError] = useState('');
  const key = ids.join(',');
  const stamp = data.links.length + data.tasks.length + data.documents.length + data.versions.length;
  useEffect(() => {
    let live = true;
    if (!key) { setEvents([]); return; }
    void supabase.from('legal_audit_events').select('*').in('record_id', key.split(',')).order('id', { ascending: false }).limit(limit).then(({ data: rows, error: failure }) => {
      if (!live) return;
      if (failure) setError(userFacingError(failure, 'Activity could not be loaded.'));
      else { setEvents((rows ?? []) as AuditEvent[]); setError(''); }
    });
    return () => { live = false; };
  }, [key, limit, stamp]);
  return <section className="lg-subsection">
    <header><h3>{title}</h3></header>
    {error ? <p className="lg-error">{error}</p> : <ActivityFeedList events={events} />}
  </section>;
}

export function ActivityFeedList({ events }: { events: AuditEvent[] | null }) {
  if (!events) return <p className="lg-muted">Loading activity…</p>;
  if (!events.length) return <p className="lg-muted">No activity recorded yet.</p>;
  return <ol className="lg-activity">
    {events.map((event) => <li key={event.id}><span className="lg-dot" data-action={event.action} aria-hidden />
      <div><p><strong>{event.actor_name || 'System'}</strong> {actionLabel(event.action).toLowerCase()}{event.record_label ? <> · {event.record_label}</> : null}
        <span className="lg-muted"> · {humanize(event.record_type)}</span></p>
        {describeChanges(event) && <p className="lg-muted">{describeChanges(event)}</p>}
        <time dateTime={event.occurred_at}>{formatDateTime(event.occurred_at)}</time></div></li>)}
  </ol>;
}

// Files ----------------------------------------------------------------------------------------
export function VersionActions({ version }: { version: Row }) {
  const { openVersion } = useLegal();
  return <span className="lg-actions">
    <button type="button" className="lg-icon-button" aria-label={`Open ${str(version.file_name)}`} onClick={async () => { const url = await openVersion(version, 'view'); if (url) window.open(url, '_blank', 'noopener'); }}><ExternalLink /></button>
    <button type="button" className="lg-icon-button" aria-label={`Download ${str(version.file_name)}`} onClick={async () => { const url = await openVersion(version, 'download'); if (url) window.location.assign(url); }}><Download /></button>
  </span>;
}

export const goTo = (href: string) => navigate(href);
export const focusParam = () => new URLSearchParams(window.location.search).get('focus');
export function setFocusParam(id: string | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set('focus', id); else url.searchParams.delete('focus');
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}`);
}

export const optionLabel = (options: readonly { value: string; label: string }[], value: unknown) => options.find((option) => option.value === str(value))?.label ?? humanize(str(value));
export { OPTIONS };
