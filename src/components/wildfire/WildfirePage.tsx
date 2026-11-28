import React, { useCallback, useState, useEffect, useRef } from 'react';
import { Flame } from 'lucide-react';
import { useAppAccess } from '../../lib/useAppAccess';
import { supabase } from '../../lib/supabase';
import { userFacingError } from '../../lib/userFacingError';
import { TableSkeleton } from '../common/Feedback';
import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import { Catalog } from './Catalog';
import { Planner } from './Planner';
import { displayStage, secondary, surface, type Opportunity, type Property, type Placement, type SitePlan, type Product } from './model';

const pages: Record<string, { title: string; description: string }> = {
  'site-planner': { title: 'Site planner', description: 'Locate a site and plan equipment on a terrain map.' },
  catalog: { title: 'Product catalog', description: 'Manage Wildfire products, services, specifications, and pricing.' },
  alerts: { title: 'System alerts', description: 'Equipment health and telemetry faults, separate from customer support.' },
};
export function wildfireRoute(path: string) {
  const segment = path.split('/')[2];
  return segment in pages ? segment : 'catalog';
}
export function WildfirePage() {
  const { level, loaded, error: accessError, retry: retryAccess } = useAppAccess('wildfire');
  const [route, setRoute] = useState(() => wildfireRoute(window.location.pathname));
  const [products, setProducts] = useState<Product[]>([]);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [properties, setProperties] = useState<Property[]>([]);
  const [plans, setPlans] = useState<SitePlan[]>([]);
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [alerts, setAlerts] = useState<{ id: string; severity: string; status: string; summary: string; last_detected_at: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const loadVersion = useRef(0);
  useEffect(() => {
    const sync = () => setRoute(wildfireRoute(window.location.pathname));
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const refresh = useCallback(async () => {
    if (!loaded || level < 1) return;
    const version = ++loadVersion.current;
    try {
      const skip = () => Promise.resolve({ data: [], error: null });
      const results = await Promise.all([
        ['catalog', 'site-planner'].includes(route) ? supabase.from('wildfire_products').select('*').order('name') : skip(),
        route === 'site-planner' ? supabase.from('wildfire_opportunities').select('*').order('updated_at', { ascending: false }) : skip(),
        route === 'site-planner' ? supabase.from('wildfire_properties').select('*').order('label') : skip(),
        route === 'site-planner' ? supabase.from('wildfire_site_plans').select('*').order('version', { ascending: false }) : skip(),
        route === 'site-planner' ? supabase.from('wildfire_site_placements').select('*').order('created_at') : skip(),
        route === 'alerts' ? supabase.from('wildfire_system_alerts').select('id,severity,status,summary,last_detected_at').not('status', 'in', '(resolved,closed)').order('last_detected_at', { ascending: false }).limit(100) : skip(),
      ]);
      const failed = results.find(result => result.error)?.error;
      if (failed) throw new Error(`Wildfire data could not be loaded: ${failed.message}`);
      if (version !== loadVersion.current) return;
      setProducts(results[0].data as Product[]);
      setOpportunities(results[1].data as Opportunity[]);
      setProperties(results[2].data as Property[]);
      setPlans(results[3].data as SitePlan[]);
      setPlacements(results[4].data as Placement[]);
      setAlerts(results[5].data ?? []);
      setError('');
    } catch (cause) { if (version === loadVersion.current) setError(userFacingError(cause, 'Wildfire could not be loaded. Refresh to retry.')); }
    finally { if (version === loadVersion.current) setLoading(false); }
  }, [loaded, level, route]);
  useEffect(() => { loadVersion.current++; setLoading(true); }, [route, loaded, level]);
  useLiveRefresh(refresh, ['wildfire_products', 'wildfire_opportunities', 'wildfire_properties', 'wildfire_site_plans', 'wildfire_site_placements', 'wildfire_system_alerts']);
  if (accessError) return <main className="min-w-0 flex-1 p-6"><p role="alert">{accessError}</p><button type="button" className={secondary} onClick={retryAccess}>Retry access check</button></main>;
  if (!loaded) return <main className="min-w-0 flex-1 bg-black p-6"><TableSkeleton /></main>;
  if (level < 1) return <main className="min-w-0 flex-1 p-6"><h1 className="text-xl font-semibold text-slate-900">Wildfire</h1><p className="mt-2 text-sm text-slate-500">Ask an administrator for Wildfire access in Settings.</p></main>;
  const page = pages[route];
  return <main className="min-w-0 flex-1 overflow-y-auto bg-black">
    <header className="flex flex-wrap items-start justify-between gap-3 px-4 py-5 sm:px-6">
      <div><div className="flex items-center gap-2"><Flame className="h-5 w-5 text-brand-600" /><h1 className="text-xl font-semibold text-slate-900">{page.title}</h1></div></div>
      <button type="button" className={secondary} onClick={() => void refresh()}>Refresh</button>
    </header>
    <div className="space-y-5 px-4 pb-6 sm:px-6">
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}<button type="button" className="ml-3 underline" onClick={() => setError('')}>Dismiss</button></p>}
      {loading ? <TableSkeleton /> : <>
        {route === 'site-planner' && <Planner opportunities={opportunities} properties={properties} plans={plans} placements={placements} products={products} canEdit={level >= 2} selectedOpportunityId="" onRefresh={refresh} />}
        {route === 'catalog' && <Catalog products={products} accessLevel={level} onRefresh={refresh} />}
        {route === 'alerts' && <section className={surface}><h2 className="text-lg font-semibold text-slate-900">Open system alerts</h2><p className="mt-2 text-sm text-slate-500">Device health faults are not fire detection. No telemetry source is fabricated.</p><ul className="mt-4 space-y-3">{alerts.map(item => <li key={item.id} className="rounded-lg bg-slate-50 p-3"><p className="text-sm text-slate-900">{item.summary}</p><p className="text-xs text-slate-500">{item.severity} · {displayStage(item.status)} · {new Date(item.last_detected_at).toLocaleString('en-US')}</p></li>)}</ul>{!alerts.length && <p className="mt-4 text-sm text-slate-500">No open equipment alerts.</p>}</section>}
      </>}
    </div>
  </main>;
}
