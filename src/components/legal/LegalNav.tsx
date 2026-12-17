import { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { followWorkspaceLink } from '../../lib/navigate';
import { NAV_GROUPS, type Section } from './legalModel';

const groupOf = (section: Section | null) => NAV_GROUPS.find((group) => group.items.some((item) => item.id === section))?.label;

/** Collapsible Legal nav groups. The group holding the current page opens on arrival; others keep whatever the user chose. */
export function LegalNavGroups({ section, needsSetup = [] }: { section: Section | null; needsSetup?: Section[] }) {
  const current = groupOf(section);
  const [open, setOpen] = useState<Set<string>>(() => new Set(current ? [current] : ['Overview']));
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
    {group.items.map((item) => <a key={item.id} href={item.href} aria-current={section === item.id ? 'page' : undefined} onClick={(event) => followWorkspaceLink(event, item.href)}>
      {item.label}{needsSetup.includes(item.id) && <span className="lg-nav-flag">Needs setup</span>}
    </a>)}
  </details>)}</>;
}
