import { useEffect, useState } from 'react';
import {
  Archive, BookText, Building2, CalendarClock, ChevronDown, CircleAlert, ClipboardCheck, FileLock2, Files, Handshake, Landmark, LayoutDashboard, Lightbulb,
  PenLine, ShieldCheck, Siren, Stamp, TriangleAlert, Users, type LucideIcon,
} from 'lucide-react';
import { followWorkspaceLink } from '../../lib/navigate';
import { NAV_GROUPS, navItemFor, type LegalRoute } from './legalModel';

const ICONS: Record<string, LucideIcon> = {
  overview: LayoutDashboard, attention: CircleAlert, deadlines: CalendarClock, 'org-records': Building2, governance: Landmark, people: Users,
  contracts: Handshake, signatures: PenLine, ip: Lightbulb, ndas: FileLock2, compliance: ClipboardCheck, insurance: ShieldCheck, risks: TriangleAlert,
  incidents: Siren, documents: Files, filings: Stamp, policies: BookText, archive: Archive,
};

/** Collapsible Legal nav groups. The group holding the current page opens on arrival; the others keep whatever the user chose. */
export function LegalNavGroups({ route, search = '', needsSetup = [], counts = {} }: {
  route: LegalRoute; search?: string; needsSetup?: string[]; counts?: Record<string, number>;
}) {
  const active = navItemFor(route, search)?.key;
  const current = NAV_GROUPS.find((group) => group.items.some((item) => item.key === active))?.label;
  const [open, setOpen] = useState<Set<string>>(() => new Set(NAV_GROUPS.map((group) => group.label)));
  useEffect(() => { if (current) setOpen((value) => value.has(current) ? value : new Set(value).add(current)); }, [current]);

  return <>{NAV_GROUPS.map((group) => <details key={group.label} className="lg-nav-group" open={open.has(group.label)}
    onToggle={(event) => {
      const isOpen = event.currentTarget.open;
      setOpen((value) => {
        if (value.has(group.label) === isOpen) return value;
        const next = new Set(value);
        if (isOpen) next.add(group.label); else next.delete(group.label);
        return next;
      });
    }}>
    <summary>{group.label}<ChevronDown aria-hidden /></summary>
    {group.items.map((item) => {
      const Icon = ICONS[item.key] ?? Files;
      return <a key={item.key} href={item.href} aria-current={active === item.key ? 'page' : undefined} onClick={(event) => followWorkspaceLink(event, item.href)}>
        <Icon aria-hidden /><span>{item.label}</span>
        {needsSetup.includes(item.key) ? <span className="lg-nav-flag">Needs setup</span>
          : counts[item.key] ? <span className="lg-nav-count" aria-label={`${counts[item.key]} open`}>{counts[item.key]}</span> : null}
      </a>;
    })}
  </details>)}</>;
}
