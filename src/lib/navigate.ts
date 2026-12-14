import type { MouseEvent } from 'react';

export const navigate = (path: string) => {
  if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== path) window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
};

export const followWorkspaceLink = (event: MouseEvent<HTMLAnchorElement>, path: string) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigate(path);
};
