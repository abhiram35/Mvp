// Activity (Instagram's heart / YouTube's bell): friend requests pinned on top with Confirm /
// Delete, then everything that happened grouped New / Today / This week / Earlier.
// GGs on my clips and posts come from get_activity_ggs (0037), grouped per item.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, Stack, useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { Alert } from '../lib/dialog';
import { Avatar, Button, EmptyState, ErrorState, IconButton, LoadingState, Screen, SegmentedControl, Text, type IconName } from '../components/ui';
import { fetchActivityGgs, markGgsSeen, readGgSeenAt } from '../features/activity/api';
import { ACTIVITY_FILTERS, buildActivity, ggSentence, shortAgo, withSections, type ActivityFilter, type ActivityRow, type GgGroup } from '../features/activity/logic';
import { fetchProfiles, type MemberProfile } from '../features/chat/useConversation';
import { thumbnailFor } from '../features/clips/logic';
import { clipFileUrl } from '../features/clips/upload';
import { postImageUrl } from '../features/community/media';
import { acceptFriendRequest, deleteFriendship } from '../features/friends/api';
import { useFriendRequests } from '../features/friends/hooks';
import { useNotifications } from '../features/notifications/api';
import { openNotificationRoute, routeFromData } from '../features/notifications/routes';
import type { AppNotification, NotificationType } from '../lib/types';
import { useNow } from '../lib/hooks';
import { useFilteredText, usePlayerName } from '../lib/safety';
import { errorMessage } from '../lib/supabase';
import { useUserId } from '../providers/AuthProvider';
import { designTokens, fontSize, makeStyles, spacing, useDesign, useTheme } from '../theme';

const TYPE_ICONS: Record<NotificationType, IconName> = {
  lfg_request: 'person-add',
  lfg_accepted: 'checkmark-circle',
  message: 'chatbubble-ellipses',
  friend_request: 'people',
  friend_accepted: 'happy',
  community_reply: 'chatbox',
  community_solution: 'ribbon',
  rating_received: 'star',
  moderation: 'shield',
  team_invite: 'people-circle',
  scrim_request: 'flag',
  scrim_update: 'trophy',
  tournament_update: 'podium',
  organiser_application: 'ribbon',
  clip_comment: 'film',
  party_invite: 'people-circle',
  follow: 'person-add',
};

function ggThumb(g: GgGroup): string | null {
  if (g.kind === 'post') return g.thumb ? postImageUrl(g.thumb) : null;
  if (g.platform === 'upload' && g.thumb) return clipFileUrl(g.thumb);
  if (g.platform && g.video_id) return thumbnailFor({ platform: g.platform as never, video_id: g.video_id });
  return null;
}

/** Small badge on the avatar saying what kind of activity it is. */
function KindBadge({ icon }: { icon: IconName }) {
  const t = useTheme();
  return (
    <View style={[stylesStatic.badge, { backgroundColor: t.colors.primary, borderColor: t.colors.bg }]}>
      <Ionicons name={icon} size={10} color={t.colors.onPrimary} />
    </View>
  );
}

const NotificationItem = memo(function NotificationItem({
  n,
  unread,
  actor,
  now,
  onPress,
}: {
  n: AppNotification;
  unread: boolean;
  actor: MemberProfile | undefined;
  now: number;
  onPress: (n: AppNotification) => void;
}) {
  const t = useTheme();
  const s = useStyles();
  const clean = useFilteredText();
  const name = usePlayerName();
  const title = clean(n.title);
  const body = clean(n.body);
  const time = shortAgo(n.created_at, now);
  return (
    <Pressable
      onPress={() => onPress(n)}
      style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}
      accessibilityRole="button"
      accessibilityLabel={`${unread ? 'New. ' : ''}${title}${body ? `. ${body}` : ''}. ${time}`}
    >
      <View>
        {actor ? (
          <Avatar uri={actor.avatar_url} name={name(actor)} size={44} />
        ) : (
          <View style={[s.iconAvatar, { backgroundColor: t.colors.surfaceRaised }]}>
            <Ionicons name={TYPE_ICONS[n.type] ?? 'notifications'} size={20} color={t.colors.textMuted} />
          </View>
        )}
        {actor ? <KindBadge icon={TYPE_ICONS[n.type] ?? 'notifications'} /> : null}
      </View>
      <View style={s.body}>
        <Text numberOfLines={3} style={{ color: t.colors.text, fontFamily: unread ? t.fonts.bodyBold : t.fonts.body, fontSize: fontSize.md }}>
          {title}
          <Text variant="caption">{`  ${time}`}</Text>
        </Text>
        {body ? (
          <Text variant="label" numberOfLines={2} style={{ color: t.colors.textMuted }}>
            {body}
          </Text>
        ) : null}
      </View>
      {unread ? <View style={[s.dot, { backgroundColor: t.colors.primary }]} /> : null}
    </Pressable>
  );
});

