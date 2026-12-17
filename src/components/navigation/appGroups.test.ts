import { describe, expect, it } from 'vitest';
import { allowedAppGroups, appGroupForPath } from './appGroups';

describe('launcher app groups', () => {
  it('offers the standalone and combined apps, each opening its first available page', () => {
    const groups = allowedAppGroups({ programs: 2, finance: 0, customers: 1, wildfire: 0, engineering: 1 }, (key) => key !== 'requests');
    expect(groups.map((group) => group.label)).toEqual(['Chat', 'Meetings', 'Calendar', 'Tasks', 'Finance', 'CRM', 'Legal', 'Make', 'Agent', 'Brand']);
    expect(groups.find((group) => group.id === 'tasks')?.members.map((member) => member.label)).toEqual(['Tasks']);
    expect(groups.find((group) => group.id === 'finance')?.href).toBe('/engineering/flown/budget-expenses');
    expect(groups.find((group) => group.id === 'crm')?.members.map((member) => member.label)).toEqual(['Overview', 'Contacts', 'Companies', 'Opportunities']);
    expect(groups.find((group) => group.id === 'legal')?.href).toBe('/legal');
    expect(groups.find((group) => group.id === 'crm')?.href).toBe('/crm');
    expect(groups.find((group) => group.id === 'agent')?.href).toBe('/agent');
    expect(groups.find((group) => group.id === 'make')?.href).toBe('/make');
    expect(groups.find((group) => group.id === 'brand')?.href).toBe('/brand');
  });

  it('finds the app behind nested pages', () => {
    expect(appGroupForPath('/programs/task/123')?.id).toBe('tasks');
    expect(appGroupForPath('/engineering/mechanical')?.id).toBe('make');
    expect(appGroupForPath('/company/grants/abc')?.id).toBe('finance');
    expect(appGroupForPath('/finance/tax')?.id).toBe('finance');
    expect(appGroupForPath('/calendar')?.id).toBe('calendar');
    expect(appGroupForPath('/crm/opportunities/abc')?.id).toBe('crm');
    expect(appGroupForPath('/agent')?.id).toBe('agent');
    expect(appGroupForPath('/legal/contracts/abc')?.id).toBe('legal');
    expect(appGroupForPath('/legal/matters/holds')?.id).toBe('legal');
    expect(appGroupForPath('/agent/conversation-id')?.id).toBe('agent');
    expect(appGroupForPath('/brand/publishing/post-id')?.id).toBe('brand');
    expect(appGroupForPath('/home')).toBeNull();
  });

  it('opens Finance at its overview for members with Finance access', () => {
    const groups = allowedAppGroups({ finance: 1 }, () => true);
    expect(groups.find((group) => group.id === 'finance')?.href).toBe('/finance');
  });

  it('preserves access to the former rail destinations without legacy app permissions', () => {
    const groups = allowedAppGroups({}, () => false);
    expect(groups.map(({ href, members }) => [href, members.length])).toEqual([['/chat', 1], ['/meetings', 1], ['/calendar', 1], ['/finance/reimbursements', 1], ['/legal', 4], ['/make', 3], ['/agent', 1], ['/brand', 1]]);
  });
});
