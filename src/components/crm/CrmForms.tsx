import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { User } from '../../types';
import {
  ACTIVITY_KINDS, LIFECYCLES, ORG_CATEGORIES, PIPELINES, PIPELINE_IDS, firstStage, humanize,
  type CrmContract, type CrmOpportunity, type CrmOrganization, type CrmPerson, type Pipeline,
} from './crmModel';

type Values = Record<string, string>;
export type GrantOption = { id: string; name: string };
type Submit = (values: Values) => Promise<string | null>;

export function CrmDialog({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog ref={ref} className={`crm-dialog${wide ? ' crm-dialog-wide' : ''}`} aria-labelledby="crm-dialog-title" onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header><h2 id="crm-dialog-title">{title}</h2><button type="button" className="crm-icon-button" aria-label="Close dialog" onClick={onClose}><X /></button></header>
    {children}
  </dialog>;
}

function FormShell({ title, submitLabel, initial, onClose, onSubmit, children, wide }: {
  title: string; submitLabel: string; initial: Values; onClose: () => void; onSubmit: Submit; wide?: boolean;
  children: (values: Values, set: (key: string, value: string) => void) => ReactNode;
}) {
  const [values, setValues] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key: string, value: string) => setValues((current) => ({ ...current, [key]: value }));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    const result = await onSubmit(values);
    setBusy(false);
    if (result) setError(result);
  };
  return <CrmDialog title={title} onClose={onClose} wide={wide}>
    <form onSubmit={submit} noValidate={false}>
      <div className="crm-form-grid">{children(values, set)}</div>
      {error && <p role="alert" className="crm-form-error">{error}</p>}
      <footer><button type="button" className="crm-button" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="submit" className="crm-button crm-primary" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button></footer>
    </form>
  </CrmDialog>;
}

type FieldProps = { name: string; label: string; values: Values; set: (key: string, value: string) => void; type?: string; required?: boolean; wide?: boolean; max?: number };
function Field({ name, label, values, set, type = 'text', required, wide, max = 300 }: FieldProps) {
  return <label className={wide ? 'crm-field crm-span' : 'crm-field'}><span>{label}{required && <em aria-hidden="true"> *</em>}</span>
    {type === 'textarea'
      ? <textarea rows={3} maxLength={10000} value={values[name] ?? ''} onChange={(event) => set(name, event.target.value)} />
      : <input type={type} required={required} maxLength={type === 'text' || type === 'email' || type === 'tel' || type === 'url' ? max : undefined}
        min={type === 'number' ? 0 : undefined} step={type === 'number' ? 'any' : undefined}
        value={values[name] ?? ''} onChange={(event) => set(name, event.target.value)} />}
  </label>;
}
function Select({ name, label, values, set, options, empty, wide }: Omit<FieldProps, 'type'> & { options: { value: string; label: string }[]; empty?: string }) {
  return <label className={wide ? 'crm-field crm-span' : 'crm-field'}><span>{label}</span>
    <select value={values[name] ?? ''} onChange={(event) => set(name, event.target.value)}>
      {empty !== undefined && <option value="">{empty}</option>}
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  </label>;
}

const text = (value: string | null | undefined) => value ?? '';

export function ContactForm({ record, orgs, defaults, onClose, onSubmit }: { record?: CrmPerson; orgs: CrmOrganization[]; defaults?: Values; onClose: () => void; onSubmit: Submit }) {
  const initial: Values = record ? {
    name: record.name, email: text(record.email), phone: text(record.phone), role_title: text(record.role_title),
    organization_id: text(record.organization_id), lifecycle: record.lifecycle ?? 'active', pipeline: text(record.pipeline),
    source: text(record.source), location: text(record.location), notes: text(record.notes),
  } : { lifecycle: 'lead', ...defaults };
  return <FormShell title={record ? 'Edit contact' : 'New contact'} submitLabel={record ? 'Save contact' : 'Add contact'} initial={initial} onClose={onClose} onSubmit={onSubmit}>
    {(values, set) => <>
      <Field name="name" label="Name" values={values} set={set} required wide max={200} />
      <Field name="email" label="Email" type="email" values={values} set={set} />
      <Field name="phone" label="Phone" type="tel" values={values} set={set} />
      <Field name="role_title" label="Role or title" values={values} set={set} />
      <Select name="organization_id" label="Company" values={values} set={set} empty="No company" options={orgs.map((org) => ({ value: org.id, label: org.name }))} />
      <Select name="lifecycle" label="Status" values={values} set={set} options={LIFECYCLES.map(({ id, label }) => ({ value: id, label }))} />
      <Select name="pipeline" label="Interested in" values={values} set={set} empty="Not set" options={PIPELINE_IDS.map((id) => ({ value: id, label: PIPELINES[id].label }))} />
      <Field name="source" label="Source" values={values} set={set} max={120} />
      <Field name="location" label="Location" values={values} set={set} max={200} />
      <Field name="notes" label="Notes" type="textarea" values={values} set={set} wide />
    </>}
  </FormShell>;
}

