import React, { lazy, Suspense, useEffect, useState } from 'react';
import { ProjectList } from './ProjectList';
import { ProjectDetail } from './ProjectDetail';
import { ReviewPage } from './ReviewPage';
import { type Discipline, DISCIPLINES } from './shared';

const InventoryPage = lazy(() => import('../inventory/InventoryPage').then((module) => ({ default: module.InventoryPage })));
const FlownWorkspace = lazy(() => import('../flown/FlownWorkspace').then((module) => ({ default: module.FlownWorkspace })));

type Route = { kind: 'list'; discipline: Discipline | 'all' } | { kind: 'project'; id: string } | { kind: 'review'; id: string | null } | { kind: 'inventory' } | { kind: 'flown'; moduleKey: string | null };

const parse = (path: string): Route => {
  const [, , segment, id] = path.split('/');
  if (segment === 'inventory') return { kind: 'inventory' };
  if (segment === 'projects') return { kind: 'list', discipline: 'all' };
  if (segment === 'flown') return { kind: 'flown', moduleKey: id || null };
  if (segment === 'review') return { kind: 'review', id: id || null };
  const discipline = DISCIPLINES.find((item) => item.id === segment)?.id ?? 'software';
  return id ? { kind: 'project', id } : { kind: 'list', discipline };
};

export const EngineeringPage: React.FC = () => {
  const [route, setRoute] = useState<Route>(() => parse(window.location.pathname));
  useEffect(() => {
    const sync = () => setRoute(parse(window.location.pathname));
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  if (route.kind === 'review') return <ReviewPage reviewId={route.id} />;
  if (route.kind === 'inventory') return <Suspense fallback={<div role="status" className="p-6 text-sm text-slate-400">Loading parts inventory…</div>}><InventoryPage /></Suspense>;
  if (route.kind === 'flown') return <Suspense fallback={<div role="status" className="p-6 text-sm text-slate-400">Loading Flown operations…</div>}><FlownWorkspace moduleKey={route.moduleKey} /></Suspense>;
  if (route.kind === 'project') return <ProjectDetail key={route.id} projectId={route.id} />;
  return <ProjectList key={route.discipline} discipline={route.discipline} />;
};
