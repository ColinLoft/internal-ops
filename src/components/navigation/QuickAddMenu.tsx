import React from 'react';
import { CalendarPlus, ClipboardList, FolderPlus, HandCoins, ListChecks, Receipt, UserPlus, type LucideIcon } from 'lucide-react';
import { navigate } from '../../lib/navigate';

export type QuickAddItem = { key: string; label: string; detail: string; icon: LucideIcon; page: string; href?: string };

export const QUICK_ADD_ITEMS: QuickAddItem[] = [
  { key: 'task', label: 'New task', detail: 'Something someone needs to do', icon: ListChecks, page: '/programs/tasks', href: '/programs/tasks?newTask=' },
  { key: 'project', label: 'New project', detail: 'A body of work with tasks and files', icon: FolderPlus, page: '/engineering/projects', href: '/engineering/projects?new=1' },
  { key: 'event', label: 'New event', detail: 'A meeting, test or deadline', icon: CalendarPlus, page: '/calendar' },
  { key: 'grant', label: 'New grant', detail: 'A funder you are pursuing', icon: HandCoins, page: '/company/grants', href: '/company/grants?new=1' },
  { key: 'request', label: 'New request', detail: 'Ask someone to make, buy or fix', icon: ClipboardList, page: '/engineering/flown/requests', href: '/engineering/flown/requests?new=1' },
  { key: 'reimbursement', label: 'New reimbursement', detail: 'Get paid back for a purchase', icon: Receipt, page: '/finance/reimbursements', href: '/finance/reimbursements?new=1' },
  { key: 'contact', label: 'New contact', detail: 'A person at a company or site', icon: UserPlus, page: '/customers/organizations', href: '/customers/organizations?new=contact' },
];

export const quickAddItemsFor = (allowedPaths: Set<string>) => QUICK_ADD_ITEMS.filter((item) => allowedPaths.has(item.page));

export const QuickAddMenu: React.FC<{ items: QuickAddItem[]; onAddEvent: () => void; onDone: () => void }> = ({ items, onAddEvent, onDone }) => (
  <div role="menu" aria-label="Quick add" className="workspace-menu">
    <p className="workspace-menu-heading" aria-hidden="true">Create</p>
    {items.length === 0 && <p className="workspace-menu-empty">Nothing you can create here yet.</p>}
    {items.map(({ key, label, detail, icon: Icon, href }) => (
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
        <span>
          <span className="workspace-menu-label">{label}</span>
          <span className="workspace-menu-detail">{detail}</span>
        </span>
      </button>
    ))}
  </div>
);