export function CompanyForm({ record, onClose, onSubmit }: { record?: CrmOrganization; onClose: () => void; onSubmit: Submit }) {
  const initial: Values = record ? {
    name: record.name, category: record.category, website: text(record.website), phone: text(record.phone),
    address: text(record.address), industry: text(record.industry), notes: text(record.notes),
  } : { category: 'prospect' };
  return <FormShell title={record ? 'Edit company' : 'New company'} submitLabel={record ? 'Save company' : 'Add company'} initial={initial} onClose={onClose} onSubmit={onSubmit}>
    {(values, set) => <>
      <Field name="name" label="Name" values={values} set={set} required wide max={200} />
      <Select name="category" label="Type" values={values} set={set} options={ORG_CATEGORIES.map((id) => ({ value: id, label: humanize(id) }))} />
      <Field name="industry" label="Industry" values={values} set={set} />
      <Field name="website" label="Website" values={values} set={set} />
      <Field name="phone" label="Phone" type="tel" values={values} set={set} />
      <Field name="address" label="Address" values={values} set={set} wide />
      <Field name="notes" label="Notes" type="textarea" values={values} set={set} wide />
    </>}
  </FormShell>;
}

export function OpportunityForm({ record, convertFrom, orgs, contacts, users, grants, defaults, onClose, onSubmit }: {
  record?: CrmOpportunity; convertFrom?: CrmPerson; orgs: CrmOrganization[]; contacts: CrmPerson[]; users: User[]; grants: GrantOption[] | null;
  defaults?: Values; onClose: () => void; onSubmit: Submit;
}) {
  const startPipeline = (record?.pipeline ?? convertFrom?.pipeline ?? defaults?.pipeline ?? 'customer') as Pipeline;
  const initial: Values = record ? {
    pipeline: record.pipeline, name: record.name, stage: record.stage, organization_id: text(record.organization_id),
    contact_id: text(record.contact_id), owner_id: text(record.owner_id), amount: record.amount == null ? '' : String(record.amount),
    currency: record.currency, in_kind: text(record.in_kind), expected_close: text(record.expected_close), next_step: text(record.next_step),
    next_step_due: text(record.next_step_due), source: text(record.source), grant_id: text(record.grant_id), notes: text(record.notes),
    lost_reason: text(record.lost_reason), ...Object.fromEntries(Object.entries(record.details ?? {}).map(([key, value]) => [`detail:${key}`, String(value)])),
  } : {
    pipeline: startPipeline, stage: firstStage(startPipeline), currency: 'USD',
    name: convertFrom ? `${convertFrom.name} — ${PIPELINES[startPipeline].record.toLowerCase()}` : '',
    organization_id: text(convertFrom?.organization_id), contact_id: text(convertFrom?.id), source: text(convertFrom?.source),
    ...defaults,
  };
  const title = record ? 'Edit opportunity' : convertFrom ? `Convert ${convertFrom.name}` : 'New opportunity';
  return <FormShell wide title={title} submitLabel={record ? 'Save opportunity' : convertFrom ? 'Convert to opportunity' : 'Create opportunity'} initial={initial} onClose={onClose} onSubmit={onSubmit}>
    {(values, set) => {
      const pipeline = (values.pipeline || 'customer') as Pipeline;
      const config = PIPELINES[pipeline];
      const people = values.organization_id ? contacts.filter((person) => person.organization_id === values.organization_id || person.id === values.contact_id) : contacts;
      return <>
        {convertFrom && <p className="crm-span crm-form-note">{convertFrom.name} becomes an active contact and the primary contact on this opportunity.</p>}
        <label className="crm-field"><span>Pipeline</span>
          <select value={pipeline} disabled={!!record} onChange={(event) => { const next = event.target.value as Pipeline; set('pipeline', next); set('stage', firstStage(next)); }}>
            {PIPELINE_IDS.map((id) => <option key={id} value={id}>{PIPELINES[id].label}</option>)}
          </select>
        </label>
        <Select name="stage" label="Stage" values={values} set={set} options={config.stages.map(({ id, label }) => ({ value: id, label }))} />
        <Field name="name" label="Opportunity name" values={values} set={set} required wide max={200} />
        <Select name="organization_id" label="Company" values={values} set={set} empty="No company" options={orgs.map((org) => ({ value: org.id, label: org.name }))} />
        <Select name="contact_id" label="Primary contact" values={values} set={set} empty="No contact" options={people.map((person) => ({ value: person.id, label: person.name }))} />
        <Select name="owner_id" label="Owner" values={values} set={set} empty="Unassigned" options={users.map((user) => ({ value: user.id, label: user.name }))} />
        <Field name="expected_close" label={pipeline === 'grant' ? 'Decision expected' : 'Expected close'} type="date" values={values} set={set} />
        <Field name="amount" label={pipeline === 'grant' ? 'Amount requested' : pipeline === 'sponsor' ? 'Cash value' : 'Value'} type="number" values={values} set={set} />
        <Field name="currency" label="Currency" values={values} set={set} max={3} />
        {pipeline === 'sponsor' && <Field name="in_kind" label="In-kind items" values={values} set={set} wide max={1000} />}
        {pipeline === 'grant' && grants && <Select name="grant_id" label="Grant record" values={values} set={set} empty="Not linked" options={grants.map((grant) => ({ value: grant.id, label: grant.name }))} wide />}
        <Field name="next_step" label="Next step" values={values} set={set} />
        <Field name="next_step_due" label="Next step due" type="date" values={values} set={set} />
        {config.details.map((field) => field.type === 'select'
          ? <Select key={field.key} name={`detail:${field.key}`} label={field.label} values={values} set={set} empty="Not set" options={(field.options ?? []).map((option) => ({ value: option, label: option }))} />
          : <Field key={field.key} name={`detail:${field.key}`} label={field.label} type={field.type ?? 'text'} values={values} set={set} />)}
        <Field name="source" label="Source" values={values} set={set} max={120} />
        {values.stage === config.lost && <Field name="lost_reason" label="Why it closed" values={values} set={set} wide max={1000} />}
        <Field name="notes" label="Notes" type="textarea" values={values} set={set} wide />
      </>;
    }}
  </FormShell>;
}

