import { useEffect, useState } from 'react';
import { supabase } from './supabase';

/** Apps whose database objects ship in their own migration and may not be applied yet. */
export type ReadinessApp = 'crm' | 'make';
export type Readiness = 'ready' | 'preview' | 'unknown';

type ProbeError = { code?: string; message?: string } | null;

/** Missing table, column or function, as reported by Postgres or PostgREST. */
export function isMissingSchema(error: ProbeError) {
  if (!error) return false;
  return ['42P01', '42703', '42883', 'PGRST202', 'PGRST204', 'PGRST205'].includes(error.code ?? '')
    || /does not exist|could not find the (table|function|column)|schema cache/i.test(error.message ?? '');
}

const probes: Record<ReadinessApp, () => PromiseLike<{ error: ProbeError }>> = {
  crm: () => supabase.from('crm_opportunities').select('id').limit(1),
  make: () => supabase.rpc('make_access', { p_area: 'read' }),
};

const cache = new Map<ReadinessApp, Promise<Readiness>>();

export function checkReadiness(app: ReadinessApp): Promise<Readiness> {
  let pending = cache.get(app);
  if (!pending) {
    pending = Promise.resolve().then(() => probes[app]())
      .then(({ error }) => (isMissingSchema(error) ? 'preview' : error ? 'unknown' : 'ready') as Readiness)
      .catch(() => 'unknown' as Readiness)
      .then((result) => {
        // Only a confirmed answer is kept; a failed probe is retried next time.
        if (result === 'unknown') cache.delete(app);
        return result;
      });
    cache.set(app, pending);
  }
  return pending;
}

export function resetReadinessCache() { cache.clear(); }

/** Readiness of each app that ships behind a migration; unknown until the probe answers. */
export function useAppReadiness(): Record<ReadinessApp, Readiness> {
  const [state, setState] = useState<Record<ReadinessApp, Readiness>>({ crm: 'unknown', make: 'unknown' });
  useEffect(() => {
    let active = true;
    (Object.keys(probes) as ReadinessApp[]).forEach((app) => {
      void checkReadiness(app).then((result) => {
        if (active) setState((current) => current[app] === result ? current : { ...current, [app]: result });
      });
    });
    return () => { active = false; };
  }, []);
  return state;
}
