import React from 'react';
import { followWorkspaceLink } from '../../lib/navigate';

export const NavigationRail: React.FC<{ routePath: string }> = ({ routePath }) => (
  <nav aria-label="Primary navigation" className="workspace-icon-rail">
    <a href="/home" aria-label="Flown home" title="Flown home" aria-current={/^\/(?:home\/?)?$/.test(routePath) ? 'page' : undefined} onClick={(event) => followWorkspaceLink(event, '/home')} className="workspace-rail-brand">
      <img src="/flown-wordmark.png" alt="" width="615" height="145" />
    </a>
  </nav>
);
