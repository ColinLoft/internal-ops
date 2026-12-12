import React, { useLayoutEffect, useRef, useState } from 'react';

/**
 * A blue underline that slides to the current tab. Drop it inside a `relative` tab bar;
 * it follows the child marked aria-current="page" or aria-selected="true".
 */
export const TabIndicator: React.FC<{ activeKey: string }> = ({ activeKey }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const bar = ref.current?.parentElement;
    if (!bar) return;
    const measure = () => {
      const active = bar.querySelector<HTMLElement>(':scope > [aria-current="page"], :scope > [aria-selected="true"]');
      setBox(active ? { left: active.offsetLeft, width: active.offsetWidth } : null);
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(bar);
    return () => observer?.disconnect();
  }, [activeKey]);
  return <span ref={ref} aria-hidden className="flown-tab-indicator" style={box ? { transform: `translateX(${box.left}px) scaleX(${box.width})` } : { opacity: 0 }} />;
};
