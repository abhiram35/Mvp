// My followers and the players I follow (0040). Follow back, remove a follower, unfollow.
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { Avatar, Button, EmptyState, ErrorState, ListRow, LoadingState, Screen, SegmentedControl } from '../../components/ui';
import { listFollows, removeFollower, setFollowing } from '../../features/creator/api';
import type { FollowRow } from '../../features/creator/logic';
import { Alert } from '../../lib/dialog';
import { errorMessage } from '../../lib/supabase';
import { spacing } from '../../theme';

type Kind = 'followers' | 'following';
const KINDS: readonly { value: Kind; label: string }[] = [
  { value: 'followers', label: 'Followers' },
  { value: 'following', label: 'Following' },
];

export default function FollowersScreen() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const [kind, setKind] = useState<Kind>(params.tab === 'following' ? 'following' : 'followers');
  const [res, setRes] = useState<{ kind: Kind; rows: FollowRow[]; error: string | null } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const req = useRef(0);

  const load = useCallback((k: Kind) => {
    const rid = ++req.current;
    listFollows(k).then(
      (rows) => {
        if (rid !== req.current) return;
        setRes({ kind: k, rows, error: null });
        setRefreshing(false);
      },
      (e: unknown) => {
        if (rid !== req.current) return;
        setRes({ kind: k, rows: [], error: errorMessage(e) });
        setRefreshing(false);
      },
    );
  }, []);

  useEffect(() => {
    load(kind);
  }, [kind, load]);

  const current = res?.kind === kind ? res : null;
  const rows = current?.rows ?? [];

  const patch = (id: string, change: Partial<FollowRow> | null) =>
    setRes((r) =>
      r
        ? { ...r, rows: change === null ? r.rows.filter((x) => x.profile.id !== id) : r.rows.map((x) => (x.profile.id === id ? { ...x, ...change } : x)) }
        : r,
    );

  const act = async (row: FollowRow, action: 'follow_back' | 'remove' | 'unfollow') => {
    if (busy) return;
    setBusy(row.profile.id);
    try {
      if (action === 'follow_back') {
        await setFollowing(row.profile.id, true);
        patch(row.profile.id, { mutual: true });
      } else if (action === 'remove') {
        await removeFollower(row.profile.id);
        patch(row.profile.id, null);
      } else {
        await setFollowing(row.profile.id, false);
        patch(row.profile.id, null);
      }
    } catch (e) {
      Alert.alert('Followers', errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const confirmRemove = (row: FollowRow) =>
    Alert.alert(`Remove ${row.profile.display_name}?`, "They won't be told. They can follow you again unless you block them.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void act(row, 'remove') },
    ]);

  return (
    <Screen edges={['bottom']}>
      <SegmentedControl value={kind} options={KINDS} onChange={setKind} fit accessibilityLabel="Show" style={{ marginTop: spacing.md, marginBottom: spacing.sm }} />
      {!current ? (
        <LoadingState />
      ) : current.error ? (
        <ErrorState message={current.error} onRetry={() => load(kind)} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.profile.id}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                load(kind);
              }}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon="people-outline"
              title={kind === 'followers' ? 'No followers yet' : "You don't follow anyone yet"}
              message={kind === 'followers' ? 'Post clips: players who like them can follow you.' : 'Follow players from their profile to keep up with their clips.'}
            />
          }
          renderItem={({ item, index }) => (
            <ListRow
              flush
              title={item.profile.display_name}
              subtitle={`@${item.profile.username}${kind === 'followers' && item.mutual ? ' · you follow them' : ''}`}
              leading={<Avatar uri={item.profile.avatar_url} name={item.profile.display_name} size={40} />}
              onPress={() => router.push({ pathname: '/user/[id]', params: { id: item.profile.id } })}
              chevron={false}
              divider={index < rows.length - 1 ? 'inset' : 'none'}
              trailing={
                <View style={s.actions}>
                  {kind === 'followers' && !item.mutual ? (
                    <Button title="Follow back" size="sm" onPress={() => void act(item, 'follow_back')} loading={busy === item.profile.id} />
                  ) : null}
                  {kind === 'followers' ? (
                    <Button
                      title={`Remove ${item.profile.display_name}`}
                      iconOnly
                      icon="close"
                      size="sm"
                      variant="ghost"
                      onPress={() => confirmRemove(item)}
                      disabled={busy === item.profile.id}
                    />
                  ) : (
                    <Button title="Following" size="sm" variant="secondary" onPress={() => void act(item, 'unfollow')} loading={busy === item.profile.id} />
                  )}
                </View>
              }
            />
          )}
        />
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
});
