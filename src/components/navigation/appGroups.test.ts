import { describe, expect, it } from 'vitest';
import { allowedAppGroups, appGroupForPath } from './appGroups';

describe('launcher app groups', () => {
  it('offers only the combined apps, each opening its first page the person can see', () => {
    const groups = allowedAppGroups({ programs: 2, finance: 0, customers: 1, wildfire: 0, engineering: 1 }, (key) => key !== 'requests');
    expect(groups.map((group) => group.label)).toEqual(['Tasks', 'Finance', 'CRM', 'Legal', 'Make', 'Drive']);
    expect(groups.find((group) => group.id === 'tasks')?.members.map((member) => member.label)).toEqual(['Tasks']);
    expect(groups.find((group) => group.id === 'finance')?.href).toBe('/engineering/flown/budget-expenses');
    expect(groups.find((group) => group.id === 'crm')?.members.map((member) => member.label)).not.toContain('Customers');
  });

  it('finds the app behind nested pages', () => {
    expect(appGroupForPath('/programs/task/123')?.id).toBe('tasks');
    expect(appGroupForPath('/engineering/mechanical')?.id).toBe('make');
    expect(appGroupForPath('/company/grants/abc')?.id).toBe('finance');
    expect(appGroupForPath('/calendar')).toBeNull();
  });
});
