import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text as RNText, TextInput, View } from 'react-native';
import { Avatar, Badge, Button, EmptyState, ErrorState, LoadingState, Screen, Text } from '../components/ui';
import type { ConversationSummary } from '../lib/types';
import { openDm } from '../lib/actions';
import { formatRelativeTime } from '../features/chat/format';
import { useConversationList } from '../features/chat/useConversationList';
import { useFriends, useIncomingRequestCount } from '../features/friends/hooks';
import { useNowPlaying } from '../features/profile/nowPlaying';
import { useFilteredText, usePlayerName } from '../lib/safety';
import { designTokens, fontSize, makeStyles, spacing, useTheme } from '../theme';

const AVATAR = 56;
const STRIP_AVATAR = 60;

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Messages, Instagram-style: search, a strip of friends to start a chat with one tap, then every
 * conversation (DMs and squad chats), newest first, with an unread dot. Opened from the paper-plane
 * button on the Clips feed and from Me → Messages.
 */
export default function MessagesScreen() {
  const t = useTheme();
  const s = useStyles();
  const clean = useFilteredText();
  const playerLabel = usePlayerName();
  const { conversations, loading, refreshing, error, load } = useConversationList();
  const { count: requestCount, reload: reloadRequests } = useIncomingRequestCount();
  const { friends, reload: reloadFriends } = useFriends();
  const friendIds = useMemo(() => friends.map((f) => f.profile.id), [friends]);
  const nowPlaying = useNowPlaying(friendIds);
  const [query, setQuery] = useState('');
  const [opening, setOpening] = useState<string | null>(null);

  // Runs on first focus too; 'initial' only shows the spinner until the first successful load.
  useFocusEffect(
    useCallback(() => {
      void load('initial');
      void reloadRequests();
    }, [load, reloadRequests]),
  );

  const q = query.trim().toLowerCase();
  const titleOf = useCallback(
    (c: ConversationSummary) => clean(c.title) || (c.is_group ? `${capitalize(t.words.squad)} chat` : 'Player'),
    [clean, t.words.squad],
  );
  const shown = q ? conversations.filter((c) => titleOf(c).toLowerCase().includes(q)) : conversations;
  // Friends playing right now first, then by name (useFriends already sorts by name).
  const strip = useMemo(() => {
    const list = friends.map((f) => f.profile);
    const match = q ? list.filter((p) => `${p.display_name} ${p.username}`.toLowerCase().includes(q)) : list;
    return [...match].sort((a, b) => Number(!!nowPlaying[b.id]) - Number(!!nowPlaying[a.id]));
  }, [friends, q, nowPlaying]);

  const message = async (id: string) => {
    if (opening) return;
    setOpening(id);
    try {
      await openDm(id);
    } finally {
      setOpening(null);
    }
  };

  const header = (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.strip} keyboardShouldPersistTaps="handled">
        {!q ? (
          <Pressable
            onPress={() => router.push('/friends?tab=find')}
            accessibilityRole="button"
            accessibilityLabel="Find players to add"
            style={({ pressed }) => [s.stripItem, pressed && { opacity: 0.7 }]}
          >
            <View style={[s.addBubble, { borderColor: designTokens(t).hairline }]}>
              <Ionicons name="person-add-outline" size={24} color={t.colors.text} />
            </View>
            <Text variant="caption" numberOfLines={1} style={s.stripName}>
              Add friends
            </Text>
          </Pressable>
        ) : null}
        {strip.map((p) => {
          const name = playerLabel(p);
          const game = nowPlaying[p.id];
          return (
            <Pressable
              key={p.id}
              onPress={() => void message(p.id)}
              accessibilityRole="button"
              accessibilityLabel={`Message ${name}${game ? `, playing ${game.name}` : ''}`}
              style={({ pressed }) => [s.stripItem, (pressed || opening === p.id) && { opacity: 0.6 }]}
            >
              <Avatar uri={p.avatar_url} name={name} size={STRIP_AVATAR} highlight={!!game} />
              <Text variant="caption" numberOfLines={1} style={[s.stripName, { color: t.colors.text }]}>
                {name.split(' ')[0]}
              </Text>
              {game ? (
                <Text variant="caption" numberOfLines={1} style={[s.stripGame, { color: t.colors.accent }]}>
                  {game.name}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={s.sectionRow}>
        <RNText style={s.sectionTitle} accessibilityRole="header">
          Messages
        </RNText>
        <Pressable
          onPress={() => router.push('/friends?tab=requests')}
          accessibilityRole="button"
          accessibilityLabel={requestCount > 0 ? `Friend requests, ${requestCount} new` : 'Friend requests'}
          hitSlop={8}
          style={s.requests}
        >
          <Text variant="label" style={{ color: designTokens(t).primaryText }}>
            Requests
          </Text>
          {requestCount > 0 ? <Badge count={requestCount} /> : null}
        </Pressable>
      </View>
    </View>
  );

  return (
    // No stack header (headerShown false in _layout): this screen has its own Instagram-style top bar.
    <Screen padded={false} edges={['top', 'bottom']}>
      <View style={s.topBar}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={8}
          style={s.iconBtn}
        >
          <Ionicons name="chevron-back" size={26} color={t.colors.text} />
        </Pressable>
        <RNText style={s.title} accessibilityRole="header" numberOfLines={1}>
          Messages
        </RNText>
        <Pressable
          onPress={() => router.push('/messages/new')}
          accessibilityRole="button"
          accessibilityLabel="New message"
          hitSlop={8}
          style={s.iconBtn}
        >
          <Ionicons name="create-outline" size={26} color={t.colors.text} />
        </Pressable>
      </View>

      <View style={s.searchWrap}>
        <Ionicons name="search" size={18} color={t.colors.textMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search"
          placeholderTextColor={t.colors.textMuted}
          selectionColor={t.colors.primary}
          cursorColor={t.colors.primary}
          style={s.searchInput}
          returnKeyType="search"
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel="Search messages and friends"
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear search" style={s.clear}>
            <Ionicons name="close-circle" size={18} color={t.colors.textMuted} />
          </Pressable>
        ) : null}
      </View>

      {loading && conversations.length === 0 ? (
        <LoadingState />
      ) : error && conversations.length === 0 ? (
        <ErrorState message={error} onRetry={() => void load('initial')} />
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(c) => c.conversation_id}
          renderItem={({ item }) => <ConversationRow item={item} title={titleOf(item)} />}
          ListHeaderComponent={header}
          contentContainerStyle={shown.length === 0 ? { flexGrow: 1 } : { paddingBottom: spacing.xl }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                void load('refresh');
                void reloadRequests();
                void reloadFriends();
              }}
              tintColor={t.colors.primary}
              colors={[t.colors.primary]}
              progressBackgroundColor={t.colors.surface}
            />
          }
          ListEmptyComponent={
            q ? (
              <EmptyState icon="search-outline" title="No chats match" message={`Nothing called "${query.trim()}" in your messages.`} />
            ) : (
              <EmptyState
                icon="paper-plane-outline"
                title="No messages yet"
                message={friends.length > 0 ? 'Tap a friend above to start a chat.' : 'Add friends or message a player from their profile.'}
                action={<Button title="Find players" icon="person-add-outline" onPress={() => router.push('/friends?tab=find')} />}
              />
            )
          }
        />
      )}
    </Screen>
  );
}

function ConversationRow({ item, title }: { item: ConversationSummary; title: string }) {
  const t = useTheme();
  const s = useStyles();
  const clean = useFilteredText();
  const unread = item.unread_count > 0;
  const time = formatRelativeTime(item.last_message_at);
  const preview = clean(item.last_message) || 'Say hi 👋';
  const previewLine = unread && item.unread_count > 1 ? `${item.unread_count} new messages` : preview;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${unread ? `${item.unread_count} unread. ` : ''}${preview}. ${time}`}
      onPress={() => router.push({ pathname: '/chat/[id]', params: { id: item.conversation_id } })}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: designTokens(t).surface.high }]}
    >
      <Avatar uri={item.avatar_url} name={item.title} size={AVATAR} icon={item.is_group && !item.avatar_url ? 'people' : undefined} />
      <View style={s.rowBody}>
        <Text style={[s.name, unread && s.nameUnread]} numberOfLines={1}>
          {title}
        </Text>
        <View style={s.rowBottom}>
          <Text numberOfLines={1} style={[s.preview, unread && s.previewUnread]}>
            {previewLine}
          </Text>
          <Text variant="caption" style={s.time}>
            {` · ${time}`}
          </Text>
        </View>
      </View>
      {unread ? <View style={[s.dot, { backgroundColor: t.colors.primary }]} /> : null}
    </Pressable>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.sm, minHeight: 52 },
    iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    title: {
      flex: 1,
      marginLeft: spacing.xs,
      fontFamily: t.fonts.heading,
      fontSize: fontSize.xl + 2,
      color: t.colors.text,
      letterSpacing: t.shape.headingLetterSpacing,
      textTransform: t.shape.headingUppercase ? 'uppercase' : 'none',
    },
    searchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      marginHorizontal: spacing.lg,
      marginTop: spacing.xs,
      marginBottom: spacing.sm,
      minHeight: 40,
      paddingHorizontal: spacing.md,
      gap: spacing.sm,
      backgroundColor: designTokens(t).chip.bg,
      borderRadius: designTokens(t).lang.corner === 'soft' ? 20 : t.radius.md,
    },
    searchInput: { flex: 1, minHeight: 40, color: t.colors.text, fontFamily: t.fonts.body, fontSize: fontSize.md },
    clear: { minWidth: 28, minHeight: 28, alignItems: 'center', justifyContent: 'center' },
    strip: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: spacing.sm },
    stripItem: { width: 76, alignItems: 'center' },
    addBubble: {
      width: STRIP_AVATAR,
      height: STRIP_AVATAR,
      borderRadius: STRIP_AVATAR / 2,
      borderWidth: 1.5,
      borderStyle: 'dashed',
      alignItems: 'center',
      justifyContent: 'center',
    },
    stripName: { marginTop: 6, maxWidth: 76, textAlign: 'center' },
    stripGame: { fontSize: 10, maxWidth: 76, textAlign: 'center' },
    sectionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      paddingBottom: spacing.xs,
    },
    sectionTitle: { fontFamily: t.fonts.bodyBold, fontSize: fontSize.md, color: t.colors.text },
    requests: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 36 },
    row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm + 2, minHeight: 72 },
    rowBody: { flex: 1, marginLeft: spacing.md },
    name: { fontFamily: t.fonts.bodyMedium, fontSize: fontSize.md, color: t.colors.text },
    nameUnread: { fontFamily: t.fonts.bodyBold },
    rowBottom: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
    preview: { flexShrink: 1, fontFamily: t.fonts.body, fontSize: fontSize.sm, color: t.colors.textMuted },
    previewUnread: { color: t.colors.text, fontFamily: t.fonts.bodyBold },
    time: { flexShrink: 0 },
    dot: { width: 10, height: 10, borderRadius: 5, marginLeft: spacing.sm },
  }),
);
