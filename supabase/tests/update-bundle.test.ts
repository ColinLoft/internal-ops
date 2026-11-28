import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const bundle = readFileSync(new URL('../flown_ops_update_all.sql', import.meta.url), 'utf8');
const sources = [
  '20261107160000_live_company_collaboration.sql',
  '20261110150000_flown_systems.sql',
  '20261114110000_multi_system_operations.sql',
  '20261115100000_company_crm.sql',
  '20261115120000_contract_placement_and_countersigning.sql',
  '20261115130000_support_email_queue.sql',
  '20261116100000_outlook_support.sql',
  '20261117100000_security_access_boundaries.sql',
  '20261127100000_phase_zero_task_dates.sql',
  '20261128100000_pipeline_home_and_nine_grant_stages.sql',
];

describe('manual workspace update bundle', () => {
  it.each(sources)('includes the exact migration %s', (name) => {
    const path = `supabase/migrations/${name}`;
    const bundled = bundle.split(`-- BEGIN ${path}\n`)[1]?.split(`-- END ${path}`)[0];
    expect(bundled?.trim()).toBe(readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8').trim());
  });
  it('preserves Ideas data in the manual update bundle', () => {
    expect(bundle).not.toContain('20261115110000_retire_company_ideas.sql');
    expect(bundle).not.toContain('drop table if exists public.company_ideas');
    expect(bundle.trimEnd().endsWith('commit;')).toBe(true);
    expect(bundle).toContain('does not register Supabase CLI migration history');
  });
  it('remaps grant stages in place without deleting records or triggering stage automations', () => {
    const migration = readFileSync(new URL('../migrations/20261128100000_pipeline_home_and_nine_grant_stages.sql', import.meta.url), 'utf8');
    expect(migration.toLowerCase()).not.toMatch(/\bdrop\s+table\b|\bdelete\s+from\s+public\.grants\b/);
    expect(migration.indexOf('disable trigger grants_stage_automation')).toBeLessThan(migration.indexOf('update public.grants'));
    expect(migration.indexOf('enable trigger grants_stage_automation')).toBeGreaterThan(migration.indexOf('update public.grants'));
  });
});
