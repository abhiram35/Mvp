import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { Avatar, Badge, Button, EmptyState, ErrorState, ListRow, LoadingState, Screen, ScreenHeader, Text } from '../components/ui';
import type { ConversationSummary } from '../lib/types';
import { formatRelativeTime } from '../features/chat/format';
import { useConversationList } from '../features/chat/useConversationList';
import { useIncomingRequestCount } from '../features/friends/hooks';
import { useFilteredText } from '../lib/safety';
import { designTokens, fontSize, makeStyles, spacing, useTheme } from '../theme';

const AVATAR = 48;

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export default function ChatsScreen() {
  const t = useTheme();
  const s = useStyles();
  const { conversations, loading, refreshing, error, load } = useConversationList();
  const { count: requestCount, reload: reloadRequests } = useIncomingRequestCount();
  const unreadChats = conversations.filter((c) => c.unread_count > 0).length;

  // Runs on first focus too; 'initial' only shows the spinner until the first successful load.
  useFocusEffect(
    useCallback(() => {
      void load('initial');
      void reloadRequests();
    }, [load, reloadRequests]),
  );

  return (
    // No stack header (headerShown false in _layout): the screen has its own editorial header
    // with a back link, like the LFG board, so the title isn't doubled.
    <Screen padded={false} edges={['top', 'bottom']}>
      <View style={s.header}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/play?section=lobby'))}
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={8}
          style={s.back}
        >
          <Ionicons name="chevron-back" size={22} color={t.colors.text} />
          <Text variant="label">Lobby</Text>
        </Pressable>
        <ScreenHeader
          title="Chats"
          kicker={unreadChats > 0 ? `${unreadChats} unread` : `${t.words.squad}s & DMs`}
          right={<FriendsButton count={requestCount} />}
        />
      </View>
      {requestCount > 0 ? (
        <ListRow
          icon="person-add-outline"
          highlight
          title={requestCount === 1 ? '1 friend request' : `${requestCount} friend requests`}
          subtitle="Accept to message and squad up faster"
          trailing={<Badge count={requestCount} />}
          onPress={() => router.push('/friends')}
          divider="full"
        />
      ) : null}

      {loading && conversations.length === 0 ? (
        <LoadingState />
      ) : error && conversations.length === 0 ? (
        <ErrorState message={error} onRetry={() => void load('initial')} />
      ) : (
        <FlatList
          data={conversations}
          keyExtractor={(c) => c.conversation_id}
          renderItem={({ item }) => <ConversationRow item={item} />}
          ItemSeparatorComponent={() => <View style={s.separator} />}
          contentContainerStyle={conversations.length === 0 ? { flexGrow: 1 } : { paddingBottom: spacing.xl }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                void load('refresh');
                void reloadRequests();
              }}
              tintColor={t.colors.primary}
              colors={[t.colors.primary]}
              progressBackgroundColor={t.colors.surface}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon="chatbubbles-outline"
              title="No chats yet"
              message={`No chats yet — find a ${t.words.squad} or message a player`}
              action={
                <Button title={`Find a ${t.words.squad}`} icon="people" onPress={() => router.push('/play?section=duo')} />
              }
            />
          }
        />
      )}
    </Screen>
  );
}

function FriendsButton({ count }: { count: number }) {
  const s = useStyles();
  return (
    <View>
      <Button
        size="sm"
        variant="secondary"
        icon="people-outline"
        title="Friends"
        accessibilityLabel={count > 0 ? `Friends, ${count} new request${count === 1 ? '' : 's'}` : 'Friends'}
        onPress={() => router.push('/friends')}
      />
      {count > 0 ? (
        <View style={s.headerBadge} pointerEvents="none" importantForAccessibility="no-hide-descendants">
          <Badge count={count} />
        </View>
      ) : null}
    </View>
  );
}

function ConversationRow({ item }: { item: ConversationSummary }) {
  const t = useTheme();
  const s = useStyles();
  const unread = item.unread_count > 0;
  const time = formatRelativeTime(item.last_message_at);
  const clean = useFilteredText();
  const title = clean(item.title) || (item.is_group ? `${capitalize(t.words.squad)} chat` : 'Player');
  const preview = clean(item.last_message);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}${unread ? `, ${item.unread_count} unread` : ''}`}
      onPress={() => router.push({ pathname: '/chat/[id]', params: { id: item.conversation_id } })}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: designTokens(t).surface.high }]}
    >
      {unread ? <View style={s.edge} /> : null}
      <Avatar uri={item.avatar_url} name={item.title} size={AVATAR} highlight={item.is_group} icon={item.is_group && !item.avatar_url ? 'people' : undefined} />
      <View style={s.rowBody}>
        <View style={s.rowTop}>
          <Text style={s.title} numberOfLines={1}>
            {title}
          </Text>
          <Text variant="caption" style={unread ? s.timeUnread : undefined}>{time}</Text>
        </View>
        <View style={s.rowBottom}>
          <Text numberOfLines={1} style={[s.preview, unread && s.previewUnread]}>
            {preview || 'No messages yet — say hi!'}
          </Text>
          {unread ? <Badge count={item.unread_count} /> : null}
        </View>
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    header: { paddingHorizontal: spacing.lg },
    back: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 44, alignSelf: 'flex-start', marginBottom: 4 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      minHeight: 72,
    },
    rowBody: { flex: 1, marginLeft: spacing.md },
    rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    rowBottom: { flexDirection: 'row', alignItems: 'center', marginTop: 2, gap: spacing.sm },
    title: {
      flex: 1,
      fontFamily: t.fonts.heading,
      fontSize: fontSize.lg,
      color: t.colors.text,
      letterSpacing: t.shape.headingLetterSpacing * 0.6,
      textTransform: t.shape.headingUppercase ? 'uppercase' : 'none',
    },
    timeUnread: { color: t.colors.text, fontFamily: t.fonts.bodyMedium },
    preview: { flex: 1, fontFamily: t.fonts.body, fontSize: fontSize.sm, color: t.colors.textMuted },
    previewUnread: { color: t.colors.text, fontFamily: t.fonts.bodyMedium },
    headerBadge: { position: 'absolute', top: -8, right: -8 },
    edge: { position: 'absolute', left: 0, top: spacing.md, bottom: spacing.md, width: 3, backgroundColor: t.colors.primary },
    separator: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: designTokens(t).hairline,
      marginLeft: spacing.lg + AVATAR + spacing.md,
      marginRight: spacing.lg,
    },
  }),
);
