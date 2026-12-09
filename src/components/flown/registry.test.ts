import { describe, expect, it } from 'vitest';
import { FLOWN_AREAS, FLOWN_MODULES, flownModuleByKey } from './registry';

describe('Flown module registry', () => {
  it('covers the 29 modules across the seven spec areas', () => {
    expect(FLOWN_MODULES).toHaveLength(29);
    expect([...new Set(FLOWN_MODULES.map((module) => module.area))]).toEqual(FLOWN_AREAS);
    expect(new Set(FLOWN_MODULES.map((module) => module.key)).size).toBe(29);
  });

  it('gives every module records, screens, workflow, automation and connections', () => {
    for (const module of FLOWN_MODULES) {
      expect(module.screens.length, module.key).toBeGreaterThan(0);
      expect(module.records.length, module.key).toBeGreaterThan(0);
      expect(module.statuses.length, module.key).toBeGreaterThan(0);
      expect(module.automations.length, module.key).toBeGreaterThan(0);
      expect(module.connections.length, module.key).toBeGreaterThan(0);
    }
  });

  it('keeps the aircraft boundary explicit', () => {
    const aircraft = flownModuleByKey('aircraft');
    expect(aircraft?.description).toContain('never launches aircraft');
    expect(aircraft?.automations.join(' ')).toContain('never invoke aircraft controls');
  });
});
