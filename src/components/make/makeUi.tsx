import { useEffect, useState, type ReactNode } from 'react';
import {
  Activity, Boxes, CircuitBoard, ClipboardCheck, Cog, Factory, FileText, FlaskConical, FolderKanban, Gauge, LayoutDashboard, ListChecks,
  MapPin, PackageSearch, PenTool, Radio, ShieldAlert, ShoppingCart, Truck, UserCheck, Users, Warehouse, Wrench, type LucideIcon,
} from 'lucide-react';
import { followWorkspaceLink } from '../../lib/navigate';
import { userFacingError } from '../../lib/userFacingError';
import { STAGES, pretty, text, toneOf } from './makeModel';

export const NAV_ICONS: Record<string, LucideIcon> = {
  '': LayoutDashboard, 'my-work': UserCheck, projects: FolderKanban, activity: Activity,
  cad: PenTool, tasks: ListChecks, prototypes: FlaskConical, reviews: ClipboardCheck, documentation: FileText, bom: Boxes,
  production: Factory, 'work-orders': ClipboardCheck, inventory: Warehouse, procurement: ShoppingCart, machines: Cog,
  inspections: Gauge, testing: FlaskConical, quality: ShieldAlert, ncrs: ShieldAlert,
  files: FileText, suppliers: Truck,
  deployments: MapPin, 'field-work-orders': Wrench, maintenance: Wrench, 'field-reports': Radio,
  access: Users, parts: PackageSearch, electrical: CircuitBoard,
};
export const GROUP_ICONS: Record<string, LucideIcon> = {
  Overview: LayoutDashboard, Engineering: PenTool, Manufacturing: Factory, 'Quality & Testing': Gauge, Resources: FileText, 'Field Operations': MapPin,
};

export function Pill({ value, section, label }: { value: unknown; section?: string; label?: string }) {
  const raw = text(value);
  if (!raw) return <span className="mk-pill" data-tone="neutral">—</span>;
  return <span className="mk-pill" data-tone={toneOf(raw, section)}>{label ?? pretty(raw)}</span>;
}

const PRIORITY_LEVEL: Record<string, number> = { low: 1, medium: 2, high: 3, urgent: 4 };
export function Priority({ value }: { value: unknown }) {
  const raw = text(value);
  if (!raw) return <span className="mk-muted">—</span>;
  const level = PRIORITY_LEVEL[raw] ?? 0;
  return <span className="mk-priority" data-level={level}>
    <span aria-hidden className="mk-priority-bars">{[1, 2, 3].map(bar => <i key={bar} data-on={bar <= Math.min(level, 3)} />)}</span>{pretty(raw)}
  </span>;
}

export type PersonLike = { id: string; name: string; avatar?: string };
export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}
export function Avatar({ person, size = 24 }: { person?: PersonLike | null; size?: number }) {
  const [failed, setFailed] = useState(false);
  const name = person?.name ?? 'Unknown person';
  const usable = person?.avatar && /^(https?:|data:image|\/)/.test(person.avatar) && !failed;
  return <span className="mk-avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }} title={name}>
    {usable ? <img src={person!.avatar} alt="" onError={() => setFailed(true)} /> : <span aria-hidden>{person ? initials(name) : '?'}</span>}
  </span>;
}
export function PersonChip({ person, empty = 'Unassigned' }: { person?: PersonLike | null; empty?: string }) {
  if (!person) return <span className="mk-muted">{empty}</span>;
  return <span className="mk-person"><Avatar person={person} size={20} /><span>{person.name}</span></span>;
}

export function Empty({ icon: Icon, title, body, action }: { icon: LucideIcon; title: string; body: string; action?: ReactNode }) {
  return <div className="mk-empty-state">
    <span className="mk-empty-icon" aria-hidden><Icon size={20} strokeWidth={1.6} /></span>
    <div><p className="mk-empty-title">{title}</p><p className="mk-empty-body">{body}</p>{action && <div className="mk-empty-action">{action}</div>}</div>
  </div>;
}

export function ActionLink({ href, children, className = 'mk-button' }: { href: string; children: ReactNode; className?: string }) {
  return <a className={className} href={href} onClick={event => followWorkspaceLink(event, href)}>{children}</a>;
}

/** Shows where a project or product sits in Flown's development stages. Only the stored stage is shown; nothing is inferred. */
export function StageTrack({ stage, compact = false }: { stage: unknown; compact?: boolean }) {
  const current = STAGES.indexOf(text(stage) as typeof STAGES[number]);
  return <div className={compact ? 'mk-stage mk-stage-compact' : 'mk-stage'} role="img"
    aria-label={current < 0 ? 'Development stage not set' : `Stage ${current + 1} of ${STAGES.length}: ${pretty(STAGES[current])}`}>
    <ol aria-hidden>{STAGES.map((name, index) => <li key={name} data-state={current < 0 ? 'unset' : index < current ? 'done' : index === current ? 'current' : 'next'}>
      {!compact && <span>{pretty(name)}</span>}</li>)}</ol>
  </div>;
}

type Counted = { count: number | null; error: unknown };
/** Runs several head-count queries at once. A failed count stays null so it is shown as unknown, never as zero. */
export function useCounts(specs: Record<string, () => PromiseLike<Counted>>, deps: unknown[] = []) {
  const [state, setState] = useState<{ counts: Record<string, number | null>; error: string; loading: boolean }>({ counts: {}, error: '', loading: true });
  useEffect(() => {
    let active = true;
    const keys = Object.keys(specs);
    void Promise.all(keys.map(key => Promise.resolve(specs[key]()).then(result => result, error => ({ count: null, error })))).then(results => {
      if (!active) return;
      const failure = results.find(result => result.error)?.error;
      setState({ counts: Object.fromEntries(keys.map((key, index) => [key, results[index].error ? null : results[index].count ?? null])),
        error: failure ? userFacingError(failure as never, 'Some counts could not be loaded.') : '', loading: false });
    });
    return () => { active = false; };
  }, deps);
  return state;
}

export const formatCount = (value: number | null | undefined) => typeof value === 'number' ? value.toLocaleString() : '—';
export const dateLabel = (value: unknown) => {
  const raw = text(value);
  if (!raw) return '';
  const date = new Date(raw.length === 10 ? `${raw}T12:00:00` : raw);
  return Number.isNaN(date.getTime()) ? raw : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};
export const isOverdue = (due: unknown, status: unknown) => {
  const raw = text(due);
  return !!raw && raw < new Date().toLocaleDateString('en-CA') && !['completed', 'cancelled', 'closed'].includes(text(status));
};
