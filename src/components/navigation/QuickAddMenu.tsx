import React, { useEffect, useRef } from 'react';
import { ArrowRight, CalendarPlus, ClipboardList, FolderPlus, HandCoins, ListChecks, Receipt, UserPlus, type LucideIcon } from 'lucide-react';
import { navigate } from '../../lib/navigate';
import { menuKeys } from './TopbarPopover';

export type QuickAddGroup = 'Work' | 'Operations' | 'People';
export type QuickAddItem = { key: string; group: QuickAddGroup; label: string; detail: string; icon: LucideIcon; page: string; href?: string };

export const QUICK_ADD_ITEMS: QuickAddItem[] = [
  { key: 'task', group: 'Work', label: 'Task', detail: 'Create and assign a task', icon: ListChecks, page: '/programs/tasks', href: '/programs/tasks?newTask=' },
  { key: 'project', group: 'Work', label: 'Project', detail: 'Start a project with tasks and files', icon: FolderPlus, page: '/engineering/projects', href: '/engineering/projects?new=1' },
  { key: 'event', group: 'Work', label: 'Event', detail: 'Schedule a meeting, test or deadline', icon: CalendarPlus, page: '/calendar' },
  { key: 'grant', group: 'Operations', label: 'Grant', detail: 'Track a funding opportunity', icon: HandCoins, page: '/company/grants', href: '/company/grants?new=1' },
  { key: 'request', group: 'Operations', label: 'Request', detail: 'Ask for something to be made, bought or fixed', icon: ClipboardList, page: '/engineering/flown/requests', href: '/engineering/flown/requests?new=1' },
  { key: 'reimbursement', group: 'Operations', label: 'Reimbursement', detail: 'Submit an expense to be paid back', icon: Receipt, page: '/finance/reimbursements', href: '/finance/reimbursements?new=1' },
  { key: 'contact', group: 'People', label: 'Contact', detail: 'Add a person or organization', icon: UserPlus, page: '/customers/organizations', href: '/customers/organizations?new=contact' },
];

const GROUPS: QuickAddGroup[] = ['Work', 'Operations', 'People'];

export const quickAddItemsFor = (allowedPaths: Set<string>) => QUICK_ADD_ITEMS.filter((item) => allowedPaths.has(item.page));

export const QuickAddMenu: React.FC<{ items: QuickAddItem[]; onAddEvent: () => void; onDone: () => void }> = ({ items, onAddEvent, onDone }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus(); }, []);
  const groups = GROUPS.map((group) => ({ group, entries: items.filter((item) => item.group === group) })).filter(({ entries }) => entries.length);
  return (
    <div ref={ref} role="menu" aria-label="Create new" className="workspace-menu workspace-create flown-popover-surface" onKeyDown={menuKeys}>
      <header className="flown-popover-head" aria-hidden="true">
        <p className="workspace-create-kicker">Create new</p>
        <p className="flown-popover-sub">Start something new in Flown.</p>
      </header>
      {groups.length === 0 && <p className="workspace-menu-empty">Nothing you can create here yet.</p>}
      {groups.map(({ group, entries }) => (
        <div key={group} role="group" aria-label={group} className="workspace-create-group">
          <p className="workspace-create-group-label" aria-hidden="true">{group}</p>
          {entries.map(({ key, label, detail, icon: Icon, href }) => (
            <button
              key={key}
              type="button"
              role="menuitem"
              className="workspace-menu-item"
              onClick={() => {
                onDone();
                if (href) navigate(href);
                else onAddEvent();
              }}
            >
              <Icon aria-hidden="true" strokeWidth={1.75} />
              <span className="workspace-create-text">
                <span className="workspace-menu-label">{label}</span>
                <span className="workspace-menu-detail">{detail}</span>
              </span>
              <ArrowRight aria-hidden="true" strokeWidth={1.75} className="workspace-create-go" />
            </button>
          ))}
        </div>
      ))}
    </div>
  );
};
