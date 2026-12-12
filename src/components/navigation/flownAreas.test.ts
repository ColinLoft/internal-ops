import { describe, expect, it } from 'vitest';
import { FLOWN_AREAS, flownAreaFromPath, flownAreaItems, flownItemAllowed } from './flownAreas';

describe('Flown area navigation', () => {
  it('keeps six areas and canonical screens without the retired in-app Messages', () => {
    expect(FLOWN_AREAS).toEqual(['Home', 'Work', 'People', 'Money', 'Make', 'Library']);
    expect(flownAreaItems('Work').map((item) => item.path)).not.toContain('/messages');
    expect(flownAreaItems('Money').find((item) => item.key === 'grants')?.path).toBe('/company/grants');
    expect(flownAreaItems('Make').find((item) => item.key === 'parts-inventory')?.path).toBe('/engineering/inventory');
  });
  it('keeps record pages in their own areas', () => {
    expect(flownAreaFromPath('/company/grants/award-id')).toBe('Money');
    expect(flownAreaFromPath('/programs/task/task-id')).toBe('Work');
    expect(flownAreaFromPath('/engineering/software/project-id')).toBe('Make');
    expect(flownAreaFromPath('/engineering/flown/files')).toBe('Library');
  });
  it('hides modules switched off for the person', () => {
    const items = flownAreaItems('Make');
    const aircraft = items.find((item) => item.key === 'aircraft')!;
    const inventory = items.find((item) => item.key === 'parts-inventory')!;
    expect(flownItemAllowed(aircraft, {}, () => true)).toBe(true);
    expect(flownItemAllowed(aircraft, { engineering: 2 }, (key) => key !== 'aircraft')).toBe(false);
    expect(flownItemAllowed(inventory, {}, () => true)).toBe(false);
  });
});
