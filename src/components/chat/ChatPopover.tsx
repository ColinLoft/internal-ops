import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function ChatPopover({ anchor, label, onClose, children }: {
  anchor: HTMLElement; label: string; onClose: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number }>();
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const panel = ref.current!;
    const place = () => {
      const rect = anchor.getBoundingClientRect();
      const above = rect.bottom + 6 + panel.offsetHeight > window.innerHeight - 8 && rect.top > panel.offsetHeight + 8;
      setPosition({
        top: Math.max(8, above ? rect.top - panel.offsetHeight - 6 : Math.min(rect.bottom + 6, window.innerHeight - panel.offsetHeight - 8)),
        left: Math.max(8, Math.min(rect.right - panel.offsetWidth, window.innerWidth - panel.offsetWidth - 8)),
      });
    };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !panel.contains(event.target) && !anchor.contains(event.target)) close.current();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close.current();
      anchor.focus();
    };
    const scroll = (event: Event) => { if (event.target instanceof Node && !panel.contains(event.target)) close.current(); };
    place();
    panel.focus({ preventScroll: true });
    window.addEventListener('resize', place);
    document.addEventListener('scroll', scroll, true);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('resize', place);
      document.removeEventListener('scroll', scroll, true);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key, true);
    };
  }, [anchor, label]);

  return createPortal(
    <div ref={ref} role="group" aria-label={label} tabIndex={-1} className="flown-chat chat-popover chat-float" style={position ?? { visibility: 'hidden' }}>
      {children}
    </div>,
    document.body,
  );
}
