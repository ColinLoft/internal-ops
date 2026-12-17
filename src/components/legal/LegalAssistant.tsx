import { useMemo, useState, type FormEvent } from 'react';
import { FileText, Lock, Plus, Save, Sparkles, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { navigate } from '../../lib/navigate';
import { useLegal, extractText } from './legalStore';
import { OPTIONS, type Row } from './legalModel';
import { A, Button, Modal, PageHeader, Panel, SearchBox, str } from './LegalUI';

const TASKS = [
  { id: 'summarize', label: 'Summarize a contract or document', needs: 'records' },
  { id: 'missing', label: 'Find missing contract information', needs: 'records' },
  { id: 'extract', label: 'Extract dates and obligations', needs: 'records' },
  { id: 'obligations', label: 'What is coming up', needs: 'none' },
  { id: 'search', label: 'Search legal records', needs: 'question' },
  { id: 'related', label: 'Find related policies and agreements', needs: 'either' },
  { id: 'explain', label: 'Explain a regulation', needs: 'question' },
  { id: 'compare', label: 'Compare two document versions', needs: 'versions' },
  { id: 'draft', label: 'Draft a standard document', needs: 'question' },
  { id: 'attorney', label: 'Prepare questions for an attorney', needs: 'either' },
] as const;
type TaskId = typeof TASKS[number]['id'];

const PLACEHOLDER: Record<TaskId, string> = {
  summarize: 'Anything to focus on? (optional)', missing: 'Anything to focus on? (optional)', extract: 'Anything to focus on? (optional)',
  obligations: 'Limit to an area, for example aviation or insurance (optional)', search: 'Which agreements cover access to the Ridge Road station site?',
  related: 'Find everything related to the Hack Club fiscal sponsorship', explain: 'What does 14 CFR 107.39 mean for flights over people?',
  compare: 'What should I look for? (optional)', draft: 'A one-page mutual NDA with a school robotics team, governed by California law',
  attorney: 'We want a landowner to host a detection station. What should we ask?',
};

type Basis = 'verified' | 'record' | 'suggestion';
type Answer = {
  disclaimer: string; blocks: { heading: string; text: string; basis: Basis; sources: { key: string; type: string; label: string; href: string; verified: boolean }[] }[];
  draft: string | null; gaps: string[]; consulted: { key: string; type: string; label: string; href: string }[]; restrictedSkipped: string[];
};
type Attached = { type: string; id: string; label: string; restricted: boolean };

const BASIS: Record<Basis, { label: string; note: string }> = {
  verified: { label: 'Verified', note: 'Backed by a record a person has verified: a signed or active agreement, an adopted or filed governance record, or a requirement reviewed as compliant.' },
  record: { label: 'From internal records', note: 'Restates what Flown’s records say. The records themselves may be incomplete or out of date.' },
  suggestion: { label: 'AI suggestion', note: 'Analysis, general knowledge or a draft written by the AI. Check it before relying on it.' },
};

const invoke = async (body: Record<string, unknown>): Promise<Answer> => {
  const { data, error } = await supabase.functions.invoke('legal-assistant', { body });
  if (error) {
    const context = (error as { context?: Response }).context;
    const detail = context instanceof Response ? await context.clone().json().catch(() => null) as { error?: string } | null : null;
    throw new Error(detail?.error || error.message);
  }
  if (data && typeof data === 'object' && 'error' in data) throw new Error(String((data as { error: unknown }).error));
  return data as Answer;
};

export function AssistantPage() {
  const { data, openVersion, upload, notify } = useLegal();
  const [task, setTask] = useState<TaskId>('summarize');
  const [question, setQuestion] = useState('');
  const [attached, setAttached] = useState<Attached[]>([]);
  const [versions, setVersions] = useState<[string, string]>(['', '']);
  const [allowRestricted, setAllowRestricted] = useState(false);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [saving, setSaving] = useState(false);
  const def = TASKS.find((item) => item.id === task)!;
  const docsWithVersions = useMemo(() => data.documents.filter((doc) => data.versions.filter((version) => version.document_id === doc.id).length > 0), [data.documents, data.versions]);
  const versionChoices = useMemo(() => data.versions.map((version) => { const doc = data.documents.find((row) => row.id === version.document_id);
    return { value: version.id, label: `${str(doc?.title)} · v${str(version.version_number)} · ${str(version.file_name)}`, restricted: doc?.access_policy === 'restricted' }; })
    .sort((a, b) => a.label.localeCompare(b.label)), [data.versions, data.documents]);
  const restrictedInvolved = attached.some((item) => item.restricted) || (task === 'compare' && versions.some((id) => versionChoices.find((choice) => choice.value === id)?.restricted));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (def.needs === 'records' && !attached.length) { setError('Attach the contract or document to work on.'); return; }
    if (def.needs === 'question' && !question.trim()) { setError('Write what you need.'); return; }
    if (def.needs === 'either' && !question.trim() && !attached.length) { setError('Write a question or attach a record.'); return; }
    if (task === 'compare' && (!versions[0] || !versions[1] || versions[0] === versions[1])) { setError('Choose two different versions.'); return; }
    if (restrictedInvolved && !allowRestricted) { setError('Confirm that the restricted documents may be sent to the assistant, or remove them.'); return; }
    setAnswer(null);
    try {
      let compare: { versionId: string; text: string }[] | undefined;
      if (task === 'compare') {
        setBusy('Reading both versions…');
        compare = [];
        for (const id of versions) {
          const version = data.versions.find((row) => row.id === id) as Row;
          const url = await openVersion(version, 'view');
          if (!url) throw new Error('A version could not be opened.');
          const blob = await (await fetch(url)).blob();
          const text = await extractText(new File([blob], str(version.file_name), { type: str(version.mime_type) || blob.type }));
          if (!text) throw new Error(`No text could be read from ${str(version.file_name)}. Only PDFs with text and plain text files can be compared.`);
          compare.push({ versionId: id, text });
        }
      }
      setBusy('Working…');
      const result = await invoke({ task, question: question.trim(), records: attached.map(({ type, id }) => ({ type, id })), compare, allowRestricted: restrictedInvolved && allowRestricted });
      setAnswer(result);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The assistant could not answer.');
    } finally { setBusy(''); }
  };

  return <>
    <PageHeader title="Legal Assistant" description="Summaries, missing information, obligations, comparisons and first drafts from Flown’s legal records. It is not a lawyer, and it cannot approve, certify or file anything." />
    <div className="lg-assistant">
      <form className="lg-panel lg-assistant-form" onSubmit={submit} aria-busy={!!busy}>
        <fieldset className="lg-task-list"><legend>What do you need?</legend>
          {TASKS.map((item) => <label key={item.id} data-active={item.id === task || undefined}><input type="radio" name="task" value={item.id} checked={item.id === task} onChange={() => { setTask(item.id); setError(''); }} /><span>{item.label}</span></label>)}
        </fieldset>
        <div className="lg-assistant-input">
          {task === 'compare' ? <div className="lg-form-grid">
            {[0, 1].map((index) => <label key={index} className="lg-field lg-wide"><span>{index === 0 ? 'Earlier version' : 'Later version'}</span>
              <select value={versions[index]} onChange={(event) => { const next = [...versions] as [string, string]; next[index] = event.target.value; setVersions(next); }}>
                <option value="">{docsWithVersions.length ? 'Choose a version…' : 'No uploaded documents yet'}</option>{versionChoices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}</select></label>)}
          </div> : <section className="lg-attach">
            <header><h3>Records</h3><Button icon={<Plus />} onClick={() => setPicking(true)}>Attach</Button></header>
            {attached.length ? <ul className="lg-chips">{attached.map((item) => <li key={`${item.type}:${item.id}`}>{item.restricted && <Lock aria-label="Restricted" />}<span>{item.label}</span>
              <button type="button" aria-label={`Remove ${item.label}`} onClick={() => setAttached(attached.filter((row) => row !== item))}><X /></button></li>)}</ul>
              : <p className="lg-muted">{def.needs === 'records' ? 'Attach the contract or document to work on.' : 'Optional. Without attachments the assistant looks across the records you can see.'}</p>}
          </section>}
          <label className="lg-field lg-wide"><span>{def.needs === 'question' ? 'Your request' : 'Notes for the assistant'}</span>
            <textarea rows={task === 'draft' ? 5 : 3} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder={PLACEHOLDER[task]} maxLength={3000} /></label>
          {restrictedInvolved && <label className="lg-check"><input type="checkbox" checked={allowRestricted} onChange={(event) => setAllowRestricted(event.target.checked)} />
            <span>Send the restricted documents to the AI service for this request. Each one is recorded in the audit log.</span></label>}
          {error && <p className="lg-error" role="alert">{error}</p>}
          <div className="lg-actions"><Button kind="primary" type="submit" icon={<Sparkles />} disabled={!!busy}>{busy || 'Ask the assistant'}</Button></div>
        </div>
      </form>

      <section className="lg-answer" aria-live="polite" aria-label="Assistant answer">
        {busy && <Panel><p className="lg-loading" role="status">{busy}</p></Panel>}
        {!busy && !answer && <Panel title="How answers are labeled">
          <ul className="lg-basis-key">{(Object.keys(BASIS) as Basis[]).map((key) => <li key={key}><span className="lg-basis" data-basis={key}>{BASIS[key].label}</span><span>{BASIS[key].note}</span></li>)}</ul>
          <p className="lg-muted">Restricted documents are only sent when you attach them and confirm. Requests go to Flown’s configured Azure OpenAI deployment and are not shared with the general Agent.</p>
        </Panel>}
        {answer && <>
          <p className="lg-disclaimer" role="note">{answer.disclaimer}</p>
          {answer.restrictedSkipped.length > 0 && <p className="lg-section-note">Left out because they are restricted: {answer.restrictedSkipped.join(', ')}.</p>}
          {answer.blocks.length ? answer.blocks.map((block, index) => <article key={index} className="lg-answer-block" data-basis={block.basis}>
            <header>{block.heading && <h3>{block.heading}</h3>}<span className="lg-basis" data-basis={block.basis} title={BASIS[block.basis].note}>{BASIS[block.basis].label}</span></header>
            <p className="lg-pre">{block.text}</p>
            {block.sources.length > 0 && <p className="lg-sources">Sources: {block.sources.map((source, i) => <span key={source.key}>{i > 0 && ', '}<A href={source.href}>{source.label}</A>{source.verified ? ' (verified)' : ''}</span>)}</p>}
          </article>) : <Panel><p className="lg-muted">The assistant had nothing to report from these records.</p></Panel>}
          {answer.draft && <article className="lg-answer-block" data-basis="suggestion">
            <header><h3>Draft</h3><span className="lg-basis" data-basis="suggestion">AI suggestion</span><Button icon={<Save />} onClick={() => setSaving(true)}>Save as draft document</Button></header>
            <pre className="lg-draft">{answer.draft}</pre>
          </article>}
          {answer.gaps.length > 0 && <Panel title="Not found in the records"><ul className="lg-bullets">{answer.gaps.map((gap, index) => <li key={index}>{gap}</li>)}</ul></Panel>}
          {answer.consulted.length > 0 && <details className="lg-consulted"><summary>{answer.consulted.length} record{answer.consulted.length === 1 ? '' : 's'} consulted</summary>
            <ul>{answer.consulted.map((source) => <li key={source.key}><A href={source.href}>{source.label || source.type}</A> <span className="lg-muted">{source.type}</span></li>)}</ul></details>}
        </>}
      </section>
    </div>
    {picking && <AttachDialog exclude={attached} onClose={() => setPicking(false)} onPick={(item) => { setAttached([...attached, item].slice(0, 8)); setPicking(false); }} />}
    {saving && answer?.draft && <SaveDraft text={answer.draft} onClose={() => setSaving(false)} onSave={async (title, category) => {
      const file = new File([answer.draft!], `${title.replace(/[^\w.-]+/g, '_').slice(0, 80) || 'draft'}.txt`, { type: 'text/plain' });
      const result = await upload(file, { title: `${title} (AI draft)`, category, status: 'draft', description: 'Drafted with the Legal Assistant. Needs human and attorney review before use.', tags: ['ai-draft'] });
      if (result.error) return result.error;
      setSaving(false);
      if (result.id) { notify('Saved to the library as a draft.'); navigate(`/legal/documents/${result.id}`); }
      return null;
    }} />}
  </>;
}

