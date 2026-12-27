import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Share, StyleSheet, TextInput, View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Avatar, Button, EmptyState, ErrorState, LoadingState, Text } from '../../components/ui';
import { LEGAL_BASE_URL } from '../../lib/legalLinks';
import { useFilteredText, usePlayerName } from '../../lib/safety';
import { errorMessage } from '../../lib/supabase';
import type { Friendship } from '../../lib/types';
import { designTokens, fontSize, makeStyles, spacing, useTheme } from '../../theme';
import { useGames } from '../games/useGames';
import { acceptFriendRequest, deleteFriendship, fetchFriendshipBetween, sendFriendRequest } from './api';
import { gamesLine, listPlayers, mergePlayers, PLAYERS_PAGE, relationOf, type DirectoryPlayer, type Relation } from './directory';

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/**
 * Find players: everyone on Vinq I could add (server: list_players), with a search box and an
 * Add / Requested / Accept button per player. Buttons follow `friendships` (my live friendship rows
 * from the Friends screen), so they stay in step with the other tabs; `reloadFriendships` is awaited
 * after each action so the button never flickers back.
 */
export function FindPlayers({
  myId,
  friendships,
  reloadFriendships,
}: {
  myId: string | null;
  /** My friendship rows by the other player's id, or null while they can't be read (then the list's own snapshot is used). */
  friendships: ReadonlyMap<string, Friendship> | null;
  reloadFriendships: () => Promise<void>;
}) {
  const t = useTheme();
  const s = useStyles();
  const playerLabel = usePlayerName();
  const clean = useFilteredText();
  const { byId } = useGames();

  const [text, setText] = useState('');
  const query = useDebounced(text.trim());
  const [players, setPlayers] = useState<DirectoryPlayer[]>([]);
  /** The search the list was last loaded for; loading until it matches the current one. */
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const loading = loadedFor !== query;
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const reqId = useRef(0);

  /** First page (on open, new search, pull to refresh). Late answers to an older search are dropped. */
  const loadFirst = useCallback((): Promise<void> => {
    const id = ++reqId.current;
    const q = query;
    return listPlayers(q, 0).then(
      (rows) => {
        if (id !== reqId.current) return;
        setPlayers(rows);
        setDone(rows.length < PLAYERS_PAGE);
        setError(null);
        setLoadedFor(q);
      },
      (e: unknown) => {
        if (id !== reqId.current) return;
        setPlayers([]);
        setError(errorMessage(e));
        setLoadedFor(q);
      },
    );
  }, [query]);

  useEffect(() => {
    void loadFirst();
  }, [loadFirst]);

  const retry = () => {
    setLoadedFor(null);
    void loadFirst();
  };

  const loadMore = async () => {
    if (loading || loadingMore || done || error) return;
    const id = reqId.current;
    setLoadingMore(true);
    try {
      const rows = await listPlayers(query, players.length);
      if (id !== reqId.current) return;
      setPlayers((prev) => mergePlayers(prev, rows));
      setDone(rows.length < PLAYERS_PAGE);
    } catch {
      // Keep what is listed; scrolling again retries.
    } finally {
      setLoadingMore(false);
    }
  };

  const relation = useCallback(
    (p: DirectoryPlayer): { relation: Relation; friendshipId: string | null } => {
      const live = friendships ? (friendships.get(p.profile.id) ?? null) : p.friendship;
      return { relation: relationOf(live, myId), friendshipId: live?.id ?? null };
    },
    [friendships, myId],
  );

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

  const renderItem = ({ item }: { item: DirectoryPlayer }) => {
    const { profile } = item;
    const name = playerLabel(profile);
    const busy = busyId === profile.id;
    const { relation: rel, friendshipId } = relation(item);
    const line = gamesLine(item, (id) => byId(id)?.name);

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
          onPress={() =>
            friendshipId &&
            Alert.alert('Cancel friend request?', `Cancel your request to ${name}?`, [
              { text: 'Keep', style: 'cancel' },
              { text: 'Cancel request', style: 'destructive', onPress: () => void act(profile.id, () => deleteFriendship(friendshipId), "Couldn't cancel request") },
            ])
          }
        />
      );
    } else if (rel === 'incoming') {
      action = (
        <Button
          size="sm"
          icon="checkmark"
          title="Accept"
          loading={busy}
          accessibilityLabel={`Accept ${name}'s friend request`}
          onPress={() => friendshipId && void act(profile.id, () => acceptFriendRequest(friendshipId), "Couldn't accept request")}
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
                  // They asked me at the same moment (or an old request exists): the button just catches up.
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
      <View style={s.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`View ${name}'s profile`}
          onPress={() => router.push({ pathname: '/user/[id]', params: { id: profile.id } })}
          style={({ pressed }) => [s.person, pressed && { opacity: 0.7 }]}
        >
          <Avatar uri={profile.avatar_url} name={name} size={44} />
          <View style={s.names}>
            <Text style={s.name} numberOfLines={1}>
              {name}
            </Text>
            <Text variant="caption" numberOfLines={1}>
              @{clean(profile.username)}
            </Text>
            {line ? (
              <Text variant="caption" numberOfLines={1} style={item.shared_games > 0 ? { color: t.colors.text } : undefined}>
                {line}
              </Text>
            ) : null}
          </View>
        </Pressable>
        {action}
      </View>
    );
  };

  const invite = () =>
    void Share.share({ message: `Join me on Vinq, the gamer community without the toxicity: ${LEGAL_BASE_URL}/` }).catch(() => undefined);

  const searching = query.length > 0;
  const header = (
    <View style={s.header}>
      <View style={s.searchWrap}>
        <Ionicons name="search" size={18} color={t.colors.textMuted} />
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Search name or @username"
          placeholderTextColor={t.colors.textMuted}
          selectionColor={t.colors.primary}
          cursorColor={t.colors.primary}
          style={s.searchInput}
          returnKeyType="search"
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={40}
          accessibilityLabel="Search players"
        />
        {loading && players.length > 0 ? <ActivityIndicator size="small" color={t.colors.textMuted} /> : null}
        {text ? (
          <Pressable onPress={() => setText('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear search" style={s.clear}>
            <Ionicons name="close-circle" size={18} color={t.colors.textMuted} />
          </Pressable>
        ) : null}
      </View>
      {!searching ? (
        <Text variant="caption" style={s.hint}>
          Everyone on Vinq you&apos;re not friends with yet. Players who play your games come first.
        </Text>
      ) : null}
    </View>
  );

  const empty = searching ? (
    <EmptyState icon="search-outline" title="No players found" message="Check the spelling, or try their @username." />
  ) : (
    <EmptyState
      icon="people-outline"
      title="You're early"
      message="Nobody else to add yet. Invite your gaming friends to Vinq."
      action={<Button title="Invite friends" icon="share-social-outline" onPress={invite} />}
    />
  );

  return (
    <View style={{ flex: 1 }}>
      {header}
      {loading && players.length === 0 ? (
        <LoadingState />
      ) : error && players.length === 0 ? (
        <ErrorState message={error} onRetry={retry} />
      ) : (
        <FlatList
          data={players}
          keyExtractor={(p) => p.profile.id}
          renderItem={renderItem}
          extraData={{ friendships, busyId }}
          ItemSeparatorComponent={() => <View style={s.separator} />}
          contentContainerStyle={players.length === 0 ? { flexGrow: 1 } : { paddingBottom: spacing.xl }}
          ListEmptyComponent={empty}
          ListFooterComponent={loadingMore ? <ActivityIndicator color={t.colors.primary} style={{ marginVertical: spacing.lg }} /> : undefined}
          onEndReached={() => void loadMore()}
          onEndReachedThreshold={0.5}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={async () => {
                setRefreshing(true);
                await Promise.all([loadFirst(), reloadFriendships()]);
                setRefreshing(false);
              }}
              tintColor={t.colors.primary}
              colors={[t.colors.primary]}
              progressBackgroundColor={t.colors.surface}
            />
          }
        />
      )}
    </View>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    header: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm, gap: spacing.sm },
    searchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 44,
      paddingHorizontal: spacing.md,
      gap: spacing.sm,
      backgroundColor: designTokens(t).chip.bg,
      borderRadius: designTokens(t).lang.corner === 'soft' ? 22 : t.radius.md,
    },
    searchInput: { flex: 1, minHeight: 44, color: t.colors.text, fontFamily: t.fonts.body, fontSize: fontSize.md },
    clear: { minWidth: 28, minHeight: 28, alignItems: 'center', justifyContent: 'center' },
    hint: { marginHorizontal: spacing.xs },
    row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.sm },
    person: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 44 },
    names: { flex: 1, marginLeft: spacing.md, gap: 1 },
    name: {
      fontFamily: t.fonts.heading,
      fontSize: fontSize.lg,
      color: t.colors.text,
      letterSpacing: t.shape.headingLetterSpacing * 0.6,
      textTransform: t.shape.headingUppercase ? 'uppercase' : 'none',
    },
    separator: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: designTokens(t).hairline,
      marginLeft: spacing.lg + 44 + spacing.md,
      marginRight: spacing.lg,
    },
  }),
);
