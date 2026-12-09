import { describe, expect, it } from 'vitest';
import { FIELD_DEFAULTS, FLOWN_AREAS, FLOWN_MODULES, flownModuleByKey, statusesFor } from './registry';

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

  it('uses one shared Issue record and per-type workflows', () => {
    const support = flownModuleByKey('support')!;
    const engineering = flownModuleByKey('engineering')!;
    expect(support.records.find((record) => record.key === 'issue')).toBe(engineering.records.find((record) => record.key === 'issue'));
    expect(FLOWN_MODULES.some((module) => module.records.some((record) => record.key === 'engineering-issue'))).toBe(false);
    const aircraft = flownModuleByKey('aircraft')!;
    expect(statusesFor(aircraft, 'flight')).toEqual(['planned', 'cleared by checklist', 'flown', 'logged']);
    expect(statusesFor(aircraft, 'aircraft')).not.toContain('flown');
  });

  it('starts safety fields in the safe state', () => {
    expect(FIELD_DEFAULTS).toMatchObject({ automatic_alerts: 'off', checklist_complete: 'no' });
  });
});
