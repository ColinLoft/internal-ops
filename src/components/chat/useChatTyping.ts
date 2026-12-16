import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';

const typingDuration = 4000;

export function useChatTyping(targetId: string, userId: string) {
  const [activity, setActivity] = useState<{ target: string; ids: string[] }>({ target: '', ids: [] });
  const sender = useRef<(active: boolean) => void>();

  useEffect(() => {
    if (!targetId) return;
    let ready = false;
    let lastSent = 0;
    let idle: ReturnType<typeof setTimeout> | undefined;
    const peers = new Map<string, ReturnType<typeof setTimeout>>();
    const publish = (active: boolean) => {
      if (!ready) return;
      void supabase.rpc('chat_report_typing', { p_conversation_id: targetId, p_active: active }).then(({ error }) => {
        if (error && ready) console.warn('Chat typing event could not be sent:', error.message);
      });
    };
    const update = () => setActivity({ target: targetId, ids: [...peers.keys()] });
    const remove = (id: string) => {
      clearTimeout(peers.get(id));
      peers.delete(id);
    };
    const channel = supabase.channel(`flown-chat-typing:${targetId}`, { config: { private: true } })
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        const id: unknown = payload?.userId;
        if (typeof id !== 'string' || id === userId || typeof payload.active !== 'boolean') return;
        remove(id);
        if (payload.active) peers.set(id, setTimeout(() => { remove(id); update(); }, typingDuration));
        update();
      })
      .subscribe((status, error) => {
        ready = status === 'SUBSCRIBED';
        if (error) console.warn('Chat typing updates unavailable:', error.message);
      });
    sender.current = (active) => {
      clearTimeout(idle);
      if (!active) {
        if (lastSent) publish(false);
        lastSent = 0;
        return;
      }
      if (!lastSent || Date.now() - lastSent >= 1500) {
        publish(true);
        lastSent = ready ? Date.now() : 0;
      }
      idle = setTimeout(() => sender.current?.(false), 2600);
    };
    return () => {
      sender.current?.(false);
      sender.current = undefined;
      ready = false;
      peers.forEach(clearTimeout);
      setActivity((current) => current.target === targetId ? { target: '', ids: [] } : current);
      void supabase.removeChannel(channel);
    };
  }, [targetId, userId]);

  return {
    typingIds: activity.target === targetId ? activity.ids : [],
    reportTyping: useCallback((active: boolean) => sender.current?.(active), []),
  };
}
