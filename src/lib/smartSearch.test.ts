import { describe, expect, it, vi } from 'vitest';

const invoke = vi.hoisted(() => vi.fn());
const searchRecords = vi.hoisted(() => vi.fn());
vi.mock('./supabase', () => ({ supabase: { functions: { invoke } } }));
vi.mock('./useRecordSearch', () => ({ recordTypes: ['Grant', 'Task', 'Company'], searchRecords }));

import { keywordPlan, runSmartSearch } from './smartSearch';

const hit = (id: string, title: string) => ({ id, recordId: id, type: 'Grant', title, detail: '', path: `/company/grants/${id}` });

describe('smart search', () => {
  it('falls back to keywords and record types from the request', () => {
    expect(keywordPlan('Show me the grants from Adobe about wildfire sensors')).toMatchObject({
      terms: ['adobe', 'wildfire', 'sensors'], types: ['Grant'], source: 'keywords',
    });
  });

  it('uses the AI plan and ranks records matched by more than one term first', async () => {
    invoke.mockResolvedValueOnce({ data: { search: { terms: ['adobe', 'wildfire'], types: ['Grant', 'Unknown'], summary: '' } }, error: null });
    searchRecords
      .mockResolvedValueOnce([hit('1', 'Adobe fund'), hit('2', 'Adobe wildfire grant')])
      .mockResolvedValueOnce([hit('2', 'Adobe wildfire grant')]);
    const { plan, hits } = await runSmartSearch('funding from adobe for fire work');
    expect(plan).toMatchObject({ source: 'ai', types: ['Grant'] });
    expect(searchRecords).toHaveBeenCalledWith('adobe', { types: ['Grant'], limit: 6 });
    expect(hits.map((record) => record.id)).toEqual(['2', '1']);
  });

  it('still searches when the AI service is unavailable', async () => {
    invoke.mockResolvedValueOnce({ data: null, error: new Error('Function not found') });
    searchRecords.mockResolvedValue([]);
    const { plan } = await runSmartSearch('tasks for Bradeen Hill');
    expect(plan).toMatchObject({ source: 'keywords', terms: ['bradeen', 'hill'], types: ['Task'] });
  });
});
