import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Avatar, Button, LiveDot, Text } from '../../components/ui';
import { useNow } from '../../lib/hooks';
import { usePlayerName } from '../../lib/safety';
import { errorMessage } from '../../lib/supabase';
import { useAuth } from '../../providers/AuthProvider';
import { designTokens, fontSize, makeStyles, spacing, useTheme } from '../../theme';
import { useGames } from '../games/useGames';
import { clearPlayNow, usePlayNow } from './api';
import { GoLiveSheet } from './GoLiveSheet';
import { timeLeftLabel, type PlayNowEntry } from './logic';

/**
 * "On now" at the top of the Play tab: your live status (or "I'm on now"), then the players who
 * are on right now, friends first. Tap a player to open their profile (message, invite, add).
 * Hidden until the server has Play now (migration 0029).
 */
export function PlayNowSection({ title = 'On now' }: { title?: string } = {}) {
  const t = useTheme();
  const s = useStyles();
  const d = designTokens(t);
  const { session } = useAuth();
  const myId = session?.user.id ?? null;
  const now = useNow(60_000);
  const { byId } = useGames();
  const playerLabel = usePlayerName();
  const { mine, others, available, loaded, reload, setMine } = usePlayNow(!!myId);
  const [open, setOpen] = useState(false);
  const [stopping, setStopping] = useState(false);

  if (!available || !loaded) return null;

  const stop = async () => {
    setStopping(true);
    try {
      await clearPlayNow();
      setMine(null);
    } catch (e) {
      Alert.alert("Couldn't stop", errorMessage(e));
    } finally {
      setStopping(false);
    }
  };

  const myGame = mine ? byId(mine.game_id) : undefined;

  const renderItem = ({ item }: { item: PlayNowEntry }) => {
    const name = playerLabel(item.profile);
    const game = byId(item.game_id);
    return (
      <Pressable
        onPress={() => router.push({ pathname: '/user/[id]', params: { id: item.profile.id } })}
        accessibilityRole="button"
        accessibilityLabel={`${name}${item.is_friend ? ', friend' : ''}, on ${game?.name ?? 'a game'} now, ${timeLeftLabel(item.until, now)}${item.note ? `. ${item.note}` : ''}. Open profile`}
        style={({ pressed }) => [s.person, pressed && { opacity: 0.7 }]}
      >
        <View>
          <Avatar uri={item.profile.avatar_url} name={name} size={56} />
          <View style={[s.live, { borderColor: t.colors.bg, backgroundColor: t.colors.accent }]} />
        </View>
        <Text style={s.name} numberOfLines={1}>
          {name}
        </Text>
        <Text variant="caption" numberOfLines={1} style={item.plays_my_game ? { color: d.primaryText } : undefined}>
          {game ? game.name : 'Playing'}
        </Text>
        {item.is_friend ? (
          <Text variant="caption" numberOfLines={1} style={s.friend}>
            Friend
          </Text>
        ) : null}
      </Pressable>
    );
  };

  return (
    <View style={s.wrap}>
      <View style={s.head}>
        <Text variant="heading" style={s.title} accessibilityRole="header">
          {title}
        </Text>
        {mine ? null : <Button title="I'm on now" icon="radio-outline" size="sm" variant="secondary" onPress={() => setOpen(true)} />}
      </View>

      {mine ? (
        <View style={s.mine}>
          <View style={{ flex: 1, gap: 2 }}>
            <LiveDot label={`You're on ${myGame?.name ?? 'a game'}`} numberOfLines={1} />
            <Text variant="caption" numberOfLines={1}>
              {[timeLeftLabel(mine.until, now), mine.note].filter(Boolean).join(' · ')}
            </Text>
          </View>
          <Pressable onPress={() => setOpen(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Change" style={s.textBtn}>
            <Text variant="label" style={{ color: t.colors.text }}>
              Change
            </Text>
          </Pressable>
          <Pressable onPress={() => void stop()} disabled={stopping} hitSlop={8} accessibilityRole="button" accessibilityLabel="Stop showing as on now" style={s.textBtn}>
            <Text variant="label" style={{ color: t.colors.danger }}>
              {stopping ? 'Stopping…' : 'Stop'}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {others.length > 0 ? (
        <FlatList
          horizontal
          data={others}
          keyExtractor={(i) => i.profile.id}
          renderItem={renderItem}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.list}
          ItemSeparatorComponent={() => <View style={{ width: spacing.md }} />}
        />
      ) : (
        <Text variant="caption" style={s.empty}>
          {mine ? "You're the first one on. Players looking for a squad will see you here." : "Nobody's on right now. Tap I'm on now and players looking for a squad will see you."}
        </Text>
      )}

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
    wrap: { paddingBottom: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: designTokens(t).hairline },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
    title: { fontSize: fontSize.lg, textTransform: 'none', letterSpacing: 0 },
    mine: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
    textBtn: { minHeight: 44, justifyContent: 'center' },
    list: { paddingTop: spacing.sm },
    person: { width: 72, alignItems: 'center' },
    live: { position: 'absolute', right: 1, bottom: 1, width: 14, height: 14, borderRadius: 7, borderWidth: 2 },
    name: { marginTop: spacing.xs, fontFamily: t.fonts.bodyBold, fontSize: fontSize.sm, color: t.colors.text, maxWidth: 72 },
    friend: { color: t.colors.accent },
    empty: { marginTop: spacing.xs },
  }),
);
