import { useEffect, useRef } from 'react';
import { supabase } from './supabase';

// Calls `refresh` whenever one of the tables changes (live updates), and every
// `everyMs` as a safety net in case the live connection drops.
export function useLiveRefresh(tables: string[], refresh: () => void, everyMs = 20000) {
  const ref = useRef(refresh);
  ref.current = refresh;
  const key = tables.join(',');
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const kick = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => ref.current(), 400);
    };
    const channel = supabase.channel('live-' + key + '-' + Math.random().toString(36).slice(2));
    for (const t of tables) channel.on('postgres_changes', { event: '*', schema: 'public', table: t }, kick);
    channel.subscribe();
    const poll = setInterval(() => ref.current(), everyMs);
    return () => {
      if (timer) clearTimeout(timer);
      clearInterval(poll);
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, everyMs]);
}