export function ActivityForm({ subject, onClose, onSubmit }: { subject: string; onClose: () => void; onSubmit: Submit }) {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  return <FormShell title={`Log activity · ${subject}`} submitLabel="Log activity" initial={{ kind: 'note', occurred_at: local }} onClose={onClose} onSubmit={onSubmit}>
    {(values, set) => <>
      <Select name="kind" label="Type" values={values} set={set} options={ACTIVITY_KINDS.map(({ id, label }) => ({ value: id, label }))} />
      <Field name="occurred_at" label="When" type="datetime-local" values={values} set={set} />
      <Field name="subject" label="Summary" values={values} set={set} required wide />
      <Field name="body" label="Details" type="textarea" values={values} set={set} wide />
      <Field name="follow_up_at" label="Follow up on" type="date" values={values} set={set} />
    </>}
  </FormShell>;
}

export function StakeholderForm({ contacts, onClose, onSubmit }: { contacts: CrmPerson[]; onClose: () => void; onSubmit: Submit }) {
  return <FormShell title="Add stakeholder" submitLabel="Add stakeholder" initial={{ contact_id: contacts[0]?.id ?? '', role: 'Stakeholder' }} onClose={onClose} onSubmit={onSubmit}>
    {(values, set) => <>
      {contacts.length
        ? <Select name="contact_id" label="Contact" values={values} set={set} options={contacts.map((person) => ({ value: person.id, label: person.name }))} wide />
        : <p className="crm-span crm-form-note">Everyone in your contacts is already on this opportunity. Add a contact first.</p>}
      <Field name="role" label="Role on this opportunity" values={values} set={set} required wide max={80} />
    </>}
  </FormShell>;
}

export function ContractLinkForm({ contracts, onClose, onSubmit }: { contracts: CrmContract[]; onClose: () => void; onSubmit: Submit }) {
  return <FormShell title="Link a contract" submitLabel="Link contract" initial={{ contract_id: contracts[0]?.id ?? '' }} onClose={onClose} onSubmit={onSubmit}>
    {(values, set) => contracts.length
      ? <Select name="contract_id" label="Contract" values={values} set={set} wide options={contracts.map((contract) => ({ value: contract.id, label: `${contract.name} · ${humanize(contract.status)}` }))} />
      : <p className="crm-span crm-form-note">No unlinked contracts. Create one in Contracts, then link it here.</p>}
  </FormShell>;
}
