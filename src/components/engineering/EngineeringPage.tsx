import React, { useEffect, useState } from 'react';
import { ProjectList } from './ProjectList';
import { ProjectDetail } from './ProjectDetail';
import { ReviewPage } from './ReviewPage';
import { HardwareOperationsPage } from './HardwareOperationsPage';
import { HardwareBuildStationPage } from './HardwareBuildStationPage';
import { SafetyIncidentPage } from './SafetyIncidentPage';
import { HARDWARE_SECTIONS, type HardwareSection } from './hardwareModel';
import { type Discipline, DISCIPLINES } from './shared';

type Route = { kind: 'list'; discipline: Discipline } | { kind: 'project'; id: string } | { kind: 'review'; id: string | null } | { kind: 'hardware'; section: HardwareSection };

export const parseEngineeringRoute = (path: string): Route => {
  const [, , segment, id] = path.split('/');
  if (segment === 'hardware') {
    const section = HARDWARE_SECTIONS.find((item) => item.id === id)?.id ?? 'flights';
    return { kind: 'hardware', section };
  }
  if (segment === 'review') return { kind: 'review', id: id || null };
  const discipline = DISCIPLINES.find((item) => item.id === segment)?.id ?? 'software';
  return id ? { kind: 'project', id } : { kind: 'list', discipline };
};

export const EngineeringPage: React.FC = () => {
  const [route, setRoute] = useState<Route>(() => parseEngineeringRoute(window.location.pathname));
  useEffect(() => {
    const sync = () => setRoute(parseEngineeringRoute(window.location.pathname));
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  if (route.kind === 'hardware') {
    if (route.section === 'safety') return <SafetyIncidentPage />;
    if (route.section === 'builds' || route.section === 'stations') return <HardwareBuildStationPage section={route.section} />;
    return <HardwareOperationsPage section={route.section} />;
  }
  if (route.kind === 'review') return <ReviewPage reviewId={route.id} />;
  if (route.kind === 'project') return <ProjectDetail key={route.id} projectId={route.id} />;
  return <ProjectList key={route.discipline} discipline={route.discipline} />;
};
