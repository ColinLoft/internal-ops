import { describe, expect, it } from 'vitest';
import { FLOWN_AREAS, flownAreaFromPath, flownAreaItems } from './flownAreas';

describe('Flown area navigation', () => {
  it('keeps six areas and canonical screens without losing Messages', () => {
    expect(FLOWN_AREAS).toEqual(['Home', 'Work', 'People', 'Money', 'Make', 'Library']);
    expect(flownAreaItems('Work').map((item) => item.path)).toContain('/messages');
    expect(flownAreaItems('Money').find((item) => item.key === 'grants')?.path).toBe('/company/grants');
    expect(flownAreaItems('Make').find((item) => item.key === 'parts-inventory')?.path).toBe('/engineering/inventory');
  });
  it('keeps record pages in their own areas', () => {
    expect(flownAreaFromPath('/company/grants/award-id')).toBe('Money');
    expect(flownAreaFromPath('/programs/task/task-id')).toBe('Work');
    expect(flownAreaFromPath('/engineering/software/project-id')).toBe('Make');
    expect(flownAreaFromPath('/engineering/flown/files')).toBe('Library');
  });
});
