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

/**
 * Reads and removes a `?new=` request on the given page, so the page opens its create form once per quick-add link.
 * The path check keeps a page that is still mounted during navigation from taking another page's request.
 */
export const consumeNewParam = (pathname: RegExp): string | null => {
  const url = new URL(window.location.href);
  const value = url.searchParams.get('new');
  if (value === null || !pathname.test(url.pathname)) return null;
  url.searchParams.delete('new');
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  return value;
};
