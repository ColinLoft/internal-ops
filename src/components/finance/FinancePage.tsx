import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { GrantDetail } from './GrantDetail';
import { GrantsPage } from './GrantsPage';
import { ProspectsPage } from './ProspectsPage';
import { ResourcesPage } from './ResourcesPage';
import { DonorTracker } from './DonorTracker';

const parsePath = (pathname: string) => {
  const [, , seg = '', id = ''] = pathname.split('/');
  return { view: seg, id };
};

export const FinancePage: React.FC = () => {
  const [route, setRoute] = useState(() => parsePath(window.location.pathname));
  useEffect(() => {
    const sync = () => setRoute(parsePath(window.location.pathname));
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  useEffect(() => { void supabase.rpc('grant_run_automations'); }, []);
  switch (route.view) {
    case 'grants': return route.id ? <GrantDetail key={route.id} grantId={route.id} /> : <GrantsPage />;
    case 'donors': return <DonorTracker />;
    case 'find-grants':
    case 'prospects': return <ProspectsPage />;
    case 'resources': return <ResourcesPage />;
    default: return <GrantsPage />;
  }
};
