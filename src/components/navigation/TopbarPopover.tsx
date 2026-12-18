import React, { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';

const EDGE = 12;
const GAP = 8;
const EXIT_MS = 110;

const reducedMotion = () => typeof window.matchMedia !== 'function'
  || window.matchMedia('(prefers-reduced-motion: reduce)').matches
  || document.documentElement.dataset.motion === 'reduced';

/**
 * Places a header popup under its trigger, right edges aligned, and keeps it inside the viewport.
 * It is positioned against the toolbar's action row, so outside-click detection there still covers it.
 */
export const TopbarPopover: React.FC<{ open: boolean; anchor: RefObject<HTMLElement | null>; id?: string; children: ReactNode }> = ({ open, anchor, id, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [rendered, setRendered] = useState(open);
  if (open && !rendered) setRendered(true);

  // Stay mounted (inert) for a short fade after closing; skipped when motion is reduced.
  useEffect(() => {
    if (open) return undefined;
    if (reducedMotion()) { setRendered(false); return undefined; }
    const timer = window.setTimeout(() => setRendered(false), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = () => {
      const panel = ref.current;
      const trigger = anchor.current;
      const frame = panel?.offsetParent;
      if (!panel || !trigger || !(frame instanceof HTMLElement)) return;
      const box = trigger.getBoundingClientRect();
      const origin = frame.getBoundingClientRect();
      const viewport = document.documentElement.clientWidth;
      const width = panel.offsetWidth;
      const left = Math.max(EDGE, Math.min(box.right - width, viewport - EDGE - width));
      panel.style.left = `${left - origin.left}px`;
      panel.style.top = `${box.bottom - origin.top + GAP}px`;
      panel.style.setProperty('--popover-max-height', `${Math.max(200, window.innerHeight - box.bottom - GAP - EDGE)}px`);
      panel.style.setProperty('--popover-origin', `${Math.round(box.left + box.width / 2 - left)}px 0`);
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open, anchor]);

  if (!open && !rendered) return null;
  return <div ref={ref} id={id} className="topbar-popover" data-state={open ? 'open' : 'closing'} aria-hidden={!open || undefined} {...(open ? {} : { inert: '' })}>
    {children}
  </div>;
};

/** Arrow keys, Home and End move between the items of a popup menu. */
export const menuKeys = (event: React.KeyboardEvent<HTMLElement>) => {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"], button:not([disabled]), a[href]')]
    .filter((item, index, all) => all.indexOf(item) === index && !item.closest('[inert]'));
  if (!items.length) return;
  event.preventDefault();
  const current = items.indexOf(document.activeElement as HTMLElement);
  const next = event.key === 'Home' ? 0
    : event.key === 'End' ? items.length - 1
    : event.key === 'ArrowDown' ? (current + 1) % items.length
    : (current <= 0 ? items.length - 1 : current - 1);
  items[next].focus();
};
