// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../lib/supabase', () => ({ supabase: {} }));
import { AgentBlocks, type BlockHandlers } from './AgentBlocks';
import { CitationContext, Markdown } from './AgentMarkdown';
import type { AgentBlock } from './agentTypes';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

const button = (text: string) => [...host.querySelectorAll('button')].find((item) => item.textContent?.trim() === text);

describe('agent blocks', () => {
  it('turns cited refs into numbered links and drops refs that are not in the sources', () => {
    act(() => root.render(<CitationContext.Provider value={[
      { ref: 'R1', type: 'record', kind: 'Task', title: 'Order LTE modems', href: '/programs/task/t1' },
      { ref: 'W1', type: 'web', kind: 'example.org', title: 'Smoke detection study', href: 'https://example.org/study' },
    ]}>
      <Markdown text="The order is late [R1] and cameras work best [W1]. Unknown [R9]." />
    </CitationContext.Provider>));
    const links = [...host.querySelectorAll('a.agent-cite')];
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([['1', '/programs/task/t1'], ['2', 'https://example.org/study']]);
    expect(links[1].getAttribute('target')).toBe('_blank');
    expect(host.textContent).not.toContain('[R9]');
    expect(host.textContent).not.toContain('[R1]');
  });

  it('creates a task from a draft only after the person confirms', async () => {
    const onCreateTask = vi.fn(async () => null);
    const handlers: BlockHandlers = { interactive: true, onSend: () => undefined, onAnswer: () => undefined, onOpen: () => undefined, onRetryImage: () => undefined, onCreateTask };
    const blocks: AgentBlock[] = [{ type: 'draft', kind: 'task', title: 'Chase supplier', body: 'Confirm a ship date.' }];
    act(() => root.render(<AgentBlocks blocks={blocks} handlers={handlers} messageId="m1" />));
    expect(host.textContent).toContain('Suggested');
    act(() => button('Create task…')!.click());
    expect(onCreateTask).not.toHaveBeenCalled();
    await act(async () => { button('Create task')!.click(); });
    expect(onCreateTask).toHaveBeenCalledWith(0, { title: 'Chase supplier', body: 'Confirm a ship date.', dueDate: null });

    act(() => root.render(<AgentBlocks blocks={[{ ...blocks[0], created: { id: 't9', at: '2026-12-08T10:00:00Z' } } as AgentBlock]} handlers={handlers} messageId="m1" />));
    expect(host.textContent).toContain('Created');
    expect(button('Create task…')).toBeUndefined();
    expect(host.querySelector('a.agent-draft-done')?.getAttribute('href')).toBe('/programs/task/t9');
  });
});