const ATTACHABLE: { type: string; label: string; rows: (data: ReturnType<typeof useLegal>['data']) => Row[]; title: (row: Row) => string }[] = [
  { type: 'contract', label: 'Contracts', rows: (data) => data.contracts, title: (row) => `${str(row.reference_number)} · ${str(row.name)}` },
  { type: 'document', label: 'Documents', rows: (data) => data.documents, title: (row) => str(row.title) },
  { type: 'compliance', label: 'Compliance', rows: (data) => data.compliance, title: (row) => str(row.name) },
  { type: 'policy', label: 'Insurance', rows: (data) => data.policies, title: (row) => str(row.provider) },
  { type: 'governance', label: 'Governance', rows: (data) => data.governance, title: (row) => str(row.title) },
  { type: 'matter', label: 'Matters', rows: (data) => data.matters, title: (row) => `${str(row.reference_number)} · ${str(row.title)}` },
  { type: 'ip', label: 'IP', rows: (data) => data.ip, title: (row) => str(row.title) },
  { type: 'risk', label: 'Risks', rows: (data) => data.risks, title: (row) => str(row.title) },
];

function AttachDialog({ exclude, onClose, onPick }: { exclude: Attached[]; onClose: () => void; onPick: (item: Attached) => void }) {
  const { data } = useLegal();
  const [type, setType] = useState('contract');
  const [query, setQuery] = useState('');
  const source = ATTACHABLE.find((item) => item.type === type)!;
  const rows = source.rows(data).filter((row) => !exclude.some((item) => item.type === type && item.id === row.id) && source.title(row).toLowerCase().includes(query.trim().toLowerCase())).slice(0, 60);
  return <Modal title="Attach a record" onClose={onClose}>
    <div className="lg-segmented" role="group" aria-label="Record type">{ATTACHABLE.map((item) => <button key={item.type} type="button" aria-pressed={item.type === type} onClick={() => setType(item.type)}>{item.label}</button>)}</div>
    <SearchBox value={query} onChange={setQuery} placeholder={`Search ${source.label.toLowerCase()}`} />
    {rows.length ? <ul className="lg-pick">{rows.map((row) => { const restricted = type === 'document' && row.access_policy === 'restricted'; return <li key={row.id}>
      <button type="button" onClick={() => onPick({ type, id: row.id, label: source.title(row), restricted })}>{restricted ? <Lock aria-hidden /> : <FileText aria-hidden />}<span><strong>{source.title(row)}</strong>{restricted && <small>Restricted</small>}</span></button></li>; })}</ul>
      : <p className="lg-muted">Nothing to attach here yet.</p>}
  </Modal>;
}