const GgItem = memo(function GgItem({ g, unread, now }: { g: GgGroup; unread: boolean; now: number }) {
  const t = useTheme();
  const s = useStyles();
  const d = useDesign();
  const { lead, rest } = ggSentence(g);
  const thumb = ggThumb(g);
  const time = shortAgo(g.last_at, now);
  const [a, b] = g.likers;
  const open = () =>
    g.kind === 'clip' ? router.push({ pathname: '/clips/[id]', params: { id: g.item_id } }) : router.push({ pathname: '/community/[id]', params: { id: g.item_id } });
  return (
    <Pressable onPress={open} style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]} accessibilityRole="button" accessibilityLabel={`${unread ? 'New. ' : ''}${lead}${rest}. ${time}`}>
      <View style={{ width: 44, height: 44 }}>
        {b ? (
          <>
            <View style={{ position: 'absolute', top: 0, left: 0 }}>
              <Avatar uri={b.avatar_url} name={b.display_name} size={32} />
            </View>
            <View style={{ position: 'absolute', bottom: 0, right: 0, borderRadius: 18, borderWidth: 2, borderColor: t.colors.bg }}>
              <Avatar uri={a?.avatar_url} name={a?.display_name} size={32} />
            </View>
          </>
        ) : (
          <Avatar uri={a?.avatar_url} name={a?.display_name} size={44} />
        )}
        <KindBadge icon="flame" />
      </View>
      <View style={s.body}>
        <Text numberOfLines={3} style={{ color: t.colors.text, fontSize: fontSize.md, fontFamily: t.fonts.body }}>
          <Text style={{ fontFamily: t.fonts.bodyBold, color: t.colors.text }}>{lead}</Text>
          {rest}
          {g.title ? <Text style={{ color: t.colors.textMuted }}>{`: “${g.title}”`}</Text> : null}
          <Text variant="caption">{`  ${time}`}</Text>
        </Text>
      </View>
      {thumb ? (
        <Image source={{ uri: thumb }} style={[s.thumb, { borderRadius: d.radius.control / 2 }]} contentFit="cover" accessibilityIgnoresInvertColors />
      ) : unread ? (
        <View style={[s.dot, { backgroundColor: t.colors.primary }]} />
      ) : null}
    </Pressable>
  );
});

