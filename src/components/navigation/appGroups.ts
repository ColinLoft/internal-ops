import { Bot, Landmark, ListChecks, Megaphone, Scale, Users, Wrench, type LucideIcon } from 'lucide-react';
import { FLOWN_AREAS, flownAreaItems, flownItemAllowed, isFlownItemSelected, pinnedFlownItems } from './flownAreas';
import { workspaceApps } from './workspaceDestinations';

type NavItem = (typeof pinnedFlownItems)[number];
type Member = { path: string; label: string; workspaceWide?: true; requiredAccess?: string };
export type AppGroup = { id: string; label: string; icon: LucideIcon; members: Member[] };
export type AllowedAppGroup = Omit<AppGroup, 'members'> & { members: Member[]; href: string };

const flown = (key: string) => `/engineering/flown/${key}`;

/** The launcher's standalone apps and groups of related pages. */
export const APP_GROUPS: AppGroup[] = [
  ...workspaceApps.map(({ id, path, label, icon }): AppGroup => ({
    id, label, icon, members: [{ path, label, workspaceWide: true }],
  })),
  { id: 'tasks', label: 'Tasks', icon: ListChecks, members: [
    { path: '/programs/tasks', label: 'Tasks' }, { path: flown('requests'), label: 'Requests' },
  ] },
  { id: 'finance', label: 'Finance', icon: Landmark, members: [
    { path: '/finance', label: 'Overview', requiredAccess: 'finance' },
    { path: '/finance/account', label: 'Account details', requiredAccess: 'finance' },
    { path: '/finance/activity', label: 'Transactions', requiredAccess: 'finance' },
    { path: '/finance/cards', label: 'Cards', requiredAccess: 'finance' },
    { path: '/finance/checks', label: 'Check deposits', requiredAccess: 'finance' },
    { path: '/finance/invoices', label: 'Invoices', requiredAccess: 'finance' },
    { path: '/finance/donations', label: 'Donations', requiredAccess: 'finance' },
    { path: '/finance/payments', label: 'Payments', requiredAccess: 'finance' },
    { path: flown('budget-expenses'), label: 'Budget and expenses' },
    { path: '/company/grants', label: 'Grants' }, { path: flown('donations'), label: 'Donation records' },
    { path: '/company/find-grants', label: 'Find grants' }, { path: '/company/resources', label: 'Grant resources' },
    { path: '/finance/documents', label: 'Documents', requiredAccess: 'finance' },
    // Anyone on staff can ask to be paid back, with or without Finance access. Listed last so
    // the launcher still opens the first Finance page a person has, when they have one.
    { path: '/finance/reimbursements', label: 'Reimbursements', workspaceWide: true },
  ] },
  { id: 'crm', label: 'CRM', icon: Users, members: [
    { path: '/crm', label: 'Overview', requiredAccess: 'customers' }, { path: '/crm/contacts', label: 'Contacts', requiredAccess: 'customers' },
    { path: '/crm/companies', label: 'Companies', requiredAccess: 'customers' }, { path: '/crm/opportunities', label: 'Opportunities', requiredAccess: 'customers' },
    { path: '/crm/support', label: 'Support', requiredAccess: 'support' },
  ] },
  { id: 'legal', label: 'Legal', icon: Scale, members: [
    { path: '/legal', label: 'Dashboard', workspaceWide: true }, { path: '/legal/contracts', label: 'Contracts', workspaceWide: true },
    { path: '/legal/compliance', label: 'Compliance', workspaceWide: true }, { path: '/legal/documents', label: 'Documents', workspaceWide: true },
    { path: flown('space-legal'), label: 'Space and legal items' },
  ] },
  { id: 'make', label: 'Make', icon: Wrench, members: [
    { path: '/make', label: 'Dashboard', workspaceWide: true },
    { path: '/make/projects', label: 'Projects', workspaceWide: true }, { path: '/make/inventory', label: 'Inventory', workspaceWide: true },
    { path: flown('station-designs'), label: 'Station designs' }, { path: '/engineering/inventory', label: 'Parts' },
    { path: flown('build-jobs'), label: 'Builds' }, { path: flown('machines'), label: 'Machines' },
    { path: '/wildfire/deployments', label: 'Stations' }, { path: flown('monitoring'), label: 'Monitoring' },
    { path: flown('field-tests'), label: 'Field tests' }, { path: flown('aircraft'), label: 'Aircraft' },
    { path: flown('compliance'), label: 'Compliance' }, { path: '/engineering/projects', label: 'Engineering' },
  ] },
  { id: 'agent', label: 'Agent', icon: Bot, members: [
    { path: '/agent', label: 'Agent', workspaceWide: true },
  ] },
  { id: 'brand', label: 'Brand', icon: Megaphone, members: [{ path:'/brand',label:'Dashboard',workspaceWide:true }] },
];

const navItems: NavItem[] = [...pinnedFlownItems, ...FLOWN_AREAS.flatMap((area) => flownAreaItems(area))];
const navItemFor = (path: string) => navItems.find((item) => item.path === path);

/** The apps this person can open, each pointing at its first page they can see. */
export function allowedAppGroups(access: Record<string, number> | null, isVisible: (key: string) => boolean): AllowedAppGroup[] {
  return APP_GROUPS.flatMap((group) => {
    const members = group.members.filter((member) => {
      // The former rail destinations are available to all signed-in workspace users.
      if (member.workspaceWide) return true;
      if (member.requiredAccess) return (access?.[member.requiredAccess] ?? 0) >= 1;
      const item = navItemFor(member.path);
      return !!item && flownItemAllowed(item, access, isVisible);
    });
    return members.length ? [{ ...group, members, href: members[0].path }] : [];
  });
}

export const appGroupForPath = (path: string) =>
  APP_GROUPS.find((group) => group.members.some((member) => isFlownItemSelected(member.path, path))) ?? null;
