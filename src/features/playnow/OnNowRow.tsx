// The top of the Community feed, like Instagram stories: round avatars of players who are on
// right now (Play now), friends first, with your own bubble first to go live. Hidden until the
// server has Play now (migration 0029).
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Avatar, Text } from '../../components/ui';
import { usePlayerName } from '../../lib/safety';
import { useAuth } from '../../providers/AuthProvider';
import { designTokens, fontSize, makeStyles, spacing, useTheme } from '../../theme';
import { useGames } from '../games/useGames';
import { usePlayNow } from './api';
import { GoLiveSheet } from './GoLiveSheet';
import type { PlayNowEntry } from './logic';

const SIZE = 62;

/** `gameId`: only players on that game (a Game Space); null = everyone. */
export function OnNowRow({ gameId = null }: { gameId?: string | null } = {}) {
  const t = useTheme();
  const s = useStyles();
  const { session, profile } = useAuth();
  const myId = session?.user.id ?? null;
  const { byId } = useGames();
  const playerLabel = usePlayerName();
  const { mine, others: everyone, available, loaded, reload, setMine } = usePlayNow(!!myId);
  const others = gameId ? everyone.filter((o) => o.game_id === gameId) : everyone;
  const [open, setOpen] = useState(false);

  if (!available || !loaded) return null;

  const me = (
    <Pressable
      onPress={() => (mine ? router.push('/play') : setOpen(true))}
      accessibilityRole="button"
      accessibilityLabel={mine ? `You're on ${byId(mine.game_id)?.name ?? 'a game'} now. Open Play` : "I'm on now: tell players you're playing"}
      style={s.bubble}
    >
      <View style={[s.ring, mine ? { borderColor: t.colors.accent } : { borderColor: 'transparent' }]}>
        <Avatar uri={profile?.avatar_url} name={profile?.display_name ?? 'You'} size={SIZE} />
      </View>
      {mine ? null : (
        <View style={[s.plus, { backgroundColor: t.colors.primary, borderColor: t.colors.bg }]}>
          <Ionicons name="add" size={14} color={t.colors.onPrimary} />
        </View>
      )}
      <Text style={s.label} numberOfLines={1}>
        {mine ? (byId(mine.game_id)?.name ?? 'Live') : "I'm on"}
      </Text>
    </Pressable>
  );

  const renderItem = ({ item }: { item: PlayNowEntry }) => {
    const name = playerLabel(item.profile);
    const game = byId(item.game_id);
    return (
      <Pressable
        onPress={() => router.push({ pathname: '/user/[id]', params: { id: item.profile.id } })}
        accessibilityRole="button"
        accessibilityLabel={`${name}${item.is_friend ? ', friend' : ''}, on ${game?.name ?? 'a game'} now${item.note ? `: ${item.note}` : ''}. Open profile`}
        style={s.bubble}
      >
        <View style={[s.ring, { borderColor: item.is_friend ? t.colors.primary : t.colors.accent }]}>
          <Avatar uri={item.profile.avatar_url} name={name} size={SIZE} />
        </View>
        <Text style={s.label} numberOfLines={1}>
          {name}
        </Text>
        <Text style={s.sub} numberOfLines={1}>
          {game?.name ?? 'Playing'}
        </Text>
      </Pressable>
    );
  };

  return (
    <View style={s.wrap}>
      <FlatList
        horizontal
        data={others}
        keyExtractor={(i) => i.profile.id}
        renderItem={renderItem}
        ListHeaderComponent={me}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.list}
        ItemSeparatorComponent={() => <View style={{ width: spacing.md }} />}
        ListHeaderComponentStyle={{ marginRight: others.length ? spacing.md : 0 }}
      />
      <GoLiveSheet
        visible={open}
        myId={myId}
        onClose={() => setOpen(false)}
        onLive={(m) => {
          setMine(m);
          void reload();
        }}
      />
    </View>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    wrap: { paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: designTokens(t).hairline },
    list: { paddingHorizontal: spacing.lg },
    bubble: { width: SIZE + 8, alignItems: 'center' },
    ring: { padding: 2, borderRadius: (SIZE + 8) / 2, borderWidth: 2 },
    plus: { position: 'absolute', top: SIZE - 14, right: 2, width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
    label: { marginTop: 4, fontSize: fontSize.xs, fontFamily: t.fonts.bodyMedium, color: t.colors.text, maxWidth: SIZE + 8 },
    sub: { fontSize: 11, fontFamily: t.fonts.body, color: t.colors.textMuted, maxWidth: SIZE + 8 },
  }),
);
