import { describe, expect, it } from 'vitest';
import { isKnownWorkspacePath, isRailPath, legacyWorkspaceRedirect, workspaceTabFromPath } from './workspaceRoutes';

describe('workspace detail routes', () => {
  it.each(['/brand', '/brand/integrations', '/brand/publishing/post-id'])('resolves %s on a cold load', path => {
    expect(isKnownWorkspacePath(path)).toBe(true);
    expect(workspaceTabFromPath(path)).toBe('brand');
    expect(legacyWorkspaceRedirect(path)).toBeNull();
  });
  it('routes Assistant and Chat to their own workspace screens', () => {
    expect(isKnownWorkspacePath('/assistant')).toBe(true);
    expect(legacyWorkspaceRedirect('/assistant')).toBe('/agent');
    expect(isKnownWorkspacePath('/agent')).toBe(true);
    expect(isKnownWorkspacePath('/agent/123e4567-e89b-12d3-a456-426614174000')).toBe(true);
    expect(workspaceTabFromPath('/agent/123e4567-e89b-12d3-a456-426614174000')).toBe('assistant');
    expect(isKnownWorkspacePath('/chat')).toBe(true);
    expect(workspaceTabFromPath('/assistant')).toBe('assistant');
    expect(workspaceTabFromPath('/chat')).toBe('chat');
    expect(isKnownWorkspacePath('/crm/opportunities/abc')).toBe(true);
    expect(workspaceTabFromPath('/crm/contracts')).toBe('customers');
    expect(isRailPath('/home')).toBe(true);
    expect(isRailPath('/assistant')).toBe(true);
    expect(isRailPath('/chat')).toBe(true);
    expect(isRailPath('/calendar')).toBe(true);
    expect(isRailPath('/company/grants')).toBe(false);
    expect(isRailPath('/meetings')).toBe(true);
  });
  it.each(['/tasks', '/tasks/task-id', '/programs', '/programs/tasks', '/programs/task/task-id', '/programs/tasks/'])('resolves %s to Tasks before any navigation event', path => {
    expect(workspaceTabFromPath(path)).toBe('programs');
  });
  it('resolves moved calendar routes and engineering aliases on a cold load', () => {
    expect(workspaceTabFromPath('/programs/calendar')).toBe('calendar');
    expect(workspaceTabFromPath('/products/software')).toBe('engineering');
    expect(workspaceTabFromPath('/engineering/inventory')).toBe('engineering');
  });
  it('accepts project, review, large task, and grant detail links', () => {
    for (const path of [
      '/engineering/software/project-id', '/engineering/mechanical/project-id',
      '/engineering/electrical/project-id', '/engineering/systems/project-id',
      '/engineering/review/review-id', '/engineering/inventory', '/engineering/flown',
      '/engineering/flown/requests', '/programs/task/task-id',
      '/company/grants/grant-id', '/customers/contracts/contract-id', '/systems',
    ]) expect(isKnownWorkspacePath(path), path).toBe(true);
  });

  it('does not classify unknown roots or unsupported engineering depths as workspace pages', () => {
    expect(isKnownWorkspacePath('/unknown-page')).toBe(false);
    expect(isKnownWorkspacePath('/engineering/software/project-id/unknown')).toBe(false);
  });
});

describe('legacy workspace redirects', () => {
  it('sends old notifications page links home without keeping a standalone route', () => {
    expect(legacyWorkspaceRedirect('/notifications/')).toBe('/home');
    expect(isKnownWorkspacePath('/notifications')).toBe(false);
  });
  it('moves old messages and channels links to the restored Chat page', () => {
    expect(legacyWorkspaceRedirect('/messages')).toBe('/chat');
    expect(legacyWorkspaceRedirect('/channels', '?c=team')).toBe('/chat?c=team');
  });
  it('sends /company/home and /company/tasks deep links to the real pages', () => {
    expect(legacyWorkspaceRedirect('/company/home')).toBe('/home');
    expect(legacyWorkspaceRedirect('/company/tasks/', '?status=blocked')).toBe('/programs/tasks?status=blocked');
    expect(workspaceTabFromPath('/company/tasks')).toBe('programs');
    expect(legacyWorkspaceRedirect('/company/grants')).toBeNull();
    expect(isKnownWorkspacePath('/company/grants')).toBe(true);
  });
  it('sends moved routes to their current pages', () => {
    expect(legacyWorkspaceRedirect('/tasks')).toBe('/programs/tasks');
    expect(legacyWorkspaceRedirect('/tasks/abc')).toBe('/programs/task/abc');
    expect(legacyWorkspaceRedirect('/programs/calendar/')).toBe('/calendar');
    expect(legacyWorkspaceRedirect('/products')).toBe('/make/projects');
    expect(legacyWorkspaceRedirect('/products/hardware/p1', '?tab=notes')).toBe('/engineering/hardware/p1?tab=notes');
    expect(legacyWorkspaceRedirect('/wildfire/overview')).toBe('/wildfire/opportunities');
    expect(legacyWorkspaceRedirect('/wildfire/requests')).toBe('/customers/support');
    expect(legacyWorkspaceRedirect('/forms/f1')).toBe('/company/forms?form=f1');
    expect(legacyWorkspaceRedirect('/company/ideas')).toBe('/company/forms');
    expect(legacyWorkspaceRedirect('/company')).toBe('/company/forms');
    expect(legacyWorkspaceRedirect('/customers/contacts', '?contact=c1')).toBe('/customers/organizations?contact=c1');
    expect(legacyWorkspaceRedirect('/customers/companies', '?company=o1')).toBe('/customers/organizations?company=o1');
  });

  it('leaves current routes alone', () => {
    expect(legacyWorkspaceRedirect('/programs/tasks')).toBeNull();
    expect(legacyWorkspaceRedirect('/calendar')).toBeNull();
    expect(legacyWorkspaceRedirect('/make/projects')).toBeNull();
    expect(legacyWorkspaceRedirect('/make/inventory')).toBeNull();
  });
  it('keeps resources and operations aliases on truthful destinations', () => {
    expect(legacyWorkspaceRedirect('/finance/resources')).toBe('/company/resources');
    expect(legacyWorkspaceRedirect('/finance/grants/grant-123', '?from=search')).toBe('/company/grants/grant-123?from=search');
    expect(legacyWorkspaceRedirect('/finance/transactions')).toBeNull();
    expect(legacyWorkspaceRedirect('/company/grant-resources')).toBe('/company/resources');
    expect(workspaceTabFromPath('/company/resources')).toBe('company');
    expect(legacyWorkspaceRedirect('/operations')).toBe('/programs/tasks');
    expect(workspaceTabFromPath('/operations')).toBe('programs');
  });
  it('preserves task filters and moves engineering projects, reviews and inventory to Make', () => {
    for (const discipline of ['software', 'mechanical', 'electrical', 'systems']) {
      expect(legacyWorkspaceRedirect(`/engineering/${discipline}`)).toBe(`/programs/tasks?discipline=${discipline}`);
      expect(legacyWorkspaceRedirect(`/engineering/${discipline}/project-id`)).toBe('/make/projects/project-id/history');
    }
    expect(legacyWorkspaceRedirect('/engineering/review')).toBe('/make/reviews');
    expect(legacyWorkspaceRedirect('/engineering/review/review-id')).toBe('/make/reviews/review-id');
    expect(legacyWorkspaceRedirect('/engineering/inventory','?part=123')).toBe('/make/inventory?part=123');
    expect(isKnownWorkspacePath('/make/projects/project-id/history')).toBe(true);
    expect(workspaceTabFromPath('/make')).toBe('engineering');
  });
});
