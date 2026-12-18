import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowUpRight, Box, Check, CheckCircle2, CircleDashed, Copy, Database, Download, FileSpreadsheet, FileText, Globe, Info, ListPlus, Mail, Maximize2, Presentation, RefreshCw } from 'lucide-react';
import { followWorkspaceLink } from '../../lib/navigate';
import { Markdown } from './AgentMarkdown';
import { modelDimensions } from './agentModel';
import { buildDocx, buildXlsx, documentLabel, download, DOCX_TYPE, fileName, printDocument, XLSX_TYPE } from './agentExport';
import type { AgentBlock, AgentSource, Artifact, Cell, ChartBlock, DocumentBlock, DraftBlock, ImageBlock, ModelBlock, PlanBlock, QuestionsBlock, TableBlock } from './agentTypes';
import { signedFileUrl } from './agentStore';

export type BlockHandlers = {
  onSend: (text: string) => void;
  onAnswer: (blockIndex: number, answers: Record<string, string[]>) => void;
  onOpen: (artifact: Artifact) => void;
  onRetryImage: (blockIndex: number) => void;
  /** Creates the task a draft describes; resolves to an error message, or null when it was created. */
  onCreateTask?: (blockIndex: number, input: { title: string; body: string; dueDate: string | null }) => Promise<string | null>;
  interactive: boolean;
};

/** Flown Agent's mark: a spark in Flown blue. */
export function AgentMark({ size = 28, live = false }: { size?: number; live?: boolean }) {
  return <span className="agent-mark" data-live={live ? '' : undefined} style={{ width: size, height: size }} aria-hidden="true">
    <svg viewBox="0 0 24 24" fill="none">
      <path d="M12 3.5c.5 3.9 2.6 6 6.5 6.5-3.9.5-6 2.6-6.5 6.5-.5-3.9-2.6-6-6.5-6.5 3.9-.5 6-2.6 6.5-6.5Z" fill="currentColor" />
      <path d="M18 14.5c.25 1.7 1.1 2.55 2.8 2.8-1.7.25-2.55 1.1-2.8 2.8-.25-1.7-1.1-2.55-2.8-2.8 1.7-.25 2.55-1.1 2.8-2.8Z" fill="currentColor" opacity=".6" />
    </svg>
  </span>;
}

const formatCell = (value: Cell) => typeof value === 'number' ? value.toLocaleString(undefined, { maximumFractionDigits: 2 }) : value;

function TableView({ block }: { block: TableBlock }) {
  const numeric = block.columns.map((_, c) => block.rows.every((row) => typeof row[c] === 'number' || row[c] === '' || row[c] === undefined));
  return <figure className="agent-block agent-table">
    {block.title && <figcaption>{block.title}</figcaption>}
    <div className="agent-table-wrap"><table>
      <thead><tr>{block.columns.map((column, c) => <th key={c} scope="col" data-num={numeric[c] ? '' : undefined}>{column}</th>)}</tr></thead>
      <tbody>{block.rows.map((row, r) => <tr key={r}>{block.columns.map((_, c) => <td key={c} data-num={numeric[c] ? '' : undefined}>{formatCell(row[c] ?? '')}</td>)}</tr>)}</tbody>
    </table></div>
  </figure>;
}

const compact = (value: number, unit = '') => {
  const prefix = unit === '$' ? '$' : '';
  const suffix = unit && unit !== '$' ? (unit === '%' ? '%' : ` ${unit}`) : '';
  const abs = Math.abs(value);
  const text = abs >= 1e9 ? `${(value / 1e9).toFixed(1)}B` : abs >= 1e6 ? `${(value / 1e6).toFixed(1)}M` : abs >= 1e4 ? `${(value / 1e3).toFixed(0)}k` : value.toLocaleString(undefined, { maximumFractionDigits: 1 });
  return `${prefix}${text}${suffix}`;
};

