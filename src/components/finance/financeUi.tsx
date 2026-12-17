import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Copy, RefreshCw, X } from 'lucide-react';
import { followWorkspaceLink } from '../../lib/navigate';

export function FinanceLink({ href, children, current, className }: { href: string; children: ReactNode; current?: boolean; className?: string }) {
  return <a className={className} href={href} aria-current={current ? 'page' : undefined} onClick={(event) => followWorkspaceLink(event, href)}>{children}</a>;
}

export function Panel({ title, action, children, className = '' }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`finance-panel ${className}`}><header><h2>{title}</h2>{action}</header>{children}</section>;
}

export function FinanceDialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog ref={ref} className="finance-dialog" aria-labelledby="finance-dialog-title" onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header><h2 id="finance-dialog-title">{title}</h2><button type="button" className="finance-icon-button" aria-label="Close dialog" onClick={onClose}><X /></button></header>
    {children}
  </dialog>;
}

export function QuietState({ icon: Icon, title, children, action }: { icon: typeof X; title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="finance-quiet-state"><Icon aria-hidden="true" /><div><strong>{title}</strong>{children && <p>{children}</p>}{action}</div></div>;
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <div className="finance-load-error" role="alert"><p>{message}</p>
    <button type="button" className="finance-button" onClick={onRetry}><RefreshCw aria-hidden="true" /> Try again</button></div>;
}

export function CopyValue({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return <button type="button" className="finance-copy" aria-label={`Copy ${label}`} onClick={() => {
    void navigator.clipboard?.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  }}>{copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}<span>{copied ? 'Copied' : 'Copy'}</span></button>;
}

export const statusLabel = (value: string) => value.replace(/_/g, ' ').replace(/^\w/, (letter) => letter.toUpperCase());
export function Pill({ value, tone }: { value: string; tone?: 'good' | 'warn' | 'bad' | 'info' }) {
  return <span className="finance-pill" data-tone={tone}>{statusLabel(value)}</span>;
}
