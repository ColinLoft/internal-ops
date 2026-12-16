import React, { lazy, Suspense, useEffect, useState } from 'react';
import { Box, Copy, Download, FileSpreadsheet, FileText, Image as ImageIcon, PenLine, Presentation, Printer, X } from 'lucide-react';
import { Markdown } from './AgentMarkdown';
import { downloadDocument } from './AgentBlocks';
import { buildCsv, documentLabel, documentMarkdown, download, fileName, printDocument } from './agentExport';
import type { Artifact, DocumentBlock, ModelBlock } from './agentTypes';

const AgentModelViewer = lazy(() => import('./AgentModelViewer'));

function DocumentBody({ block, editing, onChange }: { block: DocumentBlock; editing: boolean; onChange: (block: DocumentBlock) => void }) {
  if (block.format === 'doc') {
    return editing
      ? <textarea className="agent-doc-editor" value={block.markdown} onChange={(event) => onChange({ ...block, markdown: event.target.value })} aria-label={`Edit ${block.title}`} />
      : <article className="agent-paper"><h1>{block.title}</h1><Markdown text={block.markdown} /></article>;
  }
  if (block.format === 'sheet') {
    return <div className="agent-sheet"><table>
      <thead><tr><th aria-hidden="true" />{block.columns.map((column, c) => <th key={c} scope="col">{column}</th>)}</tr></thead>
      <tbody>{block.rows.map((row, r) => <tr key={r}><th scope="row">{r + 1}</th>{block.columns.map((_, c) => {
        const value = row[c] ?? '';
        return <td key={c} data-num={typeof value === 'number' ? '' : undefined}>{typeof value === 'number' ? value.toLocaleString() : value}</td>;
      })}</tr>)}</tbody>
    </table>{!block.rows.length && <p className="agent-panel-empty">This spreadsheet has headers but no rows yet.</p>}</div>;
  }
  return <ol className="agent-deck">{block.slides.map((slide, index) => <li key={index} className="agent-slide">
    <span className="agent-slide-n">{index + 1}</span>
    <h2>{slide.title}</h2>
    <ul>{slide.bullets.map((bullet, b) => <li key={b}><Markdown text={bullet} /></li>)}</ul>
    {slide.notes && <p className="agent-slide-notes">Speaker notes: {slide.notes}</p>}
  </li>)}</ol>;
}

export function AgentArtifactPanel({ artifact, onClose, onUpdate }: { artifact: Artifact; onClose: () => void; onUpdate: (artifact: Artifact) => void }) {
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => setEditing(false), [artifact.key]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !editing) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, onClose]);

  const title = artifact.kind === 'image' ? artifact.block.caption || 'Generated image' : artifact.block.title;
  const Icon = artifact.kind === 'image' ? ImageIcon : artifact.kind === 'model3d' ? Box
    : artifact.block.format === 'sheet' ? FileSpreadsheet : artifact.block.format === 'deck' ? Presentation : FileText;
  const subtitle = artifact.kind === 'image' ? 'Image' : artifact.kind === 'model3d' ? '3D model · drag to rotate' : documentLabel(artifact.block);

  const copy = async (text: string) => {
    await navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return <aside className="agent-panel" aria-label={title}>
    <header className="agent-panel-head">
      <span className="agent-file-icon" data-format={artifact.kind === 'document' ? artifact.block.format : artifact.kind === 'model3d' ? 'model' : 'image'}><Icon aria-hidden="true" /></span>
      <div className="agent-panel-title"><h2>{title}</h2><p>{subtitle}</p></div>
      <button type="button" className="agent-icon-button" onClick={onClose} aria-label="Close panel"><X aria-hidden="true" /></button>
    </header>
    <div className="agent-panel-tools">
      {artifact.kind === 'document' && <>
        {artifact.block.format === 'doc' && <button type="button" className="agent-ghost" aria-pressed={editing} onClick={() => setEditing((value) => !value)}><PenLine aria-hidden="true" />{editing ? 'Done editing' : 'Edit'}</button>}
        <button type="button" className="agent-ghost" onClick={() => downloadDocument(artifact.block)}><Download aria-hidden="true" />{artifact.block.format === 'doc' ? 'Word' : artifact.block.format === 'sheet' ? 'Excel' : 'PDF'}</button>
        {artifact.block.format === 'sheet' && <button type="button" className="agent-ghost" onClick={() => artifact.block.format === 'sheet' && download(fileName(artifact.block.title, 'csv'), buildCsv(artifact.block), 'text/csv')}><Download aria-hidden="true" />CSV</button>}
        {artifact.block.format !== 'deck' && <button type="button" className="agent-ghost" onClick={() => printDocument(artifact.block)}><Printer aria-hidden="true" />PDF</button>}
        <button type="button" className="agent-ghost" onClick={() => copy(documentMarkdown(artifact.block))}><Copy aria-hidden="true" />{copied ? 'Copied' : 'Copy text'}</button>
      </>}
      {artifact.kind === 'image' && <>
        <a className="agent-ghost" href={artifact.url} download={fileName(title, 'png')}><Download aria-hidden="true" />PNG</a>
        <button type="button" className="agent-ghost" onClick={() => copy(artifact.block.prompt)}><Copy aria-hidden="true" />{copied ? 'Copied' : 'Copy prompt'}</button>
      </>}
    </div>
    <div className="agent-panel-body" data-kind={artifact.kind}>
      {artifact.kind === 'document' && <DocumentBody block={artifact.block} editing={editing} onChange={(block) => onUpdate({ ...artifact, block })} />}
      {artifact.kind === 'model3d' && <Suspense fallback={<div className="agent-model"><div className="agent-model-canvas" data-loading="" /></div>}>
        <AgentModelViewer block={artifact.block as ModelBlock} />
        {artifact.block.summary && <p className="agent-panel-note">{artifact.block.summary}</p>}
        <details className="agent-parts"><summary>Parts ({artifact.block.parts.length})</summary>
          <ul>{artifact.block.parts.map((part, index) => <li key={index}><span>{part.name || `${part.shape} ${index + 1}`}</span><span>{part.shape} · {part.size.map((v) => Math.round(v * 10) / 10).join(' × ')} {artifact.block.units}</span></li>)}</ul>
        </details>
      </Suspense>}
      {artifact.kind === 'image' && <figure className="agent-panel-image">
        <img src={artifact.url} alt={title} />
        <figcaption>{artifact.block.prompt}</figcaption>
      </figure>}
    </div>
  </aside>;
}