export default function ActivityScreen() {
  const t = useTheme();
  const s = useStyles();
  const myId = useUserId();
  const now = useNow();
  const name = usePlayerName();
  const [filter, setFilter] = useState<ActivityFilter>('all');
  const { items, loading, refreshing, loadingMore, hasMore, error, refresh, retry, loadMore, markRead, markAllRead } = useNotifications(myId);
  const { incoming, reload: reloadRequests } = useFriendRequests();
  const [ggs, setGgs] = useState<GgGroup[]>([]);
  // GGs newer than this are "New". Read once per visit, so they stay highlighted while I look.
  const [ggSeenAt, setGgSeenAt] = useState<number>(Number.MAX_SAFE_INTEGER);
  const [actors, setActors] = useState<Map<string, MemberProfile>>(new Map());
  const [busyReq, setBusyReq] = useState<string | null>(null);

  const loadGgs = useCallback(() => fetchActivityGgs().then(setGgs), []);
  useEffect(() => {
    void loadGgs();
    if (myId) void readGgSeenAt(myId).then(setGgSeenAt);
  }, [loadGgs, myId]);

  // Avatars for notifications that name who did it (data.actor_id).
  const actorIds = useMemo(() => Array.from(new Set(items.map((n) => n.data?.actor_id).filter((x): x is string => typeof x === 'string'))), [items]);
  const actorKey = actorIds.join(',');
  useEffect(() => {
    if (!actorKey) return;
    let active = true;
    void fetchProfiles(actorKey.split(','))
      .then((list) => {
        if (active) setActors(new Map(list.map((p) => [p.id, p])));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [actorKey]);

  // Leaving the screen: everything I saw counts as read (Instagram-style), GGs as seen.
  const markAllRef = useRef(markAllRead);
  useEffect(() => {
    markAllRef.current = markAllRead;
  });
  useFocusEffect(
    useCallback(
      () => () => {
        void markAllRef.current();
        if (myId) void markGgsSeen(myId);
      },
      [myId],
    ),
  );

  const rows = useMemo<ActivityRow[]>(() => withSections(buildActivity(items, ggs, filter, ggSeenAt), now), [items, ggs, filter, ggSeenAt, now]);

  const onPressNotification = useCallback(
    (n: AppNotification) => {
      void markRead(n.id);
      const route = routeFromData(n.data);
      if (route && route.pathname !== '/notifications') openNotificationRoute(route);
    },
    [markRead],
  );

  const answer = async (friendshipId: string, accept: boolean) => {
    setBusyReq(friendshipId);
    try {
      if (accept) await acceptFriendRequest(friendshipId);
      else await deleteFriendship(friendshipId);
      await reloadRequests();
    } catch (e) {
      Alert.alert(accept ? "Couldn't confirm" : "Couldn't delete", errorMessage(e));
    } finally {
      setBusyReq(null);
    }
  };

  const showRequests = (filter === 'all' || filter === 'requests') && incoming.length > 0;
  const header = (
    <View>
      <SegmentedControl value={filter} options={ACTIVITY_FILTERS} onChange={setFilter} fit accessibilityLabel="Show" style={{ marginBottom: spacing.md }} />
      {showRequests ? (
        <View style={s.requests}>
          <View style={s.requestsHead}>
            <Text variant="strong">{incoming.length === 1 ? 'Friend request' : `Friend requests (${incoming.length})`}</Text>
            {incoming.length > 3 ? (
              <Text variant="label" style={{ color: designTokens(t).primaryText }} onPress={() => router.push('/friends?tab=requests')}>
                See all
              </Text>
            ) : null}
          </View>
          {incoming.slice(0, 3).map(({ friendship, profile }) => (
            <View key={friendship.id} style={s.reqRow}>
              <Pressable style={s.reqWho} onPress={() => router.push({ pathname: '/user/[id]', params: { id: profile.id } })} accessibilityRole="button" accessibilityLabel={`${name(profile)}, open profile`}>
                <Avatar uri={profile.avatar_url} name={name(profile)} size={44} />
                <View style={{ flex: 1 }}>
                  <Text variant="strong" numberOfLines={1}>
                    {name(profile)}
                  </Text>
                  {profile.username ? (
                    <Text variant="caption" numberOfLines={1}>{`@${profile.username}`}</Text>
                  ) : null}
                </View>
              </Pressable>
              <Button title="Confirm" size="sm" loading={busyReq === friendship.id} onPress={() => void answer(friendship.id, true)} />
              <Button title="Delete" size="sm" variant="secondary" disabled={busyReq === friendship.id} onPress={() => void answer(friendship.id, false)} />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );

  const screenHeader = (
    <Stack.Screen
      options={{
        title: 'Activity',
        headerRight: () => <IconButton icon="settings-outline" accessibilityLabel="Notification settings" onPress={() => router.push('/settings/notifications')} />,
      }}
    />
  );

  if (loading && items.length === 0) {
    return (
      <Screen edges={['bottom']}>
        {screenHeader}
        <LoadingState />
      </Screen>
    );
  }
  if (error && items.length === 0 && ggs.length === 0) {
    return (
      <Screen edges={['bottom']}>
        {screenHeader}
        <ErrorState message={error} onRetry={() => void retry()} />
      </Screen>
    );
  }

  return (
    <Screen edges={['bottom']} padded={false}>
      {screenHeader}
      <FlatList
        data={rows}
        keyExtractor={(r) => r.key}
        ListHeaderComponent={header}
        renderItem={({ item: row }) =>
          row.type === 'header' ? (
            <Text variant="strong" style={s.section} accessibilityRole="header">
              {row.title}
            </Text>
          ) : row.item.kind === 'ggs' ? (
            <GgItem g={row.item.g} unread={row.item.unread} now={now} />
          ) : (
            <NotificationItem
              n={row.item.n}
              unread={row.item.unread}
              actor={typeof row.item.n.data?.actor_id === 'string' ? actors.get(row.item.n.data.actor_id) : undefined}
              now={now}
              onPress={onPressNotification}
            />
          )
        }
        contentContainerStyle={[s.list, rows.length === 0 && !showRequests && { flexGrow: 1 }]}
        onEndReached={() => {
          if (hasMore) void loadMore();
        }}
        onEndReachedThreshold={0.4}
        initialNumToRender={14}
        windowSize={7}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              void refresh();
              void loadGgs();
              void reloadRequests();
            }}
            tintColor={t.colors.primary}
            colors={[t.colors.primary]}
          />
        }
        ListFooterComponent={loadingMore ? <ActivityIndicator color={t.colors.primary} style={{ paddingVertical: spacing.lg }} /> : undefined}
        ListEmptyComponent={
          showRequests ? undefined : (
            <EmptyState
              icon={filter === 'ggs' ? 'flame-outline' : 'heart-outline'}
              title={filter === 'ggs' ? 'No GGs yet' : filter === 'requests' ? 'No requests' : filter === 'comments' ? 'No comments yet' : "You're all caught up"}
              message={
                filter === 'ggs'
                  ? 'When players GG your clips and posts, you will see it here.'
                  : 'Friend requests, GGs, comments, squad and scrim invites show up here.'
              }
              action={filter === 'all' ? <Button title="Share a clip" icon="film-outline" onPress={() => router.push('/clips/new')} /> : undefined}
            />
          )
        }
      />
    </Screen>
  );
}

const stylesStatic = StyleSheet.create({
  badge: { position: 'absolute', right: -2, bottom: -2, width: 18, height: 18, borderRadius: 9, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});

const useStyles = makeStyles(() =>
  StyleSheet.create({
    list: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxl },
    section: { marginTop: spacing.lg, marginBottom: spacing.sm, fontSize: fontSize.md },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, minHeight: 60 },
    body: { flex: 1, gap: 2 },
    iconAvatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
    dot: { width: 8, height: 8, borderRadius: 4 },
    thumb: { width: 44, height: 44 },
    requests: { marginBottom: spacing.sm },
    requestsHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: spacing.xs },
    reqRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
    reqWho: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44 },
  }),
);
