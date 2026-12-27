import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

/** Each member's last_read_at for a conversation, kept live over realtime (0043). */
export function useReadReceipts(conversationId: string | undefined): ReadonlyMap<string, string | null> {
  const [state, setState] = useState<{ id: string | undefined; map: Map<string, string | null> }>({ id: conversationId, map: new Map() });

  useEffect(() => {
    if (!conversationId) return;
    let live = true;
    void Promise.resolve(
      supabase.from('conversation_members').select('profile_id, last_read_at').eq('conversation_id', conversationId),
    ).then(({ data, error }) => {
      if (!live || error || !data) return;
      const map = new Map<string, string | null>();
      for (const r of data as { profile_id: string; last_read_at: string | null }[]) map.set(r.profile_id, r.last_read_at);
      setState({ id: conversationId, map });
    });
    const channel = supabase
      .channel(`receipts:${conversationId}:${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'conversation_members', filter: `conversation_id=eq.${conversationId}` },
        (payload) => {
          const row = payload.new as { profile_id?: string; last_read_at?: string | null };
          if (!row?.profile_id) return;
          setState((s) => {
            if (s.id !== conversationId) return s;
            const map = new Map(s.map);
            map.set(row.profile_id as string, row.last_read_at ?? null);
            return { id: conversationId, map };
          });
        },
      )
      .subscribe();
    return () => {
      live = false;
      void supabase.removeChannel(channel);
    };
  }, [conversationId]);

  return state.id === conversationId ? state.map : new Map();
}
