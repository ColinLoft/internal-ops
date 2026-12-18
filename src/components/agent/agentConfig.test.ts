import { describe, expect, it, vi } from 'vitest';
vi.mock('../../lib/supabase', () => ({ supabase: {} }));
import { availableCapabilities, lastScope, readStatus, visibleScopes } from './agentConfig';
import { dayGroup } from './AgentWorkspace';
import type { AgentMessage } from './agentTypes';

const message = (role: 'user' | 'assistant', blocks: AgentMessage['blocks']): AgentMessage =>
  ({ id: role, role, content: '', blocks, followups: [], attachments: [], status: null, source: 'text', created_at: '2026-12-08T10:00:00Z' });

describe('agent config', () => {
  it('hides gated scopes unless the person can open that app, and fails closed when access is unknown', () => {
    const ids = (access: Record<string, number> | null) => visibleScopes(access).map((scope) => scope.id);
    expect(ids(null)).not.toEqual(expect.arrayContaining(['finance']));
    expect(ids(null)).not.toContain('crm');
    expect(ids(null)).not.toContain('field');
    expect(ids({ finance: 1, customers: 0, wildfire: 2 })).toEqual(expect.arrayContaining(['finance', 'field']));
    expect(ids({ finance: 1, customers: 0, wildfire: 2 })).not.toContain('crm');
    expect(ids(null)).toContain('organization');
  });

  it('describes what an answer was based on without inventing counts', () => {
    expect(readStatus(null)).toBeNull();
    expect(readStatus({ label: 'Engineering', denied: false, records: 1, sections: [{ label: 'Tasks', count: 1 }, { label: 'Reviews', count: null }], web: 3 }))
      .toBe('1 Engineering record reviewed · 1 source unavailable · 3 web sources read');
    expect(readStatus({ label: 'Entire organization', denied: false, records: 0, sections: [], web: 0 })).toBe('0 organization records reviewed');
    expect(readStatus({ label: 'Finance', denied: true, records: 0, sections: [], web: 0 })).toBe('No access to Finance');
  });

  it('lists only capabilities the deployed function reports', () => {
    const labels = (caps: Parameters<typeof availableCapabilities>[0]) => availableCapabilities(caps).flatMap((group) => group.items.map((item) => item.label));
    const without = labels({ chat: true, image: false, voice: true });
    expect(without).not.toContain('Conduct research');
    expect(without).not.toContain('Generate images');
    expect(availableCapabilities({ chat: true, image: false, voice: true }).map((group) => group.label)).not.toContain('Research');
    expect(labels({ chat: true, image: true, voice: true, research: true })).toEqual(expect.arrayContaining(['Conduct research', 'Generate images']));
  });

  it('restores the scope from the latest message the person sent', () => {
    expect(lastScope([])).toBeNull();
    expect(lastScope([message('user', [])])).toBeNull();
    expect(lastScope([
      message('user', [{ type: 'context', scope: 'grants' }]),
      message('assistant', [{ type: 'context', scope: 'legal' }]),
      message('user', [{ type: 'context', scope: 'engineering', mode: 'research' }]),
    ])).toBe('engineering');
  });

  it('groups chats by calendar day', () => {
    const now = new Date(2026, 11, 8, 9, 0);
    expect(dayGroup(new Date(2026, 11, 8, 0, 5).toISOString(), now)).toBe('Today');
    expect(dayGroup(new Date(2026, 11, 7, 23, 50).toISOString(), now)).toBe('Yesterday');
    expect(dayGroup(new Date(2026, 11, 1, 12).toISOString(), now)).toBe('Previous 7 days');
    expect(dayGroup(new Date(2026, 10, 30, 12).toISOString(), now)).toBe('Older');
  });
});
