import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { Alert } from '../lib/dialog';
import { Avatar, Button, EmptyState, ErrorState, LiveDot, LoadingState, Screen, SegmentedControl, Text } from '../components/ui';
import { openDm } from '../lib/actions';
import { isHiddenPlayer } from '../lib/players';
import { useFilteredText, usePlayerName } from '../lib/safety';
import { errorMessage } from '../lib/supabase';
import type { Friendship } from '../lib/types';
import { acceptFriendRequest, deleteFriendship } from '../features/friends/api';
import { FindPlayers } from '../features/friends/FindPlayers';
import { useFriendships, type FriendshipWithProfile } from '../features/friends/hooks';
import { SuggestedFriends } from '../features/friends/SuggestedFriends';
import { useFriendSuggestions } from '../features/friends/suggestions';
import { useNowPlaying } from '../features/profile/nowPlaying';
import { designTokens, fontSize, makeStyles, spacing, useTheme } from '../theme';

type Segment = 'friends' | 'find' | 'requests' | 'sent';
const SEGMENTS: readonly Segment[] = ['friends', 'find', 'requests', 'sent'];

export default function FriendsScreen() {
  // One shared load for all four tabs (Find uses it to show the right button per player).
  const { myId, items, loading, error, reload } = useFriendships();
  // /friends?tab=find opens a tab directly.
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const t = useTheme();
  const playerLabel = usePlayerName();
  const clean = useFilteredText();
  const styles = useStyles();
  const [segment, setSegment] = useState<Segment>(() => (SEGMENTS as readonly string[]).includes(tab ?? '') ? (tab as Segment) : 'friends');
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const suggestions = useFriendSuggestions(myId);

  const friends = items
    .filter((i) => i.friendship.status === 'accepted')
    .sort((a, b) => a.profile.display_name.localeCompare(b.profile.display_name));
  const incoming = items.filter((i) => i.friendship.status === 'pending' && i.friendship.addressee_id === myId);
  const outgoing = items.filter((i) => i.friendship.status === 'pending' && i.friendship.requester_id === myId);
  const friendIds = useMemo(() => friends.map((i) => i.profile.id), [friends]);
  const nowPlaying = useNowPlaying(friendIds);
  // My friendship rows by the other player's id; null until they've loaded once.
  const friendshipsById = useMemo<ReadonlyMap<string, Friendship> | null>(
    () => (loading && items.length === 0) || (error && items.length === 0) ? null : new Map(items.map((i) => [i.profile.id, i.friendship])),
    [items, loading, error],
  );

  const act = async (id: string, action: () => Promise<void>, failTitle: string) => {
    setBusyId(id);
    try {
      await action();
    } catch (err) {
      Alert.alert(failTitle, errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const data = segment === 'friends' ? friends : segment === 'requests' ? incoming : outgoing;

  const renderItem = ({ item }: { item: FriendshipWithProfile }) => {
    const { friendship, profile } = item;
    const busy = busyId === friendship.id;
    const hidden = isHiddenPlayer(profile);
    const name = playerLabel(profile);
    let actions: ReactNode = null;
    if (segment === 'friends') {
      actions = <Button size="sm" variant="secondary" icon="chatbubble-outline" title="Message" onPress={() => void openDm(profile.id)} />;
    } else if (segment === 'requests') {
      actions = (
        <View style={styles.actions}>
          <Button
            size="sm"
            title="Accept"
            loading={busy}
            onPress={() => void act(friendship.id, () => acceptFriendRequest(friendship.id), "Couldn't accept request")}
          />
          <Button
            size="sm"
            variant="ghost"
            title="Decline"
            disabled={busy}
            onPress={() => void act(friendship.id, () => deleteFriendship(friendship.id), "Couldn't decline request")}
          />
        </View>
      );
    } else {
      actions = (
        <Button
          size="sm"
          variant="secondary"
          title="Cancel"
          loading={busy}
          onPress={() =>
            Alert.alert('Cancel friend request?', `Cancel your request to ${name}?`, [
              { text: 'Keep', style: 'cancel' },
              {
                text: 'Cancel request',
                style: 'destructive',
                onPress: () => void act(friendship.id, () => deleteFriendship(friendship.id), "Couldn't cancel request"),
              },
            ])
          }
        />
      );
    }
    return (
      <View style={styles.row}>
        <Pressable
          accessibilityRole={hidden ? undefined : 'button'}
          accessibilityLabel={hidden ? name : `View ${name}'s profile`}
          disabled={hidden}
          onPress={() => router.push({ pathname: '/user/[id]', params: { id: profile.id } })}
          style={({ pressed }) => [styles.person, pressed && { opacity: 0.7 }]}
        >
          <Avatar uri={profile.avatar_url} name={name} size={44} icon={hidden ? 'person' : undefined} />
          <View style={styles.names}>
            <Text style={styles.name} numberOfLines={1}>{name}</Text>
            {nowPlaying[profile.id] ? (
              <LiveDot label={`Playing ${nowPlaying[profile.id].name}`} numberOfLines={1} />
            ) : profile.username ? (
              <Text variant="caption" numberOfLines={1}>@{clean(profile.username)}</Text>
            ) : null}
          </View>
        </Pressable>
        {actions}
      </View>
    );
  };

  const empty =
    segment === 'friends' ? (
      <EmptyState
        icon="people-outline"
        title="No friends yet"
        message={
          suggestions.items.length > 0
            ? 'Add someone from the suggestions above, or find more players on Vinq.'
            : 'Find players on Vinq and send them a friend request.'
        }
        action={<Button title="Find players" icon="person-add-outline" onPress={() => setSegment('find')} />}
      />
    ) : segment === 'requests' ? (
      <EmptyState
        icon="mail-open-outline"
        title="No friend requests"
        message="When someone adds you, it shows up here. Add a few players to get things going."
        action={<Button title="Find players" icon="person-add-outline" onPress={() => setSegment('find')} />}
      />
    ) : (
      <EmptyState
        icon="paper-plane-outline"
        title="No sent requests"
        message="Requests you send appear here until they're answered."
        action={<Button title="Find players" icon="person-add-outline" onPress={() => setSegment('find')} />}
      />
    );

  return (
    <Screen edges={['bottom']} padded={false}>
      <SegmentedControl
        accessibilityLabel="Friends lists"
        fit
        value={segment}
        onChange={setSegment}
        options={[
          { value: 'friends', label: 'Friends' },
          { value: 'find', label: 'Find', accessibilityLabel: 'Find players' },
          { value: 'requests', label: 'Requests', badge: incoming.length },
          { value: 'sent', label: 'Sent' },
        ]}
        style={styles.segments}
      />

      {segment === 'find' ? (
        <FindPlayers myId={myId} friendships={friendshipsById} reloadFriendships={reload} />
      ) : loading && items.length === 0 ? (
        <LoadingState />
      ) : error && items.length === 0 ? (
        <ErrorState message={error} onRetry={() => void reload()} />
      ) : (
        <FlatList
          data={data}
          keyExtractor={(i) => i.friendship.id}
          renderItem={renderItem}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          contentContainerStyle={data.length === 0 ? { flexGrow: 1, paddingBottom: spacing.xl } : { paddingBottom: spacing.xl }}
          ListEmptyComponent={empty}
          ListHeaderComponent={
            segment === 'friends' ? (
              <SuggestedFriends
                myId={myId}
                items={suggestions.items}
                friendships={friendshipsById}
                reloadFriendships={reload}
                onDismiss={suggestions.dismiss}
                onSeeAll={() => setSegment('find')}
              />
            ) : undefined
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={async () => {
                setRefreshing(true);
                await Promise.all([reload(), segment === 'friends' ? suggestions.reload() : Promise.resolve()]);
                setRefreshing(false);
              }}
              tintColor={t.colors.primary}
              colors={[t.colors.primary]}
              progressBackgroundColor={t.colors.surface}
            />
          }
        />
      )}
    </Screen>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    segments: { marginHorizontal: spacing.lg, marginTop: spacing.md, marginBottom: spacing.sm },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      gap: spacing.sm,
    },
    person: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 44 },
    names: { flex: 1, marginLeft: spacing.md },
    name: {
      fontFamily: t.fonts.heading,
      fontSize: fontSize.lg,
      color: t.colors.text,
      letterSpacing: t.shape.headingLetterSpacing * 0.6,
      textTransform: t.shape.headingUppercase ? 'uppercase' : 'none',
    },
    actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    separator: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: designTokens(t).hairline,
      marginLeft: spacing.lg + 44 + spacing.md,
      marginRight: spacing.lg,
    },
  }),
);
