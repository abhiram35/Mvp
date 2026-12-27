import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Avatar, Button, Text } from '../../components/ui';
import { useFilteredText, usePlayerName } from '../../lib/safety';
import { errorMessage } from '../../lib/supabase';
import type { Friendship } from '../../lib/types';
import { designTokens, fontSize, makeStyles, spacing, useTheme } from '../../theme';
import { useGames } from '../games/useGames';
import { acceptFriendRequest, deleteFriendship, fetchFriendshipBetween, sendFriendRequest } from './api';
import { relationOf } from './directory';
import { suggestionReason, type FriendSuggestion } from './suggestions';

const CARD_WIDTH = 156;

/**
 * "Suggested for you": a row of cards with the reason (mutual friends, teammate, shared games…),
 * Add, and a dismiss button. Buttons follow my live friendship rows, like Find players.
 * Renders nothing when there is nothing to suggest.
 */
export function SuggestedFriends({
  myId,
  items,
  friendships,
  reloadFriendships,
  onDismiss,
  onSeeAll,
  showHeader = true,
}: {
  myId: string | null;
  items: FriendSuggestion[];
  friendships: ReadonlyMap<string, Friendship> | null;
  reloadFriendships: () => Promise<void>;
  onDismiss: (playerId: string) => void;
  onSeeAll: () => void;
  /** False when the screen already has its own heading above the row. */
  showHeader?: boolean;
}) {
  const t = useTheme();
  const s = useStyles();
  const d = designTokens(t);
  const playerLabel = usePlayerName();
  const clean = useFilteredText();
  const { byId } = useGames();
  const [busyId, setBusyId] = useState<string | null>(null);

  if (items.length === 0) return null;

  const act = async (playerId: string, action: () => Promise<unknown>, failTitle: string) => {
    setBusyId(playerId);
    try {
      await action();
      await reloadFriendships();
    } catch (e) {
      Alert.alert(failTitle, errorMessage(e));
    } finally {
      setBusyId(null);
    }
  };

  const renderItem = ({ item }: { item: FriendSuggestion }) => {
    const { profile } = item;
    const name = playerLabel(profile);
    const live = friendships?.get(profile.id) ?? null;
    const rel = relationOf(live, myId);
    const busy = busyId === profile.id;
    const reason = suggestionReason(item, (id) => byId(id)?.name);
    const strong = item.mutual_friends > 0 || item.teammate || item.chatted || item.shared_games > 0;

    let action;
    if (rel === 'friends') {
      action = <Button size="sm" variant="secondary" icon="checkmark" title="Friends" disabled />;
    } else if (rel === 'sent') {
      action = (
        <Button
          size="sm"
          variant="secondary"
          icon="time-outline"
          title="Requested"
          loading={busy}
          accessibilityLabel={`Requested. Cancel your friend request to ${name}`}
          onPress={() => live && void act(profile.id, () => deleteFriendship(live.id), "Couldn't cancel request")}
        />
      );
    } else if (rel === 'incoming') {
      action = (
        <Button
          size="sm"
          icon="checkmark"
          title="Accept"
          loading={busy}
          onPress={() => live && void act(profile.id, () => acceptFriendRequest(live.id), "Couldn't accept request")}
        />
      );
    } else {
      action = (
        <Button
          size="sm"
          icon="person-add-outline"
          title="Add"
          loading={busy}
          accessibilityLabel={`Send ${name} a friend request`}
          onPress={() =>
            myId &&
            void act(
              profile.id,
              async () => {
                try {
                  await sendFriendRequest(myId, profile.id);
                } catch (e) {
                  if (await fetchFriendshipBetween(myId, profile.id).catch(() => null)) return;
                  throw e;
                }
              },
              "Couldn't send request",
            )
          }
        />
      );
    }

    return (
      <View style={[s.card, { backgroundColor: d.surface.raised }]}>
        <Pressable
          onPress={() => onDismiss(profile.id)}
          accessibilityRole="button"
          accessibilityLabel={`Hide ${name} from suggestions`}
          hitSlop={8}
          style={s.dismiss}
        >
          <Ionicons name="close" size={16} color={t.colors.textMuted} />
        </Pressable>
        <Pressable
          onPress={() => router.push({ pathname: '/user/[id]', params: { id: profile.id } })}
          accessibilityRole="button"
          accessibilityLabel={`View ${name}'s profile. ${reason}`}
          style={({ pressed }) => [s.person, pressed && { opacity: 0.7 }]}
        >
          <Avatar uri={profile.avatar_url} name={name} size={60} />
          <Text style={s.name} numberOfLines={1}>
            {name}
          </Text>
          <Text variant="caption" numberOfLines={1}>
            @{clean(profile.username)}
          </Text>
          <View style={s.reason}>
            {strong ? <Ionicons name={item.mutual_friends > 0 ? 'people' : item.teammate ? 'shield' : item.chatted ? 'chatbubble' : 'game-controller'} size={12} color={d.primaryText} /> : null}
            <Text variant="caption" numberOfLines={2} style={[s.reasonText, strong && { color: d.primaryText }]}>
              {reason}
            </Text>
          </View>
        </Pressable>
        <View style={s.action}>{action}</View>
      </View>
    );
  };

  return (
    <View style={s.wrap}>
      <View style={[s.head, !showHeader && { display: 'none' }]}>
        <Text variant="label" style={s.title}>
          Suggested for you
        </Text>
        <Pressable onPress={onSeeAll} accessibilityRole="button" hitSlop={8}>
          <Text variant="label" style={{ color: d.primaryText }}>
            See all
          </Text>
        </Pressable>
      </View>
      <FlatList
        horizontal
        data={items}
        keyExtractor={(i) => i.profile.id}
        renderItem={renderItem}
        extraData={{ friendships, busyId }}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.list}
        ItemSeparatorComponent={() => <View style={{ width: spacing.sm }} />}
      />
    </View>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    wrap: { paddingTop: spacing.sm, paddingBottom: spacing.lg },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, marginBottom: spacing.sm },
    title: { color: t.colors.text },
    list: { paddingHorizontal: spacing.lg },
    card: {
      width: CARD_WIDTH,
      borderRadius: designTokens(t).radius.card,
      padding: spacing.md,
      paddingTop: spacing.lg,
      alignItems: 'center',
    },
    dismiss: { position: 'absolute', top: spacing.xs, right: spacing.xs, width: 28, height: 28, alignItems: 'center', justifyContent: 'center', zIndex: 1 },
    person: { alignItems: 'center', gap: 2, width: '100%' },
    name: {
      marginTop: spacing.sm,
      fontFamily: t.fonts.heading,
      fontSize: fontSize.md,
      color: t.colors.text,
      letterSpacing: t.shape.headingLetterSpacing * 0.6,
      textTransform: t.shape.headingUppercase ? 'uppercase' : 'none',
      maxWidth: '100%',
    },
    reason: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: spacing.xs, minHeight: 32, justifyContent: 'center' },
    reasonText: { textAlign: 'center', flexShrink: 1 },
    action: { marginTop: spacing.sm, alignSelf: 'stretch' },
  }),
);
