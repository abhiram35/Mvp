import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ListRow } from '../../components/ui';
import { isMissingFunction } from '../../lib/paging';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../providers/AuthProvider';
import { useTheme } from '../../theme';
import { RateSquadSheet } from './RateSquadSheet';

interface LobbyToRate {
  lfg_post_id: string;
  title: string;
  unrated: number;
}

function parse(data: unknown): LobbyToRate[] {
  const list = Array.isArray(data) ? data : [];
  return list
    .map((raw) => {
      let o = raw as Record<string, unknown> | null;
      if (o && typeof o === 'object' && !('lfg_post_id' in o) && Object.keys(o).length === 1) o = Object.values(o)[0] as Record<string, unknown>;
      if (!o || typeof o.lfg_post_id !== 'string') return null;
      return { lfg_post_id: o.lfg_post_id, title: typeof o.title === 'string' ? o.title : 'Your lobby', unrated: Number(o.unrated) || 0 };
    })
    .filter((x): x is LobbyToRate => x !== null && x.unrated > 0);
}

const key = (me: string) => `vinq.rate.dismissed.${me}`;

/**
 * "Rate your squad" on the Play tab: one row for the newest finished lobby (last 7 days) where you
 * haven't rated everyone (migration 0030). Opens the rating sheet; ✕ hides it on this phone.
 */
export function RateReminder() {
  const t = useTheme();
  const { session } = useAuth();
  const me = session?.user.id ?? null;
  const [items, setItems] = useState<LobbyToRate[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!me) return;
    void Promise.all([supabase.rpc('list_lobbies_to_rate'), AsyncStorage.getItem(key(me)).catch(() => null)]).then(([res, raw]) => {
      if (res.error) {
        if (!isMissingFunction(res.error)) setItems([]);
        return;
      }
      setItems(parse(res.data));
      try {
        const list = JSON.parse(raw ?? '[]') as unknown;
        setDismissed(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string').slice(-50) : []);
      } catch {
        setDismissed([]);
      }
    });
  }, [me]);

  useEffect(() => {
    load();
  }, [load]);

  const first = items.find((i) => !dismissed.includes(i.lfg_post_id));
  if (!first) return null;

  const dismiss = () => {
    if (!me) return;
    const next = [...dismissed, first.lfg_post_id].slice(-50);
    setDismissed(next);
    void AsyncStorage.setItem(key(me), JSON.stringify(next)).catch(() => undefined);
  };

  return (
    <View>
      <ListRow
        icon="star-outline"
        title="Rate your squad"
        subtitle={`${first.title} · ${first.unrated === 1 ? '1 player to rate' : `${first.unrated} players to rate`}`}
        accessibilityLabel={`Rate your squad from ${first.title}. ${first.unrated} to rate`}
        onPress={() => setOpen(first.lfg_post_id)}
        trailing={
          <Pressable onPress={dismiss} hitSlop={10} accessibilityRole="button" accessibilityLabel="Hide this reminder" style={s.x}>
            <Ionicons name="close" size={18} color={t.colors.textMuted} />
          </Pressable>
        }
        chevron={false}
        divider="none"
        flush
      />
      {open ? (
        <RateSquadSheet
          visible
          lfgPostId={open}
          onClose={() => {
            setOpen(null);
            load();
          }}
        />
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  x: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
});