function ChartView({ block }: { block: ChartBlock }) {
  const [active, setActive] = useState<number | null>(null);
  const values = block.series.flatMap((series) => series.values.filter((value): value is number => value !== null));
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  const span = max - min || 1;
  const W = 640;
  const H = 240;
  const pad = { l: 48, r: 12, t: 12, b: 30 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const y = (value: number) => pad.t + plotH - ((value - min) / span) * plotH;
  const ticks = [0, 0.5, 1].map((share) => min + span * share);
  const n = block.labels.length;
  const band = plotW / Math.max(n, 1);
  const labelEvery = Math.ceil(n / 8);
  const colors = ['var(--agent-accent)', 'var(--agent-series-2)', 'var(--agent-series-3)', 'var(--agent-series-4)'];
  return <figure className="agent-block agent-chart">
    <figcaption>
      <span>{block.title || 'Chart'}</span>
      {block.series.length > 1 && <span className="agent-legend">{block.series.map((series, s) => <span key={s}><i style={{ background: colors[s] }} />{series.name}</span>)}</span>}
    </figcaption>
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${block.title || 'Chart'}. ${block.series.map((series) => `${series.name}: ${series.values.map((value, i) => `${block.labels[i]} ${value ?? 'unknown'}`).join(', ')}`).join('. ')}`} onMouseLeave={() => setActive(null)}>
      {ticks.map((tick, t) => <g key={t}>
        <line x1={pad.l} x2={W - pad.r} y1={y(tick)} y2={y(tick)} className="agent-chart-grid" />
        <text x={pad.l - 8} y={y(tick) + 4} textAnchor="end" className="agent-chart-axis">{compact(tick, block.unit)}</text>
      </g>)}
      {block.labels.map((label, i) => i % labelEvery === 0 && <text key={i} x={pad.l + band * i + band / 2} y={H - 8} textAnchor="middle" className="agent-chart-axis">{label.length > 10 ? `${label.slice(0, 9)}…` : label}</text>)}
      {block.kind === 'bar'
        ? block.series.map((series, s) => series.values.map((value, i) => {
          if (value === null) return null;
          const width = Math.max(2, (band * 0.7) / block.series.length);
          const x = pad.l + band * i + band * 0.15 + width * s;
          return <rect key={`${s}-${i}`} x={x} width={width} y={Math.min(y(value), y(0))} height={Math.max(1, Math.abs(y(value) - y(0)))} rx={3} fill={colors[s]} opacity={active === null || active === i ? 1 : 0.45} onMouseEnter={() => setActive(i)} />;
        }))
        : block.series.map((series, s) => {
          const points = series.values.map((value, i) => value === null ? null : [pad.l + band * i + band / 2, y(value)] as const);
          const d = points.reduce((path, point, i) => point ? `${path}${path && points[i - 1] ? 'L' : 'M'}${point[0].toFixed(1)},${point[1].toFixed(1)}` : path, '');
          return <g key={s}>
            <path d={d} fill="none" stroke={colors[s]} strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" />
            {points.map((point, i) => point && <circle key={i} cx={point[0]} cy={point[1]} r={active === i ? 4.5 : 0} fill={colors[s]} />)}
          </g>;
        })}
      {block.kind === 'line' && block.labels.map((_, i) => <rect key={i} x={pad.l + band * i} y={pad.t} width={band} height={plotH} fill="transparent" onMouseEnter={() => setActive(i)} />)}
    </svg>
    <p className="agent-chart-readout" aria-live="polite">{active === null
      ? `${block.labels[0]} to ${block.labels[n - 1]}`
      : `${block.labels[active]}: ${block.series.map((series) => `${block.series.length > 1 ? `${series.name} ` : ''}${series.values[active] === null || series.values[active] === undefined ? 'unknown' : compact(series.values[active] as number, block.unit)}`).join(' · ')}`}</p>
  </figure>;
}

function QuestionsView({ block, index, handlers }: { block: QuestionsBlock; index: number; handlers: BlockHandlers }) {
  const [choices, setChoices] = useState<Record<string, string[]>>({});
  const [other, setOther] = useState<Record<string, string>>({});
  const answered = block.answered;
  if (answered) {
    return <section className="agent-block agent-questions" data-answered="">
      <h3><CheckCircle2 aria-hidden="true" />Your answers</h3>
      <dl>{block.questions.map((question) => <div key={question.id}><dt>{question.label}</dt><dd>{(answered[question.id] || []).join(', ') || 'Skipped'}</dd></div>)}</dl>
    </section>;
  }
  const toggle = (id: string, option: string, multi: boolean) => setChoices((current) => {
    const list = current[id] || [];
    if (!multi) return { ...current, [id]: list[0] === option ? [] : [option] };
    return { ...current, [id]: list.includes(option) ? list.filter((item) => item !== option) : [...list, option] };
  });
  const result = Object.fromEntries(block.questions.map((question) => {
    const extra = other[question.id]?.trim();
    const picked = choices[question.id] || [];
    return [question.id, extra ? [...(question.multi ? picked : []), extra] : picked];
  }));
  const ready = block.questions.some((question) => result[question.id].length);
  return <section className="agent-block agent-questions" aria-label="Questions from Flown Agent">
    {block.intro && <p className="agent-questions-intro">{block.intro}</p>}
    {block.questions.map((question) => <fieldset key={question.id} disabled={!handlers.interactive}>
      <legend>{question.label}{question.multi && <span> · choose any</span>}</legend>
      <div className="agent-options">
        {question.options.map((option) => {
          const selected = (choices[question.id] || []).includes(option);
          return <button key={option} type="button" className="agent-option" aria-pressed={selected} onClick={() => toggle(question.id, option, question.multi)}>
            {selected && <Check aria-hidden="true" />}{option}
          </button>;
        })}
      </div>
      {question.allowOther && <input className="agent-other" value={other[question.id] || ''} onChange={(event) => setOther((current) => ({ ...current, [question.id]: event.target.value }))} placeholder="Something else…" aria-label={`Other answer for: ${question.label}`} />}
    </fieldset>)}
    {handlers.interactive && <div className="agent-questions-actions">
      <button type="button" className="agent-primary" disabled={!ready} onClick={() => handlers.onAnswer(index, result)}>Continue</button>
      <button type="button" className="agent-ghost" onClick={() => handlers.onAnswer(index, {})}>Skip and decide for me</button>
    </div>}
  </section>;
}

function PlanView({ block, handlers }: { block: PlanBlock; handlers: BlockHandlers }) {
  return <section className="agent-block agent-plan">
    {block.title && <h3>{block.title}</h3>}
    <ol>{block.steps.map((step, i) => <li key={i}><span className="agent-plan-dot" aria-hidden="true">{i + 1}</span><div><strong>{step.title}</strong>{step.detail && <p>{step.detail}</p>}</div></li>)}</ol>
    {handlers.interactive && <div className="agent-plan-actions">
      <button type="button" className="agent-primary" onClick={() => handlers.onSend('Looks good. Go ahead with this plan.')}>Go ahead</button>
      <button type="button" className="agent-ghost" onClick={() => handlers.onSend('Let’s adjust the plan before you continue.')}>Adjust</button>
    </div>}
  </section>;
}

const DOC_ICON = { doc: FileText, sheet: FileSpreadsheet, deck: Presentation };

export function downloadDocument(block: DocumentBlock) {
  if (block.format === 'doc') download(fileName(block.title, 'docx'), buildDocx(block) as BlobPart, DOCX_TYPE);
  else if (block.format === 'sheet') download(fileName(block.title, 'xlsx'), buildXlsx(block) as BlobPart, XLSX_TYPE);
  else printDocument(block);
}

function DocumentCard({ block, handlers, keyId }: { block: DocumentBlock; handlers: BlockHandlers; keyId: string }) {
  const Icon = DOC_ICON[block.format];
  const extension = block.format === 'doc' ? 'Word' : block.format === 'sheet' ? 'Excel' : 'PDF';
  return <article className="agent-block agent-file">
    <button type="button" className="agent-file-main" onClick={() => handlers.onOpen({ kind: 'document', block, key: keyId })}>
      <span className="agent-file-icon" data-format={block.format}><Icon aria-hidden="true" /></span>
      <span className="agent-file-text"><strong>{block.title}</strong><span>{documentLabel(block)}{block.summary ? ` · ${block.summary}` : ''}</span></span>
      <Maximize2 className="agent-file-open" aria-hidden="true" />
    </button>
    <button type="button" className="agent-ghost" onClick={() => downloadDocument(block)} aria-label={`Download ${block.title} as ${extension}`}><Download aria-hidden="true" />{extension}</button>
  </article>;
}

function ModelCard({ block, handlers, keyId }: { block: ModelBlock; handlers: BlockHandlers; keyId: string }) {
  const dims = useMemo(() => modelDimensions(block), [block]);
  return <article className="agent-block agent-file">
    <button type="button" className="agent-file-main" onClick={() => handlers.onOpen({ kind: 'model3d', block, key: keyId })}>
      <span className="agent-file-icon" data-format="model"><Box aria-hidden="true" /></span>
      <span className="agent-file-text"><strong>{block.title}</strong><span>3D model · {dims.x} × {dims.y} × {dims.z} {block.units}{block.summary ? ` · ${block.summary}` : ''}</span></span>
      <Maximize2 className="agent-file-open" aria-hidden="true" />
    </button>
    <button type="button" className="agent-ghost" onClick={() => { void import('./AgentModelViewer').then((module) => module.exportStl(block)); }} aria-label={`Download ${block.title} as STL`}><Download aria-hidden="true" />STL</button>
  </article>;
}

function ImageView({ block, handlers, keyId }: { block: ImageBlock; handlers: BlockHandlers; keyId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void signedFileUrl(block.path).then((signed) => { if (live) { setUrl(signed); setFailed(!signed); } });
    return () => { live = false; };
  }, [block.path]);
  const [w, h] = (block.size || '1024x1024').split('x').map(Number);
  return <figure className="agent-block agent-image">
    {url
      ? <button type="button" className="agent-image-frame" style={{ aspectRatio: `${w} / ${h}` }} onClick={() => handlers.onOpen({ kind: 'image', block, url, key: keyId })} aria-label={`Open image: ${block.caption || block.prompt}`}>
        <img src={url} alt={block.caption || block.prompt} />
      </button>
      : <div className="agent-image-frame" style={{ aspectRatio: `${w} / ${h}` }} data-loading={failed ? undefined : ''}>{failed && <p>This image is no longer available.</p>}</div>}
    {(block.caption || url) && <figcaption>
      <span>{block.caption || 'Generated image'}</span>
      {url && <a className="agent-ghost" href={url} download={fileName(block.caption || 'Flown image', 'png')}><Download aria-hidden="true" />PNG</a>}
    </figcaption>}
  </figure>;
}

function DraftView({ block, index, handlers }: { block: DraftBlock; index: number; handlers: BlockHandlers }) {
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [due, setDue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const label = { email: 'Email draft', task: 'Task draft', message: 'Message draft', note: 'Note' }[block.kind];
  const copy = async () => {
    await navigator.clipboard?.writeText([block.title, block.body].filter(Boolean).join('\n\n')).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  const mailto = block.kind === 'email'
    ? `mailto:${encodeURIComponent(block.to || '')}?subject=${encodeURIComponent(block.title || '')}&body=${encodeURIComponent(block.body)}`
    : null;
  const canCreate = block.kind === 'task' && !block.created && Boolean(handlers.onCreateTask);
  const create = async () => {
    if (!handlers.onCreateTask) return;
    setBusy(true);
    setError('');
    const failure = await handlers.onCreateTask(index, { title: block.title || block.body.split('\n')[0].slice(0, 120), body: block.body, dueDate: due || null });
    setBusy(false);
    if (failure) setError(failure); else setConfirming(false);
  };
  return <article className="agent-block agent-draft" data-created={block.created ? '' : undefined}>
    <header>
      <span className="agent-draft-state">{block.created ? <><CheckCircle2 aria-hidden="true" />Created</> : <><CircleDashed aria-hidden="true" />Suggested</>}</span>
      <span>{label}</span>{block.to && <span>To {block.to}</span>}
    </header>
    {block.title && <h3>{block.title}</h3>}
    <Markdown text={block.body} />
    {confirming && <div className="agent-confirm-create" role="group" aria-label="Confirm the new task">
      <p>Create <strong>{block.title || 'this task'}</strong> in Tasks, assigned to you at medium priority?</p>
      <label>Due date <span className="agent-muted">(optional)</span><input type="date" value={due} onChange={(event) => setDue(event.target.value)} /></label>
      {error && <p className="agent-error" role="alert">{error}</p>}
      <span className="agent-draft-actions">
        <button type="button" className="agent-ghost" onClick={() => { setConfirming(false); setError(''); }} disabled={busy}>Cancel</button>
        <button type="button" className="agent-primary" onClick={() => { void create(); }} disabled={busy}>{busy ? 'Creating…' : 'Create task'}</button>
      </span>
    </div>}
    <footer>
      {block.created
        ? <a className="agent-draft-done" href={`/programs/task/${encodeURIComponent(block.created.id)}`} onClick={(event) => followWorkspaceLink(event, `/programs/task/${encodeURIComponent(block.created!.id)}`)}>
          Created {new Date(block.created.at).toLocaleDateString([], { month: 'short', day: 'numeric' })} · Open task<ArrowUpRight aria-hidden="true" /></a>
        : <span>{block.kind === 'task' ? 'Nothing is created until you confirm.' : 'Nothing is sent until you send it.'}</span>}
      <span className="agent-draft-actions">
        <button type="button" className="agent-ghost" onClick={copy}>{copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{copied ? 'Copied' : 'Copy'}</button>
        {mailto && <a className="agent-ghost" href={mailto}><Mail aria-hidden="true" />Open in email</a>}
        {canCreate && !confirming && <button type="button" className="agent-ghost" onClick={() => setConfirming(true)}><ListPlus aria-hidden="true" />Create task…</button>}
      </span>
    </footer>
  </article>;
}

/** The records and pages a reply cited, numbered to match its inline markers. */
export function SourcesView({ items }: { items: AgentSource[] }) {
  if (!items.length) return null;
  return <section className="agent-sources" aria-label="Sources">
    <h3>Sources</h3>
    <ol>{items.map((item, index) => {
      const Icon = item.type === 'web' ? Globe : Database;
      const body = <><span className="agent-source-n">{index + 1}</span><span className="agent-source-text"><strong>{item.title}</strong><span><Icon aria-hidden="true" />{item.kind}</span></span></>;
      if (!item.href) return <li key={item.ref}><span className="agent-source">{body}</span></li>;
      const internal = item.href.startsWith('/');
      return <li key={item.ref}><a className="agent-source" href={item.href} target={internal ? undefined : '_blank'} rel={internal ? undefined : 'noreferrer'}
        onClick={internal ? (event) => followWorkspaceLink(event, item.href!) : undefined}>{body}</a></li>;
    })}</ol>
  </section>;
}

const CALLOUT_ICON = { info: Info, warning: AlertTriangle, success: CheckCircle2 };

export function AgentBlocks({ blocks, handlers, messageId }: { blocks: AgentBlock[]; handlers: BlockHandlers; messageId: string }) {
  return <>{blocks.map((block, index) => {
    const key = `${messageId}-${index}`;
    switch (block.type) {
      case 'text': return <Markdown key={key} text={block.markdown} className="agent-block" />;
      case 'callout': {
        const Icon = CALLOUT_ICON[block.tone];
        return <aside key={key} className="agent-block agent-callout" data-tone={block.tone}>
          <Icon aria-hidden="true" />
          <div>{block.title && <strong>{block.title}</strong>}<Markdown text={block.markdown} /></div>
        </aside>;
      }
      case 'table': return <TableView key={key} block={block} />;
      case 'chart': return <ChartView key={key} block={block} />;
      case 'questions': return <QuestionsView key={key} block={block} index={index} handlers={handlers} />;
      case 'plan': return <PlanView key={key} block={block} handlers={handlers} />;
      case 'document': return <DocumentCard key={key} block={block} handlers={handlers} keyId={key} />;
      case 'model3d': return <ModelCard key={key} block={block} handlers={handlers} keyId={key} />;
      case 'image': return <ImageView key={key} block={block} handlers={handlers} keyId={key} />;
      case 'image_request': {
        const [w, h] = (block.size || '1024x1024').split('x').map(Number);
        return <figure key={key} className="agent-block agent-image">
          <div className="agent-image-frame" data-loading="" style={{ aspectRatio: `${w} / ${h}` }}><span>Creating image…</span></div>
          <figcaption><span>{block.caption || block.prompt}</span></figcaption>
        </figure>;
      }
      case 'image_error': return <aside key={key} className="agent-block agent-callout" data-tone="warning">
        <AlertTriangle aria-hidden="true" />
        <div><strong>The image could not be made</strong><p>{block.error}</p>
          {handlers.interactive && <button type="button" className="agent-ghost" onClick={() => handlers.onRetryImage(index)}><RefreshCw aria-hidden="true" />Try again</button>}</div>
      </aside>;
      case 'draft': return <DraftView key={key} block={block} index={index} handlers={handlers} />;
      default: return null;
    }
  })}</>;
}