function SaveDraft({ text, onClose, onSave }: { text: string; onClose: () => void; onSave: (title: string, category: string) => Promise<string | null> }) {
  const [title, setTitle] = useState(() => text.split('\n').find((line) => line.trim())?.replace(/^#+\s*/, '').slice(0, 120) ?? 'Draft');
  const [category, setCategory] = useState('contracts');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return <Modal title="Save draft to the library" onClose={onClose} busy={busy} onSubmit={async (event: FormEvent) => {
    event.preventDefault(); if (!title.trim()) { setError('Give it a title.'); return; }
    setBusy(true); const message = await onSave(title.trim(), category); setBusy(false); if (message) setError(message);
  }} footer={<><Button kind="quiet" onClick={onClose} disabled={busy}>Cancel</Button><Button kind="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save draft'}</Button></>}>
    <p className="lg-muted">It is saved as a plain text document with status Draft and tagged ai-draft.</p>
    <div className="lg-form-grid">
      <label className="lg-field lg-wide"><span>Title *</span><input value={title} onChange={(event) => setTitle(event.target.value)} /></label>
      <label className="lg-field lg-wide"><span>Category</span><select value={category} onChange={(event) => setCategory(event.target.value)}>{OPTIONS.documentCategory.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
    </div>
    {error && <p className="lg-error" role="alert">{error}</p>}
  </Modal>;
}
