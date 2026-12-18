import React, { createContext, useContext } from 'react';
import { followWorkspaceLink } from '../../lib/navigate';
import type { AgentSource } from './agentTypes';

// A small, safe markdown renderer: it builds React elements, never HTML strings.

type Inline = React.ReactNode;

const SAFE_LINK = /^(https?:\/\/|mailto:|\/)/i;

/** The sources of the reply being drawn, in the order they are listed under it. */
export const CitationContext = createContext<AgentSource[]>([]);

function Citation({ refId }: { refId: string }) {
  const sources = useContext(CitationContext);
  const index = sources.findIndex((source) => source.ref === refId);
  if (index < 0) return null;
  const source = sources[index];
  const label = `Source ${index + 1}: ${source.title}`;
  if (!source.href) return <sup className="agent-cite" title={label}>{index + 1}</sup>;
  const internal = source.href.startsWith('/');
  return <a className="agent-cite" href={source.href} title={label} aria-label={label}
    target={internal ? undefined : '_blank'} rel={internal ? undefined : 'noreferrer'}
    onClick={internal ? (event) => followWorkspaceLink(event, source.href!) : undefined}>{index + 1}</a>;
}

function inline(text: string, keyBase: string): Inline[] {
  const out: Inline[] = [];
  const pattern = /(\s?\[[RW]\d{1,3}\](?!\())|(`[^`]+`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(\*[^*\s][^*]*\*)|(_[^_\s][^_]*_)|(\[[^\]]+\]\([^)\s]+\))|(~~[^~]+~~)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(text))) {
    if (match.index > last) out.push(text.slice(last, match.index));
    const token = match[0];
    const key = `${keyBase}-${index++}`;
    if (/^\s?\[[RW]\d/.test(token)) out.push(<Citation key={key} refId={token.trim().slice(1, -1)} />);
    else if (token.startsWith('`')) out.push(<code key={key}>{token.slice(1, -1)}</code>);
    else if (token.startsWith('**') || token.startsWith('__')) out.push(<strong key={key}>{inline(token.slice(2, -2), key)}</strong>);
    else if (token.startsWith('~~')) out.push(<del key={key}>{token.slice(2, -2)}</del>);
    else if (token.startsWith('[')) {
      const [, label, href] = token.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/) || [];
      out.push(href && SAFE_LINK.test(href)
        ? <a key={key} href={href} target={href.startsWith('/') ? undefined : '_blank'} rel="noreferrer">{label}</a>
        : label);
    } else out.push(<em key={key}>{inline(token.slice(1, -1), key)}</em>);
    last = match.index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const isTableDivider = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
const splitRow = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
const BLOCK_START = /^(#{1,4}\s|\s*```|\s*>|\s*([-*+]|\d+[.)])\s+)/;

export function Markdown({ text, className }: { text: string; className?: string }) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const nodes: React.ReactNode[] = [];
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const k = `md-${key++}`;
    if (/^\s*```/.test(line)) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i++]);
      i++;
      nodes.push(<pre key={k}><code>{body.join('\n')}</code></pre>);
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      const level = Math.min(5, heading[1].length + 1);
      const Tag = `h${level}` as 'h2' | 'h3' | 'h4' | 'h5';
      nodes.push(<Tag key={k}>{inline(heading[2], k)}</Tag>);
      i++;
      continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { nodes.push(<hr key={k} />); i++; continue; }
    if (line.includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
      const head = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(splitRow(lines[i++]));
      nodes.push(<div key={k} className="agent-table-wrap"><table>
        <thead><tr>{head.map((cell, c) => <th key={c} scope="col">{inline(cell, `${k}-h${c}`)}</th>)}</tr></thead>
        <tbody>{rows.map((row, r) => <tr key={r}>{head.map((_, c) => <td key={c}>{inline(row[c] ?? '', `${k}-${r}-${c}`)}</td>)}</tr>)}</tbody>
      </table></div>);
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ''));
      nodes.push(<blockquote key={k}>{inline(quote.join(' '), k)}</blockquote>);
      continue;
    }
    const listMatch = line.match(/^\s*([-*+]|\d+[.)])\s+/);
    if (listMatch) {
      const ordered = /\d/.test(listMatch[1]);
      const items: { text: string; checked?: boolean }[] = [];
      while (i < lines.length) {
        const item = lines[i].match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
        if (!item || /\d/.test(item[1]) !== ordered) {
          if (items.length && lines[i].trim() && /^\s{2,}/.test(lines[i])) { items[items.length - 1].text += ` ${lines[i].trim()}`; i++; continue; }
          break;
        }
        const task = item[2].match(/^\[( |x|X)\]\s+(.*)$/);
        items.push(task ? { text: task[2], checked: task[1] !== ' ' } : { text: item[2] });
        i++;
      }
      const List = ordered ? 'ol' : 'ul';
      nodes.push(<List key={k}>{items.map((item, n) => <li key={n} data-task={item.checked === undefined ? undefined : item.checked ? 'done' : 'open'}>
        {item.checked !== undefined && <span className="agent-check" aria-label={item.checked ? 'Done' : 'Not done'} role="img" />}
        {inline(item.text, `${k}-${n}`)}
      </li>)}</List>);
      continue;
    }
    const para: string[] = [line.trim()];
    i++;
    while (i < lines.length && lines[i].trim() && !BLOCK_START.test(lines[i])
      && !(lines[i].includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1]))) para.push(lines[i++].trim());
    nodes.push(<p key={k}>{inline(para.join(' '), k)}</p>);
  }
  return <div className={className ? `agent-md ${className}` : 'agent-md'}>{nodes}</div>;
}
