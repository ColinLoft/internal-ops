import React, { useEffect, useRef } from 'react';
import { followWorkspaceLink } from '../../lib/navigate';
import { useAllAppAccess } from '../../lib/useAppAccess';
import { useModuleVisibility } from '../../lib/useModuleVisibility';
import { allowedAppGroups, appGroupForPath } from './appGroups';
import { isFlownItemSelected } from './flownAreas';
import './appTabs.css';

/** Tabs that tie the pages of one combined app (Finance, CRM, Make...) together. */
export const AppTabs: React.FC<{ routePath: string }> = ({ routePath }) => {
  const access = useAllAppAccess();
  const { isVisible } = useModuleVisibility();
  const groupId = appGroupForPath(routePath)?.id;
  const group = groupId ? allowedAppGroups(access, isVisible).find((allowed) => allowed.id === groupId) : null;
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [routePath, group?.members.length]);
  if (!group || group.members.length < 2) return null;
  return (
    <nav ref={navRef} aria-label={`${group.label} sections`} className="app-tabs">
      <span className="app-tabs-title">{group.label}</span>
      <ul>
        {group.members.map(({ path, label }) => {
          const current = isFlownItemSelected(path, routePath);
          return (
            <li key={path}>
              <a href={path} aria-current={current ? 'page' : undefined} onClick={(event) => followWorkspaceLink(event, path)}>{label}</a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
};
